import { expect, it } from 'vitest'
import { goalContinues, goalHold, goalReason, goalRowStatus, goalState, isLimitHold } from '../src/chat/goalHold'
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

it('summarizes a pinned goal row without turn 0 or pips, showing limits and states clearly', () => {
  expect(goalRowStatus({ status: 'active', turns: 0 }, 10)).toEqual({
    tone: 'run',
    progress: null,
    label: 'Limit {0}',
    values: { 0: 10 },
  })
  expect(goalRowStatus({ status: 'active', turns: 0 }, null)).toEqual({
    tone: 'run',
    progress: null,
    label: 'Active',
  })
  expect(goalRowStatus({ status: 'active', turns: 4 }, 20)).toEqual({
    tone: 'run',
    progress: 0.2,
    label: 'turn {0} of {1}',
    values: { 0: 4, 1: 20 },
  })
  expect(goalRowStatus({ status: 'active', turns: 2 }, null)).toEqual({
    tone: 'run',
    progress: null,
    label: 'turn {0}',
    values: { 0: 2 },
  })
  expect(goalRowStatus({ status: 'paused', turns: 0 }, 10)).toEqual({
    tone: 'idle',
    progress: null,
    label: 'Paused',
    turns: undefined,
  })
  expect(goalRowStatus({ status: 'paused', pausedBy: 'provider-limit', turns: 3 }, 10)).toEqual({
    tone: 'need',
    progress: 0.3,
    label: 'Limit reached',
    turns: { label: 'turn {0} of {1}', values: { 0: 3, 1: 10 } },
  })
  expect(goalRowStatus({ status: 'blocked', turns: 2 }, 10)).toEqual({
    tone: 'need',
    progress: 0.2,
    label: 'Needs input',
    turns: { label: 'turn {0} of {1}', values: { 0: 2, 1: 10 } },
  })
  expect(goalRowStatus({ status: 'turn-limit', turns: 10 }, 10)).toEqual({
    tone: 'need',
    progress: 1,
    label: 'Turn limit',
    turns: { label: 'turn {0} of {1}', values: { 0: 10, 1: 10 } },
  })
  expect(goalRowStatus({ status: 'completed', turns: 2 }, null)).toEqual({
    tone: 'ok',
    progress: 1,
    label: 'Done',
    turns: { label: 'turn {0}', values: { 0: 2 } },
  })
})
