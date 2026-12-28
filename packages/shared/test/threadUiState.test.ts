import { describe, expect, it } from 'vitest'
import {
  asksPerson,
  goalResumable,
  lifecycleChip,
  threadLifecycle,
  threadUiState,
  type LifecycleGoal,
  type LifecycleTask,
  type ThreadUiState,
} from '../src/chat/threadLifecycle'
import { rowEmphasis } from '../src/chat/threadRowFact'
import { startedView } from '../src/chat/threadCard'
import { statusKind, threadStatus } from '../src/chat/threadStatus'
import { buildNeedsYou, type NeedsYouChat } from '../src/needsYou'
import { workGroup } from '../src/workGroups'

const task = (more: Partial<LifecycleTask> = {}): LifecycleTask => ({
  status: 'idle',
  executionState: 'idle',
  ...more,
})

const pullRequest = (checks: 'pending' | 'success'): LifecycleTask['pullRequest'] => ({
  repoId: 'repo',
  number: 7,
  title: 'Fix',
  url: 'https://example.com/o/r/pull/7',
  state: 'open',
  draft: false,
  stage: 'review-required',
  checks,
})

const asks = (approvals: number) => ({
  count: 1,
  approvals,
  connectors: 0,
  questions: 1 - approvals,
  other: 0,
  requests: [],
})

/** Every state, with what each surface draws: phone and desktop read these same functions. */
const CASES: {
  name: string
  task: LifecycleTask
  goal?: LifecycleGoal
  ui: ThreadUiState
  chip: string
  row: string | null
  group: ReturnType<typeof workGroup>
}[] = [
  {
    name: 'at work',
    task: task({ status: 'running' }),
    ui: 'running',
    chip: 'Running',
    row: 'Working',
    group: 'running',
  },
  {
    name: 'waiting on pull request checks',
    task: task({ pullRequest: pullRequest('pending') }),
    goal: { status: 'blocked', reason: 'CI is running' },
    ui: 'waiting-checks',
    chip: 'Waiting for checks',
    row: 'Waiting for checks',
    group: 'running',
  },
  {
    name: 'waiting on a usage limit',
    task: task({ waitingUntil: 1 }),
    ui: 'waiting-limit',
    chip: 'Limit reached',
    row: 'Limit reached',
    group: 'waiting',
  },
  {
    name: 'a question',
    task: task({ inputSummary: asks(0) }),
    goal: { status: 'blocked' },
    ui: 'needs-you',
    chip: 'Waiting on you',
    row: 'Needs input',
    group: 'needs-you',
  },
  {
    name: 'an approval',
    task: task({ inputSummary: asks(1) }),
    ui: 'needs-you',
    chip: 'Approval needed',
    row: 'Approval',
    group: 'needs-you',
  },
  {
    name: 'a blocked goal',
    task: task(),
    goal: { status: 'blocked', reason: 'No test database' },
    ui: 'blocked',
    chip: 'Blocked',
    row: 'Blocked',
    group: 'waiting',
  },
  {
    name: 'a paused goal',
    task: task(),
    goal: { status: 'paused', pausedBy: 'user' },
    ui: 'paused',
    chip: 'Paused',
    row: 'Paused',
    group: 'waiting',
  },
  {
    name: 'a goal waiting for checks',
    task: task(),
    goal: { status: 'active', waiting: { on: 'checks' } },
    ui: 'waiting-checks',
    chip: 'Waiting for checks',
    row: 'Waiting for checks',
    group: 'running',
  },
  {
    name: 'a goal waiting for a command',
    task: task(),
    goal: { status: 'active', waiting: { on: 'command' } },
    ui: 'waiting-checks',
    chip: 'Waiting for a command',
    row: 'Waiting for a command',
    group: 'running',
  },
  {
    name: 'a goal waiting for a thread',
    task: task(),
    goal: { status: 'active', waiting: { on: 'thread', title: 'Billing' } },
    ui: 'waiting',
    chip: 'Waiting for {0}',
    row: 'Waiting for {0}',
    group: 'waiting',
  },
  {
    name: 'a goal waiting for a time',
    task: task(),
    goal: { status: 'active', waiting: { on: 'time', until: 5 } },
    ui: 'waiting',
    chip: 'Waiting until {0}',
    row: 'Waiting until {0}',
    group: 'waiting',
  },
  { name: 'done', task: task(), ui: 'done', chip: 'Finished', row: null, group: 'idle' },
  { name: 'failed', task: task({ status: 'failed' }), ui: 'failed', chip: 'Failed', row: 'Failed', group: 'needs-you' },
]

