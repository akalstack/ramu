import { DateTime } from 'luxon'
import { z } from 'zod'
import { MIN_TIMING_MINUTES, UNTIL_DONE_MS, type TimingRule } from '@ramu/shared/types'

/** Whether a `yyyy-MM-dd` date is a public holiday where the person lives. */
export type HolidayCheck = (date: string) => boolean
const noHolidays: HolidayCheck = () => false

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const weekday = z.number().int().min(1).max(7)
const instant = z
  .string()
  .refine(
    (s) => /(?:Z|[+-]\d\d:\d\d)$/.test(s) && DateTime.fromISO(s).isValid,
    'Use an ISO timestamp with an explicit offset',
  )
export const timingRuleSchema = z
  .object({
    kind: z.literal('timing'),
    every: z.object({
      unit: z.enum(['minute', 'hour', 'day', 'week', 'month', 'year']),
      count: z.number().int().min(1).max(1000),
    }),
    start: instant,
    times: z.array(clock).max(24).default([]),
    weekdays: z
      .array(z.object({ day: weekday, times: z.array(clock).min(1).max(24).optional() }))
      .max(7)
      .optional(),
    monthDays: z
      .array(
        z
          .number()
          .int()
          .min(-1)
          .max(31)
          .refine((d) => d !== 0, 'Use -1 for the last day'),
      )
      .max(31)
      .optional(),
    nthWeekdays: z
      .array(
        z.object({
          nth: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(-1)]),
          day: weekday,
        }),
      )
      .max(10)
      .optional(),
    lastWorkingDay: z.boolean().optional(),
    months: z.array(z.number().int().min(1).max(12)).max(12).optional(),
    workingDays: z.boolean().optional(),
    skipHolidays: z.boolean().optional(),
    exceptWeekdays: z.array(weekday).max(7).optional(),
    exceptDates: z
      .array(z.string().regex(/^\d{4}-\d\d-\d\d$/))
      .max(366)
      .optional(),
    limit: z.number().int().min(1).max(10000).optional(),
    end: instant.optional(),
    untilDone: z.boolean().optional(),
    headsUp: z
      .array(
        z
          .number()
          .int()
          .min(1)
          .max(60 * 24 * 60),
      )
      .max(5)
      .optional(),
  })
  .refine(
    (r) =>
      (r.every.unit === 'minute' ? r.every.count : r.every.unit === 'hour' ? r.every.count * 60 : Infinity) >=
      MIN_TIMING_MINUTES,
    `Repeat at most every ${MIN_TIMING_MINUTES} minutes`,
  )

/** How far ahead a rule is searched for its next time; a rule that matches no day in this span has none. */
const SEARCH_DAYS = 366 * 6

const isoDate = (day: DateTime) => day.toFormat('yyyy-MM-dd')
function at(day: DateTime, time: string): DateTime {
  const [hour, minute] = time.split(':').map(Number)
  let candidate = day.set({ hour, minute, second: 0, millisecond: 0 })
  // A wall time that happens twice on a DST fold fires at the earlier one, as the other calendar rules do.
  const folds = candidate.getPossibleOffsets()
  if (folds.length > 1) candidate = folds.sort((a, b) => a.toMillis() - b.toMillis())[0]!
  return candidate
}
const isWeekend = (day: DateTime) => day.weekday > 5
function lastWorkingDayOf(day: DateTime, holiday: HolidayCheck, skipHolidays: boolean): number {
  let last = day.endOf('month').startOf('day')
  while (isWeekend(last) || (skipHolidays && holiday(isoDate(last)))) last = last.minus({ days: 1 })
  return last.day
}

/** Whether a day passes the rule's filters that apply to every unit: working days, holidays and exceptions. */
/** "Every working day" skips public holidays too, unless the rule says otherwise. */
const skipsHolidays = (rule: TimingRule) => rule.skipHolidays ?? Boolean(rule.workingDays)
function dayAllowed(rule: TimingRule, day: DateTime, holiday: HolidayCheck): boolean {
  if (rule.workingDays && isWeekend(day)) return false
  if (skipsHolidays(rule) && holiday(isoDate(day))) return false
  if (rule.exceptWeekdays?.includes(day.weekday)) return false
  if (rule.exceptDates?.includes(isoDate(day))) return false
  return true
}

function monthDayMatches(rule: TimingRule, day: DateTime, start: DateTime, holiday: HolidayCheck): boolean {
  const named = rule.monthDays?.length || rule.nthWeekdays?.length || rule.lastWorkingDay
  if (!named) return day.day === start.day
  if (rule.monthDays?.some((d) => d === day.day || (d === -1 && day.day === day.daysInMonth))) return true
  if (
    rule.nthWeekdays?.some(
      (n) =>
        n.day === day.weekday && (n.nth === -1 ? day.day + 7 > day.daysInMonth! : Math.ceil(day.day / 7) === n.nth),
    )
  )
    return true
  return Boolean(rule.lastWorkingDay && day.day === lastWorkingDayOf(day, holiday, skipsHolidays(rule)))
}

