import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { AgentProvider, UsageReading } from '@ramu/shared/types'
import { providerName } from '@ramu/shared/providers/providers'
import { usageLeftPercent, usageWindow } from '@ramu/shared/usage/presentation'

const KEY = 'plan-limit-notices'
/** The share of a plan's window used when the person is told. */
export const NEAR_LIMIT_PERCENT = 80

export interface PlanLimitHost {
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** Lists the notice in the app; this alone tells nobody. */
  raise(notice: NeedsYouNotice): void
  /** Tells the person, wherever they are, once. */
  notify(alert: { id: string; kind: 'usage'; body: string }): void
  /** The window reset or the reading dropped, so the notice no longer stands. */
  clear(id: string): void
  /** The model threads on this provider move on to when its plan runs out, or null when none is set up. */
  fallback(provider: AgentProvider): string | null
}

/** One window of one login: a new period (a later reset) is a new event. */
const windowKey = (reading: UsageReading) =>
  `${reading.provider}:${reading.accountId ?? 'default'}:${reading.window}:${reading.scope ?? ''}`
const noticeId = (reading: UsageReading) =>
  `usage:${windowKey(reading)}:${reading.resetsAt === undefined ? '' : Math.round(reading.resetsAt / 3_600_000)}`

/**
 * Watches the Usage readings the host already keeps, with no model call, and tells the person once per window when a
 * plan nears its limit, with the next step: where threads go when it runs out, or adding a fallback in Usage.
 */
export class PlanLimitNotices {
  constructor(private readonly host: PlanLimitHost) {}

  observe(readings: UsageReading[], now = Date.now()): void {
    const open = this.host.getState<Record<string, string>>(KEY, {})
    const next: Record<string, string> = {}
    for (const reading of readings) {
      // A limit Ramu inferred from a provider's message proves the limit; the thread at it already says so.
      if (reading.source === 'notice' || (reading.resetsAt !== undefined && reading.resetsAt <= now)) continue
      if (reading.usedPercent < NEAR_LIMIT_PERCENT && reading.status === 'ok') continue
      const key = windowKey(reading)
      const id = noticeId(reading)
      next[key] = id
      if (open[key] === id) continue
      const name = providerName(reading.provider)
      const left = usageLeftPercent(reading) ?? Math.max(0, Math.round(100 - reading.usedPercent))
      const fallback = this.host.fallback(reading.provider)
      const resets = reading.resetsAt
        ? ` It resets ${new Date(reading.resetsAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.`
        : ''
      this.host.raise({
        id,
        taskId: '',
        sessionId: '',
        kind: 'usage',
        title: `${name} plan near its limit`,
        body: `${left}% of the ${usageWindow(reading).toLowerCase()} limit left.${resets} ${
          fallback
            ? `Threads move on to ${fallback} when it runs out.`
            : 'Add a fallback model in Usage so threads go on.'
        }`,
        at: now,
      })
      this.host.notify({ id, kind: 'usage', body: `Your ${name} plan is near its usage limit.` })
    }
    for (const [key, id] of Object.entries(open)) if (next[key] !== id) this.host.clear(id)
    if (JSON.stringify(open) !== JSON.stringify(next)) this.host.setState(KEY, next)
  }
}
