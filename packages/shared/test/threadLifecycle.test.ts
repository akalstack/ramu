import { describe, expect, it } from 'vitest'
import {
  asksPerson,
  landedLine,
  lifecycleChip,
  nextAction,
  progressStep,
  threadLifecycle,
  type LifecycleFacts,
  type LifecycleGoal,
  type LifecycleTask,
} from '../src/chat/threadLifecycle'
import { threadStatus } from '../src/chat/threadStatus'
import type { TaskPullRequest } from '../src/types'

const idle: LifecycleTask = { status: 'idle', executionState: 'idle' }
const pr = (state: TaskPullRequest['state']): TaskPullRequest => ({
  repoId: 'r',
  number: 12,
  title: 'Fix',
  url: 'https://example.test/pr/12',
  state,
  draft: false,
  stage: 'review-required',
})
const verified: LifecycleFacts = { verified: { checks: ['pnpm test'] } }
const pushed: LifecycleFacts = { delivered: { via: 'pushed', commit: 'abc123', branch: 'ramu/fix' } }

/** The state table: each row is one transition, from the parts that decide it to the state and chip every surface shows. */
const table: {
  name: string
  task: LifecycleTask
  goal?: LifecycleGoal
  facts?: LifecycleFacts
  state: string
  chip: string
}[] = [
  { name: 'nothing sent yet', task: { status: 'idle' }, state: 'queued', chip: 'Queued' },
  {
    name: 'its start waits for room',
    task: { status: 'idle', hold: { kind: 'room', host: 'mac', position: 3, why: 'agents', running: 4, limit: 4 } },
    state: 'queued',
    chip: 'Waiting for room · {2}',
  },
  {
    name: 'its agent works',
    task: { status: 'running', executionState: 'running' },
    state: 'running',
    chip: 'Running',
  },
  {
    name: 'it works toward a goal being checked',
    task: { status: 'running', executionState: 'running' },
    goal: { status: 'active', verifying: true },
    state: 'running',
    chip: 'Verifying',
  },
  {
    name: 'it asks for approval',
    task: {
      status: 'needs-input',
      inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] },
    },
    state: 'waiting',
    chip: 'Approval needed',
  },
  { name: 'it waits for an answer', task: { status: 'needs-input' }, state: 'waiting', chip: 'Waiting on you' },
  {
    name: 'its turn ended while its checks run',
    task: { status: 'idle', helperSummary: { active: 2, waiting: 0, commands: 2, commandNames: ['pnpm test'] } },
    state: 'waiting',
    chip: 'Checks running · {0}',
  },
  {
    name: 'its next turn waits for room',
    task: { status: 'idle', executionState: 'idle', hold: { kind: 'room', host: 'mac', next: true } },
    state: 'waiting',
    chip: 'Next turn waits',
  },
  {
    name: 'every provider is at its limit',
    task: { ...idle, waitingUntil: 10 },
    state: 'waiting',
    chip: 'Limit reached',
  },
  {
    name: 'its goal is paused',
    task: idle,
    goal: { status: 'paused', pausedBy: 'user' },
    state: 'waiting',
    chip: 'Goal paused',
  },
  { name: 'it failed', task: { status: 'failed', executionState: 'failed' }, state: 'running', chip: 'Failed' },
  {
    name: 'the person stopped it',
    task: { status: 'idle', executionState: 'stopped' },
    state: 'running',
    chip: 'Stopped',
  },
  { name: 'it finished with nothing observed', task: idle, state: 'running', chip: 'Finished' },
  { name: 'its checks passed after the last change', task: idle, facts: verified, state: 'verified', chip: 'Verified' },
  {
    name: 'its pull request is open',
    task: { ...idle, pullRequest: pr('open') },
    facts: verified,
    state: 'delivered',
    chip: 'Delivered · PR #{0}',
  },
  {
    name: 'its pull request merged',
    task: { ...idle, pullRequest: pr('merged') },
    state: 'delivered',
    chip: 'Delivered · merged',
  },
  {
    name: 'it ended its turn on a follow-up',
    task: {
      ...idle,
      followUps: [{ id: 'f', note: 'Merge them.', threadIds: ['api', 'web'], reported: ['api'], createdAt: 0 }],
    },
    facts: pushed,
    state: 'waiting',
    chip: 'Waiting on another thread',
  },
  { name: 'its commits are on the remote', task: idle, facts: pushed, state: 'delivered', chip: 'Delivered · pushed' },
  {
    name: 'it is archived',
    task: { status: 'archived', pullRequest: pr('open') },
    state: 'archived',
    chip: 'Archived',
  },
]

