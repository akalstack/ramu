import type { AgentProvider, UsageReading } from '@ramu/shared/types'
import { usageOnlyAtLimit } from '@ramu/shared/usage/presentation'
import { providerAccountId } from './providerBinaries'

/** The latest plan usage per provider and window, kept across restarts. Readings only arrive while a provider runs. */
export class UsageService {
  private readings: UsageReading[]
  constructor(
    load: () => UsageReading[],
    private readonly persist: (readings: UsageReading[]) => void,
    private readonly broadcast: (readings: UsageReading[]) => void,
    /** Whether a login still exists; readings of a removed login are not shown and are dropped at the next save. */
    private readonly known: (provider: AgentProvider, accountId: string) => boolean = () => true,
  ) {
    // For providers known only at a limit, a notice is the one reading Ramu can stand behind.
    this.readings = load().filter((reading) => reading.source === 'notice' || !usageOnlyAtLimit(reading.provider))
    // Lets screenshots and UI work show gauges without a live account: RAMU_FAKE_USAGE='[{"provider":"codex","window":"five_hour","usedPercent":40}]'.
    // The fake readings replace the saved ones outright: merging would ask `known`, whose preferences the server has
    // not loaded yet while it builds this service.
    if (process.env.RAMU_FAKE_USAGE)
      try {
        this.readings = (JSON.parse(process.env.RAMU_FAKE_USAGE) as Partial<UsageReading>[]).map(
          (r) => ({ status: 'ok', updatedAt: Date.now(), ...r }) as UsageReading,
        )
      } catch {}
  }

  list(accounts: Partial<Record<AgentProvider, string>> = {}): UsageReading[] {
    return this.all().filter(
      (reading) =>
        (reading.accountId ?? 'default') === (accounts[reading.provider] ?? providerAccountId(reading.provider)),
    )
  }

  /** Every current login's readings, for choosing which login a chat continues on and for plan usage. */
  all(): UsageReading[] {
    return this.readings.filter((reading) => this.exists(reading))
  }

  /** Until the host has loaded its preferences, every saved login still counts. */
  private exists(reading: UsageReading): boolean {
    try {
      return this.known(reading.provider, reading.accountId ?? 'default')
    } catch {
      return true
    }
  }

  update(next: UsageReading[]): void {
    if (!next.length) return
    const key = (r: UsageReading) => `${r.provider}:${r.accountId ?? 'default'}:${r.window}:${r.scope ?? ''}`
    const login = (r: UsageReading) => `${r.provider}:${r.accountId ?? 'default'}`
    // A login on a new plan starts over: windows only the old plan had (a Max-only Opus limit) would keep its name.
    const plans = new Map(next.filter((r) => r.plan).map((r) => [login(r), r.plan]))
    // A login's quota read stands in for a limit notice it printed earlier; the notice remains only while no read works.
    const measured = new Set(next.filter((r) => r.source !== 'notice').map(login))
    const current = this.readings.filter(
      (r) =>
        (!r.plan || !plans.has(login(r)) || plans.get(login(r)) === r.plan) &&
        !(r.source === 'notice' && measured.has(login(r))),
    )
    const merged = new Map(
      current.filter((r) => this.known(r.provider, r.accountId ?? 'default')).map((r) => [key(r), r]),
    )
    for (const reading of next) merged.set(key(reading), reading)
    this.readings = [...merged.values()]
    this.persist(this.readings)
    this.broadcast(this.list())
  }
}

/**
 * Claude's `rate_limit_event` info. In practice every window arrives in `unifiedWindows`
 * (`five_hour`, `seven_day`, and model-specific ones); the single `utilization` form is what the typings describe.
 */
export interface ClaudeRateLimitInfo {
  status?: string
  resetsAt?: number
  rateLimitType?: string
  utilization?: number
  surpassedThreshold?: number
  unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number } | null>
}

const WINDOWS: Record<string, { window: UsageReading['window']; scope?: string }> = {
  five_hour: { window: 'five_hour' },
  seven_day: { window: 'weekly' },
  seven_day_opus: { window: 'weekly', scope: 'Opus' },
  seven_day_sonnet: { window: 'weekly', scope: 'Sonnet' },
}
const seconds = (value: number | undefined) =>
  typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : undefined

/** The readings one event carries: each known window with its percentage and reset time. */
export function claudeReadings(
  info: ClaudeRateLimitInfo,
  previous: UsageReading[] = [],
  now = Date.now(),
): UsageReading[] {
  const entries: [string, { utilization?: number; resetsAt?: number }][] = Object.entries(
    info.unifiedWindows ?? {},
  ).flatMap(([type, value]) => (value ? [[type, value] as [string, { utilization?: number; resetsAt?: number }]] : []))
  // The documented form: one window, named by rateLimitType.
  if (info.rateLimitType && !entries.some(([type]) => type === info.rateLimitType))
    entries.push([info.rateLimitType, { utilization: info.utilization, resetsAt: info.resetsAt }])
  return entries.flatMap(([type, value]): UsageReading[] => {
    const known = WINDOWS[type]
    if (!known) return []
    const prior = previous.find(
      (r) => r.provider === 'claude-code' && r.window === known.window && r.scope === known.scope,
    )
    const rejected = info.status === 'rejected' && info.rateLimitType === type
    const percent =
      typeof value.utilization === 'number'
        ? value.utilization * 100
        : rejected
          ? 100
          : type === info.rateLimitType && typeof info.surpassedThreshold === 'number'
            ? info.surpassedThreshold * 100
            : prior?.usedPercent
    if (percent === undefined) return []
    const resetsAt = seconds(value.resetsAt) ?? prior?.resetsAt
    const usedPercent = Math.max(0, Math.min(100, Math.round(percent)))
    return [
      {
        provider: 'claude-code' as AgentProvider,
        window: known.window,
        ...(known.scope ? { scope: known.scope } : {}),
        usedPercent,
        ...(resetsAt ? { resetsAt } : {}),
        status:
          rejected || usedPercent >= 100
            ? 'limited'
            : info.status === 'allowed_warning' && type === info.rateLimitType
              ? 'warning'
              : usedPercent >= 80
                ? 'warning'
                : 'ok',
        updatedAt: now,
      },
    ]
  })
}

/** The on-demand read (`usage_EXPERIMENTAL…`): utilization is 0–100 and resets_at an ISO timestamp. */
export interface ClaudeUsageResponse {
  subscription_type?: string | null
  rate_limits?: Record<string, { utilization?: number | null; resets_at?: string | null } | null> | null
}

export function claudeUsageReadings(response: ClaudeUsageResponse, now = Date.now()): UsageReading[] {
  return Object.entries(response.rate_limits ?? {}).flatMap(([type, value]): UsageReading[] => {
    const known = WINDOWS[type]
    if (!known || !value || typeof value.utilization !== 'number') return []
    const usedPercent = Math.max(0, Math.min(100, Math.round(value.utilization)))
    const resetsAt = value.resets_at ? Date.parse(value.resets_at) : NaN
    return [
      {
        provider: 'claude-code',
        window: known.window,
        ...(known.scope ? { scope: known.scope } : {}),
        usedPercent,
        ...(Number.isFinite(resetsAt) ? { resetsAt } : {}),
        status: usedPercent >= 100 ? 'limited' : usedPercent >= 80 ? 'warning' : 'ok',
        ...(response.subscription_type ? { plan: response.subscription_type } : {}),
        updatedAt: now,
      },
    ]
  })
}
