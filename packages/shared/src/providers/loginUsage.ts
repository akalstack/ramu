import { translate, type Language } from '../i18n'
import type { AgentProvider, UsageReading } from '../types'
import { isOver, peakFor } from './routing'
import { usageLeftPercent, usagePace, usagePercent, usageTone } from '@ramu/shared/usage/presentation'

/** How much room one login has for a model, from its own readings: the window closest to its limit. */
export type LoginUsage = { limited: boolean; reading: UsageReading }

/** Readings without an account belong to the provider's first login. */
export function loginUsage(
  readings: readonly UsageReading[],
  provider: AgentProvider,
  accountId: string,
  model: string,
  now = Date.now(),
): LoginUsage | null {
  const own = readings.filter((reading) => (reading.accountId ?? 'default') === accountId)
  const reading = peakFor(own, provider, model, now)
  return reading ? { limited: isOver(reading, null), reading } : null
}

const WINDOW = {
  five_hour: '5-hour',
  weekly: 'weekly',
  monthly: 'monthly',
  quota: 'quota',
} as const

const WEEK_MS = 7 * 86_400_000

/**
 * When a limit resets, such as "15:30", with the weekday when that is not within the day and the date when it is more
 * than a week away, as a monthly limit's can be; null when it is not known or already past.
 */
export function limitResetText(reading: UsageReading, language: Language, now = Date.now()): string | null {
  if (!reading.resetsAt || reading.resetsAt <= now) return null
  const at = new Date(reading.resetsAt)
  const locale = language === 'id' ? 'id-ID' : 'en-US'
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return reading.resetsAt - now < 20 * 60 * 60_000
    ? time
    : `${at.toLocaleDateString(locale, reading.resetsAt - now > WEEK_MS ? { day: 'numeric', month: 'short' } : { weekday: 'short' })} ${time}`
}

/** The limit a line quotes, such as "weekly" or "Gemini weekly". */
function limitName(reading: UsageReading, language: Language): string {
  const window = translate(language, WINDOW[reading.window])
  return reading.scope ? translate(language, '{0} {1}', { 0: reading.scope, 1: window }) : window
}

function limitReached(reading: UsageReading, language: Language): string {
  const reached = translate(language, '{0} limit reached', { 0: limitName(reading, language) })
  return reached.charAt(0).toUpperCase() + reached.slice(1)
}

const roomLeft = (reading: UsageReading) => usageLeftPercent(reading) ?? Math.round(100 - reading.usedPercent)

/**
 * The line under a login where a thread's login is chosen: "42% weekly left · resets Thu 12:59", or "Weekly limit
 * reached · resets Thu 12:59". The reset is left out when it is not known. Its spaces do not break, so a narrow row
 * wraps before the time and never inside it.
 */
export function accountUsageLine(usage: LoginUsage | null, language: Language, now = Date.now()): string | undefined {
  if (!usage) return undefined
  const { reading } = usage
  const line = usage.limited
    ? limitReached(reading, language)
    : translate(language, '{0}% {1} left', { 0: roomLeft(reading), 1: limitName(reading, language) })
  const when = limitResetText(reading, language, now)?.replace(/\s/g, '\u00a0')
  return when ? translate(language, '{0} · resets {1}', { 0: line, 1: when }) : line
}

export interface AccountUsageBar {
  left: number
  tone: ReturnType<typeof usageTone>
  /** Where an even use of the window would stand now, in percent left, as in Plan limits; null when it cannot be told. */
  mark: number | null
  /** The mark in words, which the line does not say. */
  markText: string | null
}

/** The bar for the limit that line quotes: how much is left, and its tone. Null when no percentage was measured. */
export function accountUsageBar(
  usage: LoginUsage | null,
  language: Language,
  now = Date.now(),
): AccountUsageBar | null {
  if (!usage || usagePercent(usage.reading) === null) return null
  const pace = usage.limited ? null : usagePace(usage.reading, now)
  return {
    left: roomLeft(usage.reading),
    tone: usageTone(usage.reading),
    mark: pace?.expectedLeftPercent ?? null,
    markText: pace && translate(language, '{0}% of the window passed', { 0: pace.elapsedPercent }),
  }
}

/**
 * How much room a login has, for a single line that may be cut (a menu's detail, a dropdown's note), so it names the
 * reset only at a limit: "Gemini weekly limit reached · resets Thu 12:59" or "42% of the weekly limit left".
 */
export function loginUsageLine(usage: LoginUsage | null, language: Language, now = Date.now()): string | undefined {
  if (!usage) return undefined
  const { reading } = usage
  if (!usage.limited)
    return translate(language, '{0}% of the {1} limit left', {
      0: roomLeft(reading),
      1: limitName(reading, language),
    })
  const line = limitReached(reading, language)
  const when = limitResetText(reading, language, now)
  return when ? translate(language, '{0} · resets {1}', { 0: line, 1: when }) : line
}
