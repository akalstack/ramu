import { expect, it } from 'vitest'
import type { UsageReading } from '../src/types'
import {
  headlineWindows,
  usageLeft,
  usageOnlyAtLimit,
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

it('shows the room a window has left, empty once the plan is at its limit', () => {
  expect(usageLeft(reading({ usedPercent: 50 }))).toBe(50)
  expect(usageLeft(reading({ usedPercent: 100, status: 'limited' }))).toBe(0)
  expect(usageLeft(reading({ usedPercent: 40, status: 'limited' }))).toBe(0)
  expect(usageLeft(reading({ source: 'notice' }))).toBeNull()
})
