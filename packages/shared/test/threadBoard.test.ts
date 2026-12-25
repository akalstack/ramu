import { describe, expect, it } from 'vitest'
import {
  chatOfThread,
  threadBoard,
  threadBoardGroup,
  threadBoardStatus,
  type PlacedThread,
} from '../src/chat/threadBoard'
import { NO_PROJECT, type Task } from '../src/types/workspace'

const ASKS = { count: 1, approvals: 0, connectors: 0, requests: [] }
const pr = (patch: object = {}) =>
  ({
    repoId: 'r',
    number: 4,
    title: 'x',
    url: 'u',
    state: 'open',
    draft: false,
    stage: 'ready',
    ...patch,
  }) as NonNullable<Task['pullRequest']>
const thread = (id: string, patch: Partial<Task> = {}): Task =>
  ({
    id,
    projectId: 'p',
    title: id,
    status: 'idle',
    executionState: 'idle',
    waitingUntil: null,
    createdAt: 1,
    lastActiveAt: 1,
    ...patch,
  }) as Task
const group = (patch: Partial<Task>) => threadBoardGroup(thread('t', patch))

describe('threadBoardGroup', () => {
  it('puts a question, an approval and a failure under Needs you, whatever else is true of the thread', () => {
    expect(group({ status: 'needs-input', inputSummary: ASKS })).toBe('needs-you')
    expect(group({ status: 'needs-input', inputSummary: { ...ASKS, approvals: 1 }, pullRequest: pr() })).toBe(
      'needs-you',
    )
    expect(group({ status: 'failed', executionState: 'failed' })).toBe('needs-you')
  })

  it('puts running threads and those waiting in line under Working', () => {
    expect(group({ status: 'running', executionState: 'running' })).toBe('working')
    expect(group({ hold: { kind: 'room', host: 'mac', position: 2 } })).toBe('working')
    expect(group({ waitingUntil: Date.now() + 60_000 })).toBe('working')
    expect(group({ waitingOn: [{ threadId: 'o', title: 'Other', state: 'working' }] as Task['waitingOn'] })).toBe(
      'working',
    )
    expect(group({ status: 'running', executionState: 'running', pullRequest: pr({ merging: 'queued' }) })).toBe(
      'working',
    )
  })

  it('puts an open pull request under Ready for review, and one that merges by itself under Merging', () => {
    expect(group({ pullRequest: pr() })).toBe('review')
    expect(group({ pullRequest: pr({ merging: 'refused' }) })).toBe('review')
    expect(group({ pullRequest: pr({ merging: 'queued' }) })).toBe('merging')
    expect(group({ pullRequest: pr({ merging: 'auto', checks: 'pending' }) })).toBe('merging')
    expect(group({ pullRequest: pr({ merging: 'auto', others: [pr({ number: 5 })] }) })).toBe('review')
  })

  it('counts a pull request the thread only reviews while its review waits to be sent', () => {
    expect(group({ pullRequest: pr({ role: 'reviewer' }) })).toBe('done')
    expect(group({ pullRequest: pr({ role: 'reviewer', prepared: { kind: 'review' } }) })).toBe('review')
  })

  it('keeps an auto-merge under Merging while its goal only waits for the checks', () => {
    const goalState = { status: 'active' } as Task['goalState']
    expect(group({ goalState, pullRequest: pr({ merging: 'auto', checks: 'pending' }) })).toBe('merging')
    expect(group({ goalState, pullRequest: pr({ checks: 'pending' }) })).toBe('working')
  })

  it('puts finished, merged and marked-done threads under Done, also with a pull request still open', () => {
    expect(group({})).toBe('done')
    expect(group({ pullRequest: pr({ state: 'merged' }) })).toBe('done')
    expect(group({ doneAt: 5, pullRequest: pr() })).toBe('done')
    expect(group({ doneAt: 5, status: 'running', executionState: 'running' })).toBe('working')
  })

  it('puts what was stopped, paused or never started under Idle', () => {
    expect(group({ executionState: 'stopped' })).toBe('idle')
    expect(group({ queueHeld: true })).toBe('idle')
    expect(group({ goalState: { status: 'paused' } as Task['goalState'] })).toBe('idle')
    expect(group({ executionState: undefined })).toBe('idle')
  })

  it('lists no archived thread', () => {
    expect(group({ status: 'archived' })).toBe(null)
  })
})

