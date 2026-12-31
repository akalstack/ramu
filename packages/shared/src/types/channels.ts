import type { PeopleRepositories } from '../chatRepositories'
import type { VoiceNotesStatus } from '../voiceNotes'
import type { AdministerBlock } from '../devicePermissions'
import type { PersonLevel, PersonServer } from '../personTools'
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

/**
 * How much a chat app may notify the person. `muted` (the default): only a question waiting for them and the final
 * result of a turn notify, once. `all`: every message Ramu sends notifies.
 */
export const CHANNEL_NOTIFICATIONS = ['muted', 'all'] as const
export type ChannelNotifications = (typeof CHANNEL_NOTIFICATIONS)[number]

/**
 * Whether a bot can send a message without notifying: Telegram delivers it without sound, Discord without a push or
 * desktop notification. Slack and WhatsApp have no such option.
 */
export const CHANNEL_SILENT_SEND: Record<ChannelKind, boolean> = {
  telegram: true,
  discord: true,
  slack: false,
  whatsapp: false,
}

/** What muted means on each app, a phrase to translate. */
export const CHANNEL_MUTE_NOTES: Record<ChannelKind, string> = {
  telegram: 'Telegram still shows other messages, without sound.',
  discord: 'Discord sends no push or desktop notification for other messages.',
  slack: 'Slack can’t send silently, so Ramu only sends fewer messages. Mute the conversation in Slack to silence it.',
  whatsapp:
    'WhatsApp can’t send silently, so Ramu only sends fewer messages and no reactions. Mute the chat in WhatsApp to silence it.',
}

/** Someone or some group in a chat app, by the app's own id and the name it shows. */
export interface ChannelEntry {
  id: string
  name: string
}

/** A chat a message can be posted in: a group or channel, or one person's direct messages. */
export interface ChatTarget {
  channel: ChannelKind
  /** The app's own id for the chat. */
  chatId: string
  kind: 'group' | 'direct'
  /** The chat's name, as people know it. */
  name: string
}

/**
 * A group Ramu answers in; `reactions` there replaces the channel's own choice. Its profile tells Ramu what the group is
 * (`about`), what Ramu does there (`role`) and how to talk there (`tone`); empty parts are left out.
 */
export interface ChannelGroup extends ChannelEntry {
  reactions?: ChannelReactions
  notifications?: ChannelNotifications
  about?: string
  role?: string
  tone?: string
}

/** One of a person's accounts: their id in the app a channel speaks, and the name the app shows for them. */
export interface ChannelAccount {
  channelId: string
  kind: ChannelKind
  id: string
  name: string
}

/**
 * Who a person is to Ramu on every linked chat app. `owner` is the person who linked a channel with its code; `can-ask`
 * may ask questions and read-only requests; `none` gets no reply, though Ramu keeps a profile of someone who introduced
 * themselves in an allowed group.
 */
export type ChannelAccess = 'owner' | 'can-ask' | 'none'

/** One person, the same in direct messages and groups, with their accounts across apps linked into one entry. */
export interface ChannelPerson {
  id: string
  /** What Ramu calls them, such as "Pak Andi"; their chat name until it is set. */
  called: string
  /** The owner's private note: Ramu acts on it and never repeats it. */
  about: string
  /** Language and tone, such as "casual Indonesian"; empty matches how they write. */
  tone: string
  /** What they said about themselves when introducing themselves: their own claim, which grants nothing. */
  said: string
  accounts: ChannelAccount[]
  /** Read from each channel's lists; an entry with an owner account is the owner. */
  access: ChannelAccess
  /** The MCP servers a person who can ask may use, on all their accounts; absent while they may only ask. */
  servers?: PersonServer[]
  /** Ids of the repositories a person who can ask may read, on all their accounts; absent for anyone else. */
  repositories?: string[]
  updatedAt: number
}

/** What a person changes in an entry; access other than the owner's is kept in each account's channel. */
export interface ChannelPersonUpdate {
  called?: string
  about?: string
  tone?: string
  said?: string
  /** `use-tools` is Can ask with MCP servers of their own; the other two take those away. */
  access?: PersonLevel
}

/** An entry Ramu made or changed by itself from an introduction, shown under Needs you → Learned with Undo. */
export interface ChannelLearned {
  id: string
  personId: string
  /** The entry's name now, and what it was called before, when it was renamed. */
  called: string
  before: string | null
  /** What they said about themselves, as it was stored. */
  said: string
  /** True when the introduction made the entry. */
  created: boolean
  at: number
}

export interface ChannelPeople {
  people: ChannelPerson[]
  /** Introductions from the last week, newest first, until they are undone. */
  learned: ChannelLearned[]
  /** Set by a host that keeps MCP servers per person. */
  personTools?: true
  /** Set by a host that lets people read chosen repositories. */
  repositories?: PeopleRepositories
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
  /** The person's own account in the app, linked with a one-time code; their messages go to the conversation's thread. */
  owner: ChannelEntry | null
  /** The code the person sends the bot to link their own account; null once an owner is linked. */
  linkCode: string | null
  /** Others who may ask: their questions are answered and their requests run read-only within the channel's limit. */
  canAsk: ChannelEntry[]
  /** Groups Ramu answers in, when an allowed sender mentions it or replies to it. */
  groups: ChannelGroup[]
  reactions: ChannelReactions
  /** Absent on a host too old to mute chat apps. */
  notifications?: ChannelNotifications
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
  /** The app refused the token, so only a new one connects it again; absent otherwise and on an older host. */
  needsToken?: boolean
}

export interface ChannelsSummary {
  channels: ChannelInfo[]
  /** False on a paired device that is not the host: channels and their tokens change only on the host itself. */
  canAdminister: boolean
  /** Why not, when not: older hosts leave it out. */
  administerBlock?: AdministerBlock
  /** Whether the host keeps chats inside the app; only an older host says false, and starting one there turns them on. Absent on a host too old to have them. */
  inAppChat?: boolean
  /** Set by a host whose projects can start from an issue; an older one starts only threads from it. */
  issueProjects?: true
  /** Whether this host writes down voice notes; absent on a host too old to. */
  voiceNotes?: VoiceNotesStatus
}

/** What a person can change on a linked channel. A null `owner` unlinks it and makes a new link code. */
export interface ChannelUpdate {
  reactions?: ChannelReactions
  notifications?: ChannelNotifications
  limitUsd?: number
  canAsk?: ChannelEntry[]
  groups?: ChannelGroup[]
  owner?: null
}
