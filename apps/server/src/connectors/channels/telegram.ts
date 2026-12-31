import { translate } from '@ramu/shared/i18n'
import {
  isSilent,
  maybeArrived,
  SendUnsure,
  TokenRefused,
  type ChannelMark,
  UPLOAD_MS,
  type ChannelFile,
  type ChannelTransport,
  type IncomingEvent,
  type IncomingMessage,
  type OutgoingOptions,
} from './transport'
import { chatMessage, chatMessages } from './format'
import { isPhoto } from './outgoingFiles'
import { MediaError, mediaName, quotedNote, mergeAlbum, readBody, type IncomingMedia } from './media'

const API = 'https://api.telegram.org'
/** Telegram's longest message; a longer reply goes out in parts. */
const MESSAGE_LIMIT = 4096
const CAPTION_LIMIT = 1024
/** Telegram shows a picture up to this size as a photo; a larger one goes as a file. */
const PHOTO_BYTES = 10_000_000
type SentAs = 'photo' | 'audio' | 'video' | 'document'
/** A GIF sent as a photo would stop moving, and Telegram plays only MP3, M4A and MP4 as audio and video. */
const sentAs = (file: ChannelFile): SentAs =>
  isPhoto(file) && file.data.length <= PHOTO_BYTES
    ? 'photo'
    : ['audio/mpeg', 'audio/mp4'].includes(file.mime)
      ? 'audio'
      : file.mime === 'video/mp4'
        ? 'video'
        : 'document'

/** Telegram read the request and did nothing. */
class TelegramRefused extends Error {}
const POLL_SECONDS = 25
/** Telegram allows only its own reaction set, which has no check mark, cross or tears of joy. */
const MARKS: Record<ChannelMark, string> = {
  working: '👀',
  done: '👍',
  failed: '👎',
  like: '👍',
  love: '❤',
  laugh: '😁',
  thanks: '🙏',
  celebrate: '🎉',
}

interface User {
  id: number
  is_bot?: boolean
  first_name?: string
  last_name?: string
  username?: string
}
interface Entity {
  type: string
  offset: number
  length: number
  user?: User
}
interface FileRef {
  file_id: string
  file_size?: number
  file_name?: string
  mime_type?: string
  duration?: number
}
interface Message {
  message_id: number
  from?: User
  chat: { id: number; type: string; title?: string; first_name?: string; last_name?: string; username?: string }
  date: number
  text?: string
  caption?: string
  entities?: Entity[]
  caption_entities?: Entity[]
  reply_to_message?: Message
  /** The part of that message the person picked, with `is_manual`; otherwise one Telegram chose. */
  quote?: { text?: string; is_manual?: boolean }
  /** Pictures come in several sizes, smallest first. */
  photo?: FileRef[]
  document?: FileRef
  video?: FileRef
  /** A GIF, which Telegram keeps as a silent video. */
  animation?: FileRef
  audio?: FileRef
  voice?: FileRef
  video_note?: FileRef
  sticker?: FileRef & { is_animated?: boolean; is_video?: boolean; emoji?: string }
  location?: { latitude: number; longitude: number }
  venue?: { location?: { latitude: number; longitude: number }; title?: string; address?: string }
  contact?: { first_name?: string; last_name?: string; phone_number?: string }
  poll?: { question?: string; options?: { text?: string }[] }
  /** The pictures of one album share this; each arrives as its own message. */
  media_group_id?: string
  forward_origin?: {
    type: string
    sender_user?: User
    sender_user_name?: string
    chat?: { title?: string }
    sender_chat?: { title?: string }
  }
  /** The forum topic it was written in, with `is_topic_message`. */
  message_thread_id?: number
  is_topic_message?: boolean
}
interface Reaction {
  type: string
  emoji?: string
}
interface Update {
  update_id: number
  message?: Message
  edited_message?: Message
  /** Telegram sends these to a bot in a group only when it is an administrator there. */
  message_reaction?: {
    chat: { id: number }
    message_id: number
    user?: User
    old_reaction: Reaction[]
    new_reaction: Reaction[]
  }
  callback_query?: { id: string; from: User; message?: Message; data?: string }
}
interface Answer<T> {
  ok: boolean
  result?: T
  description?: string
  error_code?: number
  parameters?: { retry_after?: number }
}

