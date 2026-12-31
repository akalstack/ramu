import type { SocketFactory } from './discord'
import { chatMessage, chatMessages } from './format'
import { MediaError, mediaName, readBody, type IncomingMedia } from './media'
import {
  maybeArrived,
  SendUnsure,
  TokenRefused,
  UPLOAD_MS,
  type ChannelFile,
  type ChannelMark,
  type ChannelTransport,
  type IncomingEvent,
  type IncomingMessage,
  type ListedChat,
  type OutgoingOptions,
} from './transport'

const API = 'https://slack.com/api'
/** Pages of 200 read from a workspace's lists, so a very large one still answers. */
const LIST_PAGES = 10
/** Slack truncates longer messages; a longer reply goes out in parts. */
const MESSAGE_LIMIT = 4000
/** The most a plain-text section above buttons may hold. */
const SECTION_LIMIT = 3000
/** Slack's longest file title. */
const TITLE_LIMIT = 255
const MARKS: Record<ChannelMark, string> = {
  working: 'eyes',
  done: 'white_check_mark',
  failed: 'x',
  like: '+1',
  love: 'heart',
  laugh: 'joy',
  thanks: 'pray',
  celebrate: 'tada',
}
/** Slack names reactions; these are read as the emoji they show, so a 👍 means the same in every app. */
const EMOJI: Record<string, string> = {
  '+1': '👍',
  thumbsup: '👍',
  '-1': '👎',
  thumbsdown: '👎',
  white_check_mark: '✅',
  heavy_check_mark: '✔️',
  ok_hand: '👌',
  x: '❌',
  heart: '❤️',
  joy: '😂',
  pray: '🙏',
  tada: '🎉',
}
/** Answers that mean the reaction is already as Ramu wants it. */
const SETTLED = ['already_reacted', 'no_reaction', 'message_not_found']

interface SlackFile {
  id?: string
  name?: string
  title?: string
  mimetype?: string
  size?: number
  mode?: string
  /** `check_file_info` means the event holds no address; `files.info` gives it. */
  file_access?: string
  url_private?: string
  url_private_download?: string
  /** Set on a voice clip or video message Slack recorded. */
  subtype?: string
  duration_ms?: number
}
/** What Slack shows for a forwarded or shared message, or a link it unfurled. */
interface SlackAttachment {
  text?: string
  fallback?: string
  author_name?: string
  is_share?: boolean
  is_msg_unfurl?: boolean
  from_url?: string
}
/** Hosts that hold a workspace's files; the bot token is sent only to these. */
const FILE_HOSTS = /(^|\.)(slack\.com|slack-files\.com)$/
const scopeFix = (scope: string) =>
  `Add the ${scope} permission under OAuth & Permissions in the Slack app, then reinstall the app to the workspace.`
const FILES_SCOPE_FIX = scopeFix('files:read')
interface SlackEvent {
  type: string
  subtype?: string
  channel?: string
  channel_type?: string
  user?: string
  bot_id?: string
  text?: string
  files?: SlackFile[]
  attachments?: SlackAttachment[]
  ts?: string
  thread_ts?: string
  parent_user_id?: string
  /** The message as it reads now, for `message_changed`. */
  message?: SlackEvent
  deleted_ts?: string
  /** For `reaction_added`: the reaction's name and the message it is on. */
  reaction?: string
  item?: { type?: string; channel?: string; ts?: string }
}
interface Interactive {
  type: string
  user?: { id: string; name?: string; username?: string }
  channel?: { id: string }
  container?: { channel_id?: string }
  actions?: { action_id?: string; value?: string }[]
}
interface Envelope {
  envelope_id?: string
  type: string
  reason?: string
  payload?: { event?: SlackEvent } & Interactive
}
type Answer<T> = T & { ok: boolean; error?: string; needed?: string }

class SlackError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message)
  }
}

const unescape = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/**
 * A Slack app over Socket Mode: events and button taps arrive over a WebSocket opened with the app-level token (so the
 * host needs no public address), and answers go out over the Web API with the bot token.
 */
