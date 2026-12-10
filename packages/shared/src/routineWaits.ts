// A one-shot wait ("tell me when the PR merges, or remind me Friday if it hasn't"): a routine that runs once, on the
// first event its trigger matches or at its deadline, whichever comes first, and then deletes itself. Pure, so the host
// reads a deadline the way the desktop and the phone say it.
import type { RoutineInput } from './types'
import type { Say } from './timingWords'

/** How long a wait lasts when it names no deadline. */
const WAIT_DEFAULT_DAYS = 7
/** The longest a wait may last; anything longer is a standing routine. */
const WAIT_MAX_DAYS = 90

const DAY_MS = 24 * 60 * 60_000
const UNIT_MS: Record<string, number> = {
  minute: 60_000,
  min: 60_000,
  hour: 60 * 60_000,
  hr: 60 * 60_000,
  day: DAY_MS,
  week: 7 * DAY_MS,
}
const SPAN = /^(?:in\s+)?(\d{1,5})\s*(minute|min|hour|hr|day|week)s?$/i
const ISO_WITH_OFFSET = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i

/**
 * When a wait's deadline falls, counted from `now`: `by` is an ISO time with an offset or a span such as "in 3 days" or
 * "12 hours". No `by` means {@link WAIT_DEFAULT_DAYS} days; null means it could not be read.
 */
export function waitDeadline(by: string | undefined, now: number): number | null {
  const text = by?.trim()
  if (!text) return now + WAIT_DEFAULT_DAYS * DAY_MS
  const span = SPAN.exec(text)
  if (span) return now + Number(span[1]) * UNIT_MS[span[2]!.toLowerCase()]!
  if (!ISO_WITH_OFFSET.test(text)) return null
  const at = Date.parse(text.toUpperCase())
  return Number.isFinite(at) ? at : null
}

/** Why a deadline cannot be used, in a sentence an agent can act on, or null when it is ahead and in range. */
export function waitDeadlineProblem(at: number, now: number): string | null {
  if (at <= now) return 'Choose a deadline in the future.'
  if (at - now > WAIT_MAX_DAYS * DAY_MS)
    return `A wait lasts ${WAIT_MAX_DAYS} days at most. For longer, create a standing routine.`
  return null
}

/** Whether a routine is a one-shot wait. */
export const isWait = (routine: Pick<RoutineInput, 'once'>): boolean => routine.once === true

const partsOf = (at: number, locale: string, timeZone: string, options: Intl.DateTimeFormatOptions) => {
  const format = (zone?: string) =>
    new Intl.DateTimeFormat(locale, { ...options, ...(zone ? { timeZone: zone } : {}) }).formatToParts(at)
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = format(timeZone)
  } catch {
    // A zone this runtime does not know still reads, in the device's own zone.
    parts = format()
  }
  return Object.fromEntries(parts.map((part) => [part.type, part.value])) as Partial<
    Record<Intl.DateTimeFormatPartTypes, string>
  >
}

/**
 * A deadline as a person says it, in the routine's timezone: "Fri 12 Dec", or only "17:00" when it falls on the day of
 * `today` (leave `today` out for the day form always).
 */
export function waitDay(at: number, timeZone: string, locale: string, today?: number): string {
  const day = partsOf(at, locale, timeZone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  if (today !== undefined) {
    const now = partsOf(today, locale, timeZone, { day: 'numeric', month: 'short', year: 'numeric' })
    if (now.day === day.day && now.month === day.month && now.year === day.year) {
      const time = partsOf(at, locale, timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      return `${time.hour}:${time.minute}`
    }
  }
  return `${day.weekday} ${day.day} ${day.month}`
}

/** What the routine lists show for a wait: "Waiting once · until Fri 12 Dec". */
export function waitLabel(
  routine: Pick<RoutineInput, 'by' | 'timezone'>,
  say: Say,
  locale: string,
  now = Date.now(),
): string {
  const at = routine.by ? Date.parse(routine.by) : Number.NaN
  if (!Number.isFinite(at)) return say('Waiting once')
  return say('Waiting once · until {0}', { 0: waitDay(at, routine.timezone, locale, now) })
}
