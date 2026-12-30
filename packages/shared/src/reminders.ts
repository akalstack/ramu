import type { NeedsYouNotice } from './chat/notices'

/**
 * A routine's reminder the person can mark done or snooze. A paused or over-limit routine also raises a `reminder`
 * notice, but there is nothing to finish or put off in it, so it only opens.
 */
export const routineReminder = (notice: NeedsYouNotice): notice is NeedsYouNotice & { routineId: string } =>
  notice.kind === 'reminder' && !!notice.routineId && notice.id.startsWith('reminder:')

/** A reminder that reaches an app this long after it fired is no longer news: it waits in Needs you. */
export const REMINDER_NEWS_MS = 10 * 60_000

/** The notice of a routine whose run could not start, one per routine. */
export const failedStartNotice = (routineId: string) => `routine-failed:${routineId}`

/**
 * A routine's reminder, a wait that ended or a run that could not start: what is announced as it happens, unlike a
 * routine that was paused.
 */
export const reminderNotice = (notice: NeedsYouNotice): boolean =>
  routineReminder(notice) || (notice.kind === 'reminder' && /^(wait|routine-failed):/.test(notice.id))

/**
 * The routine runs that ended since `before`, the host's list as this app last had it. Without one the app has just
 * connected, and what the list holds was news before it looked.
 */
export const endedRuns = (
  notices: readonly NeedsYouNotice[],
  before: readonly NeedsYouNotice[] | undefined,
  now: number,
): NeedsYouNotice[] =>
  before
    ? notices.filter(
        (notice) =>
          notice.routineRun &&
          now - notice.at <= REMINDER_NEWS_MS &&
          !before.some((held) => held.id === notice.id && held.at === notice.at),
      )
    : []

export type SnoozeChoice = 'hour' | 'tomorrow' | 'next-week'

/** The hour of the morning a snoozed reminder comes back, as a calendar's snooze does. */
const MORNING = 9

/**
 * When a reminder snoozed now comes back, in the device's time: in an hour, tomorrow at 9:00, or next Monday at 9:00
 * (a week from today when today is Monday).
 */
export function snoozeUntil(choice: SnoozeChoice, now: number): number {
  if (choice === 'hour') return now + 60 * 60_000
  const at = new Date(now)
  at.setHours(MORNING, 0, 0, 0)
  if (choice === 'tomorrow') at.setDate(at.getDate() + 1)
  else at.setDate(at.getDate() + ((8 - at.getDay()) % 7 || 7))
  return at.getTime()
}
