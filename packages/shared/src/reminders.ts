import type { NeedsYouNotice } from './chat/notices'

/**
 * A routine's reminder the person can mark done or snooze. A paused or over-limit routine also raises a `reminder`
 * notice, but there is nothing to finish or put off in it, so it only opens.
 */
export const routineReminder = (notice: NeedsYouNotice): notice is NeedsYouNotice & { routineId: string } =>
  notice.kind === 'reminder' && !!notice.routineId && notice.id.startsWith('reminder:')

/** A reminder that reaches an app this long after it fired is no longer news: it waits in Needs you. */
export const REMINDER_NEWS_MS = 10 * 60_000

/** A routine's reminder, or a wait that ended: what is announced as it happens, unlike a routine that was paused. */
export const reminderNotice = (notice: NeedsYouNotice): boolean =>
  routineReminder(notice) || (notice.kind === 'reminder' && notice.id.startsWith('wait:'))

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
