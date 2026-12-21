import { translate, type Language } from '../i18n'
import type { AgentProvider, UsageReading } from '../types'
import { isOver, peakFor } from './routing'
import { usageLeftPercent } from '@ramu/shared/usage/presentation'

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

/** When a limit resets, such as "15:30", with the weekday when that is not within the day; null when it is not known. */
export function limitResetText(reading: UsageReading, language: Language, now = Date.now()): string | null {
  if (!reading.resetsAt || reading.resetsAt <= now) return null
  const at = new Date(reading.resetsAt)
  const locale = language === 'id' ? 'id-ID' : 'en-US'
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return reading.resetsAt - now < 20 * 60 * 60_000
    ? time
    : `${at.toLocaleDateString(locale, { weekday: 'short' })} ${time}`
}

/**
 * One line under a login in an account list, so a person sees before choosing it whether it can run now. It names the
 * limit it quotes: "Gemini weekly limit reached · resets Thu 12:59" or "42% of the weekly limit left".
 */
export function loginUsageLine(usage: LoginUsage | null, language: Language, now = Date.now()): string | undefined {
  if (!usage) return undefined
  const { reading } = usage
  const window = translate(language, WINDOW[reading.window])
  const name = reading.scope ? translate(language, '{0} {1}', { 0: reading.scope, 1: window }) : window
  if (!usage.limited)
    return translate(language, '{0}% of the {1} limit left', {
      0: usageLeftPercent(reading) ?? Math.round(100 - reading.usedPercent),
      1: name,
    })
  const reached = translate(language, '{0} limit reached', { 0: name })
  const line = reached.charAt(0).toUpperCase() + reached.slice(1)
  const when = limitResetText(reading, language, now)
  return when ? translate(language, '{0} · resets {1}', { 0: line, 1: when }) : line
}
