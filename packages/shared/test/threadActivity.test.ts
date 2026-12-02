import { expect, it } from 'vitest'
import type { AgentEvent, AgentTask } from '../src/types'
import { latestTasks, effectiveStatus } from '../src/chat/agentTasks'
import {
  helperActions,
  helperCounts,
  helperElapsed,
  helperGroups,
  helperMessageNotice,
  helperRoster,
  helperIdentity,
  helperStatusLabel,
} from '../src/chat/helperPresentation'
import { goalActivityLabel, threadActivity } from '../src/chat/threadActivity'
const task = (agentId: string, status: AgentTask['status'] = 'running', extra: Partial<AgentTask> = {}): AgentTask => ({
  agentId,
  name: agentId,
  status,
  ...extra,
})
const event = (t: AgentTask): AgentEvent => ({ ...t, kind: 'agent' })
it('preserves verification and turn-limit context without inventing an input request', () => {
  const base = {
    connected: true,
    working: false,
    helpers: [],
    advisors: [],
    requests: [],
    providerWait: false,
    queue: 0,
  }
  for (const goal of ['verifying', 'turn-limit'] as const) {
    expect(threadActivity({ ...base, goal })).toMatchObject({ primary: 'goal', goalState: goal, requestIds: [] })
  }
  expect(goalActivityLabel('verifying')).toBe('Verifying goal')
  expect(goalActivityLabel('turn-limit')).toBe('Goal turn limit reached')
})
it('keeps parent-idle helpers active, preserves stopped, and only permits reported capabilities on a connected host', () => {
  expect(effectiveStatus(task('a', 'running', { background: true }), false)).toBe('running')
  expect(helperCounts([task('a'), task('b', 'stopped'), task('c', 'failed'), task('d', 'completed')])).toMatchObject({
    active: 1,
    stopped: 1,
    failed: 1,
    completed: 1,
  })
  expect(helperActions(task('a'), true)).toEqual({ canMessage: false, canStop: false })
  expect(helperActions(task('a', 'running', { canMessage: true, canStop: true }), false)).toEqual({
    canMessage: false,
    canStop: false,
  })
  expect(helperActions(task('a', 'running', { canMessage: true, canStop: true }), true)).toEqual({
    canMessage: true,
    canStop: true,
  })
  expect(helperIdentity('a', 's', 'h')).not.toBe(helperIdentity('b', 's', 'h'))
})
it('ignores late progress after terminal state and accepts an explicit later resume', () => {
  const ended = task('a', 'completed', { endedAt: 20, summary: 'done' })
  expect(latestTasks([event(ended), event(task('a'))])[0]).toMatchObject({ status: 'completed', summary: 'done' })
  expect(latestTasks([event(ended), event(task('a', 'running', { resumedAt: 21 }))])[0]?.status).toBe('running')
  expect(latestTasks([event(ended), event(task('a', 'running', { resumedAt: 19 }))])[0]?.status).toBe('completed')
})
it('selects the current turn and earlier active helpers, separates advisor/history and keeps launch membership', () => {
  const events: AgentEvent[] = [
    { kind: 'user', text: 'first' },
    event(task('older-active')),
    event(task('old', 'completed')),
    { kind: 'user', text: 'second' },
    event(task('new', 'completed')),
    event(task('advice', 'running', { taskType: 'advisor' })),
  ]
  const model = helperGroups(events)
  expect(model.selected.map((t) => t.agentId)).toEqual(['older-active', 'new'])
  expect(model.advisors.map((t) => t.agentId)).toEqual(['advice'])
  expect(model.history.map((t) => t.agentId)).toEqual(['old'])
  expect(model.groups.find((g) => g.tasks.some((t) => t.agentId === 'old'))?.anchor).toBe(0)
  expect(helperGroups([...events, { kind: 'user', text: 'third' }]).selected.map((t) => t.agentId)).toEqual([
    'older-active',
  ])
})
it('marks recovered unknown launches as earlier activity and does not count their old process as active', () => {
  const events: AgentEvent[] = [
    { kind: 'user', text: 'request' },
    event(task('recovered', 'running', { recovered: true })),
  ]
  expect(helperGroups(events).groups[0]?.anchor).toBeNull()
  expect(helperGroups(events).selected).toEqual([])
  expect(helperStatusLabel(task('r', 'running', { recovered: true }))).toBe('Recovered activity')
  expect(helperElapsed(task('a', 'completed', { startedAt: 0, endedAt: 100 }), 900)).toBe(100)
  expect(helperElapsed(task('a', 'completed'), 900)).toBeNull()
})
it('prioritizes delivery, input and provider waits without dropping other actions, and settles completely', () => {
  const input = {
    connected: false,
    working: false,
    helpers: [task('a')],
    advisors: [],
    requests: [{ id: 'q', kind: 'permission' as const }],
    providerWait: true,
    queue: 2,
  }
  expect(threadActivity(input)).toMatchObject({
    primary: 'connection',
    secondary: ['input', 'provider', 'helpers', 'queue'],
    requestIds: ['q'],
    stale: true,
  })
  expect(threadActivity({ ...input, connected: true }).primary).toBe('input')
  expect(threadActivity({ ...input, connected: true, requests: [] }).primary).toBe('provider')
  expect(threadActivity({ ...input, connected: true, requests: [], providerWait: false }).primary).toBe('helpers')
  expect(
    threadActivity({ ...input, connected: true, requests: [], providerWait: false, helpers: [], queue: 0 }).primary,
  ).toBeNull()
})