describe('threadBoard', () => {
  const running = (id: string, createdAt: number, lastActiveAt = 1) =>
    thread(id, { status: 'running', executionState: 'running', createdAt, lastActiveAt })

  it('orders the groups, leaves empty ones out and lists each thread once', () => {
    const tasks = [
      thread('done'),
      thread('stopped', { executionState: 'stopped' }),
      thread('merging', { pullRequest: pr({ merging: 'auto' }) }),
      running('running', 1),
      thread('asks', { status: 'needs-input', inputSummary: ASKS }),
      thread('gone', { status: 'archived' }),
    ]
    const board = threadBoard(tasks)
    expect(board.map((section) => section.group)).toEqual(['needs-you', 'working', 'merging', 'idle', 'done'])
    expect(board.flatMap((section) => section.threads.map((task) => task.id)).sort()).toEqual(
      ['asks', 'done', 'merging', 'running', 'stopped'].sort(),
    )
  })

  it('keeps work in the order it was started, with the line after it by place', () => {
    const held = (id: string, position: number) => thread(id, { hold: { kind: 'room', host: 'mac', position } })
    const board = threadBoard([held('second', 2), running('b', 2, 9), held('first', 1), running('a', 1, 1)])
    expect(board[0]!.threads.map((task) => task.id)).toEqual(['a', 'b', 'first', 'second'])
  })

  it('says in a chat row what the list shows', () => {
    const asks = thread('asks', { status: 'needs-input', inputSummary: ASKS })
    const status = (...tasks: Task[]) => threadBoardStatus(threadBoard(tasks)).map((part) => part.text)
    expect(status(running('a', 1), running('b', 2), asks, thread('r', { pullRequest: pr() }))).toEqual([
      '{0} working',
      '1 needs you',
    ])
    expect(status(thread('r', { pullRequest: pr() }), thread('d'))).toEqual(['{0} to review'])
    expect(status(thread('d'))).toEqual([])
  })
})

describe('chatOfThread', () => {
  const chat = thread('chat', { projectId: NO_PROJECT, channel: { id: 'ramu-chat', name: 'Chat', inApp: true } })
  const from = (taskId: string) => ({ startedFrom: { groupId: 'g', taskId, title: taskId } })
  const all: PlacedThread<Task>[] = [
    { host: 'mac', task: { ...chat, startedElsewhere: ['far'] } },
    { host: 'mac', task: thread('child', from('chat')) },
    { host: 'mac', task: thread('grandchild', from('child')) },
    { host: 'mac', task: thread('mine') },
    { host: 'mac', task: thread('loop', from('loop')) },
    { host: 'linux', task: thread('far', { startedFrom: { groupId: 'g', title: 'Chat', host: 'mac' } as never }) },
  ]
  const of = (id: string) =>
    chatOfThread(
      all.find((entry) => entry.task.id === id)!,
      (host, taskId) => all.find((entry) => entry.host === host && entry.task.id === taskId)?.task,
      (taskId) => all.find((entry) => entry.task.startedElsewhere?.includes(taskId)),
    )
  it('finds the chat above a thread, through other threads and from another host', () => {
    expect(of('child')?.task.id).toBe('chat')
    expect(of('grandchild')?.task.id).toBe('chat')
    expect(of('far')).toMatchObject({ host: 'mac', task: { id: 'chat' } })
  })
  it('has none for a chat, a thread of the person’s own, or threads that only name each other', () => {
    expect(of('chat')).toBe(null)
    expect(of('mine')).toBe(null)
    expect(of('loop')).toBe(null)
  })
})