const nameOf = (user: User | undefined) =>
  [user?.first_name, user?.last_name].filter(Boolean).join(' ') || (user?.username ? `@${user.username}` : 'Someone')

/**
 * A Telegram bot over the Bot API, read by long polling so the host needs no public address. Formatting goes beside plain
 * text as entities, so nothing an agent writes is read as Telegram markup and no send fails to parse.
 */
export class TelegramTransport implements ChannelTransport {
  private bot: { id: number; username: string } | null = null
  private offset = 0

  constructor(
    private readonly token: string,
    private readonly request: typeof fetch = fetch,
    /** How long the messages of one album are waited for before they go on as one. */
    private readonly albumMs = 1200,
    private readonly language: () => 'en' | 'id' = () => 'en',
  ) {}

  private say(text: string) {
    return translate(this.language(), text)
  }

  /** Albums being gathered, by chat and group id. */
  private readonly albums = new Map<string, { message: IncomingMessage; timer: ReturnType<typeof setTimeout> }>()

  private async call<T>(
    method: string,
    body: Record<string, unknown> | FormData,
    signal?: AbortSignal,
    limitMs = 30_000,
  ): Promise<T> {
    let response: Response
    try {
      response = await this.request(`${API}/bot${this.token}/${method}`, {
        method: 'POST',
        // A file goes as a form, which names its own content type.
        ...(body instanceof FormData ? {} : { headers: { 'content-type': 'application/json' } }),
        body: body instanceof FormData ? body : JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(limitMs),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      // The request URL holds the token, so its error is never passed on.
      throw new (maybeArrived(error) ? SendUnsure : Error)(
        'Telegram could not be reached. Check this host’s internet connection.',
      )
    }
    const answer = (await response.json().catch(() => ({ ok: false }))) as Answer<T>
    if (answer.ok && answer.result !== undefined) return answer.result
    if (response.status === 401 || answer.error_code === 401)
      throw new TokenRefused('Telegram refused the bot token. Send /token to @BotFather and paste the new one.')
    if (answer.error_code === 409)
      throw new Error('Another program is reading this bot’s messages. Stop it, or make a separate bot for Ramu.')
    if (answer.error_code === 429) {
      const wait = Math.min(60, answer.parameters?.retry_after ?? 5)
      throw new Error(`Telegram asked Ramu to wait ${wait} seconds.`)
    }
    throw new TelegramRefused(
      `Telegram refused ${method}: ${(answer.description ?? `status ${response.status}`).slice(0, 200)}`,
    )
  }

  async connect(signal?: AbortSignal) {
    const me = await this.call<User>('getMe', {}, signal)
    if (!me.username) throw new Error('This token does not belong to a Telegram bot.')
    this.bot = { id: me.id, username: me.username }
    // The menu beside the message box is a help, not something linking the bot depends on.
    void this.call('setMyCommands', {
      commands: [
        { command: 'clear', description: this.say('Delete this conversation and start over') },
        { command: 'stop', description: this.say('Stop what is running here') },
        { command: 'help', description: this.say('Show the commands') },
      ],
    }).catch(() => {})
    return { id: String(me.id), name: `@${me.username}` }
  }

  async listen(on: (event: IncomingEvent) => void, signal: AbortSignal): Promise<void> {
    if (!this.bot) await this.connect(signal)
    while (!signal.aborted) {
      const updates = await this.call<Update[]>(
        'getUpdates',
        {
          offset: this.offset,
          timeout: POLL_SECONDS,
          allowed_updates: ['message', 'edited_message', 'message_reaction', 'callback_query'],
        },
        AbortSignal.any([signal, AbortSignal.timeout((POLL_SECONDS + 10) * 1000)]),
      )
      for (const update of updates) {
        this.offset = Math.max(this.offset, update.update_id + 1)
        const event = this.read(update)
        if (!event) continue
        const album = event.kind === 'message' ? update.message?.media_group_id : undefined
        if (event.kind === 'message' && album)
          this.gather(`${event.message.conversation.id}:${album}`, event.message, on)
        else on(event)
      }
    }
  }

  /**
   * One update as Ramu reads it; anything but text or a reaction from a person (joins, stickers, other bots) is skipped.
   * Telegram tells a bot nothing when a message is deleted.
   */
  private read(update: Update): IncomingEvent | null {
    const query = update.callback_query
    if (query) {
      void this.call('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {})
      if (!query.data || !query.message) return null
      return {
        kind: 'choice',
        choice: {
          conversationId: String(query.message.chat.id),
          sender: { id: String(query.from.id), name: nameOf(query.from) },
          data: query.data,
        },
      }
    }
    const reaction = update.message_reaction
    if (reaction) {
      const before = new Set(reaction.old_reaction.map((entry) => entry.emoji))
      const added = reaction.new_reaction.find(
        (entry) => entry.type === 'emoji' && entry.emoji && !before.has(entry.emoji),
      )
      if (!reaction.user || reaction.user.is_bot || !added?.emoji) return null
      return {
        kind: 'reaction',
        reaction: {
          conversationId: String(reaction.chat.id),
          messageId: String(reaction.message_id),
          sender: { id: String(reaction.user.id), name: nameOf(reaction.user) },
          emoji: added.emoji,
        },
      }
    }
    if (update.edited_message) {
      const edited = this.incoming(update.edited_message)
      return edited && { kind: 'edited', message: edited }
    }
    const message = update.message && this.incoming(update.message)
    return message ? { kind: 'message', message } : null
  }

  private incoming(message: Message): IncomingMessage | null {
    const text = message.text ?? message.caption ?? ''
    const { media, notes } = this.described(message)
    if (!message.from || message.from.is_bot || (!text.trim() && !media.length && !notes.length)) return null
    const group = message.chat.type === 'group' || message.chat.type === 'supergroup'
    const entities = message.entities ?? message.caption_entities ?? []
    const username = this.bot?.username.toLowerCase()
    const mentionsBot = entities.some(
      (entity) =>
        (entity.type === 'mention' &&
          text.slice(entity.offset + 1, entity.offset + entity.length).toLowerCase() === username) ||
        (entity.type === 'text_mention' && entity.user?.id === this.bot?.id) ||
        // Picked from the command menu in a group, a command names its bot: /clear@ramu_bot.
        (entity.type === 'bot_command' &&
          text
            .slice(entity.offset, entity.offset + entity.length)
            .toLowerCase()
            .endsWith(`@${username}`)),
    )
    const replied = message.reply_to_message
    const quotedBy = replied ? this.described(replied, true) : null
    const incoming: IncomingMessage = {
      id: String(message.message_id),
      conversation: {
        id: String(message.chat.id),
        kind: group ? 'group' : 'direct',
        name: message.chat.title ?? nameOf(message.from),
        ...(message.is_topic_message && message.message_thread_id !== undefined
          ? { thread: String(message.message_thread_id) }
          : {}),
      },
      sender: { id: String(message.from.id), name: nameOf(message.from) },
      text: text.trim(),
      at: message.date * 1000,
      mentionsBot,
      ...(replied
        ? {
            replyTo: {
              id: String(replied.message_id),
              fromBot: replied.from?.id === this.bot?.id,
              sender: nameOf(replied.from),
              text: (
                replied.text ??
                replied.caption ??
                (quotedBy ? [...quotedBy.media.map((entry) => `[${entry.kind}]`), ...quotedBy.notes].join(' ') : '')
              ).trim(),
              ...(message.quote?.is_manual && message.quote.text?.trim() ? { part: message.quote.text.trim() } : {}),
            },
          }
        : {}),
      ...(media.length || quotedBy?.media.length ? { media: [...media, ...(quotedBy?.media ?? [])] } : {}),
      ...(notes.length || quotedBy?.notes.length
        ? { notes: [...notes, ...(quotedBy?.notes.map(quotedNote) ?? [])] }
        : {}),
    }
    return incoming
  }

  /** The files and one-line descriptions a message carries, of its own or (`quoted`) of the one it replies to. */
  private described(message: Message, quoted = false): { media: IncomingMedia[]; notes: string[] } {
    const media: IncomingMedia[] = []
    const notes: string[] = []
    const add = (kind: IncomingMedia['kind'], file: FileRef | undefined, fallback: string, mime?: string) => {
      if (!file) return
      media.push({
        kind,
        name: mediaName(file.file_name, fallback, file.mime_type ?? mime),
        ...((file.mime_type ?? mime) ? { mime: file.mime_type ?? mime } : {}),
        ...(file.file_size ? { size: file.file_size } : {}),
        ...(file.duration ? { seconds: file.duration } : {}),
        ...(quoted ? { quoted: true } : {}),
        download: (limit) => this.fetchFile(file, limit),
      })
    }
    // The largest size Telegram made of the picture is the last.
    add('image', message.photo?.at(-1), 'photo', 'image/jpeg')
    add('file', message.document, 'document')
    add('video', message.video, 'video', 'video/mp4')
    add('video', message.animation, 'animation', 'video/mp4')
    add('audio', message.audio, 'audio')
    add('voice', message.voice, 'voice', 'audio/ogg')
    add('video', message.video_note, 'video-note', 'video/mp4')
    const sticker = message.sticker
    if (sticker && !sticker.is_animated && !sticker.is_video) add('sticker', sticker, 'sticker', 'image/webp')
    else if (sticker)
      notes.push(`Sticker ${sticker.emoji ?? ''} (animated, so it has no picture to read)`.replace('  ', ' '))
    if (message.location) notes.push(`Shared location: ${message.location.latitude}, ${message.location.longitude}`)
    if (message.venue)
      notes.push(
        `Shared place: ${[message.venue.title, message.venue.address].filter(Boolean).join(', ')}${message.venue.location ? ` (${message.venue.location.latitude}, ${message.venue.location.longitude})` : ''}`,
      )
    if (message.contact)
      notes.push(
        `Shared contact: ${[message.contact.first_name, message.contact.last_name].filter(Boolean).join(' ')} ${message.contact.phone_number ?? ''}`.trim(),
      )
    if (message.poll)
      notes.push(
        `Poll: ${message.poll.question ?? ''} (${(message.poll.options ?? []).map((option) => option.text).join(' / ')})`,
      )
    const origin = message.forward_origin
    if (origin && !quoted) {
      const from = origin.sender_user
        ? nameOf(origin.sender_user)
        : (origin.sender_user_name ?? origin.chat?.title ?? origin.sender_chat?.title)
      notes.push(from ? `Forwarded from ${from}` : 'Forwarded message')
    }
    return { media, notes }
  }

  /** Telegram gives a file in two steps: where it is kept, then the bytes. A bot may fetch files up to 20 MB. */
  private async fetchFile(file: FileRef, limit: number): Promise<Buffer> {
    if (file.file_size && file.file_size > limit)
      throw new MediaError(`it is larger than ${Math.round(limit / 1048576)} MB`)
    let found: { file_path?: string }
    try {
      found = await this.call<{ file_path?: string }>('getFile', { file_id: file.file_id })
    } catch (error) {
      const text = error instanceof Error ? error.message : ''
      if (/too big/i.test(text)) throw new MediaError('Telegram only lets a bot download files up to 20 MB')
      throw new MediaError('Telegram would not give Ramu the file')
    }
    if (!found.file_path) throw new MediaError('Telegram gave no address for the file')
    let response: Response
    try {
      response = await this.request(`${API}/file/bot${this.token}/${found.file_path}`, {
        signal: AbortSignal.timeout(60_000),
      })
    } catch {
      // The request URL holds the token, so its error is never passed on.
      throw new MediaError('Telegram could not be reached while fetching the file')
    }
    if (!response.ok) throw new MediaError(`Telegram refused the file (status ${response.status})`)
    return readBody(response, limit)
  }

  /** Holds the messages of one album, then sends them on as one: all the files, the first caption, the first id. */
  private gather(key: string, message: IncomingMessage, on: (event: IncomingEvent) => void) {
    const held = this.albums.get(key)
    if (held) clearTimeout(held.timer)
    const merged = held ? mergeAlbum(held.message, message) : message
    const timer = setTimeout(() => {
      this.albums.delete(key)
      on({ kind: 'message', message: merged })
    }, this.albumMs)
    this.albums.set(key, { message: merged, timer })
  }

  async send(conversationId: string, text: string, options: OutgoingOptions = {}): Promise<string | void> {
    const parts = chatMessages(text, 'telegram', MESSAGE_LIMIT)
    let sent: string | undefined
    for (const [index, part] of parts.entries()) {
      const last = index === parts.length - 1
      const message = await this.call<{ message_id?: number } | undefined>('sendMessage', {
        chat_id: conversationId,
        ...part,
        link_preview_options: { is_disabled: true },
        ...(isSilent(options.notify, last) ? { disable_notification: true } : {}),
        ...(options.thread ? { message_thread_id: Number(options.thread) } : {}),
        ...(index === 0 && options.replyTo
          ? { reply_parameters: { message_id: Number(options.replyTo), allow_sending_without_reply: true } }
          : {}),
        ...(last && options.choices?.length
          ? {
              reply_markup: {
                inline_keyboard: [
                  options.choices.map((choice) => ({ text: choice.label, callback_data: choice.data })),
                ],
              },
            }
          : {}),
      })
      if (message?.message_id !== undefined) sent = String(message.message_id)
    }
    return sent
  }

  async sendFiles(
    conversationId: string,
    files: ChannelFile[],
    options: Pick<OutgoingOptions, 'thread' | 'notify' | 'replyTo'> = {},
  ): Promise<void> {
    const kinds = files.map(sentAs)
    try {
      await this.upload(conversationId, files, kinds, options)
    } catch (error) {
      if (!(error instanceof TelegramRefused)) throw error
      if (/not enough rights|CHAT_SEND_\w+_FORBIDDEN/i.test(error.message))
        throw new MediaError(
          'this chat does not let Ramu send files',
          'In the Telegram group’s permissions, allow members to send media, or make Ramu’s bot an admin.',
        )
      // A picture too long, too wide or damaged for a photo still goes as a file. The first try sent nothing.
      if (!kinds.includes('photo') || !/photo|image|dimensions|IMAGE_PROCESS/i.test(error.message)) throw error
      await this.upload(
        conversationId,
        files,
        files.map(() => 'document'),
        options,
      )
    }
  }

  private async upload(
    conversationId: string,
    files: ChannelFile[],
    kinds: SentAs[],
    options: Pick<OutgoingOptions, 'thread' | 'notify' | 'replyTo'>,
  ): Promise<void> {
    const captions = files.map((file) => file.caption && chatMessage(file.caption, 'telegram', CAPTION_LIMIT))
    const blob = (file: ChannelFile) => new Blob([new Uint8Array(file.data)], { type: file.mime })
    const form = new FormData()
    form.set('chat_id', conversationId)
    if (options.thread) form.set('message_thread_id', options.thread)
    if (options.replyTo)
      form.set(
        'reply_parameters',
        JSON.stringify({ message_id: Number(options.replyTo), allow_sending_without_reply: true }),
      )
    if (isSilent(options.notify, true)) form.set('disable_notification', 'true')
    if (files.length > 1) {
      form.set(
        'media',
        JSON.stringify(
          files.map((_file, index) => {
            const caption = captions[index]
            return {
              type: kinds[index],
              media: `attach://file${index}`,
              ...(caption ? { caption: caption.text } : {}),
              ...(caption && caption.entities ? { caption_entities: caption.entities } : {}),
            }
          }),
        ),
      )
      for (const [index, file] of files.entries()) form.set(`file${index}`, blob(file), file.name)
      await this.call('sendMediaGroup', form, undefined, UPLOAD_MS)
      return
    }
    const [file, kind, caption] = [files[0]!, kinds[0]!, captions[0]]
    form.set(kind, blob(file), file.name)
    if (caption) {
      form.set('caption', caption.text)
      if (caption.entities) form.set('caption_entities', JSON.stringify(caption.entities))
    }
    await this.call(`send${kind[0]!.toUpperCase()}${kind.slice(1)}`, form, undefined, UPLOAD_MS)
  }

  async edit(conversationId: string, messageId: string, text: string): Promise<void> {
    await this.call('editMessageText', {
      chat_id: conversationId,
      message_id: Number(messageId),
      ...chatMessage(text, 'telegram', MESSAGE_LIMIT),
      link_preview_options: { is_disabled: true },
    })
  }

  async typing(conversationId: string, thread?: string): Promise<void> {
    await this.call('sendChatAction', {
      chat_id: conversationId,
      action: 'typing',
      ...(thread ? { message_thread_id: Number(thread) } : {}),
    })
  }

  async mark(conversationId: string, messageId: string, mark: ChannelMark | null): Promise<void> {
    await this.call('setMessageReaction', {
      chat_id: conversationId,
      message_id: Number(messageId),
      reaction: mark ? [{ type: 'emoji', emoji: MARKS[mark] }] : [],
    })
  }
}