it('says why a helper takes no messages, and offers the next step where there is one', () => {
  const notice = (extra: Partial<AgentTask>) => helperMessageNotice(task('a', 'completed', extra))
  expect(notice({ taskType: 'advisor', canMessage: true })).toEqual({
    reason: 'advisor',
    text: 'The advisor answers the thread’s agent and does not take messages.',
  })
  expect(notice({ taskType: 'local_bash' })).toMatchObject({ reason: 'command' })
  expect(notice({ taskType: 'local_bash' }).action).toBeUndefined()
  expect(notice({ recovered: true, canMessage: true })).toMatchObject({
    reason: 'recovered',
    action: 'Open main thread',
  })
  // One that takes messages lacks only the connection.
  expect(notice({ canMessage: true })).toEqual({
    reason: 'offline',
    text: 'Reconnect to message this agent.',
    action: 'Reconnect',
  })
  expect(notice({})).toEqual({ reason: 'unsupported', text: 'This agent does not support direct messages.' })
})

it('lists a long agent history as the agents at work, the five newest finished, and the rest as earlier', () => {
  const finished = Array.from({ length: 8 }, (_, index) => task(`done${index}`, 'completed', { endedAt: index * 10 }))
  const roster = helperRoster([
    ...finished,
    task('busy'),
    task('asking', 'running', { waitingFor: 'input' }),
    task('advice', 'running', { taskType: 'advisor' }),
    task('server', 'running', { taskType: 'local_bash' }),
  ])
  // One waiting on the person leads; advisors and background commands have chips of their own.
  expect(roster.running.map((t) => t.agentId)).toEqual(['asking', 'busy'])
  expect(roster.recent.map((t) => t.agentId)).toEqual(['done7', 'done6', 'done5', 'done4', 'done3'])
  expect(roster.earlier.map((t) => t.agentId)).toEqual(['done2', 'done1', 'done0'])
  // The chip counts the agents at work, and every agent once none is.
  expect(roster.chip).toEqual({ text: '{0} running', count: 2 })
  expect(helperRoster(finished).chip).toEqual({ text: '{0} agents', count: 8 })
  // Without times, the later in the thread the newer.
  expect(helperRoster([task('a', 'stopped'), task('b', 'failed')], 1).recent.map((t) => t.agentId)).toEqual(['b'])
})