describe('threadLifecycle', () => {
  it.each(table)('$name → $state', ({ task, goal, facts, state, chip }) => {
    const lifecycle = threadLifecycle(task, goal, facts)
    expect(lifecycle.state).toBe(state)
    expect(lifecycleChip(lifecycle).label).toBe(chip)
  })

  it('names what a waiting thread waits on, with its reference', () => {
    expect(
      threadLifecycle({
        status: 'idle',
        helperSummary: { active: 1, waiting: 0, commands: 1, commandNames: ['pnpm lint'] },
      }).waiting,
    ).toEqual({ on: 'checks', commands: 1, names: ['pnpm lint'] })
    expect(
      threadLifecycle({ status: 'needs-input', inputSummary: { count: 2, approvals: 0, connectors: 0, requests: [] } })
        .waiting,
    ).toEqual({ on: 'person', why: 'input', requests: 2 })
    expect(
      threadLifecycle({
        ...idle,
        followUps: [{ id: 'f', note: 'Merge them.', threadIds: ['api', 'web'], reported: ['api'], createdAt: 0 }],
      }).waiting,
    ).toEqual({ on: 'thread', threadId: 'web' })
  })

  it('keeps what the host observed whatever the state, so a client recomputing it keeps the link', () => {
    const running = threadLifecycle({ status: 'running', pullRequest: pr('open') }, null, verified)
    expect(running.state).toBe('running')
    expect(running.delivered).toEqual({ via: 'pull-request', url: 'https://example.test/pr/12', number: 12 })
    expect(running.verified).toEqual({ checks: ['pnpm test'] })
  })

  it('does not count an open pull request as delivered where the project lands work on main', () => {
    const landsOnMain: LifecycleFacts = { landsOnMain: true, undelivered: { commits: 2 } }
    const open = threadLifecycle({ ...idle, pullRequest: pr('open') }, null, landsOnMain)
    expect(open.state).not.toBe('delivered')
    expect(open.delivered).toBeUndefined()
    expect(nextAction(open, true)).toBe('deliver')
    // A client recomputing from the host's lifecycle keeps the rule, even from an older reading that kept the PR.
    expect(
      threadLifecycle({ ...idle, pullRequest: pr('open') }, null, { ...open, delivered: { via: 'pull-request' } })
        .state,
    ).not.toBe('delivered')
    // A merged pull request put the work on main.
    expect(threadLifecycle({ ...idle, pullRequest: pr('merged') }, null, landsOnMain).delivered?.via).toBe('merged')
  })

  it('does not count a closed pull request as delivered', () => {
    expect(threadLifecycle({ ...idle, pullRequest: pr('closed') }).state).toBe('running')
  })

  it('never reads checks the agent only claimed as verified: only the facts the host observed', () => {
    expect(threadLifecycle(idle, { status: 'completed' }).state).toBe('running')
  })
})

describe('delivery and waiting on another thread', () => {
  it('waits in its repository line to deliver, then names the step under way', () => {
    const queued = threadLifecycle({ ...idle, delivery: { position: 2, state: 'queued' } }, null, verified)
    expect(queued.waiting).toEqual({ on: 'delivery', position: 2 })
    expect(lifecycleChip(queued).label).toBe('In line to deliver · {2}')
    const landing = threadLifecycle({ ...idle, delivery: { position: 1, state: 'landing', step: 'regenerating' } })
    expect(lifecycleChip(landing)).toEqual({ label: 'Delivering · regenerating files', tone: 'running' })
    expect(progressStep(landing)).toBe('verified')
    expect(threadStatus({ ...idle, delivery: { position: 2, state: 'queued' } }, false)?.short).toBe(
      'In line to deliver · {2}',
    )
  })

  it('waits on the thread it waits to see delivered, by its title', () => {
    const lifecycle = threadLifecycle({ status: 'idle', waitsOn: { threadId: 'api', title: 'API' } })
    expect(lifecycle).toMatchObject({ state: 'waiting', waiting: { on: 'thread', threadId: 'api', title: 'API' } })
    expect(lifecycleChip(lifecycle).values).toEqual({ 0: 'API' })
  })

  it('says where work landed without a pull request', () => {
    const landed = threadLifecycle(idle, null, {
      delivered: { via: 'merged', commit: 'abcdef1234567', branch: 'main' },
    })
    expect(landed.state).toBe('delivered')
    expect(landedLine(landed.delivered)).toEqual({ label: 'Landed on {0} as {1}', values: { 0: 'main', 1: 'abcdef1' } })
    expect(landedLine(pushed.delivered)).toBeNull()
  })
})

