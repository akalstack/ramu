import { expect, it } from 'vitest'
import type { UsageReading } from '../src/types'
import {
  groupReadingsByPlan,
  headlineWindows,
  usageLeftPercent,
  usageOnlyAtLimit,
  usagePace,
  relevantUsage,
  summaryUsage,
  usagePercent,
  usageStale,
  usageTone,
  usageWindow,
} from '../src/usage/presentation'
const reading = (overrides: Partial<UsageReading> = {}): UsageReading => ({
  provider: 'claude-code',
  window: 'five_hour',
  usedPercent: 42,
  status: 'ok',
  updatedAt: 1000,
  ...overrides,
})
it('keeps notice holds, invalid data and measured percentages distinct', () => {
  expect(usagePercent(reading({ source: 'notice', usedPercent: 100 }))).toBeNull()
  expect(usagePercent(reading({ usedPercent: NaN }))).toBeNull()
  expect(usagePercent(reading({ usedPercent: 200 }))).toBe(100)
  expect(usagePercent(reading({ usedPercent: -10 }))).toBe(0)
  expect(usageTone(reading({ usedPercent: 70 }))).toBe('warn')
  expect(usageTone(reading({ usedPercent: 90 }))).toBe('bad')
})

it('shows the share left as the complement of what was used, and none at a limit', () => {
  expect(usageLeftPercent(reading({ usedPercent: 99 }))).toBe(1)
  expect(usageLeftPercent(reading({ usedPercent: 0 }))).toBe(100)
  expect(usageLeftPercent(reading({ usedPercent: 41.6 }))).toBe(58)
  expect(usageLeftPercent(reading({ usedPercent: 100, status: 'limited' }))).toBe(0)
  expect(usageLeftPercent(reading({ source: 'notice', usedPercent: 100 }))).toBeNull()
  expect(usageLeftPercent(reading({ usedPercent: NaN }))).toBeNull()
  expect(usagePace(reading({ usedPercent: 99, resetsAt: Date.now() + 3_600_000 }), Date.now())?.leftPercent).toBe(1)
})
it('never substitutes another account and leaves ambiguous accounts unselected', () => {
  const rows = [reading({ accountId: 'a', usedPercent: 10 }), reading({ accountId: 'b', usedPercent: 99 })]
  expect(relevantUsage(rows, { provider: 'claude-code' })).toBeUndefined()
  expect(relevantUsage(rows, { provider: 'claude-code', accountId: 'a' })?.usedPercent).toBe(10)
  expect(relevantUsage(rows, { provider: 'claude-code', accountId: 'missing' })).toBeUndefined()
})
it('selects relevant bottlenecks without mixing model scopes', () => {
  const rows = [reading(), reading({ window: 'weekly', scope: 'opus', usedPercent: 95 })]
  expect(relevantUsage(rows, { provider: 'claude-code', model: 'opus' })?.usedPercent).toBe(95)
  expect(relevantUsage(rows, { provider: 'claude-code', model: 'sonnet' })?.usedPercent).toBe(42)
  expect(usageWindow(reading({ window: 'monthly' }))).toBe('Monthly')
  expect(usageWindow(reading({ window: 'quota' }))).toBe('Quota')
  expect(usageWindow(reading({ window: 'weekly', scope: 'opus' }))).toBe('opus · Weekly')
})
it('applies each Antigravity model group’s windows only to that group’s models', () => {
  const rows = [
    reading({ provider: 'antigravity', window: 'weekly', scope: 'Gemini', usedPercent: 27 }),
    reading({ provider: 'antigravity', window: 'weekly', scope: 'Claude and GPT', usedPercent: 100 }),
  ]
  expect(relevantUsage(rows, { provider: 'antigravity', model: 'gemini-4-neon' })?.usedPercent).toBe(27)
  expect(relevantUsage(rows, { provider: 'antigravity', model: 'claude-opus-5-5' })?.usedPercent).toBe(100)
  expect(relevantUsage(rows, { provider: 'antigravity', model: 'gpt-6' })?.usedPercent).toBe(100)
})
it('keeps past resets stale, and ranks fresh online hosts before offline or stale data', () => {
  expect(usageStale(reading({ resetsAt: 2000 }), 2001)).toBe(true)
  const hosts = [
    { id: 'offline', online: false, readings: [reading({ usedPercent: 100 })] },
    { id: 'live', online: true, readings: [reading({ usedPercent: 20 })] },
  ]
  expect(summaryUsage(hosts, 2000)).toMatchObject({ hostId: 'live', lastKnown: false })
  expect(summaryUsage([], 2000)).toBeUndefined()
  expect(
    summaryUsage(
      [
        { id: 'a', online: true, readings: [reading({ usedPercent: 30 })] },
        { id: 'b', online: true, readings: [reading({ usedPercent: 30 })] },
      ],
      2000,
    )?.hostId,
  ).toBe('a')
})

