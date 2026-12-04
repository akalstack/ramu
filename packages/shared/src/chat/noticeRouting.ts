/**
 * Where and when a notice reaches the person: one event, one notice, in one place. The host decides with these; the
 * phone, the desktop and settings read the same kinds and preferences.
 */
import type { NeedsYouNotice } from './notices'

/**
 * What a notice is about. `done`, `failed` and `input` are a thread's own; `scheduled` is a routine's run; `incident` a
 * live address that stopped answering; `check` a failing check on the person's pull request; `review` a review asked
 * of them; `artifacts` an artifact's own notification.
 */
export const NOTICE_KINDS = [
  'input',
  'failed',
  'done',
  'scheduled',
  'incident',
  'check',
  'review',
  'artifacts',
] as const
export type NoticeKind = (typeof NOTICE_KINDS)[number]

/**
 * The kind a notice in the app's list is, for muting it from there. A usage notice has no switch of its own, a reminder
 * is something the person asked for, and the brief has its own time setting.
 */
export function needsYouNoticeKind(kind: NeedsYouNotice['kind']): NoticeKind | null {
  return kind === 'usage' || kind === 'reminder' || kind === 'brief' ? null : kind
}

/** Where a notice goes when the person is not in the app. Channels join this list once they can carry notices. */
export const REACH_ME_ON = ['phone'] as const
export type ReachMeOn = (typeof REACH_ME_ON)[number]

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
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  reachMeOn: 'phone',
  quietHours: { enabled: false, start: '22:00', end: '07:00' },
  secondTry: true,
  muted: [],
}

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

/**
 * Where the request behind a notice came from, such as a chat on a channel; the answer there is the notice. Nothing
 * sets it until channels exist.
 */
export interface NoticeOrigin {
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

/** Where a blocker's second try goes: somewhere the first did not, or nowhere when there is no other place yet. */
export function secondTryPlace(first: NoticePlace, reachMeOn: ReachMeOn): NoticePlace | null {
  return first.kind === 'reach' ? null : { kind: 'reach', on: reachMeOn }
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

const PHRASES: Record<NoticeKind, [one: string, many: string]> = {
  input: ['thread needs you', 'threads need you'],
  failed: ['thread stopped with an error', 'threads stopped with an error'],
  done: ['thread finished', 'threads finished'],
  scheduled: ['routine update', 'routine updates'],
  incident: ['live app is down', 'live apps are down'],
  check: ['pull request has failing checks', 'pull requests have failing checks'],
  review: ['review is waiting on you', 'reviews are waiting on you'],
  artifacts: ['artifact notification', 'artifact notifications'],
}

/**
 * One line for notices that arrive together, most urgent kind first: "3 threads finished", or "2 threads need you, 1
 * thread finished". Host-made push text, the same for every phone.
 */
export function mergedNoticeText(kinds: readonly NoticeKind[]): string {
  return NOTICE_KINDS.flatMap((kind) => {
    const count = kinds.filter((entry) => entry === kind).length
    return count ? [`${count} ${PHRASES[kind][count === 1 ? 0 : 1]}`] : []
  }).join(', ')
}
