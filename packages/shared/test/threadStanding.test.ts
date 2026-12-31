import { describe, expect, it } from 'vitest'
import { threadBoardGroup, threadBoardTotals, threadBoard, type ThreadBoardGroup } from '../src/chat/threadBoard'
import { lifecycleChip, threadLifecycle, type LifecycleTone } from '../src/chat/threadLifecycle'
import { rowEmphasis, threadRowState, type RowState } from '../src/chat/threadRowFact'
import { threadStanding, threadStatus, type ThreadStanding } from '../src/chat/threadStatus'
import type { Task, ThreadHold } from '../src/types/workspace'

const NOW = Date.now()
const OLD = NOW - 5 * 60_000
const task = (patch: Partial<Task> = {}): Task =>
  ({
    id: 't',
    projectId: 'p',
    title: 't',
    status: 'idle',
    executionState: 'idle',
    waitingUntil: null,
    createdAt: 1,
    lastActiveAt: 1,
    ...patch,
  }) as Task
const goal = (patch: object) => ({ goalState: { objective: 'x', sessionId: 's', ...patch } as Task['goalState'] })
const running = { status: 'running', executionState: 'running' } as const
const command: ThreadHold = {
  kind: 'command',
  commands: [{ id: 'q', command: 'pnpm test', ahead: 0, toolUseId: 'c' }],
  why: 'memory',
  since: OLD,
  running: 1,
  limit: 1,
}
const waited = (state: string) => ({ waitingOn: [{ threadId: 'o', title: 'Other', state }] as Task['waitingOn'] })
const asks = { count: 1, approvals: 1, connectors: 0, requests: [] }

