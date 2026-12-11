import { describe, expect, it } from 'vitest'
import { deliveryInsights, spread } from '../src/deliveryInsights'
import { PRE_LAND_REVIEW } from '../src/landingReview'
import type { DeliveryEntry } from '../src/ship'

const now = 100 * 86_400_000
const min = 60_000
type Step = DeliveryEntry extends infer E ? (E extends DeliveryEntry ? Omit<E, 'at'> : never) : never
/** A delivery that started `daysAgo` before now, with its steps `minutes` after that. */
const delivery = (daysAgo: number, steps: [number, Step][]) =>
  steps.map(([minutes, step]) => ({ ...step, at: now - daysAgo * 86_400_000 + minutes * min }) as DeliveryEntry)

describe('delivery insights', () => {
  it('measures time in line and in checks, and the slowest checks', () => {
    const one = delivery(1, [
      [0, { step: 'requested', by: 'person' }],
      [0, { step: 'queued', position: 2 }],
      [1, { step: 'queued', position: 1 }],
      [4, { step: 'merging' }],
      [5, { step: 'checking', command: 'pnpm check' }],
      [15, { step: 'check', command: 'pnpm check', ok: true }],
      [16, { step: 'landed', branch: 'main', commit: 'abc', pushed: true }],
    ])
    const two = delivery(2, [
      [0, { step: 'queued', position: 1 }],
      [2, { step: 'merging' }],
      [2, { step: 'checking', command: 'pnpm check' }],
      [32, { step: 'check', command: 'pnpm check', ok: true, flaky: ['a.test.ts'] }],
      [33, { step: 'landed', branch: 'main', commit: 'def', pushed: true }],
    ])
    const insights = deliveryInsights([one, two], { now, days: 7 })
    expect(insights).toMatchObject({ deliveries: 2, landed: 2 })
    expect(insights.inLine).toEqual({ median: 2 * min, p90: 4 * min, count: 2 })
    expect(insights.inChecks).toEqual({ median: 11 * min, p90: 31 * min, count: 2 })
    expect(insights.slowestChecks).toEqual([{ command: 'pnpm check', median: 10 * min, max: 30 * min, runs: 2 }])
    expect(insights.bounces).toEqual([{ reason: 'flaky', count: 1 }])
  })

  it('ranks why work went back, and leaves out deliveries older than the window', () => {
    const back = (reason: 'conflict' | 'checks', command?: string) =>
      delivery(3, [
        [0, { step: 'queued', position: 1 }],
        [1, { step: 'merging' }],
        [2, { step: 'returned', reason, ...(command ? { command } : {}) }],
      ])
    const outage = delivery(3, [
      [0, { step: 'ci', outage: { host: 'GitHub', attempt: 1 } }],
      [5, { step: 'ci', outage: { host: 'GitHub', attempt: 2 } }],
    ])
    const old = delivery(20, [[0, { step: 'returned', reason: 'conflict' }]])
    const insights = deliveryInsights(
      [back('conflict'), back('conflict'), back('checks', 'pnpm check'), back('checks', PRE_LAND_REVIEW), outage, old],
      { now, days: 7, flakyTests: [{ name: 'a.test.ts', count: 2, lastSeen: now - 30 * 86_400_000 }] },
    )
    expect(insights.deliveries).toBe(5)
    expect(insights.bounces).toEqual([
      { reason: 'conflict', count: 2 },
      { reason: 'checks', count: 1 },
      { reason: 'ci-outage', count: 1 },
      { reason: 'review', count: 1 },
    ])
    expect(insights.flakyTests).toEqual([])
    expect(deliveryInsights([old], { now, days: 30 }).deliveries).toBe(1)
  })

  it('takes the median and 90th percentile by nearest rank', () => {
    expect(spread([5, 1, 3, 2, 4, 6, 7, 8, 9, 10])).toEqual({ median: 5, p90: 9, count: 10 })
    expect(spread([])).toBeNull()
  })
})
