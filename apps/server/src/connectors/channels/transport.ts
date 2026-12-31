import type { ChannelEntry, ChannelKind } from '@ramu/shared/types'
import type { IncomingMedia } from './media'

/** One message someone wrote in a linked chat app, as the app's transport reads it. */
export interface IncomingMessage {
  id: string
  /** `thread` is the Slack thread or Telegram forum topic it was written in; a Discord thread is a conversation itself. */
  conversation: { id: string; kind: 'direct' | 'group'; name: string; thread?: string }
  sender: { id: string; name: string }
  text: string
  at: number
  /** The message this one replies to or quotes. */
  replyTo?: {
    id: string
    fromBot: boolean
    sender: string
    /** Empty where the app names only the message (Slack), which `readMessage` then reads. */
    text: string
    /** The part of it the person picked to quote (Telegram). */
    part?: string
  }
  /** Whether it names the bot the app's own way (an @mention). */
  mentionsBot: boolean
  /** Pictures, files, voice notes and videos that came with it (an album is one message), and the quoted message's. */
  media?: IncomingMedia[]
  /** One-line descriptions of what has no file to read: a shared location or contact, a forward, a type Ramu can't read. */
  notes?: string[]
}

/** A tap on a button Ramu sent with a message. */
export interface IncomingChoice {
  conversationId: string
  sender: { id: string; name: string }
  data: string
}

/** A reaction someone added to a message, as the app names the emoji (Slack's names are read as their emoji). */
export interface IncomingReaction {
  conversationId: string
  messageId: string
  sender: { id: string; name: string }
  emoji: string
  /** The app's own name for it, for apps that name reactions (Slack's `robot_face`). */
  name?: string
}

export type IncomingEvent =
  | { kind: 'message'; message: IncomingMessage }
  | { kind: 'choice'; choice: IncomingChoice }
  | { kind: 'reaction'; reaction: IncomingReaction }
  /** A message someone changed after sending it, as it reads now. */
  | { kind: 'edited'; message: IncomingMessage }
  | { kind: 'deleted'; conversationId: string; messageId: string }

/**
 * Reactions Ramu gives instead of a message when that is the whole answer (**Like a person**), by the emoji an agent
 * writes; each app shows the nearest one it allows.
 */
export const ANSWER_REACTIONS = {
  '👍': 'like',
  '❤️': 'love',
  '😂': 'laugh',
  '🙏': 'thanks',
  '🎉': 'celebrate',
} as const
export type AnswerReaction = (typeof ANSWER_REACTIONS)[keyof typeof ANSWER_REACTIONS]

/** A status mark or an answer on someone's message; each app shows it with the nearest emoji it allows. */
export type ChannelMark = 'working' | 'done' | 'failed' | AnswerReaction

export interface OutgoingOptions {
  /** The message the reply quotes. */
  replyTo?: string
  /** Buttons under the message; a tap comes back as a choice with this data. */
  choices?: { label: string; data: string }[]
  /** The Slack thread or Telegram forum topic to send it in. */
  thread?: string
  /**
   * Whether the message notifies: `once` only with its last part, `never` not at all. Left out, every part does. Apps
   * with no silent send ignore it.
   */
  notify?: 'once' | 'never'
}

/** A chat as an app lists it. */
export interface ListedChat extends ChannelEntry {
  kind: 'group' | 'direct'
}

/** A file from a reply, sent as an attachment. */
export interface ChannelFile {
  name: string
  mime: string
  data: Buffer
  caption?: string
}

const MB = 1024 * 1024
/**
 * The largest file a bot may send in each app: Telegram's Bot API takes 50 MB and Discord 20 MiB. Slack (1 GB) and
 * WhatsApp (2 GB) take more than Ramu sends, which is also what it keeps.
 */
export const CHANNEL_FILE_LIMITS: Record<ChannelKind, number> = {
  telegram: 50_000_000,
  discord: 20 * MB,
  slack: 100 * MB,
  whatsapp: 100 * MB,
}
/** How long an upload may take. */
export const UPLOAD_MS = 3 * 60_000
/** The most pictures one album holds; Telegram and Discord take ten. */
export const ALBUM_SIZE = 10

export const isSilent = (notify: OutgoingOptions['notify'], lastPart: boolean): boolean =>
  notify === 'never' || (notify === 'once' && !lastPart)

/** The part of a channel that speaks one app's API. Everything else (who may talk, what runs) is the app's business. */
/** Nothing was sent because the app is not reachable yet, so trying again cannot post twice. */
export class ChannelNotReady extends Error {}

/** The app's answer to a send was lost, so what was sent may have arrived: it is not sent again. */
export class SendUnsure extends Error {}

/** Whether a request ended after it may have reached the app: a time-out or a dropped connection, not a refused one. */
export function maybeArrived(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  if (error.name === 'TimeoutError') return true
  const { code } = (error.cause ?? {}) as { code?: unknown }
  return typeof code === 'string' && /^(ECONNRESET|EPIPE|UND_ERR_(SOCKET|HEADERS_TIMEOUT|BODY_TIMEOUT))$/.test(code)
}

/** The app no longer takes the bot's token, so only a new one connects it again. */
export class TokenRefused extends Error {}

/** The app ended this host's sign-in, so the person links it again. */
export class SignedOut extends Error {}

export interface ChannelTransport {
  /**
   * Checks the token with the app and names the bot account, with where a person opens it when the app gives such a
   * link. WhatsApp resolves once the separate number has scanned the link code.
   */
  connect(signal?: AbortSignal): Promise<{ id: string; name: string; link?: string }>
  /** Reads new messages until the signal ends or the app refuses; a refusal rejects with a message a person can act on. */
  listen(on: (event: IncomingEvent) => void, signal: AbortSignal): Promise<void>
  /** Resolves to the id of the message's last part, where the app gives one. */
  send(conversationId: string, text: string, options?: OutgoingOptions): Promise<string | void>
  /**
   * The chats the account can post in, as far as the app lets a bot list them: not implemented by Telegram, which lists
   * none. WhatsApp's list holds every group the number can post in and no direct chats.
   */
  chats?(): Promise<ListedChat[]>
  /**
   * Sends one file, or two to ten pictures as an album. A refusal the owner can lift is a `MediaError` with its fix.
   */
  sendFiles(
    conversationId: string,
    files: ChannelFile[],
    options?: Pick<OutgoingOptions, 'thread' | 'notify' | 'replyTo'>,
  ): Promise<void>
  /** Reads one message by its id, for apps that let a bot read history (Slack). */
  readMessage?(
    conversationId: string,
    messageId: string,
  ): Promise<{ sender: string; text: string; media?: IncomingMedia[]; notes?: string[] } | null>
  /** Rewrites a message Ramu sent, for apps that allow it (WhatsApp only for 15 minutes after sending). */
  edit?(conversationId: string, messageId: string, text: string): Promise<void>
  /**
   * Shows "typing…" in a conversation for a few seconds, for apps that let a bot do so (not Slack); sent again while the
   * work runs.
   */
  typing?(conversationId: string, thread?: string): Promise<void>
  /** Ends "typing…", for apps with a way to say so; in the others it lapses within seconds or with the next message. */
  stopTyping?(conversationId: string): Promise<void>
  /** Sets or clears (null) Ramu's mark on a message. */
  mark(conversationId: string, messageId: string, mark: ChannelMark | null): Promise<void>
  /** Signs this host out of the app and deletes what the app keeps on the host, for apps that keep more than a token. */
  unlink?(): Promise<void>
}