it('uses the routing model-scope rules for versioned model IDs while rejecting arbitrary substring matches', () => {
  const rows = [reading({ usedPercent: 10 }), reading({ scope: 'Opus', usedPercent: 95 })]
  expect(relevantUsage(rows, { provider: 'claude-code', model: 'claude-opus-4-7' })?.usedPercent).toBe(95)
  expect(
    relevantUsage([reading({ scope: 'Sonnet', usedPercent: 91 })], {
      provider: 'claude-code',
      model: 'claude-3-7-sonnet',
    })?.usedPercent,
  ).toBe(91)
  expect(relevantUsage(rows, { provider: 'claude-code', model: 'opus[1m]' })?.usedPercent).toBe(95)
  expect(relevantUsage(rows, { provider: 'claude-code', model: 'my-opus-proxy' })?.usedPercent).toBe(10)
  const other = [reading({ provider: 'codex', scope: 'gpt', usedPercent: 99 })]
  expect(relevantUsage(other, { provider: 'codex', model: 'gpt-6.1' })).toBeUndefined()
  expect(relevantUsage(other, { provider: 'codex', model: 'gpt' })?.usedPercent).toBe(99)
})

it('localizes allowance windows without translating provider model identities', () => {
  expect(usageWindow(reading(), false, 'id')).toBe('5 jam')
  expect(usageWindow(reading({ window: 'weekly', scope: 'Opus' }), false, 'id')).toBe('Opus · Mingguan')
  expect(usageWindow(reading({ window: 'monthly' }), true, 'id')).toBe('bln')
  expect(usageWindow(reading({ window: 'quota' }), false, 'id')).toBe('Kuota')
})

it('names the providers whose plan usage is known only at a limit', () => {
  expect(['opencode', 'cursor'].every((p) => usageOnlyAtLimit(p as never))).toBe(true)
  expect(['claude-code', 'codex', 'antigravity'].some((p) => usageOnlyAtLimit(p as never))).toBe(false)
})

it('picks a login’s headline windows: five-hour then weekly, without model scopes or notices', () => {
  const at = (window: UsageReading['window'], extra: Partial<UsageReading> = {}): UsageReading => ({
    provider: 'claude-code',
    window,
    usedPercent: 10,
    status: 'ok',
    updatedAt: 0,
    ...extra,
  })
  const shown = headlineWindows([
    at('weekly'),
    at('weekly', { scope: 'Opus' }),
    at('quota', { source: 'notice' }),
    at('five_hour'),
    at('monthly'),
  ])
  expect(shown.map((reading) => reading.window)).toEqual(['five_hour', 'weekly'])
  expect(headlineWindows([at('quota')]).map((reading) => reading.window)).toEqual(['quota'])
})

