import { describe, expect, it } from 'vitest'
import { clockText, firstRunView, markMet, markStep, type FirstRunRecord } from '../src/firstRun'

const none = { providers: 0, projects: 0, threads: 0 }
const start: FirstRunRecord = { startedAt: 100_000, steps: {} }

describe('first-run steps', () => {
  it('shows the first step to do as current and the rest as later', () => {
    expect(firstRunView(start, none, true).steps.map((step) => step.state)).toEqual(['current', 'upcoming', 'upcoming'])
  })

  it('times each step from the mark before it, in the order they were done', () => {
    // Projects added before the provider was connected: each step's time still runs from the previous mark.
    const record = markStep(markStep(start, 'projects', 130_000), 'provider', 150_000)
    const view = firstRunView(markStep(record, 'thread', 160_000), { providers: 1, projects: 1, threads: 1 }, true)
    expect(view.steps.map((step) => step.ms)).toEqual([20_000, 30_000, 10_000])
    expect(view.totalMs).toBe(60_000)
  })

  it('marks what the host already has at no cost, and leaves the rest', () => {
    const record = markMet(start, { providers: 2, projects: 0, threads: 0 }, start.startedAt)
    expect(Object.keys(record.steps)).toEqual(['provider'])
    expect(markMet(record, { providers: 2, projects: 0, threads: 0 }, 999_999)).toBe(record)
  })

  it('has no total until every step is done or skipped', () => {
    expect(firstRunView(markStep(start, 'provider', 101_000), none, true).totalMs).toBeNull()
    expect(firstRunView(null, none, false).steps.every((step) => step.ms === null)).toBe(true)
  })

  it('writes durations as minutes and seconds', () => {
    expect(clockText(0)).toBe('0:00')
    expect(clockText(65_400)).toBe('1:05')
    expect(clockText(12 * 60_000)).toBe('12:00')
  })
})
