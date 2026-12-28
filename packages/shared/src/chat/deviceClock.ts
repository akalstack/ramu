import type { Language } from '../i18n'

/** How the person writes times on this device. */
export interface Clock {
  locale: string
  /** The time of day in their 12 or 24 hour clock. */
  time(at: number): string
  /** The full date and time, for a tooltip, a tap and screen readers. */
  full(at: number): string
}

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
  return { locale, time: (at) => time.format(at), full: (at) => full.format(at) }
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