it('measures elapsed pace across 5-hour, weekly and monthly windows, including reset boundaries', () => {
  const now = 1_700_000_000_000
  const hour = 3_600_000
  const day = 24 * hour

  // 62% of a 5-hour window passed, 40% used -> under pace
  const under = usagePace(reading({ window: 'five_hour', usedPercent: 40, resetsAt: now + 0.38 * 5 * hour }), now)
  expect(under).toMatchObject({ elapsedPercent: 62, usedPercent: 40, state: 'under' })
  expect(under?.elapsed).toBeCloseTo(0.62, 5)

  // Within the ±5pt band -> on pace
  expect(
    usagePace(reading({ window: 'five_hour', usedPercent: 60, resetsAt: now + 0.38 * 5 * hour }), now),
  ).toMatchObject({
    elapsedPercent: 62,
    usedPercent: 60,
    state: 'on',
  })

  // Ahead of pace on a weekly window (3 of 7 days passed ~43%, 70% used)
  expect(usagePace(reading({ window: 'weekly', usedPercent: 70, resetsAt: now + 4 * day }), now)).toMatchObject({
    elapsedPercent: 43,
    usedPercent: 70,
    state: 'ahead',
  })

  // Monthly window (16 of the 31 days before this reset passed = 52%, 20% used -> under pace)
  expect(usagePace(reading({ window: 'monthly', usedPercent: 20, resetsAt: now + 15 * day }), now)).toMatchObject({
    elapsedPercent: 52,
    usedPercent: 20,
    state: 'under',
  })

  // Window that just reset (full length remaining, or slight clock skew above full length)
  expect(usagePace(reading({ window: 'five_hour', usedPercent: 0, resetsAt: now + 5 * hour }), now)).toMatchObject({
    elapsed: 0,
    elapsedPercent: 0,
    usedPercent: 0,
    state: 'on',
  })
  expect(
    usagePace(reading({ window: 'five_hour', usedPercent: 0, resetsAt: now + 5 * hour + 120_000 }), now),
  ).toMatchObject({ elapsed: 0, elapsedPercent: 0, state: 'on' })

  // Window about to reset (seconds left)
  const almostDone = usagePace(reading({ window: 'five_hour', usedPercent: 40, resetsAt: now + 30_000 }), now)
  expect(almostDone).toMatchObject({ elapsedPercent: 100, usedPercent: 40, state: 'under' })
  expect(almostDone!.elapsed).toBeGreaterThan(0.99)
  expect(almostDone!.elapsed).toBeLessThanOrEqual(1)

  // The tick sits where the left share would be if usage were even: 62% elapsed -> 38% left
  expect(under?.expectedLeftPercent).toBeCloseTo(38, 5)

  // At a limit reads as the limit, never as a pace
  expect(
    usagePace(reading({ window: 'five_hour', usedPercent: 40, status: 'limited', resetsAt: now + 4 * hour }), now),
  ).toBeNull()
  expect(usagePace(reading({ window: 'five_hour', usedPercent: 100, resetsAt: now + 4 * hour }), now)).toBeNull()

  // A reset further out than the window is long (beyond clock skew) is not a pace; slight skew is
  expect(usagePace(reading({ window: 'five_hour', usedPercent: 10, resetsAt: now + 6 * hour }), now)).toBeNull()
  expect(usagePace(reading({ window: 'weekly', usedPercent: 10, resetsAt: now + 8 * day }), now)).toBeNull()

  // A monthly window is the real month before its reset, not a flat 30 days
  const reset = Date.UTC(2026, 2, 1) // 1 Mar: February 2026 has 28 days
  const half = reset - 14 * day
  expect(usagePace(reading({ window: 'monthly', usedPercent: 50, resetsAt: reset }), half)).toMatchObject({
    elapsedPercent: 50,
    state: 'on',
  })

  // Hidden when window length, reset time, or percentage is unknown, or reset time already passed
  expect(usagePace(reading({ window: 'quota', usedPercent: 40, resetsAt: now + 2 * hour }), now)).toBeNull()
  expect(usagePace(reading({ window: 'five_hour', usedPercent: 40, resetsAt: undefined }), now)).toBeNull()
  expect(usagePace(reading({ window: 'five_hour', usedPercent: 40, resetsAt: now }), now)).toBeNull()
  expect(usagePace(reading({ window: 'five_hour', usedPercent: 40, resetsAt: now - 1000 }), now)).toBeNull()
  expect(
    usagePace(reading({ window: 'five_hour', source: 'notice', usedPercent: 100, resetsAt: now + hour }), now),
  ).toBeNull()
})

it('groups plan readings by scope with unscoped first and shortest window first in each group', () => {
  const groups = groupReadingsByPlan([
    reading({ provider: 'antigravity', scope: 'Claude and GPT', window: 'weekly', usedPercent: 50 }),
    reading({ provider: 'antigravity', scope: 'Gemini', window: 'weekly', usedPercent: 68 }),
    reading({ provider: 'antigravity', scope: 'Gemini', window: 'five_hour', usedPercent: 9 }),
    reading({
      provider: 'antigravity',
      scope: 'Claude and GPT',
      window: 'five_hour',
      usedPercent: 100,
      status: 'limited',
    }),
    reading({ provider: 'antigravity', scope: 'Third plan', window: 'quota', usedPercent: 12 }),
    reading({ provider: 'antigravity', scope: 'Third plan', window: 'monthly', usedPercent: 30 }),
    reading({ provider: 'claude-code', window: 'weekly', usedPercent: 40 }),
    reading({ provider: 'claude-code', scope: '  ', window: 'five_hour', usedPercent: 10 }),
  ])
  expect(groups.map((g) => g.scope)).toEqual([null, 'Claude and GPT', 'Gemini', 'Third plan'])
  expect(groups[0]!.readings.map((r) => r.window)).toEqual(['five_hour', 'weekly'])
  expect(groups[1]!.readings.map((r) => [r.window, r.status])).toEqual([
    ['five_hour', 'limited'],
    ['weekly', 'ok'],
  ])
  expect(groups[2]!.readings.map((r) => r.window)).toEqual(['five_hour', 'weekly'])
  expect(groups[3]!.readings.map((r) => r.window)).toEqual(['monthly', 'quota'])
})
