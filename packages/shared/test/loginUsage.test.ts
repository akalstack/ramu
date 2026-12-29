import { describe, expect, it } from 'vitest'
import {
  accountUsageBar,
  accountUsageLine,
  limitResetText,
  loginUsage,
  loginUsageLine,
} from '../src/providers/loginUsage'
import type { UsageReading } from '../src/types'

const now = Date.UTC(2026, 10, 4, 1, 0)
const reading = (overrides: Partial<UsageReading>): UsageReading => ({
  provider: 'claude-code',
  window: 'five_hour',
  usedPercent: 10,
  status: 'ok',
  updatedAt: now,
  ...overrides,
})

describe('login usage', () => {
  const readings = [
    reading({ usedPercent: 100, status: 'limited', resetsAt: now + 70 * 60_000 }),
    reading({ accountId: 'work', window: 'weekly', usedPercent: 58 }),
    reading({
      accountId: 'team',
      window: 'weekly',
      usedPercent: 100,
      status: 'limited',
      resetsAt: now + 3 * 86_400_000,
    }),
  ]

  it('reads each login from its own readings, the first login from readings without an account', () => {
    expect(loginUsage(readings, 'claude-code', 'default', 'opus', now)?.limited).toBe(true)
    expect(loginUsage(readings, 'claude-code', 'work', 'opus', now)).toMatchObject({ limited: false })
    expect(loginUsage(readings, 'claude-code', 'unknown', 'opus', now)).toBeNull()
  })

  it('says how much room is left, or that the login is at its limit and when it resets', () => {
    expect(loginUsageLine(loginUsage(readings, 'claude-code', 'work', 'opus', now), 'en', now)).toBe(
      '42% of the weekly limit left',
    )
    expect(loginUsageLine(loginUsage(readings, 'claude-code', 'default', 'opus', now), 'en', now)).toMatch(
      /^5-hour limit reached · resets \d/,
    )
    // A reset days away names the day, so a weekly limit is not mistaken for one that ends tonight.
    expect(loginUsageLine(loginUsage(readings, 'claude-code', 'team', 'opus', now), 'en', now)).toMatch(
      /^Weekly limit reached · resets [A-Z][a-z]{2} /,
    )
    expect(loginUsageLine(null, 'en', now)).toBeUndefined()
  })

  const line = (over: Partial<UsageReading>, language: 'en' | 'id' = 'en') => {
    const own = reading({ window: 'weekly', usedPercent: 58, ...over })
    return accountUsageLine({ limited: own.status === 'limited', reading: own }, language, now)
  }
  const resetsAt = now + 3 * 86_400_000

  it('names the reset in an account list whether or not the limit is reached', () => {
    expect(line({ resetsAt })).toMatch(/^42% weekly left · resets [A-Z][a-z]{2}\u00a0\d/)
    expect(line({ resetsAt, usedPercent: 100, status: 'limited' })).toMatch(
      /^Weekly limit reached · resets [A-Z][a-z]{2}\u00a0\d/,
    )
    expect(line({ resetsAt, scope: 'Gemini' })).toMatch(/^42% Gemini weekly left · resets /)
    expect(line({ resetsAt }, 'id')).toMatch(/^Batas mingguan sisa 42% · pulih [^ ]+$/)
    expect(accountUsageLine(null, 'en', now)).toBeUndefined()
  })

  it('leaves the reset out when it is not known or already past', () => {
    expect(line({})).toBe('42% weekly left')
    expect(line({ resetsAt: now - 1 })).toBe('42% weekly left')
    expect(line({ usedPercent: 100, status: 'limited' })).toBe('Weekly limit reached')
  })

  it('never breaks a line inside the reset time', () => {
    expect(line({ resetsAt })!.split('resets ')[1]).not.toMatch(/[^\S\u00a0]/)
  })

  it('gives the date of a reset more than a week away, since a weekday would name the wrong one', () => {
    const later = reading({ window: 'monthly', resetsAt: now + 20 * 86_400_000 })
    expect(limitResetText(later, 'en', now)).toMatch(/^Nov 2\d /)
  })

  it('draws a bar only for a measured percentage', () => {
    const bar = (over: Partial<UsageReading>) => accountUsageBar({ limited: false, reading: reading(over) })
    expect(bar({ usedPercent: 58 })).toEqual({ left: 42, tone: 'ok' })
    expect(bar({ usedPercent: 92 })).toEqual({ left: 8, tone: 'bad' })
    expect(bar({ usedPercent: 100, status: 'limited' })).toEqual({ left: 0, tone: 'bad' })
    expect(bar({ usedPercent: 100, status: 'limited', source: 'notice' })).toBeNull()
    expect(accountUsageBar(null)).toBeNull()
  })
})
