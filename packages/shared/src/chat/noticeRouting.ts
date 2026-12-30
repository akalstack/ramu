/**
 * Where and when a notice reaches the person: one event, one notice, in one place. The host decides with these; the
 * phone, the desktop and settings read the same kinds and preferences.
 */
import { CHANNEL_APP_NAMES, type ChannelInfo } from '@ramu/shared/types/channels'

/**
 * What a notice is about. `done`, `failed` and `input` are a thread's own, a routine run's included (whose `done`
 * follows the Routines choice); `scheduled` is a
 * routine's reminder; `review` a review asked of them; `artifacts` an artifact's own notification, sent only with the
 * artifact's grant.
 */
export const NOTICE_KINDS = ['input', 'failed', 'done', 'scheduled', 'review', 'artifacts'] as const
export type NoticeKind = (typeof NOTICE_KINDS)[number]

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

/**
 * The kinds of event the person chooses notifications for, in the order both apps list them. `needs-you` is work that
 * stopped for the person, whatever it asks.
 */
export const NOTICE_EVENTS = ['needs-you', 'failures', 'finished', 'routines', 'reviews', 'artifacts'] as const
export type NoticeEvent = (typeof NOTICE_EVENTS)[number]

/** The switch of each event for the phone and linked chat apps, under `notifications` in a host's settings. */
export const NOTICE_SWITCH = {
  'needs-you': 'notifyQuestions',
  failures: 'notifyFailures',
  finished: 'notifyFinished',
  routines: 'notifyRoutines',
  reviews: 'notifyReviews',
  artifacts: 'notifyArtifacts',
} as const satisfies Record<NoticeEvent, string>
/** `notifyApprovals` is the second half of Needs you, for apps and hosts from when approvals had a switch of their own. */
export type NoticeSwitches = Record<(typeof NOTICE_SWITCH)[NoticeEvent] | 'notifyApprovals', boolean>

/** The saved switches of one event set to `on`: Needs you writes both of its own, so no app reads half of it. */
export const switchesFor = (event: NoticeEvent, on: boolean): Partial<NoticeSwitches> => ({
  [NOTICE_SWITCH[event]]: on,
  ...(event === 'needs-you' ? { notifyApprovals: on } : {}),
})

/** The setting that always changes together with this one, or null: the two halves of Needs you. */
export function pairedSetting(path: string): string | null {
  if (path === 'notifications.notifyApprovals') return 'notifications.notifyQuestions'
  return path === 'notifications.notifyQuestions' ? 'notifications.notifyApprovals' : null
}

/** These changes with the other half of any pair they name only one of. */
export function withPairedSettings<T extends readonly [path: string, value: unknown]>(
  changes: readonly T[],
): (T | [path: string, value: unknown])[] {
  return changes.flatMap((change) => {
    const pair = pairedSetting(change[0])
    return pair && !changes.some(([path]) => path === pair) ? [change, [pair, change[1]]] : [change]
  })
}

/**
 * Whether Settings shows the Artifacts choice: each artifact asks for permission to notify by itself, so it says nothing
 * until one has it, or until the person has changed it.
 */
export const showsArtifactChoice = (
  artifacts: readonly { grants: { notify?: boolean } }[] | undefined,
  changed: boolean,
) => changed || !!artifacts?.some(({ grants }) => grants.notify)

/** Each event's name and, where the name is not enough, what it covers. Copy keys, translated where they are drawn. */
export const NOTICE_EVENT_TEXT: Record<NoticeEvent, { title: string; help?: string }> = {
  'needs-you': { title: 'Needs you', help: 'Approvals, questions, and a goal or usage limit that waits for you.' },
  failures: { title: 'Failed work' },
  finished: {
    title: 'Finished work',
    help: 'Threads only. Off, a finished thread only shows its unread dot.',
  },
  routines: { title: 'Routines', help: 'Reminders, waits that ended and runs that finished or could not start.' },
  reviews: { title: 'Review requests' },
  artifacts: { title: 'Artifacts', help: 'Only from artifacts you allowed to notify you.' },
}

export interface NotificationPreferences extends NoticeSwitches {
  reachMeOn: ReachMeOn
  quietHours: QuietHours
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  reachMeOn: 'phone',
  quietHours: { enabled: false, start: '22:00', end: '07:00' },
  notifyApprovals: true,
  notifyQuestions: true,
  notifyFinished: false,
  notifyFailures: true,
  notifyRoutines: true,
  notifyReviews: true,
  notifyArtifacts: true,
}