/** Whether a calendar day (day, week, month or year repeats) is one the rule fires on. */
function dayMatches(rule: TimingRule, day: DateTime, start: DateTime, holiday: HolidayCheck): boolean {
  if (!dayAllowed(rule, day, holiday)) return false
  const { unit, count } = rule.every
  if (unit === 'day') return Math.round(day.diff(start, 'days').days) % count === 0
  if (unit === 'week') {
    const weeks = Math.round(day.startOf('week').diff(start.startOf('week'), 'weeks').weeks)
    if (weeks % count !== 0) return false
    return rule.weekdays?.length ? rule.weekdays.some((w) => w.day === day.weekday) : day.weekday === start.weekday
  }
  const months = (day.year - start.year) * 12 + (day.month - start.month)
  if (unit === 'month') {
    if (months % count !== 0) return false
    if (rule.months?.length && !rule.months.includes(day.month)) return false
    return monthDayMatches(rule, day, start, holiday)
  }
  if ((day.year - start.year) % count !== 0) return false
  if (!(rule.months?.length ? rule.months : [start.month]).includes(day.month)) return false
  return monthDayMatches(rule, day, start, holiday)
}

function timesOn(rule: TimingRule, day: DateTime): string[] {
  const own = rule.every.unit === 'week' ? rule.weekdays?.find((w) => w.day === day.weekday)?.times : undefined
  const times = own?.length ? own : rule.times.length ? rule.times : ['09:00']
  return [...new Set(times)].sort()
}

/** The instant after which the rule no longer fires, if it has one. */
function endOf(rule: TimingRule, startMs: number): number {
  const end = rule.end ? DateTime.fromISO(rule.end).toMillis() : Infinity
  return rule.untilDone ? Math.min(end, startMs + UNTIL_DONE_MS) : end
}

/** The next time strictly after `after`, ignoring `limit`. */
function nextRaw(rule: TimingRule, zone: string, after: number, holiday: HolidayCheck): number | null {
  const startAt = DateTime.fromISO(rule.start, { setZone: true }).setZone(zone)
  const startMs = startAt.toMillis()
  const end = endOf(rule, startMs)
  const { unit, count } = rule.every
  if (unit === 'minute' || unit === 'hour') {
    const step = count * (unit === 'minute' ? 60_000 : 3_600_000)
    let k = Math.max(0, Math.floor((after - startMs) / step) + 1)
    // Skipped days (weekends, holidays, exceptions) are walked over a step at a time, bounded like the calendar search.
    for (let tries = 0; tries < 200_000; tries++, k++) {
      const candidate = startMs + k * step
      if (candidate > end) return null
      if (candidate <= after) continue
      if (dayAllowed(rule, DateTime.fromMillis(candidate, { zone }), holiday)) return candidate
    }
    return null
  }
  const start = startAt.startOf('day')
  const from = DateTime.fromMillis(Math.max(after, startMs - 1), { zone }).startOf('day')
  for (let offset = 0; offset < SEARCH_DAYS; offset++) {
    const day = from.plus({ days: offset })
    if (!dayMatches(rule, day, start, holiday)) continue
    for (const time of timesOn(rule, day)) {
      const candidate = at(day, time).toMillis()
      if (candidate > end) return null
      if (candidate > after && candidate >= startMs) return candidate
    }
  }
  return null
}

/**
 * The rule's next time strictly after `after`, or null when it has ended. Calendar repeats keep wall-clock time in
 * `zone` across DST; a `limit` counts every time from the rule's start.
 */
export function nextTiming(
  rule: TimingRule,
  zone: string,
  after: number,
  holiday: HolidayCheck = noHolidays,
): number | null {
  const next = nextRaw(rule, zone, after, holiday)
  if (next === null || !rule.limit) return next
  let seen = 0,
    cursor = DateTime.fromISO(rule.start).toMillis() - 1
  while (seen < rule.limit) {
    const at = nextRaw(rule, zone, cursor, holiday)
    if (at === null) return null
    if (at >= next) return next
    seen++
    cursor = at
  }
  return null
}

/** The next `count` times after `after`, for saying a rule back with its next times. */
export function upcomingTimings(
  rule: TimingRule,
  zone: string,
  after: number,
  count = 3,
  holiday: HolidayCheck = noHolidays,
): number[] {
  const result: number[] = []
  for (let i = 0; i < count; i++) {
    const at = nextTiming(rule, zone, after, holiday)
    if (at === null) break
    result.push(at)
    after = at
  }
  return result
}

/**
 * What fires next: a time itself, or a heads-up some minutes before one. Heads-ups that would fall before `after` are
 * skipped, so a reminder set an hour ahead with "a day before" fires only at its time.
 */
export function nextTimingEvent(
  rule: TimingRule,
  zone: string,
  after: number,
  holiday: HolidayCheck = noHolidays,
): { at: number; occurrence: number; headsUp: number | null } | null {
  const next = nextTiming(rule, zone, after, holiday)
  if (next === null) return null
  let best: { at: number; occurrence: number; headsUp: number | null } = { at: next, occurrence: next, headsUp: null }
  const offsets = rule.headsUp ?? []
  if (!offsets.length) return best
  const reach = Math.max(...offsets) * 60_000
  // A heads-up for a time further out can still come first, so look at every time within the longest offset.
  let occurrence: number | null = next
  while (occurrence !== null && occurrence - reach <= best.at) {
    for (const minutes of offsets) {
      const notice = occurrence - minutes * 60_000
      if (notice > after && notice < best.at) best = { at: notice, occurrence, headsUp: minutes }
    }
    occurrence = nextTiming(rule, zone, occurrence, holiday)
  }
  return best
}
