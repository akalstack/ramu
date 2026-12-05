/** One message someone wrote in a linked chat app, as the app's transport reads it. */
export interface IncomingMessage {
  id: string
  conversation: { id: string; kind: 'direct' | 'group'; name: string }
  sender: { id: string; name: string }
  text: string
  at: number
  /** The message this one replies to or quotes. */
  replyTo?: { id: string; fromBot: boolean; sender: string; text: string }
  /** Whether it names the bot the app's own way (an @mention). */
  mentionsBot: boolean
}

/** A tap on a button Ramu sent with a message. */
export interface IncomingChoice {
  conversationId: string
  sender: { id: string; name: string }
  data: string
}

export type IncomingEvent = { kind: 'message'; message: IncomingMessage } | { kind: 'choice'; choice: IncomingChoice }

/** A status mark on someone's message; each app shows it with the nearest emoji it allows. */
export type ChannelMark = 'working' | 'done' | 'failed'

export interface OutgoingOptions {
  /** The message the reply quotes. */
  replyTo?: string
  /** Buttons under the message; a tap comes back as a choice with this data. */
  choices?: { label: string; data: string }[]
}

/** The part of a channel that speaks one app's API. Everything else (who may talk, what runs) is the app's business. */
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
  /** Rewrites a message Ramu sent, for apps that allow it (not WhatsApp). */
  edit?(conversationId: string, messageId: string, text: string): Promise<void>
  /** Sets or clears (null) Ramu's mark on a message. */
  mark(conversationId: string, messageId: string, mark: ChannelMark | null): Promise<void>
  /** Signs this host out of the app and deletes what the app keeps on the host, for apps that keep more than a token. */
  unlink?(): Promise<void>
}