/** Every wait there is: how the thread stands, its group, the colour of its state, its row's mark and its count. */
const STATES: [
  name: string,
  patch: Partial<Task>,
  standing: ThreadStanding,
  group: ThreadBoardGroup,
  tone: LifecycleTone,
  mark: RowState | null,
  count: string | null,
][] = [
  ['its agent works', running, 'working', 'working', 'running', 'running', '{0} working'],
  [
    'a helper works after its turn',
    { helperSummary: { active: 1, waiting: 0 } },
    'working',
    'working',
    'running',
    'running',
    '{0} working',
  ],
  [
    'a command it waits on runs',
    { helperSummary: { active: 1, waiting: 0, commands: 1 } },
    'working',
    'working',
    'running',
    'running',
    '{0} working',
  ],
  [
    'its goal waits for a command that runs here',
    goal({ status: 'active', waiting: { on: 'command' } }),
    'working',
    'working',
    'running',
    'running',
    '{0} working',
  ],
  ['a usage limit', { waitingUntil: NOW }, 'waiting', 'waiting', 'quiet', 'held', '{0} waiting'],
  [
    'its goal stands at a usage limit',
    goal({ status: 'paused', pausedBy: 'provider-limit' }),
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  [
    'room to start',
    { hold: { kind: 'room', host: 'mac', why: 'memory', position: 1, since: OLD }, executionState: undefined },
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  [
    'room for its next turn',
    { hold: { kind: 'room', host: 'mac', next: true, why: 'memory', position: 1, since: OLD } },
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  [
    'its only command waits for memory',
    { ...running, hold: command, turnPaused: { ms: 0, since: OLD, why: 'room' } },
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  [
    'a command waits for memory while others run',
    { ...running, hold: command, turnPaused: null },
    'working',
    'working',
    'running',
    'running',
    '{0} working',
  ],
  [
    'its commands are paused to free memory',
    { ...running, hold: { kind: 'room', host: 'mac', paused: { commands: 1, why: 'memory', since: OLD } } },
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  [
    'its turn on the screen',
    { ...running, hold: { kind: 'screen', position: 2 } },
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  [
    'its turn in an app',
    { ...running, hold: { kind: 'app', app: 'Notes', position: 2 } },
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  ['a thread it started', waited('working'), 'waiting', 'waiting', 'quiet', 'held', '{0} waiting'],
  [
    'a thread it starts after',
    { waitsOn: { threadId: 'o', title: 'Other' } },
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  [
    'its goal waits for a time',
    goal({ status: 'active', waiting: { on: 'time', until: NOW } }),
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  [
    'its goal waits for checks elsewhere',
    goal({ status: 'active', waiting: { on: 'checks', pullRequest: 7 } }),
    'waiting',
    'waiting',
    'quiet',
    'held',
    '{0} waiting',
  ],
  ['a blocked goal', goal({ status: 'blocked' }), 'blocked', 'waiting', 'person', null, '{0} waiting'],
  ['a goal the person paused', goal({ status: 'paused', pausedBy: 'user' }), 'paused', 'idle', 'quiet', null, null],
  ['its project is paused', { paused: true }, 'paused', 'idle', 'quiet', null, null],
  ['its messages are held', { queueHeld: true }, 'paused', 'idle', 'quiet', null, null],
  [
    'an approval',
    { status: 'needs-input', inputSummary: asks } as Partial<Task>,
    'needs-you',
    'needs-you',
    'person',
    'needs-you',
    '1 needs you',
  ],
  [
    'the goal’s turn limit',
    goal({ status: 'turn-limit' }),
    'needs-you',
    'needs-you',
    'person',
    'needs-you',
    '1 needs you',
  ],
  [
    'it failed',
    { status: 'failed', executionState: 'failed' },
    'needs-you',
    'needs-you',
    'bad',
    'failed',
    '1 needs you',
  ],
  ['the person stopped it', { executionState: 'stopped' }, 'resting', 'idle', 'quiet', null, null],
  ['it finished', {}, 'resting', 'finished', 'quiet', null, null],
]

describe.each(STATES)('%s', (_name, patch, standing, group, tone, mark, count) => {
  const thread = task(patch)
  const status = threadStatus(thread, false, thread.goalState)

  it('has one standing, group, colour, mark and count', () => {
    expect(threadStanding(thread, thread.goalState)).toBe(standing)
    expect(threadBoardGroup(thread)).toBe(group)
    expect(lifecycleChip(threadLifecycle(thread, thread.goalState)).tone).toBe(tone)
    expect(threadRowState({ status, done: false })).toBe(mark)
    expect(threadBoardTotals(threadBoard([thread]))[0]?.text ?? null).toBe(count)
  })

  it('has the colour of work only while something of it runs', () => {
    expect(rowEmphasis(status) === 'ongoing').toBe(standing === 'working')
  })
})

describe('a turn that only waits on remote work', () => {
  const remote = { ...running, step: { label: 'x', remote: { kind: 'ci' } } as unknown as Task['step'] }

  it('waits, unless a helper of it works', () => {
    expect(threadBoardGroup(task(remote))).toBe('waiting')
    expect(threadBoardGroup(task({ ...remote, helperSummary: { active: 1, waiting: 0 } }))).toBe('working')
  })
})

describe('a command waiting for memory', () => {
  const held = (since: number, more: Partial<Task> = {}) =>
    threadBoardGroup(
      task({ ...running, hold: { ...command, since }, turnPaused: { ms: 0, since, why: 'room' }, ...more }),
    )

  it('reads as work until its wait has lasted', () => {
    expect(held(Date.now() - 500)).toBe('working')
    expect(held(Date.now() - 4000)).toBe('waiting')
  })

  it('counts from when the turn stood still, however long the command was in line before', () => {
    expect(held(OLD, { turnPaused: { ms: 0, since: Date.now() - 500, why: 'room' } })).toBe('working')
  })

  it('is read by the helpers at work on a host that does not say when a turn stands still', () => {
    const { turnPaused: _, ...older } = task({ ...running, hold: command })
    expect(threadBoardGroup(older as Task)).toBe('waiting')
    expect(threadBoardGroup({ ...older, helperSummary: { active: 1, waiting: 0 } } as Task)).toBe('working')
  })

  it('waits after the turn ended too, while the command in line is all the agent waits on', () => {
    const ended = (active: number, commands: number) =>
      threadBoardGroup(task({ hold: command, helperSummary: { active, waiting: 0, commands } }))
    expect(ended(1, 1)).toBe('waiting')
    expect(ended(2, 2)).toBe('working')
    expect(ended(2, 1)).toBe('working')
  })
})

it('says a dropped connection as one, never as a limit', () => {
  const status = threadStatus(task({ waitingUntil: NOW, waitingWhy: 'network' }), false)
  expect(status).toMatchObject({ kind: 'waiting', short: 'Connection lost' })
})
