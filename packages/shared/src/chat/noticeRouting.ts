/**
 * Where and when a notice reaches the person: one event, one notice, in one place. The host decides with these; the
 * phone, the desktop and settings read the same kinds and preferences.
 */
import type { NeedsYouNotice } from './notices'
import { CHANNEL_APP_NAMES, type ChannelInfo } from '@ramu/shared/types/channels'

/**
 * What a notice is about. `done`, `failed` and `input` are a thread's own; `scheduled` is a routine's run; `review` a
 * review asked of them; `usage` a provider plan near its limit; `artifacts` an artifact's own notification; `quiet`
 * something that went quiet (a pull request, mail or thread waiting for days).
 */
export const NOTICE_KINDS = ['input', 'failed', 'done', 'scheduled', 'review', 'usage', 'artifacts', 'quiet'] as const
export type NoticeKind = (typeof NOTICE_KINDS)[number]

/**
 * The kind a notice in the app's list is, for muting it from there. A reminder is something the person asked for, and
 * new-model notices have their own setting in Settings → Models.
 */
export function needsYouNoticeKind(kind: NeedsYouNotice['kind']): NoticeKind | null {
  const mapped = kind === 'reminder' || kind === 'model' ? null : kind === 'artifact' ? 'artifacts' : kind
  return mapped && (NOTICE_KINDS as readonly string[]).includes(mapped) ? (mapped as NoticeKind) : null
}

/**
 * Where a notice goes when the person is not in the app: the phone, or the owner's direct messages on one linked
 * channel (`channel:<channel id>`), never both.
 */
export type ReachMeOn = 'phone' | `channel:${string}`
export const REACH_ME_ON = /^(phone|channel:[A-Za-z0-9-]{1,100})$/

/** The channel a Reach me on value names, or null for the phone. */
export const reachChannel = (on: ReachMeOn): string | null => (on.startsWith('channel:') ? on.slice(8) : null)

/**
 * What Reach me on offers on a host: the phone, and the direct messages of each channel whose owner linked their own
 * account. Each label is a phrase to translate with its values.
 */
export function reachMeOnOptions(
  channels: readonly Pick<ChannelInfo, 'id' | 'kind' | 'account' | 'owner'>[],
): { value: ReachMeOn; label: string; values?: Record<string, string> }[] {
  return [
    { value: 'phone', label: 'Phone' },
    ...channels
      .filter((channel) => channel.owner)
      .map((channel) => ({
        value: `channel:${channel.id}` as const,
        label: '{0} direct messages ({1})',
        values: { 0: CHANNEL_APP_NAMES[channel.kind], 1: channel.account },
      })),
  ]
}

/** Local times as `HH:MM` on the host's clock; a start after the end runs past midnight. */
export interface QuietHours {
  enabled: boolean
  start: string
  end: string
}

export interface NotificationPreferences {
  reachMeOn: ReachMeOn
  quietHours: QuietHours
  /** An approval or question left unanswered for an hour is sent once more, to the other place. */
  secondTry: boolean
  /** Kinds the person said not to be told about; their records still show in the app. */
  muted: NoticeKind[]
  quietUntilNeeded: QuietUntilNeeded
}

/**
 * Quiet until needed: whether only urgent notices (a question, an approval, a failure) reach the person at all. What is held back still shows in Needs you.
 */
export interface QuietUntilNeeded {
  onlyUrgent: boolean
}

export const DEFAULT_QUIET_UNTIL_NEEDED: QuietUntilNeeded = { onlyUrgent: false }

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  reachMeOn: 'phone',
  quietHours: { enabled: false, start: '22:00', end: '07:00' },
  secondTry: true,
  muted: [],
  quietUntilNeeded: DEFAULT_QUIET_UNTIL_NEEDED,
}

/** Kinds of notice that still reach the person with Only urgent on: what stops or breaks work. */
export const URGENT_NOTICE_KINDS: readonly NoticeKind[] = ['input', 'failed']

/** Whether a notice of this kind goes out under the person's Quiet until needed; one at a time they chose always does. */
export const urgentEnough = (
  preferences: Pick<NotificationPreferences, 'quietUntilNeeded'>,
  kind: NoticeKind,
  chosen?: boolean,
) => !preferences.quietUntilNeeded.onlyUrgent || chosen || URGENT_NOTICE_KINDS.includes(kind)

/** A thread's own notices: it finished, failed or needs input. */
const THREAD_NOTICES: NoticeKind[] = ['done', 'failed', 'input']

/** Whether any of a thread's own notices reach the person, the one choice setup offers. */
export const threadNoticesOn = (muted: NoticeKind[]) => THREAD_NOTICES.some((kind) => !muted.includes(kind))

/** The muted kinds with a thread's own notices all turned on or all off, other kinds as they were. */
export function withThreadNotices(muted: NoticeKind[], on: boolean): NoticeKind[] {
  const others = muted.filter((kind) => !THREAD_NOTICES.includes(kind))
  return on ? others : [...others, ...THREAD_NOTICES]
}

/** Notices this close to the last one sent arrive together as one. */
export const MERGE_MS = 2 * 60_000
/** How long an approval or question waits before its second try. */
export const SECOND_TRY_MS = 60 * 60_000

/** Where the request behind a notice came from: a conversation on a linked channel, whose answer there is the notice. */
export interface NoticeOrigin {
  /** The channel's id on this host. */
  channel: string
  conversation: string
}

