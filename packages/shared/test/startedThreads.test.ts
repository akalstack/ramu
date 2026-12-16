import { describe, expect, it } from 'vitest'
import {
  startedChip,
  startedCounts,
  startedGroup,
  startedSplit,
  startedThreads,
  startedWait,
} from '../src/chat/startedThreads'
import type { Task } from '../src/types/workspace'

type Started = Parameters<typeof startedThreads>[1][number]

const ASKS = { count: 1, approvals: 0, connectors: 0, requests: [] }

const thread = (id: string, patch: Partial<Task> = {}): Started => ({
  id,
  status: 'idle',
  waitingUntil: null,
  createdAt: Number(id.replace(/\D/g, '')) || 1,
  startedFrom: { groupId: 'g', taskId: 'chat', title: 'Chat' },
  ...patch,
})

describe('startedGroup', () => {
  it('reads a running thread as working and one asking for input as needing the person', () => {
    expect(startedGroup(thread('a', { status: 'running', executionState: 'running' }))).toBe('working')
    expect(startedGroup(thread('b', { status: 'needs-input', inputSummary: ASKS }))).toBe('needs-you')
  })

  it('reads a thread waiting for room as waiting its turn, not working', () => {
    expect(startedGroup(thread('a', { status: 'idle', hold: { kind: 'room', host: 'computer' } }))).toBe('waiting')
  })

  it('reads finished, delivered and marked-done threads as done', () => {
    expect(startedGroup(thread('a', { status: 'ready-for-review', executionState: 'idle' }))).toBe('done')
    expect(
      startedGroup(
        thread('b', { status: 'idle', pullRequest: { number: 4, url: 'u', state: 'merged' } as Task['pullRequest'] }),
      ),
    ).toBe('done')
    expect(startedGroup(thread('c', { status: 'running', doneAt: 5 }))).toBe('done')
  })
})

describe('startedThreads', () => {
  it('lists only threads the given thread started, not archived, working first and done apart', () => {
    const tasks = [
      thread('t1', { status: 'needs-input', inputSummary: ASKS }),
      thread('t2', { status: 'ready-for-review', executionState: 'idle' }),
      thread('t3', { status: 'running', executionState: 'running' }),
      thread('t4', { status: 'archived' }),
      thread('t5', {
        status: 'running',
        executionState: 'running',
        startedFrom: { groupId: 'g', taskId: 'other', title: null },
      }),
      thread('t6', {
        status: 'running',
        executionState: 'running',
        startedFrom: { groupId: 'g', taskId: 'chat', title: null, host: 'mini' },
      }),
      thread('t7', { status: 'running', executionState: 'running' }),
    ]
    const { open, done } = startedThreads('chat', tasks)
    expect(open.map((entry) => [entry.task.id, entry.group])).toEqual([
      ['t3', 'working'],
      ['t7', 'working'],
      ['t1', 'needs-you'],
    ])
    expect(done.map((task) => task.id)).toEqual(['t2'])
  })

  it('reads each thread with the goal the device holds for it', () => {
    const idle = thread('t1', { status: 'idle' })
    const { open } = startedThreads('chat', [idle], () => ({ status: 'active' }))
    expect(open[0]?.group).toBe('working')
  })
})

describe('working, waiting and needs-you counts', () => {
  it('splits open threads into working, waiting and needs you, in that order, leaving empty parts out', () => {
    const counts = startedCounts([
      { group: 'working' },
      { group: 'working' },
      ...Array.from({ length: 6 }, () => ({ group: 'waiting' as const })),
      { group: 'needs-you' },
      { group: 'idle' },
    ])
    expect(counts).toEqual({ working: 2, waiting: 6, needsYou: 1 })
    expect(startedSplit(counts)).toEqual([
      { kind: 'working', text: '{0} working', values: { '0': 2 } },
      { kind: 'waiting', text: '{0} waiting', values: { '0': 6 } },
      { kind: 'needs-you', text: '1 needs you', values: {} },
    ])
    expect(startedSplit({ working: 0, waiting: 3, needsYou: 0 }).map((entry) => entry.kind)).toEqual(['waiting'])
  })

  it('puts the most urgent part on the chip with how many the rest hold', () => {
    expect(startedChip({ working: 2, waiting: 6, needsYou: 0 })).toEqual({
      part: { kind: 'working', text: '{0} working', values: { '0': 2 } },
      more: 6,
    })
    expect(startedChip({ working: 2, waiting: 6, needsYou: 2 })?.part).toEqual({
      kind: 'needs-you',
      text: '{0} need you',
      values: { '0': 2 },
    })
    expect(startedChip({ working: 0, waiting: 4, needsYou: 0 })).toMatchObject({ part: { kind: 'waiting' }, more: 0 })
    expect(startedChip({ working: 0, waiting: 0, needsYou: 0 })).toBeNull()
  })

  it('says what a waiting thread waits for', () => {
    expect(startedWait(thread('a', { hold: { kind: 'room', host: 'computer' } }))).toBe('room')
    expect(startedWait(thread('b', { status: 'needs-input', inputSummary: ASKS, executionState: 'idle' }))).toBe(
      'person',
    )
  })
})
