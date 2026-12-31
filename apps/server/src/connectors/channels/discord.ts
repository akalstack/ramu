import { chatMessage, chatMessages } from './format'
import { MediaError, mediaName, quotedNote, readBody, type IncomingMedia } from './media'
import {
  isSilent,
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

const API = 'https://discord.com/api/v10'
/** Text and announcement channels, the ones a bot can post a message in. */
const POSTABLE_CHANNELS = [0, 5]
/** Servers whose channels are listed; each takes a request. */
const LISTED_SERVERS = 50
/** Discord's longest message. */
const MESSAGE_LIMIT = 2000
/** Discord's message flag for one that sends no push or desktop notification. */
const SUPPRESS_NOTIFICATIONS = 1 << 12
/**
 * Server messages, direct messages, reactions in both and their text, which Discord sends only to bots with Message
 * Content turned on.
 */
const INTENTS = (1 << 9) | (1 << 10) | (1 << 12) | (1 << 13) | (1 << 15)
/** View channels, send messages, attach files, add reactions and read message history: what a bot needs in a server. */
export const DISCORD_PERMISSIONS = 1024 + 2048 + 32768 + 64 + 65536
/** Discord's error code for something the bot's roles don't allow. */
const MISSING_PERMISSIONS = 50013

class DiscordRefused extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message)
  }
}

const MARKS: Record<ChannelMark, string> = {
  working: '👀',
  done: '✅',
  failed: '❌',
  like: '👍',
  love: '❤️',
  laugh: '😂',
  thanks: '🙏',
  celebrate: '🎉',
}

interface User {
  id: string
  username: string
  global_name?: string | null
  bot?: boolean
}
interface Upload {
  id: string
  filename: string
  content_type?: string
  size?: number
  url: string
  /** Set on a voice message. */
  duration_secs?: number
  flags?: number
}
/** Discord's flag on an attachment that is a recorded voice message. */
const VOICE_MESSAGE = 1 << 13
/** Where Discord keeps uploaded files; the bot token is never sent there, but nothing else is fetched either. */
const CDN_HOSTS = ['cdn.discordapp.com', 'media.discordapp.net']
interface Message {
  id: string
  channel_id: string
  guild_id?: string
  author: User
  content: string
  timestamp: string
  mentions?: User[]
  referenced_message?: Message | null
  attachments?: Upload[]
  sticker_items?: { id: string; name: string; format_type: number }[]
  /** For a forwarded message: the message as it was when forwarded. */
  message_snapshots?: { message?: Partial<Message> }[]
  message_reference?: { type?: number }
}
interface ReactionAdd {
  user_id: string
  channel_id: string
  message_id: string
  member?: { user?: User }
  /** A server's own emoji has an id; the standard ones are named by their character. */
  emoji: { id: string | null; name: string | null }
}
interface Interaction {
  id: string
  token: string
  type: number
  channel_id?: string
  member?: { user: User }
  user?: User
  data?: { custom_id?: string }
}
interface GatewayFrame {
  op: number
  d?: unknown
  s?: number | null
  t?: string | null
}

type Socket = Pick<WebSocket, 'send' | 'close' | 'addEventListener'>
export type SocketFactory = (url: string) => Socket

const nameOf = (user: User | undefined) => user?.global_name || user?.username || 'Someone'

/**
 * A Discord bot: messages arrive over the gateway WebSocket (so the host needs no public address) and answers go out
 * over the REST API. Mentions in its answers are turned off, so nothing an agent writes pings anyone.
 */
export class DiscordTransport implements ChannelTransport {
  private bot: { id: string; username: string } | null = null
  private readonly channelNames = new Map<string, string>()
  /** The status mark Ramu last set on each message, so the next one replaces it. */
  private readonly marked = new Map<string, ChannelMark>()

  constructor(
    private readonly token: string,
    private readonly request: typeof fetch = fetch,
    private readonly socket: SocketFactory = (url) => new WebSocket(url),
  ) {}

