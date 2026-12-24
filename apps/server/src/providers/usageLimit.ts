import type { AgentSettings, UsageReading } from '@ramu/shared/types'
import { usageScopeOf, windowForReset } from '@ramu/shared/usage/limits'
import { classifyLimit, parseResetTime } from './limitClassifier'

// Providers without a usage API (OpenCode, Cursor, Antigravity) only reveal a limit through what they say or fail with.
// The rules live in ./limitClassifier; these wrappers name the questions callers ask.

/** An error or rejection that means the provider is out of quota, credits or rate allowance (any confidence). */
export const isLimitMessage = (value: string): boolean => classifyLimit(value, { channel: 'error' }) !== null

/**
 * A reply that is just a limit notice, for runtimes that report the limit as ordinary text and end the turn normally.
 * Deliberately narrow: only short replies in a turn that did nothing else, so an answer about rate limiting is not mistaken for one.
 */
export const isLimitReply = (text: string, toolCalls = 0): boolean =>
  classifyLimit(text, { channel: 'reply', toolCalls }) !== null

/** When the notice says how long to wait or when the limit lifts ("in 2 hours", "resets at 5pm"), the time it lifts. */
export function limitResetsAt(text: string, now = Date.now()): number | undefined {
  return parseResetTime(text, { now })?.at
}

/**
 * The reading recorded when a provider without a usage API says it is limited, so routing avoids it until it lifts.
 * The notice names no window, so its window follows from how far away the reset is, and on a provider that meters model
 * groups apart (Antigravity) it limits only the group of the model that failed.
 */
export function limitedReading(
  settings: Pick<AgentSettings, 'provider' | 'accountId'> & { model?: string },
  text: string,
  now = Date.now(),
  /** When the limit lifts, for a provider that sends it apart from the words. */
  resetsAt = limitResetsAt(text, now),
): UsageReading {
  const scope = usageScopeOf(settings.provider, settings.model)
  return {
    provider: settings.provider,
    ...(settings.accountId && settings.accountId !== 'default' ? { accountId: settings.accountId } : {}),
    window: windowForReset(resetsAt, now),
    ...(scope ? { scope } : {}),
    usedPercent: 100,
    status: 'limited',
    source: 'notice',
    ...(resetsAt ? { resetsAt } : {}),
    updatedAt: now,
  }
}
