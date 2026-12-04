/**
 * Any timing a person says ("every working day at 9 and 15 except Wednesday", "the last Friday of the month"), turned
 * into this rule once by the model when a routine or reminder is set. From then on the host computes each next time from
 * it with no model call.
 */
export interface TimingRule {
  kind: 'timing'
  /** How often the pattern repeats; `count` of that unit. Minutes and hours repeat from `start`. */
  every: { unit: TimingUnit; count: number }
  /** The first day the rule can fire and, for minute and hour repeats, the instant they count from (ISO with offset). */
  start: string
  /** Times of day as `HH:mm` for day, week, month and year repeats. Empty means 09:00. */
  times: string[]
  /** For week repeats: the weekdays (1 Monday … 7 Sunday) it fires on, each with its own times when they differ. */
  weekdays?: { day: number; times?: string[] }[]
  /** For month and year repeats: days of the month, with -1 for the last day. */
  monthDays?: number[]
  /** For month and year repeats: "the second Tuesday" is `{ nth: 2, day: 2 }`, "the last Friday" `{ nth: -1, day: 5 }`. */
  nthWeekdays?: { nth: 1 | 2 | 3 | 4 | 5 | -1; day: number }[]
  /** For month and year repeats: the last working day of the month (weekends and, with `skipHolidays`, holidays skipped). */
  lastWorkingDay?: boolean
  /** For year repeats (and to narrow month repeats): months 1-12. */
  months?: number[]
  /** Only Monday to Friday, and with `skipHolidays` only days that are not public holidays. */
  workingDays?: boolean
  /** Skips the person's country's public holidays, from the list the host keeps. */
  skipHolidays?: boolean
  exceptWeekdays?: number[]
  /** `yyyy-MM-dd` dates to skip. */
  exceptDates?: string[]
  /** Fires at most this many times in all. */
  limit?: number
  /** Fires no later than this instant (ISO with offset). */
  end?: string
  /** Repeats until the person marks it **Done**, ending on its own after 24 hours or at `end`. */
  untilDone?: boolean
  /** Early notices, in minutes before each time ("a day and an hour before" is `[1440, 60]`). */
  headsUp?: number[]
}
export type TimingUnit = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'
/** The shortest repeat a timing rule may have. */
export const MIN_TIMING_MINUTES = 5
/** How long an "until done" reminder repeats when the person set no end. */
export const UNTIL_DONE_MS = 24 * 60 * 60_000
