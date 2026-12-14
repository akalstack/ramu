import {
  isSilent,
  type ChannelMark,
  type ChannelImage,
  type ChannelTransport,
  type IncomingEvent,
  type IncomingMessage,
  type OutgoingOptions,
} from './transport'

const API = 'https://api.telegram.org'
/** Telegram's longest message; a longer reply goes out in parts. */
const MESSAGE_LIMIT = 4096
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
  quote?: { text?: string }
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

/** Splits a reply at line breaks where it can, so no part is over Telegram's limit. */
export function messageParts(text: string, limit = MESSAGE_LIMIT): string[] {
  const parts: string[] = []
  let rest = text.trim()
  while (rest.length > limit) {
    const cut = rest.lastIndexOf('\n', limit)
    const at = cut > limit / 2 ? cut : limit
    parts.push(rest.slice(0, at).trimEnd())
    rest = rest.slice(at).trimStart()
  }
  if (rest) parts.push(rest)
  return parts
}

/**
 * A Telegram bot over the Bot API, read by long polling so the host needs no public address. Messages go out as plain
 * text, so nothing an agent writes is read as Telegram markup.
 */
export class TelegramTransport implements ChannelTransport {
  private bot: { id: number; username: string } | null = null
  private offset = 0

  constructor(
    private readonly token: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  private async call<T>(method: string, body: Record<string, unknown> | FormData, signal?: AbortSignal): Promise<T> {
    let response: Response
    try {
      response = await this.request(`${API}/bot${this.token}/${method}`, {
        method: 'POST',
        // A file goes as a form, which names its own content type.
        ...(body instanceof FormData ? {} : { headers: { 'content-type': 'application/json' } }),
        body: body instanceof FormData ? body : JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(30_000),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      // eslint-disable-next-line preserve-caught-error -- the request URL holds the token, so its error is never passed on.
      throw new Error('Telegram could not be reached. Check this host’s internet connection.')
    }
    const answer = (await response.json().catch(() => ({ ok: false }))) as Answer<T>
    if (answer.ok && answer.result !== undefined) return answer.result
    if (response.status === 401 || answer.error_code === 401)
      throw new Error('Telegram refused the bot token. Make a new token with @BotFather and link the bot again.')
    if (answer.error_code === 409)
      throw new Error('Another program is reading this bot’s messages. Stop it, or make a separate bot for Ramu.')
    if (answer.error_code === 429) {
      const wait = Math.min(60, answer.parameters?.retry_after ?? 5)
      throw new Error(`Telegram asked Ramu to wait ${wait} seconds.`)
    }
    throw new Error(`Telegram refused ${method}: ${(answer.description ?? `status ${response.status}`).slice(0, 200)}`)
  }

  async connect(signal?: AbortSignal) {
    const me = await this.call<User>('getMe', {}, signal)
    if (!me.username) throw new Error('This token does not belong to a Telegram bot.')
    this.bot = { id: me.id, username: me.username }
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
        if (event) on(event)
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
    const text = message.text ?? message.caption
    if (!message.from || message.from.is_bot || !text?.trim()) return null
    const group = message.chat.type === 'group' || message.chat.type === 'supergroup'
    const entities = message.entities ?? message.caption_entities ?? []
    const username = this.bot?.username.toLowerCase()
    const mentionsBot = entities.some(
      (entity) =>
        (entity.type === 'mention' &&
          text.slice(entity.offset + 1, entity.offset + entity.length).toLowerCase() === username) ||
        (entity.type === 'text_mention' && entity.user?.id === this.bot?.id),
    )
    const replied = message.reply_to_message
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
              text: (message.quote?.text ?? replied.text ?? replied.caption ?? '').trim(),
            },
          }
        : {}),
    }
    return incoming
  }

  async send(conversationId: string, text: string, options: OutgoingOptions = {}): Promise<string | void> {
    const parts = messageParts(text)
    let sent: string | undefined
    for (const [index, part] of parts.entries()) {
      const last = index === parts.length - 1
      const message = await this.call<{ message_id?: number } | undefined>('sendMessage', {
        chat_id: conversationId,
        text: part,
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

  async sendImage(
    conversationId: string,
    image: ChannelImage,
    options: Pick<OutgoingOptions, 'thread' | 'notify'> & { caption?: string } = {},
  ): Promise<void> {
    // A GIF sent as a photo would stop moving.
    const [method, field] = image.mime === 'image/gif' ? ['sendDocument', 'document'] : ['sendPhoto', 'photo']
    const form = new FormData()
    form.set('chat_id', conversationId)
    form.set(field!, new Blob([new Uint8Array(image.data)], { type: image.mime }), image.name)
    if (options.caption) form.set('caption', options.caption.slice(0, 1024))
    if (options.thread) form.set('message_thread_id', options.thread)
    if (isSilent(options.notify, true)) form.set('disable_notification', 'true')
    await this.call(method!, form)
  }

  async edit(conversationId: string, messageId: string, text: string): Promise<void> {
    await this.call('editMessageText', {
      chat_id: conversationId,
      message_id: Number(messageId),
      text: messageParts(text)[0] ?? text,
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
