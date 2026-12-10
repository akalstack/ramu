import { expect, it } from 'vitest'
import {
  goalChecksPassed,
  goalClosed,
  goalContinues,
  goalHold,
  goalReason,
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

it('shows a goal chip by its state alone, with a turn-limit stop waiting on the person', () => {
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
  expect(goalRowStatus({ status: 'blocked' })).toEqual({ tone: 'need', label: 'Needs you' })
  expect(goalRowStatus({ status: 'turn-limit' })).toEqual({ tone: 'need', label: 'Needs you' })
  expect(goalRowStatus({ status: 'completed' })).toEqual({ tone: 'ok', label: 'Done' })
})

it('counts a goal checked only when the checks Ramu ran passed, and knows one closed with its thread', () => {
  const check = { command: 'pnpm test', output: '', at: 1 }
  expect(goalChecksPassed(goal())).toBe(false)
  expect(goalChecksPassed(goal({ verify: 'pnpm test', check: { ...check, ok: true } }))).toBe(true)
  expect(goalChecksPassed(goal({ verify: 'pnpm test', check: { ...check, ok: false } }))).toBe(false)
  // With a verification command, only that command counts, not the quick check.
  expect(goalChecksPassed(goal({ verify: 'pnpm test', quick: { ...check, ok: true } }))).toBe(false)
  expect(goalChecksPassed(goal({ quick: { ...check, ok: true } }))).toBe(true)
  expect(goalChecksPassed(goal({ quick: { ...check, ok: false, skipped: true } }))).toBe(false)
  expect(goalClosed(goal({ status: 'paused', closed: { at: 1, verified: false } }))).toBe(true)
  expect(goalContinues(goal({ status: 'paused', pausedBy: 'user', closed: { at: 1, verified: false } }))).toBe(false)
})
