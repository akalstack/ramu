// When a plan window counts as hit, and what a window is from its length. Shared so the server, routing and gauges agree.
import type { AgentProvider, UsageReading } from '../types'

const HOUR = 3_600_000
const WINDOW_MS: Record<Exclude<UsageReading['window'], 'quota'>, number> = {
  five_hour: 5 * HOUR,
  weekly: 7 * 24 * HOUR,
  monthly: 30 * 24 * HOUR,
}
/** Length of a known allowance window in milliseconds; `quota` carries no known window length. */
export function usageWindowMs(window: UsageReading['window']): number | null {
  return window === 'quota' ? null : WINDOW_MS[window]
}
/** How long a limit notice that named no reset time holds: the shortest window a plan has. */
const NOTICE_HOLD_MS = WINDOW_MS.five_hour

/** A window from its length in minutes, as Codex reports it. */
export function windowForMinutes(minutes: number): UsageReading['window'] {
  const ms = minutes * 60_000
  if (ms >= WINDOW_MS.monthly - 24 * HOUR) return 'monthly'
  if (ms >= WINDOW_MS.weekly - 24 * HOUR) return 'weekly'
  return 'five_hour'
}

/**
 * The window a limit notice belongs to, from how far away its reset is: a reset more than five hours out cannot be the
 * 5-hour window. A notice without a reset time names no window.
 */
export function windowForReset(resetsAt: number | undefined, now: number): UsageReading['window'] {
  if (!resetsAt || resetsAt <= now) return 'quota'
  const left = resetsAt - now
  // A little slack: notices round their times ("in 5 hours", "resets 5pm").
  if (left <= WINDOW_MS.five_hour + HOUR) return 'five_hour'
  if (left <= WINDOW_MS.weekly + 24 * HOUR) return 'weekly'
  if (left <= WINDOW_MS.monthly + 2 * 24 * HOUR) return 'monthly'
  return 'quota'
}

/** When a reading stops counting: its reset, or for a notice without one, a while after it was printed. */
export function usageEndsAt(reading: Pick<UsageReading, 'resetsAt' | 'source' | 'updatedAt'>): number | undefined {
  if (reading.resetsAt) return reading.resetsAt
  return reading.source === 'notice' ? reading.updatedAt + NOTICE_HOLD_MS : undefined
}

/** A window is hit only while it is full and before it resets, so a limit lifts on the clock even with no new read. */
export function usageHit(reading: UsageReading, now: number): boolean {
  const ends = usageEndsAt(reading)
  return (reading.status === 'limited' || reading.usedPercent >= 100) && (ends === undefined || ends > now)
}

/**
 * A reading as it stands now. A notice that has lifted is gone; a measured window past its reset has started over,
 * so it is empty until the provider reports it again.
 */
export function currentUsage(reading: UsageReading, now: number): UsageReading | null {
  const ends = usageEndsAt(reading)
  if (ends === undefined || ends > now) return reading
  if (reading.source === 'notice') return null
  const { resetsAt: _reset, ...rest } = reading
  return { ...rest, usedPercent: 0, status: 'ok' }
}

/** The model group an Antigravity model is metered in: Google meters Gemini apart from Claude and GPT. */
export function usageScopeOf(provider: AgentProvider, model: string | undefined): string | undefined {
  if (provider !== 'antigravity' || !model) return undefined
  const id = model.toLowerCase()
  if (id.includes('gemini')) return 'Gemini'
  if (/claude|gpt/.test(id)) return 'Claude and GPT'
  return undefined
}