/** Settings saved before the switches: the kinds turned off, and Quiet until needed. */
interface LegacyNotificationPreferences {
  muted?: unknown
  quietUntilNeeded?: { onlyUrgent?: unknown } | null
}

const KIND_OF_EVENT: Record<NoticeEvent, NoticeKind> = {
  'needs-you': 'input',
  failures: 'failed',
  finished: 'done',
  routines: 'scheduled',
  reviews: 'review',
  artifacts: 'artifacts',
}

/** The event of a notice whose sender names none. */
export const noticeEvent = (kind: NoticeKind): NoticeEvent =>
  NOTICE_EVENTS.find((event) => KIND_OF_EVENT[event] === kind)!

/**
 * The switches in settings of any age. A saved switch counts as it is. Settings from before `notifyFinished` carry the
 * person's choices as muted kinds (or Quiet until needed holding finished threads back) and had finished threads on;
 * settings with only `notifyFinished` sent everything else. Where the two halves of Needs you differ, the louder counts.
 */
export function noticeSwitches(
  saved: Partial<NotificationPreferences> & LegacyNotificationPreferences = {},
): NoticeSwitches {
  const muted: unknown[] = Array.isArray(saved.muted) ? saved.muted : []
  const read = (event: NoticeEvent, field: keyof NoticeSwitches) => {
    const chosen = saved[field]
    if (typeof chosen === 'boolean') return chosen
    if (muted.includes(KIND_OF_EVENT[event])) return false
    return event !== 'finished' || saved.quietUntilNeeded?.onlyUrgent !== true
  }
  const on = (event: NoticeEvent) =>
    read(event, NOTICE_SWITCH[event]) || (event === 'needs-you' && read(event, 'notifyApprovals'))
  return Object.assign({}, ...NOTICE_EVENTS.map((event) => switchesFor(event, on(event)))) as NoticeSwitches
}

/** Whether the phone or linked chat app hears of this event. */
export const notifies = (switches: NoticeSwitches, event: NoticeEvent) => switches[NOTICE_SWITCH[event]]

/** Notices this close to the last one sent arrive together as one. */
export const MERGE_MS = 2 * 60_000
/** How long an approval or question waits before it is sent once more, to the other place. */
export const SECOND_TRY_MS = 60 * 60_000

/** How long the phone or chat app waits after a computer in use showed the banner, for the person to deal with it there. */
export const DESK_WAIT_MS = 5 * 60_000

/**
 * The id of what a thread told (it finished, failed or needs an answer), from the host's event about it. The host's
 * router and each connected desktop read it from the same event, so both mean the same notice by it.
 */
export const threadNoticeId = (sessionId: string, kind: 'done' | 'input' | 'failed', at: number) =>
  `agent:${sessionId}:${kind}:${at}`
/** The same for a question a thread can go on working without. */
export const questionNoticeId = (sessionId: string, requestId: string) => `question:${sessionId}:${requestId}`
/** The same for the end of a routine's run. */
export const runEndNoticeId = (runId: string) => `routine-run:${runId}:ended`

/** What a desktop says of the banner for a notice its host asked about; see `notifications.banner`. */
export const BANNER_STATES = ['shown', 'missed', 'opened', 'left'] as const
export type BannerState = (typeof BANNER_STATES)[number]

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
  scheduled: ['reminder', 'reminders'],
  review: ['review is waiting on you', 'reviews are waiting on you'],
  artifacts: ['artifact notification', 'artifact notifications'],
}

/**
 * One line for notices that arrive together, most urgent kind first: "3 threads finished", or "2 chats need you, 1
 * thread finished". A kind about both says "chats and threads". Host-made push text is the same for every phone; an app
 * that writes its own passes `say` for the person's language.
 */
export function mergedNoticeText(
  notices: readonly { kind: NoticeKind; chat?: boolean }[],
  say: (text: string, values: { 0: number }) => string = (text, values) => text.replace('{0}', String(values[0])),
): string {
  return NOTICE_KINDS.flatMap((kind) => {
    const about = notices.filter((notice) => notice.kind === kind)
    const count = about.length
    if (!count) return []
    const many = count === 1 ? 0 : 1
    const verb = ABOUT_THREADS[kind]
    if (!verb) return [say(`{0} ${PHRASES[kind as keyof typeof PHRASES][many]}`, { 0: count })]
    const chats = about.filter((notice) => notice.chat).length
    const noun =
      chats === 0
        ? ['thread', 'threads'][many]
        : chats === count
          ? ['project', 'projects'][many]
          : 'projects and threads'
    return [say(`{0} ${noun} ${verb[many]}`, { 0: count })]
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
  artifacts: 'work',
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
