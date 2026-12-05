import { expect, it } from 'vitest'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { UsageReading } from '@ramu/shared/types'
import { PlanLimitNotices } from '../src/background/planLimits'

const NOW = Date.UTC(2026, 11, 5, 10)
const HOUR = 3_600_000

function fakeHost(fallback: string | null = 'Codex') {
  const state = new Map<string, unknown>()
  const raised: NeedsYouNotice[] = []
  const notified: string[] = []
  const cleared: string[] = []
  const limits = new PlanLimitNotices({
    getState: <T>(key: string, fallbackValue: T) => (state.has(key) ? (state.get(key) as T) : fallbackValue),
    setState: (key, value) => void state.set(key, value),
    raise: (notice) => void raised.push(notice),
    notify: (alert) => void notified.push(alert.id),
    clear: (id) => void cleared.push(id),
    fallback: () => fallback,
  })
  return { limits, raised, notified, cleared }
}

const weekly = (usedPercent: number, resetsAt = NOW + 48 * HOUR): UsageReading => ({
  provider: 'claude-code',
  window: 'weekly',
  usedPercent,
  resetsAt,
  status: usedPercent >= 80 ? 'warning' : 'ok',
  updatedAt: NOW,
})

it('tells the person once per window when a plan nears its limit, with where threads go next', () => {
  const host = fakeHost()
  host.limits.observe([weekly(60)], NOW)
  expect(host.raised).toEqual([])
  host.limits.observe([weekly(85)], NOW)
  host.limits.observe([weekly(92)], NOW + HOUR)
  expect(host.raised).toHaveLength(1)
  expect(host.notified).toEqual([host.raised[0]!.id])
  expect(host.raised[0]).toMatchObject({ kind: 'usage', title: 'Claude plan near its limit' })
  expect(host.raised[0]!.body).toMatch(/^85% of the weekly limit used\. .*Threads move on to Codex when it runs out\.$/)
})

it('says to add a fallback when there is none, and clears the notice when the window resets', () => {
  const host = fakeHost(null)
  host.limits.observe([weekly(90)], NOW)
  expect(host.raised[0]!.body).toContain('Add a fallback model in Usage')
  const first = host.raised[0]!.id
  // The next week's window is a new event.
  host.limits.observe([weekly(81, NOW + 9 * 24 * HOUR)], NOW + 3 * 24 * HOUR)
  expect(host.cleared).toEqual([first])
  expect(host.raised).toHaveLength(2)
  host.limits.observe([weekly(5, NOW + 9 * 24 * HOUR)], NOW + 3 * 24 * HOUR)
  expect(host.cleared).toEqual([first, host.raised[1]!.id])
})

it('leaves limits Ramu inferred from a provider’s message to the thread that hit them', () => {
  const host = fakeHost()
  host.limits.observe([{ ...weekly(100), status: 'limited', source: 'notice' }], NOW)
  expect(host.raised).toEqual([])
})
