import { describe, expect, it } from 'vitest'
import {
  TAKEOVER_SILENCE_MS,
  cappedAccess,
  effectiveStandby,
  missedRunAfterTakeover,
  takeoverDecision,
  yieldsTo,
} from '../src/routineFailover'

const now = 1_000_000_000
const silent = now - TAKEOVER_SILENCE_MS

describe('takeoverDecision', () => {
  it('waits while the routine host was reached within the silence window', () => {
    expect(takeoverDecision({ lastReachedAt: silent + 1, now, witnesses: ['unreached'] })).toEqual({
      take: false,
      reason: 'recent',
    })
  })
  it('takes over when it and another host both cannot reach the routine host', () => {
    expect(takeoverDecision({ lastReachedAt: silent, now, witnesses: ['unreached', 'no-answer'] })).toEqual({
      take: true,
    })
  })
  it('stays standby when any witness still reaches the routine host', () => {
    expect(takeoverDecision({ lastReachedAt: silent, now, witnesses: ['unreached', 'reached'] })).toMatchObject({
      reason: 'witness-reached',
    })
  })
  it('never takes over on its own view alone', () => {
    expect(takeoverDecision({ lastReachedAt: 0, now, witnesses: [] })).toMatchObject({ reason: 'no-witness' })
  })
  it('never takes over when no witness answers, since this host lost its own network', () => {
    expect(takeoverDecision({ lastReachedAt: 0, now, witnesses: ['no-answer', 'no-answer'] })).toMatchObject({
      reason: 'isolated',
    })
  })
})

describe('missedRunAfterTakeover', () => {
  it('runs the latest missed occurrence once', () => {
    expect(missedRunAfterTakeover(500, 400)).toBe(500)
    expect(missedRunAfterTakeover(500, null)).toBe(500)
  })
  it('skips an occurrence the old host already started', () => {
    expect(missedRunAfterTakeover(500, 500)).toBeNull()
  })
  it('has nothing to run when nothing was due', () => {
    expect(missedRunAfterTakeover(null, 400)).toBeNull()
  })
})

describe('terms and standbys', () => {
  it('yields only to a later term', () => {
    expect(yieldsTo(1, 2)).toBe(true)
    expect(yieldsTo(2, 2)).toBe(false)
    expect(yieldsTo(3, 2)).toBe(false)
  })
  it('caps access at the ceiling this host allows', () => {
    expect(cappedAccess('full', 'edits')).toBe('edits')
    expect(cappedAccess('auto', 'full')).toBe('auto')
  })
  it('defaults the standby to a linked host that keeps working while away', () => {
    const linked = [
      { hostId: 'laptop', keepsWorking: false },
      { hostId: 'mini', keepsWorking: true },
    ]
    expect(effectiveStandby(undefined, linked)).toBe('mini')
    expect(effectiveStandby(undefined, [linked[0]!])).toBeNull()
    expect(effectiveStandby(null, linked)).toBeNull()
    expect(effectiveStandby('laptop', linked)).toBe('laptop')
    expect(effectiveStandby('gone', linked)).toBeNull()
  })
})