describe.each(CASES)('$name', ({ task: thread, goal, ui, chip, row, group }) => {
  const lifecycle = threadLifecycle(thread, goal)
  const status = threadStatus(thread, false, goal)
  const needsYou = ui === 'needs-you'

  it('reads the same everywhere', () => {
    expect(threadUiState(lifecycle)).toBe(ui)
    expect(lifecycleChip(lifecycle).label).toBe(chip)
    expect(status?.short ?? null).toBe(row)
    expect(workGroup(thread, goal)).toBe(group)
    expect(goalResumable(lifecycle)).toBe(ui === 'blocked' || ui === 'paused')
  })

  it('counts as needing the person only for a question or approval, or a failure', () => {
    expect(asksPerson(lifecycle.waiting)).toBe(needsYou)
    expect(rowEmphasis(status) === 'needs-you').toBe(needsYou)
    expect(!!status && statusKind(status) === 'needs-you').toBe(needsYou)
    const chat: NeedsYouChat = {
      ...thread,
      id: 'host:task',
      computerId: 'host',
      taskId: 'task',
      lastActiveAt: 1,
      sessionId: 'session',
      ...(goal ? { goalState: goal } : {}),
    }
    const model = buildNeedsYou({ chats: [chat], now: 2 })
    // A failure is listed apart from what is asked, and a pull request of its own may be.
    expect(model.waiting.length).toBe(needsYou ? 1 : 0)
    expect(model.needsYou).toBe(needsYou || ui === 'failed' ? 1 : 0)
  })
})

it('says why a goal is blocked in the row summary and on a card', () => {
  const goal = { status: 'blocked', reason: 'No test database' } as const
  expect(threadStatus(task(), false, goal)).toMatchObject({ full: 'Blocked: {0}', values: { 0: 'No test database' } })
  const view = startedView({}, { ...task(), lifecycle: undefined } as never, goal, (text, values) =>
    text.replace('{0}', String(values?.[0] ?? '')),
  )
  expect(view).toMatchObject({ phase: 'blocked', reason: 'Blocked: No test database', ongoing: false })
})

it('stops waiting for checks once they finish, and never for a reviewed pull request', () => {
  const goal = { status: 'blocked' } as const
  expect(threadLifecycle(task({ pullRequest: pullRequest('success') }), goal).waiting).toMatchObject({
    why: 'goal-blocked',
  })
  const reviewing = task({ pullRequest: { ...pullRequest('pending')!, role: 'reviewer' } })
  expect(threadLifecycle(reviewing, goal).waiting).toMatchObject({ why: 'goal-blocked' })
})

it('does not look busy while waiting on pull request checks', () => {
  const goal = { status: 'blocked', reason: 'CI is running' } as const
  const thread = task({ pullRequest: pullRequest('pending') })
  const lifecycle = threadLifecycle(thread, goal)
  const status = threadStatus(thread, false, goal)
  expect(lifecycleChip(lifecycle)).toEqual({ label: 'Waiting for checks', tone: 'quiet' })
  expect(status).toEqual({ kind: 'waiting', short: 'Waiting for checks', full: 'Waiting for checks' })
  expect(statusKind(status!)).toBe('idle')
  expect(rowEmphasis(status)).toBe('held')
})

it('shows an active goal resting on a pending pull request as waiting on checks, not running', () => {
  const lifecycle = threadLifecycle(task({ pullRequest: pullRequest('pending') }), { status: 'active' })
  expect(lifecycle.state).toBe('waiting')
  expect(lifecycle.waiting).toEqual({ on: 'checks', commands: 0, pullRequest: 7 })
})
