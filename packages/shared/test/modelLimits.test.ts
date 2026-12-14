import { describe, expect, it } from 'vitest'
import { loginUsage, loginUsageLine } from '../src/providers/loginUsage'
import { peakFor } from '../src/providers/routing'
import { usageAppliesTo } from '../src/providers/usageScope'
import type { UsageReading } from '../src/types'
import { providerUsage } from '../src/usage/presentation'

const now = Date.UTC(2026, 11, 14, 12)
const HOUR = 3_600_000
const reading = (over: Partial<UsageReading>): UsageReading => ({
  provider: 'antigravity',
  window: 'weekly',
  usedPercent: 40,
  status: 'ok',
  updatedAt: now,
  resetsAt: now + 16 * HOUR,
  ...over,
})
const gemini = reading({ scope: 'Gemini', models: ['gemini-4-neon', 'gemini-pro-orchestrator'] })
const others = reading({ scope: 'Claude and GPT', models: ['claude-opus-5-5'], usedPercent: 100, status: 'limited' })
const all = ['gemini-4-neon', 'gemini-pro-orchestrator', 'claude-opus-5-5']

describe('limits matched to model groups', () => {
  it('counts a limit only against the models the provider lists for it', () => {
    expect(usageAppliesTo(others, 'claude-opus-5-5')).toBe(true)
    expect(usageAppliesTo(others, 'gemini-4-neon')).toBe(false)
    expect(peakFor([gemini, others], 'antigravity', 'gemini-4-neon', now)).toBe(gemini)
  })

  it('matches a Claude per-model weekly limit by its family', () => {
    const fable = reading({ provider: 'claude-code', scope: 'Fable' })
    expect(usageAppliesTo(fable, 'claude-fable-5-2')).toBe(true)
    expect(usageAppliesTo(fable, 'fable')).toBe(true)
    expect(usageAppliesTo(fable, 'claude-opus-5-5')).toBe(false)
  })

  it('calls a provider limited only when every model is', () => {
    expect(providerUsage([gemini, others], 'antigravity', all)).toBe(gemini)
    const spent = { ...gemini, usedPercent: 100, status: 'limited' as const, resetsAt: now + HOUR }
    // Then the limit that lifts first says when the provider is back.
    expect(providerUsage([spent, others], 'antigravity', all)).toBe(spent)
    // With no model list, each reported scope still stands for a group.
    expect(providerUsage([gemini, others], 'antigravity', [])).toBe(gemini)
    expect(providerUsage([spent, others], 'antigravity', [])).toBe(spent)
  })

  it('names the limit the account line quotes, for the chosen model', () => {
    const line = (model: string, language: 'en' | 'id' = 'en') =>
      loginUsageLine(loginUsage([gemini, others], 'antigravity', 'default', model, now), language, now)
    expect(line('gemini-4-neon')).toBe('40% of the Gemini weekly limit used')
    expect(line('claude-opus-5-5')).toMatch(/^Claude and GPT weekly limit reached · resets /)
    expect(line('gemini-4-neon', 'id')).toBe('40% batas mingguan Gemini terpakai')
  })
})
