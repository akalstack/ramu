import type { AgentProvider, UsageReading } from '../types'
import { usageAppliesTo } from '@ramu/shared/providers/usageScope'
import { usageWindowMs } from '@ramu/shared/usage/limits'

export const USAGE_STALE_MS = 10 * 60_000
/**
 * Providers that report plan usage only to their own apps. Ramu never reads their quota services with a borrowed login,
 * so it learns a limit from what the runtime says when one is reached.
 */
export const usageOnlyAtLimit = (provider: AgentProvider): boolean => provider === 'opencode' || provider === 'cursor'
export const usagePercent = (reading: Pick<UsageReading, 'usedPercent' | 'source'>): number | null =>
  reading.source === 'notice' || !Number.isFinite(reading.usedPercent)
    ? null
    : Math.max(0, Math.min(100, reading.usedPercent))
/** How much room a window has left: the complement of `usagePercent`, rounded to a whole percent. */
export const usageLeftPercent = (reading: Pick<UsageReading, 'usedPercent' | 'status' | 'source'>): number | null => {
  if (reading.status === 'limited') return 0
  const used = usagePercent(reading)
  return used === null ? null : Math.max(0, Math.min(100, Math.round(100 - used)))
}
type UsagePaceState = 'under' | 'on' | 'ahead'

export interface UsagePace {
  /** Fraction of the window that has elapsed, 0 to 1. */
  elapsed: number
  /** Whole percentage of the window that has elapsed, 0 to 100. */
  elapsedPercent: number
  /** Where the tick sits on a bar filled by room left, 0 to 100. */
  expectedLeftPercent: number
  /** Whole percentage of the window used, 0 to 100. */
  usedPercent: number
  /** Whole percentage of the window left, 0 to 100. */
  leftPercent: number
  /** Whether current usage is behind, matching, or ahead of the elapsed share of the window. */
  state: UsagePaceState
}

/** Tolerance in percentage points around elapsed time that still reads as on pace. */
const PACE_BAND = 5

/** A reset further out than the window is long, by more than this, means the reading and its window disagree. */
const PACE_SKEW_MS = 10 * 60_000

/** A monthly window's real length: from the same moment a month before its reset to the reset. */
function windowLength(window: UsageReading['window'], resetsAt: number): number | null {
  if (window !== 'monthly') return usageWindowMs(window)
  const start = new Date(resetsAt)
  start.setUTCMonth(start.getUTCMonth() - 1)
  const length = resetsAt - start.getTime()
  return Number.isFinite(length) && length > 0 ? length : null
}

/**
 * Where current usage stands against how much of the window has elapsed, on a bar that fills with room left: the tick
 * belongs at `expectedLeftPercent`, where the left share would sit if usage were even across the window.
 * Returns null when the window length, reset time or usage is unknown, once the reset time has passed, when the reset
 * is further out than the window allows, and at a limit (which reads as the limit, not a pace).
 */
export function usagePace(
  reading: Pick<UsageReading, 'window' | 'usedPercent' | 'resetsAt' | 'status' | 'source'>,
  now = Date.now(),
): UsagePace | null {
  if (reading.status === 'limited' || !reading.resetsAt || !Number.isFinite(reading.resetsAt)) return null
  if (reading.resetsAt <= now) return null
  const length = windowLength(reading.window, reading.resetsAt)
  if (!length) return null
  const used = usagePercent(reading)
  if (used === null || used >= 100) return null
  const remaining = reading.resetsAt - now
  if (remaining > length + PACE_SKEW_MS) return null
  const elapsed = Math.max(0, Math.min(1, (length - remaining) / length))
  const delta = used - elapsed * 100
  const state: UsagePaceState = delta < -PACE_BAND ? 'under' : delta > PACE_BAND ? 'ahead' : 'on'
  return {
    elapsed,
    elapsedPercent: Math.round(elapsed * 100),
    expectedLeftPercent: 100 - elapsed * 100,
    usedPercent: Math.round(used),
    leftPercent: Math.max(0, Math.min(100, Math.round(100 - used))),
    state,
  }
}
export const usageTone = (reading: Pick<UsageReading, 'usedPercent' | 'status'>): 'ok' | 'warn' | 'bad' =>
  reading.status === 'limited' || reading.usedPercent >= 90 ? 'bad' : reading.usedPercent >= 70 ? 'warn' : 'ok'
export const usageStale = (reading: UsageReading, now: number): boolean =>
  !Number.isFinite(reading.updatedAt) ||
  now - reading.updatedAt > USAGE_STALE_MS ||
  Boolean(reading.resetsAt && reading.resetsAt <= now)
export interface UsagePlanGroup {
  scope: string | null
  readings: UsageReading[]
}

const WINDOW_RANK: Record<string, number> = {
  five_hour: 0,
  weekly: 1,
  monthly: 2,
  quota: 3,
}

/**
 * Groups a login's readings by plan (`scope`), keeping unscoped windows first and each scoped plan in first-seen
 * order, with each group's windows ordered shortest-first (`five_hour`, `weekly`, `monthly`, `quota`).
 */
