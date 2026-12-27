import { describe, expect, it } from 'vitest'
import { startedGroup, startedThreads } from '../src/chat/startedThreads'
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

  it('reads as done only a thread marked done, not one that finished or whose work was delivered', () => {
    expect(startedGroup(thread('a', { status: 'ready-for-review', executionState: 'idle' }))).toBe('finished')
    expect(
      startedGroup(
        thread('b', { status: 'idle', pullRequest: { number: 4, url: 'u', state: 'merged' } as Task['pullRequest'] }),
      ),
    ).toBe('finished')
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
      thread('t8', { status: 'ready-for-review', executionState: 'idle', doneAt: 5 }),
    ]
    const { open, done } = startedThreads('chat', tasks)
    expect(open.map((entry) => [entry.task.id, entry.group])).toEqual([
      ['t3', 'working'],
      ['t7', 'working'],
      ['t1', 'needs-you'],
      ['t2', 'finished'],
    ])
    expect(done.map((task) => task.id)).toEqual(['t8'])
  })

  it('reads each thread with the goal the device holds for it', () => {
    const idle = thread('t1', { status: 'idle' })
    const { open } = startedThreads('chat', [idle], () => ({ status: 'active' }))
    expect(open[0]?.group).toBe('working')
  })
})
