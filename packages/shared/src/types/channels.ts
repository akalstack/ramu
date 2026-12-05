/** Chat apps a host can link as a channel to its Ramu chat. */
export const CHANNEL_KINDS = ['telegram', 'discord', 'slack', 'whatsapp'] as const
export type ChannelKind = (typeof CHANNEL_KINDS)[number]

/** Each app's name as people know it. */
export const CHANNEL_APP_NAMES: Record<ChannelKind, string> = {
  telegram: 'Telegram',
  discord: 'Discord',
  slack: 'Slack',
  whatsapp: 'WhatsApp',
}

/**
 * `status`: 👀 on a message while its work runs, then a done or failed mark. `person` (**Like a person**): status, plus
 * a reaction instead of a message when that is the whole answer, such as 👍 on "thanks". `off`: no reactions.
 */
export const CHANNEL_REACTIONS = ['status', 'person', 'off'] as const
export type ChannelReactions = (typeof CHANNEL_REACTIONS)[number]

/** Someone or some group in a chat app, by the app's own id and the name it shows. */
export interface ChannelEntry {
  id: string
  name: string
}

/** A group Ramu answers in; `reactions` there replaces the channel's own choice. */
export interface ChannelGroup extends ChannelEntry {
  reactions?: ChannelReactions
}

/** Messages a channel ignored from one sender or group in the last week, so the person can allow them. */
export interface ChannelIgnored extends ChannelEntry {
  kind: 'sender' | 'group'
  count: number
  last: number
}

export interface ChannelInfo {
  id: string
  kind: ChannelKind
  /** The bot's name in the app, such as `@ramu_bot`. */
  account: string
  /**
   * Where the person opens the bot: its Telegram or WhatsApp chat (carrying the link code while no owner is linked),
   * Discord's page that adds it to a server, which a direct message to it needs first, or the Slack app's messages.
   * Empty while a WhatsApp number is not linked yet.
   */
  link: string
  /** The person's own account in the app, linked with a one-time code; their messages go to Ramu's chat. */
  owner: ChannelEntry | null
  /** The code the person sends the bot to link their own account; null once an owner is linked. */
  linkCode: string | null
  /** Others who may ask: their questions are answered and their requests run read-only within the channel's limit. */
  canAsk: ChannelEntry[]
  /** Groups Ramu answers in, when an allowed sender mentions it or replies to it. */
  groups: ChannelGroup[]
  reactions: ChannelReactions
  /** The most Can ask senders' work may use in a calendar month, in US dollars at API prices. */
  limitUsd: number
  /** What their work used this month, in the same units. */
  spentUsd: number
  ignored: ChannelIgnored[]
  /** WhatsApp's device-link code, shown as a QR code while the host waits for the separate number to scan it. */
  qr: string | null
  state: 'connecting' | 'connected' | 'error'
  /** Why the channel cannot reach the app, such as a revoked token. */
  error: string | null
}

export interface ChannelsSummary {
  channels: ChannelInfo[]
  /** False on a paired device that is not the host: channels and their tokens change only on the host itself. */
  canAdminister: boolean
}

/** What a person can change on a linked channel. A null `owner` unlinks it and makes a new link code. */
export interface ChannelUpdate {
  reactions?: ChannelReactions
  limitUsd?: number
  canAsk?: ChannelEntry[]
  groups?: ChannelGroup[]
  owner?: null
}
