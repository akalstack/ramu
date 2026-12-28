import { expect, it } from 'vitest'
import {
  goalClosed,
  goalContinues,
  goalHold,
  goalReason,
  goalReasons,
  goalRowStatus,
  goalState,
  isLimitHold,
} from '../src/chat/goalHold'
import type { ChatGoal } from '../src/types'

const goal = (patch: Partial<ChatGoal> = {}): ChatGoal => ({
  id: 'g1',
  objective: 'Ship it',
  status: 'active',
  turns: 0,
  reason: '',
  updatedAt: 1,
  ...patch,
})

it('keeps real progress and drops the limit text older versions left in its place', () => {
  expect(goalReason('Tests pass; next, the installer.')).toBe('Tests pass; next, the installer.')
  expect(goalReason('Waiting for provider availability after a usage limit. Ramu will resume automatically.')).toBe('')
  expect(goalReason(undefined)).toBe('')
})

it('tells a limit hold from a user pause by who holds the paused goal', () => {
  expect(goalHold(goal({ status: 'paused', pausedBy: 'provider-limit' }))).toBe('provider-limit')
  expect(goalHold(goal({ status: 'paused', pausedBy: 'user' }))).toBe('user')
  // A missing reason means the user.
  expect(goalHold(goal({ status: 'paused' }))).toBe('user')
  expect(goalHold(goal())).toBeNull()
  expect(goalHold(goal({ status: 'blocked' }))).toBeNull()
  expect(goalHold(null)).toBeNull()
  expect(goalHold(undefined)).toBeNull()
})

it('keeps working an active goal and a limit hold, never a user pause', () => {
  expect(goalContinues(goal())).toBe(true)
  expect(goalContinues(goal({ status: 'paused', pausedBy: 'provider-limit' }))).toBe(true)
  expect(goalContinues(goal({ status: 'paused', pausedBy: 'user' }))).toBe(false)
  expect(goalContinues(goal({ status: 'paused' }))).toBe(false)
  for (const status of ['blocked', 'completed', 'turn-limit'] as const)
    expect(goalContinues(goal({ status }))).toBe(false)
  expect(goalContinues(null)).toBe(false)
  expect(isLimitHold(goal({ status: 'paused' }))).toBe(false)
})

it('names one state per goal, so the two paused kinds are labelled apart', () => {
  expect(goalState(goal({ status: 'paused', pausedBy: 'provider-limit' }))).toBe('limit')
  expect(goalState(goal({ status: 'paused' }))).toBe('paused')
  expect(goalState(goal({ status: 'turn-limit' }))).toBe('turn-limit')
})

it('names a goal by its state alone, in one word everywhere', () => {
  expect(goalRowStatus({ status: 'active' })).toEqual({ tone: 'run', label: 'Running' })
  expect(goalRowStatus({ status: 'active', stall: { fingerprint: 'f', unchanged: 0, seq: 3, idle: true } })).toEqual({
    tone: 'idle',
    label: 'Waiting',
  })
  expect(goalRowStatus({ status: 'paused' })).toEqual({ tone: 'idle', label: 'Paused' })
  expect(goalRowStatus({ status: 'paused', pausedBy: 'provider-limit' })).toEqual({
    tone: 'need',
    label: 'Limit reached',
  })
  expect(goalRowStatus({ status: 'blocked' })).toEqual({ tone: 'need', label: 'Blocked' })
  expect(goalRowStatus({ status: 'turn-limit' })).toEqual({ tone: 'need', label: 'Turn limit reached' })
  expect(goalRowStatus({ status: 'completed' })).toEqual({ tone: 'ok', label: 'Done' })
})

it('says what a waiting goal waits for, and goes on by itself', () => {
  const words = (waiting: ChatGoal['waiting']) => goalRowStatus(goal({ waiting }))
  expect(words({ on: 'checks', pullRequest: 2 })).toEqual({ tone: 'idle', label: 'Waiting for checks' })
  expect(words({ on: 'command' })).toEqual({ tone: 'idle', label: 'Waiting for a command' })
  expect(words({ on: 'command', count: 2 })).toMatchObject({ label: 'Waiting for {0} commands', values: { 0: 2 } })
  expect(words({ on: 'thread', title: 'Billing' })).toMatchObject({
    label: 'Waiting for {0}',
    values: { 0: 'Billing' },
  })
  expect(words({ on: 'thread' })).toMatchObject({ label: 'Waiting for another thread' })
  expect(words({ on: 'time', until: Date.now() + 1 }).label).toBe('Waiting until {0}')
  expect(words({ on: 'other' })).toEqual({ tone: 'idle', label: 'Waiting' })
  expect(goalContinues(goal({ waiting: { on: 'checks' } }))).toBe(true)
  // Whatever a held goal once waited for, it does not wait now.
  expect(goalRowStatus(goal({ status: 'paused', waiting: { on: 'checks' } })).label).toBe('Paused')
  expect(goalRowStatus(goal({ status: 'paused', pausedBy: 'provider-limit', retryAt: 5 })).label).toBe(
    'Limit reached · until {0}',
  )
})

it('gives the newest reason first, and one that says the same once', () => {
  const native = (reason: string, reasonAt?: number) => ({ provider: 'codex' as const, armed: false, reason, reasonAt })
  const said = { reason: 'CI runs', updatedAt: 10 }
  expect(goalReasons(goal({ ...said, native: native('Not on main yet', 5) }))).toEqual(['CI runs', 'Not on main yet'])
  expect(goalReasons(goal({ ...said, native: native('Not on main yet', 20) }))).toEqual(['Not on main yet', 'CI runs'])
  // An older host says no time for it.
  expect(goalReasons(goal({ ...said, native: native('Not on main yet') }))[0]).toBe('CI runs')
  expect(goalReasons(goal({ ...said, native: native('CI runs', 20) }))).toEqual(['CI runs'])
  expect(goalReasons(goal())).toEqual([])
})

it('knows a goal closed with its thread', () => {
  expect(goalClosed(goal({ status: 'paused', closed: { at: 1, verified: false } }))).toBe(true)
  expect(goalContinues(goal({ status: 'paused', pausedBy: 'user', closed: { at: 1, verified: false } }))).toBe(false)
})
