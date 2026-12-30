import type { Language } from '../i18n'

/** How the person writes times on this device. */
export interface Clock {
  locale: string
  /** The time of day in their 12 or 24 hour clock. */
  time(at: number): string
  /** The full date and time, for a tooltip, a tap and screen readers. */
  full(at: number): string
  /** From one time to another as short as it reads: "9:00–9:24 AM", with the day unless both are on the day of `now`. */
  range(from: number, to: number, now: number): string
}

const dayOf = (at: number) => new Date(at).toDateString()

export function clockFor(locale: string, hour12: boolean): Clock {
  const hours = hour12 ? ({ hour: 'numeric', hour12: true } as const) : ({ hour: '2-digit', hourCycle: 'h23' } as const)
  const time = new Intl.DateTimeFormat(locale, { ...hours, minute: '2-digit' })
  const full = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...hours,
    minute: '2-digit',
    second: '2-digit',
  })
  const dated = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...hours, minute: '2-digit' })
  // Put together from parts, since the phone's engine has no `formatRange`.
  const range = (from: number, to: number, now: number) => {
    if (dayOf(from) !== dayOf(to)) return `${dated.format(from)} – ${dated.format(to)}`
    const start = (dayOf(from) === dayOf(now) ? time : dated).formatToParts(from)
    const end = time.formatToParts(to)
    const half = (parts: Intl.DateTimeFormatPart[]) => parts.find((part) => part.type === 'dayPeriod')?.value
    if (half(start) === half(end)) {
      // Said once, on the outer side: after the end, or before the start where the language puts it first.
      if (end[0]?.type === 'dayPeriod') end.splice(0, end[1]?.type === 'literal' ? 2 : 1)
      else if (start.at(-1)?.type === 'dayPeriod') start.splice(start.at(-2)?.type === 'literal' ? -2 : -1)
    }
    const text = (parts: Intl.DateTimeFormatPart[]) => parts.map((part) => part.value).join('')
    return `${text(start)}–${text(end)}`
  }
  return { locale, time: (at) => time.format(at), full: (at) => full.format(at), range }
}

// Building a formatter costs far more than using one, so each language keeps its own.
const clocks = new Map<Language, Clock>()

/** The app's language, written as this device does where it speaks that language, always in the device's own clock. */
export function deviceClock(language: Language): Clock {
  const known = clocks.get(language)
  if (known) return known
  const device = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions()
  const locale = device.locale.split('-')[0] === language ? device.locale : language === 'id' ? 'id-ID' : 'en-US'
  const clock = clockFor(locale, !!device.hour12)
  clocks.set(language, clock)
  return clock
}