export function groupReadingsByPlan(readings: readonly UsageReading[]): UsagePlanGroup[] {
  const unscoped: UsageReading[] = []
  const scoped = new Map<string, UsageReading[]>()
  for (const reading of readings) {
    const scope = typeof reading.scope === 'string' ? reading.scope.trim() : ''
    if (!scope) {
      unscoped.push(reading)
      continue
    }
    const list = scoped.get(scope)
    if (list) list.push(reading)
    else scoped.set(scope, [reading])
  }
  const byWindow = (a: UsageReading, b: UsageReading) => (WINDOW_RANK[a.window] ?? 4) - (WINDOW_RANK[b.window] ?? 4)
  const groups: UsagePlanGroup[] = []
  if (unscoped.length) groups.push({ scope: null, readings: [...unscoped].sort(byWindow) })
  for (const [scope, list] of scoped) groups.push({ scope, readings: [...list].sort(byWindow) })
  return groups
}

/**
 * A login's headline windows: the short one first, then the weekly, monthly or quota allowance. Model-specific windows
 * and limits known only from a notice are left to the full Plan limits list.
 */
export function headlineWindows(readings: readonly UsageReading[]): UsageReading[] {
  const rank = (reading: UsageReading) => (reading.window === 'five_hour' ? 0 : reading.window === 'weekly' ? 1 : 2)
  return readings
    .filter((reading) => !reading.scope && reading.source !== 'notice')
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 2)
}
export function usageWindow(reading: UsageReading, short = false, language: 'en' | 'id' = 'en'): string {
  const labels = {
    five_hour: language === 'id' ? '5 jam' : short ? '5h' : '5-hour',
    weekly: language === 'id' ? (short ? 'mgg' : 'Mingguan') : short ? 'wk' : 'Weekly',
    monthly: language === 'id' ? (short ? 'bln' : 'Bulanan') : short ? 'mo' : 'Monthly',
    quota: language === 'id' ? 'Kuota' : 'Quota',
  }
  return reading.scope ? `${reading.scope} · ${labels[reading.window]}` : labels[reading.window]
}

/** Unknown account identity is safe only when the host reported one unambiguous account. */
export function relevantUsage(
  readings: UsageReading[],
  target: { provider: AgentProvider; accountId?: string; model?: string },
): UsageReading | undefined {
  let own = readings.filter((r) => r.provider === target.provider)
  if (target.accountId !== undefined) own = own.filter((r) => (r.accountId ?? 'default') === target.accountId)
  else if (new Set(own.map((r) => r.accountId ?? 'default')).size > 1) return undefined
  // Unknown provider scope rules must not be guessed from arbitrary model substrings.
  own = own.filter((r) => usageAppliesTo(r, target.model))
  return [...own].sort(
    (a, b) =>
      (b.status === 'limited' ? 1 : 0) - (a.status === 'limited' ? 1 : 0) ||
      (usagePercent(b) ?? -1) - (usagePercent(a) ?? -1) ||
      b.updatedAt - a.updatedAt,
  )[0]
}
/**
 * The limit that stands for a whole provider, over one login's readings and the models it offers: it is at a limit only
 * when every model is, and then this is the limit that lifts first. Otherwise it is the fullest window of the model with
 * the most room.
 */
export function providerUsage(
  readings: readonly UsageReading[],
  provider: AgentProvider,
  models: readonly string[],
): UsageReading | undefined {
  const own = readings.filter((reading) => reading.provider === provider)
  const full = (reading: UsageReading | undefined) =>
    !!reading && (reading.status === 'limited' || reading.usedPercent >= 100)
  const fullest = (list: UsageReading[]) =>
    [...list].sort((a, b) => Number(full(b)) - Number(full(a)) || b.usedPercent - a.usedPercent)[0]
  // Without a model list, each scope the provider reported stands for a group of models.
  const groups = models.length
    ? models.map((model) => fullest(own.filter((reading) => usageAppliesTo(reading, model))))
    : [...new Set(own.map((reading) => reading.scope))].map((scope) =>
        fullest(own.filter((reading) => !reading.scope || reading.scope === scope)),
      )
  if (groups.length && groups.every(full))
    return (groups as UsageReading[]).sort((a, b) => (a.resetsAt ?? Infinity) - (b.resetsAt ?? Infinity))[0]
  return (
    groups
      .filter((reading): reading is UsageReading => !!reading && !full(reading))
      .sort((a, b) => a.usedPercent - b.usedPercent)[0] ?? fullest(own.filter((reading) => !full(reading)))
  )
}
export interface HostUsage {
  id: string
  online: boolean
  readings: UsageReading[]
}
export function summaryUsage(
  hosts: HostUsage[],
  now: number,
): { hostId: string; reading: UsageReading; lastKnown: boolean } | undefined {
  return hosts
    .flatMap((host) =>
      host.readings.map((reading) => ({
        hostId: host.id,
        reading,
        lastKnown: !host.online || usageStale(reading, now),
      })),
    )
    .sort(
      (a, b) =>
        Number(a.lastKnown) - Number(b.lastKnown) ||
        Number(b.reading.status === 'limited') - Number(a.reading.status === 'limited') ||
        (usagePercent(b.reading) ?? -1) - (usagePercent(a.reading) ?? -1) ||
        a.hostId.localeCompare(b.hostId) ||
        a.reading.provider.localeCompare(b.reading.provider),
    )[0]
}