export class SlackTransport implements ChannelTransport {
  private bot: { id: string; name: string } | null = null
  private readonly names = new Map<string, string>()
  /** Each message's thread, so a reply in a channel goes to its thread; null for a direct message outside a thread. */
  private readonly threads = new Map<string, string | null>()
  /** Messages already read: a mention arrives both as a message and as app_mention. */
  private readonly seen = new Map<string, true>()
  private readonly marked = new Map<string, ChannelMark>()

  constructor(
    private readonly botToken: string,
    private readonly appToken: string,
    private readonly request: typeof fetch = fetch,
    private readonly socket: SocketFactory = (url) => new WebSocket(url),
  ) {}

  private async call<T>(
    method: string,
    params: Record<string, unknown> = {},
    options: { token?: string; signal?: AbortSignal } = {},
  ): Promise<Answer<T>> {
    const token = options.token ?? this.botToken
    const body = new URLSearchParams()
    for (const [key, value] of Object.entries(params))
      if (value !== undefined) body.set(key, typeof value === 'string' ? value : JSON.stringify(value))
    let response: Response
    try {
      response = await this.request(`${API}/${method}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded' },
        body,
        signal: options.signal ?? AbortSignal.timeout(30_000),
      })
    } catch (error) {
      if (options.signal?.aborted) throw error
      // The request carries the token, so its error is never passed on.
      throw new (maybeArrived(error) ? SendUnsure : Error)(
        'Slack could not be reached. Check this host’s internet connection.',
      )
    }
    if (response.status === 429) {
      const wait = Math.min(60, Number(response.headers.get('retry-after')) || 5)
      throw new SlackError(`Slack asked Ramu to wait ${wait} seconds.`, 'ratelimited')
    }
    const answer = (await response.json().catch(() => ({ ok: false, error: `status ${response.status}` }))) as Answer<T>
    if (answer.ok) return answer
    const code = answer.error ?? `status ${response.status}`
    if (['invalid_auth', 'not_authed', 'account_inactive', 'token_revoked', 'token_expired'].includes(code))
      throw new TokenRefused(
        token === this.appToken
          ? 'Slack refused the app-level token. Make a new one with connections:write under Basic Information and paste it.'
          : 'Slack refused the bot token. Reinstall the app to the workspace and paste its new bot token.',
      )
    if (code === 'not_allowed_token_type')
      throw new SlackError(
        'Slack got the wrong kind of token. Paste the app-level token (xapp-…) and the bot token (xoxb-…) in their own fields.',
        code,
      )
    if (code === 'missing_scope')
      throw new SlackError(
        `The Slack app needs the ${answer.needed ?? 'missing'} permission. Create it from Ramu’s manifest, or add it under OAuth & Permissions and reinstall.`,
        code,
      )
    throw new SlackError(`Slack refused ${method}: ${code.slice(0, 200)}`, code)
  }

  async connect(signal?: AbortSignal) {
    const me = await this.call<{ user_id: string; user: string; team_id: string; bot_id?: string }>(
      'auth.test',
      {},
      { signal },
    )
    if (!me.bot_id)
      throw new Error('This token does not belong to a Slack bot. Paste the Bot User OAuth Token (xoxb-…).')
    // Opening a connection is the only check Slack offers for the app-level token; the address is left unused.
    await this.call('apps.connections.open', {}, { token: this.appToken, signal })
    const info = await this.call<{ bot?: { app_id?: string } }>('bots.info', { bot: me.bot_id }, { signal }).catch(
      () => null,
    )
    this.bot = { id: me.user_id, name: me.user }
    const app = info?.bot?.app_id
    return {
      id: me.user_id,
      name: `@${me.user}`,
      ...(app ? { link: `https://slack.com/app_redirect?app=${app}&team=${me.team_id}` } : {}),
    }
  }

  async listen(on: (event: IncomingEvent) => void, signal: AbortSignal): Promise<void> {
    if (!this.bot) await this.connect(signal)
    // Slack refreshes Socket Mode connections every few hours; that is a new session here, not a failure.
    while (!signal.aborted) {
      const { url } = await this.call<{ url: string }>('apps.connections.open', {}, { token: this.appToken, signal })
      if (!(await this.session(url, on, signal))) return
    }
  }

  /** One Socket Mode connection. Resolves true when Slack asked for a reconnect, false when the signal ended it. */
  private session(url: string, on: (event: IncomingEvent) => void, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const socket = this.socket(url)
      let settled = false
      // Events are read one after another, so a message that needs a name looked up keeps its place.
      let reading = Promise.resolve()
      const finish = (outcome: boolean | Error) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', abort)
        try {
          socket.close(1000)
        } catch {
          // Already closed.
        }
        if (outcome instanceof Error) reject(outcome)
        else resolve(outcome)
      }
      const abort = () => finish(false)
      signal.addEventListener('abort', abort, { once: true })
      socket.addEventListener('message', (event) => {
        let envelope: Envelope
        try {
          envelope = JSON.parse(String((event as MessageEvent).data)) as Envelope
        } catch {
          return
        }
        // Slack sends an envelope again unless it is acknowledged within three seconds, so this comes first.
        if (envelope.envelope_id) socket.send(JSON.stringify({ envelope_id: envelope.envelope_id }))
        if (envelope.type === 'disconnect') {
          if (envelope.reason === 'link_disabled')
            finish(
              new Error('Socket Mode is off for this Slack app. Turn it on under Socket Mode and link the app again.'),
            )
          else finish(true)
        } else if (envelope.type === 'events_api' && envelope.payload?.event) {
          const read = envelope.payload.event
          reading = reading.then(() => this.dispatch(read, on)).catch(() => {})
        } else if (envelope.type === 'interactive' && envelope.payload) this.choose(envelope.payload, on)
      })
      socket.addEventListener('close', () => finish(!signal.aborted))
      socket.addEventListener('error', () =>
        finish(new Error('Slack could not be reached. Check this host’s internet connection.')),
      )
    })
  }

  private choose(payload: Interactive, on: (event: IncomingEvent) => void) {
    const action = payload.actions?.[0]
    const data = action?.value ?? action?.action_id
    const conversationId = payload.channel?.id ?? payload.container?.channel_id
    if (payload.type !== 'block_actions' || !data || !conversationId || !payload.user) return
    on({
      kind: 'choice',
      choice: {
        conversationId,
        sender: { id: payload.user.id, name: payload.user.name ?? payload.user.username ?? 'Someone' },
        data,
      },
    })
  }

  private async dispatch(event: SlackEvent, on: (event: IncomingEvent) => void) {
    const bot = this.bot
    if (!bot) return
    if (event.type === 'reaction_added') {
      const item = event.item
      if (!event.user || event.user === bot.id || item?.type !== 'message' || !item.channel || !item.ts) return
      const name = event.reaction?.split('::')[0] ?? ''
      on({
        kind: 'reaction',
        reaction: {
          conversationId: item.channel,
          messageId: item.ts,
          sender: { id: event.user, name: await this.userName(event.user) },
          emoji: EMOJI[name] ?? `:${name}:`,
          name,
        },
      })
      return
    }
    if (event.type !== 'message' && event.type !== 'app_mention') return
    if (event.subtype === 'message_deleted') {
      if (event.channel && event.deleted_ts)
        on({ kind: 'deleted', conversationId: event.channel, messageId: event.deleted_ts })
      return
    }
    if (event.subtype === 'message_changed') {
      const now = event.message
      if (!now || !event.channel) return
      const message = await this.incoming({ ...now, type: 'message', channel: event.channel, ...channelType(event) })
      if (message?.text) on({ kind: 'edited', message })
      return
    }
    // Joins and other bots' posts are not requests; a message with a file still is.
    if (event.subtype && event.subtype !== 'file_share' && event.subtype !== 'thread_broadcast') return
    if (!event.channel || !event.ts) return
    const key = `${event.channel}:${event.ts}`
    if (this.seen.has(key)) return
    const message = await this.incoming(event)
    if (!message) return
    remember(this.seen, key, true)
    on({ kind: 'message', message })
  }

  private async incoming(event: SlackEvent): Promise<IncomingMessage | null> {
    const bot = this.bot
    if (!bot || event.bot_id || !event.user || event.user === bot.id || !event.channel || !event.ts) return null
    const raw = event.text?.trim() ?? ''
    const { media, notes } = this.described(event)
    if (!raw && !media.length && !notes.length) return null
    const key = `${event.channel}:${event.ts}`
    const direct = event.channel_type === 'im' || event.channel.startsWith('D')
    remember(this.threads, key, event.thread_ts ?? (direct ? null : event.ts))
    const mention = `<@${bot.id}>`
    const sender = { id: event.user, name: await this.userName(event.user) }
    const inThread = event.thread_ts && event.thread_ts !== event.ts
    return {
      id: event.ts,
      conversation: {
        id: event.channel,
        kind: direct ? 'direct' : 'group',
        name: direct ? sender.name : await this.channelName(event.channel),
        ...(inThread ? { thread: event.thread_ts! } : {}),
      },
      sender,
      text: unescape(raw.replaceAll(mention, `@${bot.name}`)),
      at: Math.round(Number(event.ts) * 1000) || Date.now(),
      mentionsBot: event.type === 'app_mention' || raw.includes(mention),
      ...(media.length ? { media } : {}),
      ...(notes.length ? { notes } : {}),
      ...(inThread
        ? {
            replyTo: {
              id: event.thread_ts!,
              fromBot: event.parent_user_id === bot.id,
              sender: event.parent_user_id ? await this.userName(event.parent_user_id) : 'Someone',
              // Slack sends only the thread's id; `readMessage` reads its first message when it is needed.
              text: '',
            },
          }
        : {}),
    }
  }

  /** The files a message holds, and what a forwarded message or a file Slack could not share says. */
  private described(event: SlackEvent): { media: IncomingMedia[]; notes: string[] } {
    const media: IncomingMedia[] = []
    const notes: string[] = []
    for (const file of event.files ?? []) {
      if (file.mode === 'tombstone') {
        notes.push('A file was shared here and has been deleted')
        continue
      }
      const mime = file.mimetype?.split(';')[0]
      media.push({
        kind:
          file.subtype === 'slack_audio'
            ? 'voice'
            : mime?.startsWith('image/')
              ? 'image'
              : mime?.startsWith('video/')
                ? 'video'
                : mime?.startsWith('audio/')
                  ? 'audio'
                  : 'file',
        name: mediaName(file.name ?? file.title, 'file', mime),
        ...(mime ? { mime } : {}),
        ...(file.size ? { size: file.size } : {}),
        ...(file.duration_ms ? { seconds: Math.round(file.duration_ms / 1000) } : {}),
        download: (limit) => this.fetchFile(file, limit),
      })
    }
    for (const shared of event.attachments ?? []) {
      // A link preview is not something the person forwarded; a shared message is.
      if (!shared.is_share && !shared.is_msg_unfurl) continue
      const text = (shared.text || shared.fallback || '').trim()
      notes.push(
        `Forwarded message${shared.author_name ? ` from ${shared.author_name}` : ''}${text ? `: ${text.slice(0, 1500)}` : ''}`,
      )
    }
    return { media, notes }
  }

  /** Reads a file with the bot token. Without `files:read` Slack answers with a sign-in page instead of the file. */
  private async fetchFile(file: SlackFile, limit: number): Promise<Buffer> {
    if (file.size && file.size > limit) throw new MediaError(`it is larger than ${Math.round(limit / 1048576)} MB`)
    let known = file
    if (file.file_access === 'check_file_info' || !file.url_private_download) {
      try {
        known = (await this.call<{ file?: SlackFile }>('files.info', { file: file.id })).file ?? file
      } catch (error) {
        if (error instanceof SlackError && error.code === 'missing_scope')
          throw new MediaError('the Slack app lacks the files:read permission', FILES_SCOPE_FIX)
        throw new MediaError('Slack would not share the file')
      }
    }
    const url = known.url_private_download ?? known.url_private
    let host = ''
    try {
      const parsed = new URL(url ?? '')
      if (parsed.protocol === 'https:') host = parsed.hostname
    } catch {
      // Left empty: refused below.
    }
    if (!url || !FILE_HOSTS.test(host)) throw new MediaError('Slack gave no address Ramu may fetch the file from')
    let response: Response
    try {
      response = await this.request(url, {
        headers: { authorization: `Bearer ${this.botToken}` },
        // A redirect to another host must not carry the token along.
        redirect: 'manual',
        signal: AbortSignal.timeout(60_000),
      })
    } catch {
      throw new MediaError('Slack could not be reached while fetching the file')
    }
    if (response.status >= 300 && response.status < 400)
      throw new MediaError('Slack sent the file somewhere Ramu does not fetch from')
    const type = response.headers.get('content-type') ?? ''
    if (
      response.status === 401 ||
      response.status === 403 ||
      (response.ok && type.startsWith('text/html') && !known.mimetype?.startsWith('text/'))
    )
      throw new MediaError('the Slack app lacks the files:read permission', FILES_SCOPE_FIX)
    if (!response.ok) throw new MediaError(`Slack refused the file (status ${response.status})`)
    return readBody(response, limit)
  }

  private async userName(id: string): Promise<string> {
    return this.named(id, async () => {
      const { user } = await this.call<{
        user?: { name?: string; real_name?: string; profile?: { display_name?: string } }
      }>('users.info', { user: id })
      return user?.profile?.display_name || user?.real_name || user?.name || id
    })
  }

  private async channelName(id: string): Promise<string> {
    return this.named(id, async () => {
      const { channel } = await this.call<{ channel?: { name?: string } }>('conversations.info', { channel: id })
      return channel?.name ? `#${channel.name}` : id
    })
  }

  private async named(id: string, look: () => Promise<string>): Promise<string> {
    const known = this.names.get(id)
    if (known) return known
    const name = await look().catch(() => id)
    remember(this.names, id, name)
    return name
  }

  private async paged<T>(method: string, key: string, params: Record<string, unknown>): Promise<T[]> {
    const rows: T[] = []
    let cursor: string | undefined
    for (let page = 0; page < LIST_PAGES; page++) {
      const answer = await this.call<Record<string, unknown> & { response_metadata?: { next_cursor?: string } }>(
        method,
        { ...params, limit: 200, cursor },
      )
      rows.push(...((answer[key] as T[] | undefined) ?? []))
      cursor = answer.response_metadata?.next_cursor || undefined
      if (!cursor) break
    }
    return rows
  }

  /** The channels and group messages the bot is in, and a direct message to each person in the workspace. */
  async chats(): Promise<ListedChat[]> {
    const [conversations, members] = await Promise.all([
      this.paged<{
        id: string
        name?: string
        user?: string
        is_im?: boolean
        is_mpim?: boolean
        is_member?: boolean
      }>('conversations.list', 'channels', { types: 'public_channel,private_channel,mpim,im', exclude_archived: true }),
      this.paged<{
        id: string
        name?: string
        real_name?: string
        is_bot?: boolean
        deleted?: boolean
        profile?: { display_name?: string }
      }>('users.list', 'members', {}),
    ])
    // A person already messaged keeps that conversation's id, so one person is listed once.
    const opened = new Map(conversations.flatMap((entry) => (entry.user ? [[entry.user, entry.id] as const] : [])))
    return [
      ...conversations
        .filter((entry) => !entry.is_im && (entry.is_mpim || entry.is_member))
        .map((entry) => ({ id: entry.id, name: `#${entry.name ?? entry.id}`, kind: 'group' as const })),
      ...members
        .filter((user) => !user.is_bot && !user.deleted && user.id !== 'USLACKBOT')
        .map((user) => ({
          id: opened.get(user.id) ?? user.id,
          name: user.profile?.display_name || user.real_name || user.name || user.id,
          kind: 'direct' as const,
        })),
    ]
  }

  async send(conversationId: string, text: string, options: OutgoingOptions = {}): Promise<string | void> {
    const choices = options.choices ?? []
    const parts = chatMessages(text, 'slack', choices.length ? SECTION_LIMIT : MESSAGE_LIMIT)
    const thread = options.thread
      ? options.thread
      : options.replyTo
        ? (this.threads.get(`${conversationId}:${options.replyTo}`) ??
          (conversationId.startsWith('D') ? null : options.replyTo))
        : null
    let sent: string | undefined
    for (const [index, part] of parts.entries()) {
      const last = index === parts.length - 1
      const message = await this.call<{ ts?: string }>('chat.postMessage', {
        channel: conversationId,
        text: part.text,
        unfurl_links: false,
        unfurl_media: false,
        ...(thread ? { thread_ts: thread } : {}),
        ...(last && choices.length
          ? {
              blocks: [
                { type: 'section', text: { type: 'mrkdwn', text: part.text, verbatim: true } },
                {
                  type: 'actions',
                  elements: choices.map((choice) => ({
                    type: 'button',
                    text: { type: 'plain_text', text: choice.label },
                    action_id: choice.data,
                    value: choice.data,
                  })),
                },
              ],
            }
          : {}),
      })
      if (message?.ts) sent = message.ts
    }
    return sent
  }

  /** Slack takes files in three steps: ask where to put each, put it there, then share them. Needs `files:write`. */
  async sendFiles(
    conversationId: string,
    files: ChannelFile[],
    options: Pick<OutgoingOptions, 'thread'> = {},
  ): Promise<void> {
    try {
      const uploaded: { id: string; title: string }[] = []
      for (const file of files) {
        const upload = await this.call<{ upload_url?: string; file_id?: string }>('files.getUploadURLExternal', {
          filename: file.name,
          length: file.data.length,
        })
        if (!upload.upload_url?.startsWith('https://') || !upload.file_id)
          throw new Error('Slack gave no upload address.')
        const sent = await this.request(upload.upload_url, {
          method: 'POST',
          headers: { 'content-type': file.mime },
          body: new Uint8Array(file.data),
          signal: AbortSignal.timeout(UPLOAD_MS),
        })
        if (!sent.ok) throw new Error(`Slack refused the file: status ${sent.status}`)
        uploaded.push({
          id: upload.file_id,
          title: file.caption ? chatMessage(file.caption, 'plain', TITLE_LIMIT).text : file.name,
        })
      }
      await this.call('files.completeUploadExternal', {
        files: uploaded,
        channel_id: conversationId,
        thread_ts: options.thread,
      })
    } catch (error) {
      if (error instanceof SlackError && error.code === 'missing_scope')
        throw new MediaError('the Slack app lacks the files:write permission', scopeFix('files:write'))
      throw error
    }
  }

  async readMessage(conversationId: string, messageId: string) {
    const { messages } = await this.call<{ messages?: SlackEvent[] }>('conversations.history', {
      channel: conversationId,
      latest: messageId,
      inclusive: true,
      limit: 1,
    })
    const found = messages?.find((message) => message.ts === messageId)
    if (!found) return null
    const { media, notes } = this.described(found)
    if (!found.text && !media.length && !notes.length) return null
    return {
      sender: found.user ? await this.userName(found.user) : 'Someone',
      text: unescape(found.text ?? ''),
      ...(media.length ? { media } : {}),
      ...(notes.length ? { notes } : {}),
    }
  }

  async edit(conversationId: string, messageId: string, text: string): Promise<void> {
    await this.call('chat.update', {
      channel: conversationId,
      ts: messageId,
      text: chatMessage(text, 'slack', MESSAGE_LIMIT).text,
    })
  }

  async mark(conversationId: string, messageId: string, mark: ChannelMark | null): Promise<void> {
    const key = `${conversationId}:${messageId}`
    const before = this.marked.get(key)
    const react = (method: string, name: string) =>
      this.call(method, { channel: conversationId, timestamp: messageId, name }).catch((error: unknown) => {
        if (!(error instanceof SlackError && SETTLED.includes(error.code))) throw error
      })
    if (before && before !== mark) await react('reactions.remove', MARKS[before])
    if (mark && before !== mark) await react('reactions.add', MARKS[mark])
    if (mark) remember(this.marked, key, mark)
    else this.marked.delete(key)
  }
}

/** An edited message carries no channel type of its own; the event around it does. */
const channelType = (event: SlackEvent) => (event.channel_type ? { channel_type: event.channel_type } : {})

/** Keeps only the newest 500 entries: an older message is never answered or marked again. */
function remember<T>(store: Map<string, T>, key: string, value: T) {
  store.set(key, value)
  if (store.size > 500) store.delete(store.keys().next().value!)
}
