import { expect, it } from 'vitest'
import { currentUsage, usageHit, usageScopeOf, windowForMinutes, windowForReset } from '../src/usage/limits'
import type { UsageReading } from '../src/types'

const HOUR = 3_600_000
const now = 1_000_000_000_000

it('names a window from its length or from how far away its reset is', () => {
  expect(windowForMinutes(300)).toBe('five_hour')
  expect(windowForMinutes(10_080)).toBe('weekly')
  expect(windowForMinutes(43_200)).toBe('monthly')
  expect(windowForReset(now + 2 * HOUR, now)).toBe('five_hour')
  // An Antigravity notice that resets in 6.7 days is a weekly limit, not a 5-hour one.
  expect(windowForReset(now + 6.7 * 24 * HOUR, now)).toBe('weekly')
  expect(windowForReset(now + 20 * 24 * HOUR, now)).toBe('monthly')
  expect(windowForReset(undefined, now)).toBe('quota')
})

it('counts a window as hit only while full and before its reset', () => {
  const full: UsageReading = {
    provider: 'codex',
    window: 'five_hour',
    usedPercent: 100,
    resetsAt: now + HOUR,
    status: 'limited',
    updatedAt: now,
  }
  expect(usageHit(full, now)).toBe(true)
  expect(usageHit(full, now + 2 * HOUR)).toBe(false)
  expect(usageHit({ ...full, usedPercent: 99, status: 'warning' }, now)).toBe(false)
  expect(currentUsage(full, now + 2 * HOUR)).toEqual({
    provider: 'codex',
    window: 'five_hour',
    usedPercent: 0,
    status: 'ok',
    updatedAt: now,
  })
  expect(currentUsage({ ...full, source: 'notice' }, now + 2 * HOUR)).toBeNull()
})

it('scopes an Antigravity limit to the model group that failed', () => {
  expect(usageScopeOf('antigravity', 'gemini-3-flash')).toBe('Gemini')
  expect(usageScopeOf('antigravity', 'gpt-oss-120b')).toBe('Claude and GPT')
  expect(usageScopeOf('codex', 'gpt-6')).toBeUndefined()
})