  private async call<T>(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal,
    limitMs = 30_000,
  ): Promise<T> {
    let response: Response
    try {
      response = await this.request(`${API}${path}`, {
        method,
        headers: {
          authorization: `Bot ${this.token}`,
          // A file goes as a form, which names its own content type.
          ...(body === undefined || body instanceof FormData ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
        signal: signal ?? AbortSignal.timeout(limitMs),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      // The request carries the token, so its error is never passed on.
      throw new (maybeArrived(error) ? SendUnsure : Error)(
        'Discord could not be reached. Check this host’s internet connection.',
      )
    }
    if (response.status === 204) return undefined as T
    const answer = (await response.json().catch(() => ({}))) as T & {
      message?: string
      code?: number
      retry_after?: number
    }
    if (response.ok) return answer
    if (response.status === 401)
      throw new TokenRefused('Discord refused the bot token. Reset it in the Developer Portal and paste the new one.')
    if (response.status === 429)
      throw new Error(`Discord asked Ramu to wait ${Math.ceil(Math.min(60, answer.retry_after ?? 5))} seconds.`)
    throw new DiscordRefused(
      `Discord refused ${method} ${path.split('/')[1]}: ${(answer.message ?? `status ${response.status}`).slice(0, 200)}`,
      answer.code,
    )
  }

  async connect(signal?: AbortSignal) {
    const me = await this.call<User>('GET', '/users/@me', undefined, signal)
    if (!me.bot) throw new Error('This token does not belong to a Discord bot.')
    this.bot = { id: me.id, username: me.username }
    return { id: me.id, name: `@${me.username}` }
  }

  async listen(on: (event: IncomingEvent) => void, signal: AbortSignal): Promise<void> {
    if (!this.bot) await this.connect(signal)
    const { url } = await this.call<{ url: string }>('GET', '/gateway/bot', undefined, signal)
    // Discord asks a bot to reconnect from time to time; that is a new session here, not a failure.
    while (!signal.aborted) if (!(await this.session(`${url}/?v=10&encoding=json`, on, signal))) return
  }

  /** One gateway connection. Resolves true when Discord asked for a reconnect, false when the signal ended it. */
  private session(url: string, on: (event: IncomingEvent) => void, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const socket = this.socket(url)
      let sequence: number | null = null
      let heartbeat: ReturnType<typeof setInterval> | undefined
      let settled = false
      // Events are read one after another, so a message that needs its channel's name looked up keeps its place.
      let reading = Promise.resolve()
      const finish = (outcome: boolean | Error) => {
        if (settled) return
        settled = true
        clearInterval(heartbeat)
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
        let frame: GatewayFrame
        try {
          frame = JSON.parse(String((event as MessageEvent).data)) as GatewayFrame
        } catch {
          return
        }
        if (typeof frame.s === 'number') sequence = frame.s
        if (frame.op === 10) {
          const every = (frame.d as { heartbeat_interval?: number } | undefined)?.heartbeat_interval ?? 41_250
          heartbeat = setInterval(() => socket.send(JSON.stringify({ op: 1, d: sequence })), every)
          socket.send(
            JSON.stringify({
              op: 2,
              d: {
                token: this.token,
                intents: INTENTS,
                properties: { os: process.platform, browser: 'ramu', device: 'ramu' },
              },
            }),
          )
        } else if (frame.op === 1) socket.send(JSON.stringify({ op: 1, d: sequence }))
        else if (frame.op === 7 || frame.op === 9) finish(true)
        else if (frame.op === 0) reading = reading.then(() => this.dispatch(frame, on)).catch(() => {})
      })
      socket.addEventListener('close', (event) => {
        const code = (event as CloseEvent).code
        if (code === 4004)
          finish(
            new TokenRefused('Discord refused the bot token. Reset it in the Developer Portal and paste the new one.'),
          )
        else if (code === 4014)
          finish(
            new Error(
              'Turn on Message Content Intent for this bot in the Discord Developer Portal (Bot → Privileged Gateway Intents).',
            ),
          )
        else finish(signal.aborted ? false : new Error(`Discord closed the connection (${code}).`))
      })
      socket.addEventListener('error', () =>
        finish(new Error('Discord could not be reached. Check this host’s internet connection.')),
      )
    })
  }

  private async dispatch(frame: GatewayFrame, on: (event: IncomingEvent) => void) {
    if (frame.t === 'INTERACTION_CREATE') {
      const interaction = frame.d as Interaction
      const user = interaction.member?.user ?? interaction.user
      if (interaction.type !== 3 || !interaction.channel_id || !user || !interaction.data?.custom_id) return
      await this.call('POST', `/interactions/${interaction.id}/${interaction.token}/callback`, { type: 6 })
      on({
        kind: 'choice',
        choice: {
          conversationId: interaction.channel_id,
          sender: { id: user.id, name: nameOf(user) },
          data: interaction.data.custom_id,
        },
      })
      return
    }
    if (frame.t === 'MESSAGE_REACTION_ADD') {
      const reaction = frame.d as ReactionAdd
      if (reaction.user_id === this.bot?.id || reaction.emoji.id || !reaction.emoji.name) return
      on({
        kind: 'reaction',
        reaction: {
          conversationId: reaction.channel_id,
          messageId: reaction.message_id,
          sender: { id: reaction.user_id, name: nameOf(reaction.member?.user) },
          emoji: reaction.emoji.name,
        },
      })
      return
    }
    if (frame.t === 'MESSAGE_DELETE') {
      const deleted = frame.d as { id: string; channel_id: string }
      on({ kind: 'deleted', conversationId: deleted.channel_id, messageId: deleted.id })
      return
    }
    if (frame.t !== 'MESSAGE_CREATE' && frame.t !== 'MESSAGE_UPDATE') return
    // An update without an author or text is Discord filling in a link preview, not an edit.
    const raw = frame.d as Partial<Message>
    if (!raw.author || typeof raw.content !== 'string' || !raw.id || !raw.channel_id) return
    const message = await this.incoming(raw as Message)
    if (!message) return
    if (frame.t === 'MESSAGE_CREATE') on({ kind: 'message', message })
    // A file added to a message is not an edit of its words.
    else if (message.text) on({ kind: 'edited', message })
  }

  private async incoming(message: Message): Promise<IncomingMessage | null> {
    const { media, notes } = this.described(message)
    const replied = message.referenced_message
    const quotedBy = replied ? this.described(replied, true) : null
    if (message.author.bot || (!message.content.trim() && !media.length && !notes.length)) return null
    const group = Boolean(message.guild_id)
    return {
      id: message.id,
      conversation: {
        id: message.channel_id,
        kind: group ? 'group' : 'direct',
        name: group ? await this.channelName(message.channel_id) : nameOf(message.author),
      },
      sender: { id: message.author.id, name: nameOf(message.author) },
      text: message.content.trim(),
      at: Date.parse(message.timestamp) || Date.now(),
      mentionsBot: (message.mentions ?? []).some((user) => user.id === this.bot?.id),
      ...(replied
        ? {
            replyTo: {
              id: replied.id,
              fromBot: replied.author.id === this.bot?.id,
              sender: nameOf(replied.author),
              text: (
                replied.content ||
                (quotedBy ? [...quotedBy.media.map((entry) => `[${entry.kind}]`), ...quotedBy.notes].join(' ') : '')
              ).trim(),
            },
          }
        : {}),
      ...(media.length || quotedBy?.media.length ? { media: [...media, ...(quotedBy?.media ?? [])] } : {}),
      ...(notes.length || quotedBy?.notes.length
        ? { notes: [...notes, ...(quotedBy?.notes.map(quotedNote) ?? [])] }
        : {}),
    }
  }

  /** The files and one-line descriptions a message carries, including a forwarded message's. */
  private described(message: Partial<Message>, quoted = false): { media: IncomingMedia[]; notes: string[] } {
    const media: IncomingMedia[] = []
    const notes: string[] = []
    const forwarded = message.message_reference?.type === 1 ? (message.message_snapshots ?? []) : []
    for (const upload of [
      ...(message.attachments ?? []),
      ...forwarded.flatMap((entry) => entry.message?.attachments ?? []),
    ]) {
      const mime = upload.content_type?.split(';')[0]
      const voice = ((upload.flags ?? 0) & VOICE_MESSAGE) !== 0
      media.push({
        kind: voice
          ? 'voice'
          : mime?.startsWith('image/')
            ? 'image'
            : mime?.startsWith('video/')
              ? 'video'
              : mime?.startsWith('audio/')
                ? 'audio'
                : 'file',
        name: mediaName(upload.filename, 'file', mime),
        ...(mime ? { mime } : {}),
        ...(upload.size ? { size: upload.size } : {}),
        ...(upload.duration_secs ? { seconds: Math.round(upload.duration_secs) } : {}),
        ...(quoted ? { quoted: true } : {}),
        download: (limit) => this.fetchUpload(upload, limit),
      })
    }
    for (const sticker of message.sticker_items ?? []) notes.push(`Sticker: ${sticker.name}`)
    if (forwarded.length) {
      const text = forwarded
        .map((entry) => entry.message?.content?.trim())
        .filter(Boolean)
        .join('\n')
      notes.push(text ? `Forwarded message: ${text}` : 'Forwarded message')
    }
    return { media, notes }
  }

  private async fetchUpload(upload: Upload, limit: number): Promise<Buffer> {
    if (upload.size && upload.size > limit) throw new MediaError(`it is larger than ${Math.round(limit / 1048576)} MB`)
    let host = ''
    try {
      host = new URL(upload.url).hostname
    } catch {
      // Left empty: refused below.
    }
    if (!CDN_HOSTS.includes(host)) throw new MediaError('Discord gave an address Ramu does not fetch files from')
    let response: Response
    try {
      response = await this.request(upload.url, { signal: AbortSignal.timeout(60_000) })
    } catch {
      throw new MediaError('Discord could not be reached while fetching the file')
    }
    if (!response.ok) throw new MediaError(`Discord refused the file (status ${response.status})`)
    return readBody(response, limit)
  }

  private async channelName(id: string): Promise<string> {
    const known = this.channelNames.get(id)
    if (known) return known
    const name = await this.call<{ name?: string }>('GET', `/channels/${id}`).then(
      (channel) => (channel.name ? `#${channel.name}` : id),
      () => id,
    )
    this.channelNames.set(id, name)
    return name
  }

  /** The text channels of the bot's servers. Discord gives a bot no list of its direct messages. */
  async chats(): Promise<ListedChat[]> {
    const servers = await this.call<{ id: string; name: string }[]>('GET', '/users/@me/guilds')
    const lists = await Promise.all(
      servers.slice(0, LISTED_SERVERS).map(async (server) => {
        const channels = await this.call<{ id: string; name: string; type: number }[]>(
          'GET',
          `/guilds/${server.id}/channels`,
        )
        return channels
          .filter((channel) => POSTABLE_CHANNELS.includes(channel.type))
          .map((channel) => ({
            id: channel.id,
            name: servers.length > 1 ? `#${channel.name} (${server.name})` : `#${channel.name}`,
            kind: 'group' as const,
          }))
      }),
    )
    return lists.flat()
  }

  async sendFiles(
    conversationId: string,
    files: ChannelFile[],
    options: Pick<OutgoingOptions, 'notify' | 'replyTo'> = {},
  ): Promise<void> {
    const captions = files.flatMap((file) => file.caption ?? [])
    const form = new FormData()
    form.set(
      'payload_json',
      JSON.stringify({
        ...(captions.length ? { content: chatMessage(captions.join('\n'), 'discord', MESSAGE_LIMIT).text } : {}),
        ...(isSilent(options.notify, true) ? { flags: SUPPRESS_NOTIFICATIONS } : {}),
        ...(options.replyTo ? { message_reference: { message_id: options.replyTo, fail_if_not_exists: false } } : {}),
        allowed_mentions: { parse: [] },
      }),
    )
    for (const [index, file] of files.entries())
      form.set(`files[${index}]`, new Blob([new Uint8Array(file.data)], { type: file.mime }), file.name)
    try {
      await this.call('POST', `/channels/${conversationId}/messages`, form, undefined, UPLOAD_MS)
    } catch (error) {
      // The text of the same reply went through, so what is missing is the permission for files.
      if (error instanceof DiscordRefused && error.code === MISSING_PERMISSIONS)
        throw new MediaError(
          'Ramu’s bot may not attach files here',
          'Give Ramu’s bot the Attach Files permission in the Discord server or channel settings.',
        )
      throw error
    }
  }

  async send(conversationId: string, text: string, options: OutgoingOptions = {}): Promise<string | void> {
    const parts = chatMessages(text, 'discord', MESSAGE_LIMIT)
    let sent: string | undefined
    for (const [index, part] of parts.entries()) {
      const last = index === parts.length - 1
      const message = await this.call<{ id?: string } | undefined>('POST', `/channels/${conversationId}/messages`, {
        content: part.text,
        allowed_mentions: { parse: [] },
        ...(isSilent(options.notify, last) ? { flags: SUPPRESS_NOTIFICATIONS } : {}),
        ...(index === 0 && options.replyTo
          ? { message_reference: { message_id: options.replyTo, fail_if_not_exists: false } }
          : {}),
        ...(last && options.choices?.length
          ? {
              components: [
                {
                  type: 1,
                  components: options.choices.map((choice) => ({
                    type: 2,
                    style: 1,
                    label: choice.label,
                    custom_id: choice.data,
                  })),
                },
              ],
            }
          : {}),
      })
      if (message?.id) sent = message.id
    }
    return sent
  }

  async edit(conversationId: string, messageId: string, text: string): Promise<void> {
    await this.call('PATCH', `/channels/${conversationId}/messages/${messageId}`, {
      content: chatMessage(text, 'discord', MESSAGE_LIMIT).text,
      allowed_mentions: { parse: [] },
    })
  }

  async typing(conversationId: string): Promise<void> {
    await this.call('POST', `/channels/${conversationId}/typing`)
  }

  async mark(conversationId: string, messageId: string, mark: ChannelMark | null): Promise<void> {
    const reaction = (emoji: string) =>
      `/channels/${conversationId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`
    const key = `${conversationId}:${messageId}`
    const before = this.marked.get(key)
    if (before && before !== mark) await this.call('DELETE', reaction(MARKS[before]))
    if (mark && before !== mark) await this.call('PUT', reaction(MARKS[mark]))
    if (mark) this.marked.set(key, mark)
    else this.marked.delete(key)
    // Only the newest messages' marks are kept; an older one is never changed again.
    if (this.marked.size > 500) this.marked.delete(this.marked.keys().next().value!)
  }
}