export type NoticePlace =
  { kind: 'in-app' } | { kind: 'origin'; origin: NoticeOrigin } | { kind: 'reach'; on: ReachMeOn }

/**
 * The one place a notice goes, in order: the app the person is using right now (its own banner, nothing else), where the
 * request came from, otherwise **Reach me on**.
 */
export function noticePlace(input: { present: boolean; origin?: NoticeOrigin; reachMeOn: ReachMeOn }): NoticePlace {
  if (input.present) return { kind: 'in-app' }
  if (input.origin) return { kind: 'origin', origin: input.origin }
  return { kind: 'reach', on: input.reachMeOn }
}

/**
 * Where a blocker's second try goes: somewhere the first did not. After the app's own banner that is Reach me on; after
 * a channel, the phone; after the phone, `channel` (the owner's direct messages on a linked channel), or nowhere when
 * no channel is linked.
 */
export function secondTryPlace(first: NoticePlace, reachMeOn: ReachMeOn, channel: string | null): NoticePlace | null {
  if (first.kind === 'in-app') return { kind: 'reach', on: reachMeOn }
  if (first.kind === 'origin' || reachChannel(first.on)) return { kind: 'reach', on: 'phone' }
  return channel ? { kind: 'reach', on: `channel:${channel}` } : null
}

const minutesOf = (time: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(time)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/**
 * When the quiet hours `now` falls in end, as a timestamp, or null outside them. `chosen` is a time the person set for
 * this notice themselves (a reminder at 23:00); one set inside quiet hours goes out on time.
 */
export function quietUntil(quiet: QuietHours, now: number, chosen?: number): number | null {
  const start = minutesOf(quiet.start)
  const end = minutesOf(quiet.end)
  if (!quiet.enabled || start === null || end === null || start === end) return null
  const date = new Date(now)
  const minute = date.getHours() * 60 + date.getMinutes()
  const inside = start < end ? minute >= start && minute < end : minute >= start || minute < end
  if (!inside) return null
  if (chosen !== undefined && quietUntil(quiet, chosen) !== null) return null
  const until = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(end / 60), end % 60)
  if (until.getTime() <= now) until.setDate(until.getDate() + 1)
  return until.getTime()
}

/** What follows the noun for a kind about threads and chats, alone or several. */
const ABOUT_THREADS: Partial<Record<NoticeKind, [one: string, many: string]>> = {
  input: ['needs you', 'need you'],
  failed: ['stopped with an error', 'stopped with an error'],
  done: ['finished', 'finished'],
}

const PHRASES: Record<Exclude<NoticeKind, 'input' | 'failed' | 'done'>, [one: string, many: string]> = {
  scheduled: ['routine update', 'routine updates'],
  review: ['review is waiting on you', 'reviews are waiting on you'],
  usage: ['plan is near its limit', 'plans are near their limits'],
  artifacts: ['artifact notification', 'artifact notifications'],
  quiet: ['item has gone quiet', 'items have gone quiet'],
}

/**
 * One line for notices that arrive together, most urgent kind first: "3 threads finished", or "2 chats need you, 1
 * thread finished". A kind about both says "chats and threads". Host-made push text, the same for every phone.
 */
export function mergedNoticeText(notices: readonly { kind: NoticeKind; chat?: boolean }[]): string {
  return NOTICE_KINDS.flatMap((kind) => {
    const about = notices.filter((notice) => notice.kind === kind)
    const count = about.length
    if (!count) return []
    const many = count === 1 ? 0 : 1
    const verb = ABOUT_THREADS[kind]
    if (!verb) return [`${count} ${PHRASES[kind as keyof typeof PHRASES][many]}`]
    const chats = about.filter((notice) => notice.chat).length
    const noun =
      chats === 0 ? ['thread', 'threads'][many] : chats === count ? ['chat', 'chats'][many] : 'chats and threads'
    return [`${count} ${noun} ${verb[many]}`]
  }).join(', ')
}

/**
 * Where a tap on a push that is not about one thread lands. Each is a place that lists what the push is about, so a
 * tap never opens an empty list: `needs-you` holds only decisions and failures, `pull-requests` the reviews asked of the
 * person, `work` the threads that finished.
 */
export const PUSH_DESTINATIONS = ['needs-you', 'pull-requests', 'usage', 'devices', 'work', 'routines'] as const
export type PushDestination = (typeof PUSH_DESTINATIONS)[number]

/** The place that lists what one kind of notice is about. */
const DESTINATION_OF_KIND: Record<NoticeKind, PushDestination> = {
  input: 'needs-you',
  failed: 'needs-you',
  done: 'work',
  scheduled: 'routines',
  review: 'pull-requests',
  usage: 'usage',
  artifacts: 'work',
  quiet: 'work',
}

/** Where a push about one notice of this kind goes when it is not about a thread. */
export const kindDestination = (kind: NoticeKind): PushDestination => DESTINATION_OF_KIND[kind]

/**
 * Where notices sent as one push go: Needs you whenever one of them is a decision or a failure, otherwise the one place
 * all of them share, otherwise Work.
 */
export function mergedDestination(kinds: readonly NoticeKind[]): PushDestination {
  const places = new Set(kinds.map(kindDestination))
  if (places.has('needs-you')) return 'needs-you'
  return places.size === 1 ? [...places][0]! : 'work'
}