describe('progress line and next action', () => {
  const finished = threadLifecycle(idle)
  it('offers the one next step for each state', () => {
    expect(
      nextAction(
        threadLifecycle({ ...idle, inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] } }),
        true,
      ),
    ).toBe('answer')
    // A blocked goal waits on a reply, which resumes it; one at its turn limit continues; a paused one resumes.
    expect(nextAction(threadLifecycle(idle, { status: 'blocked' }), true)).toBe('reply')
    expect(nextAction(threadLifecycle(idle, { status: 'turn-limit' }), true)).toBe('continue')
    expect(nextAction(threadLifecycle(idle, { status: 'paused', pausedBy: 'user' }), true)).toBe('resume')
    // The person's own pause is not asked of them: its chip is quiet, a blocked goal's is not.
    expect(asksPerson(threadLifecycle(idle, { status: 'paused', pausedBy: 'user' }).waiting)).toBe(false)
    expect(lifecycleChip(threadLifecycle(idle, { status: 'paused', pausedBy: 'user' })).tone).toBe('quiet')
    expect(asksPerson(threadLifecycle(idle, { status: 'blocked' }).waiting)).toBe(true)
    expect(nextAction(finished, true)).toBe('review')
    expect(nextAction(finished, false)).toBeNull()
    expect(nextAction(threadLifecycle(idle, null, verified), true)).toBe('deliver')
    expect(nextAction(threadLifecycle({ ...idle, pullRequest: pr('open') }), true)).toBe('open-pr')
    expect(nextAction(threadLifecycle(idle, null, pushed), true)).toBe('archive')
    expect(nextAction(threadLifecycle({ ...idle, delivery: { position: 1, state: 'queued' } }), true)).toBeNull()
    expect(nextAction(threadLifecycle({ status: 'running', executionState: 'running' }), true)).toBeNull()
  })

  it('offers Deliver while its branch holds commits its base does not, until it is in line or landed', () => {
    const undelivered: LifecycleFacts = { undelivered: { commits: 2 } }
    expect(nextAction(threadLifecycle(idle, null, undelivered), true)).toBe('deliver')
    // Pushed to its own branch is not delivered to main.
    expect(nextAction(threadLifecycle(idle, null, { ...pushed, ...undelivered }), true)).toBe('deliver')
    expect(
      nextAction(threadLifecycle({ ...idle, delivery: { position: 2, state: 'queued' } }, null, undelivered), true),
    ).toBeNull()
    const landed = threadLifecycle(idle, null, {
      ...undelivered,
      delivered: { via: 'merged', commit: 'abc1234', branch: 'main' },
    })
    expect(landed.undelivered).toBeUndefined()
    expect(nextAction(landed, true)).toBe('archive')
    expect(nextAction(threadLifecycle({ ...idle, pullRequest: pr('open') }, null, undelivered), true)).toBe('open-pr')
    expect(
      nextAction(threadLifecycle({ status: 'running', executionState: 'running' }, null, undelivered), true),
    ).toBeNull()
    expect(nextAction(threadLifecycle(idle), true)).toBe('review')
  })

  it('stands on running, verified or delivered', () => {
    expect(progressStep(finished)).toBe('running')
    expect(progressStep(threadLifecycle(idle, null, verified))).toBe('verified')
    expect(progressStep(threadLifecycle(idle, null, pushed))).toBe('delivered')
    expect(progressStep(threadLifecycle({ status: 'idle' }))).toBeNull()
  })
})

describe('threadStatus as a view of the lifecycle', () => {
  it('agrees with the lifecycle on every row of the table', () => {
    for (const row of table) {
      const lifecycle = threadLifecycle(row.task, row.goal, row.facts)
      const status = threadStatus(row.task, true, row.goal)
      if (lifecycle.state === 'waiting') expect(status?.kind).not.toBe('finished')
      if (lifecycle.outcome === 'failed') expect(status?.kind).toBe('failed')
      if (lifecycle.state === 'running' && !lifecycle.outcome)
        expect(['working', 'goal', 'verifying']).toContain(status?.kind)
    }
  })

  it('shows a finished result only while it is unread', () => {
    expect(threadStatus({ ...idle, pullRequest: pr('open') }, true)?.kind).toBe('finished')
    expect(threadStatus({ ...idle, pullRequest: pr('open') }, false)).toBeNull()
  })
})

it('reads a done thread without its goal: no goal at work, and nothing asked of the person', () => {
  for (const status of ['active', 'paused', 'blocked', 'turn-limit'] as const) {
    const lifecycle = threadLifecycle({ ...idle, doneAt: 1 }, { status })
    expect(lifecycle.goal).toBeUndefined()
    expect(lifecycle.waiting).toBeUndefined()
  }
  expect(threadLifecycle(idle, { status: 'paused', closed: { at: 1, verified: false } }).waiting).toBeUndefined()
})
