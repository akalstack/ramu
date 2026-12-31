import { describe, expect, it } from 'vitest'
import {
  chatRowStands,
  standingCounts,
  summaryThreads,
  threadBoard,
  threadBoardCounts,
  threadBoardGroup,
  threadBoardStatus,
  threadBoardTotals,
} from '../src/chat/threadBoard'
import type { Task } from '../src/types/workspace'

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

  it('puts only what runs now under Working, and what goes on by itself later under Waiting', () => {
    expect(group({ status: 'running', executionState: 'running' })).toBe('working')
    expect(group({ hold: { kind: 'room', host: 'mac', position: 2 } })).toBe('waiting')
    expect(group({ waitingUntil: Date.now() + 60_000 })).toBe('waiting')
    expect(group({ waitingOn: [{ threadId: 'o', title: 'Other', state: 'working' }] as Task['waitingOn'] })).toBe(
      'waiting',
    )
    expect(group({ status: 'running', executionState: 'running', pullRequest: pr({ merging: 'queued' }) })).toBe(
      'working',
    )
  })

  it('puts an open pull request under Ready for review, and one that merges by itself under Merging', () => {
    expect(group({ pullRequest: pr() })).toBe('review')
    expect(group({ pullRequest: pr({ merging: 'refused' }) })).toBe('review')
    expect(group({ pullRequest: pr({ merging: 'queued' }) })).toBe('merging')
    // On hold it waits for the person, unless a thread puts it right.
    expect(group({ pullRequest: pr({ merging: 'auto', onHold: { reason: 'checks' } }) })).toBe('review')
    const worker = { taskId: 'w', title: 'Fix' }
    expect(group({ pullRequest: pr({ merging: 'auto', onHold: { reason: 'checks', worker } }) })).toBe('merging')
    expect(group({ pullRequest: pr({ merging: 'auto', checks: 'pending' }) })).toBe('merging')
    expect(group({ pullRequest: pr({ merging: 'auto', others: [pr({ number: 5 })] }) })).toBe('review')
  })

  it('counts a pull request the thread only reviews while its review waits to be sent', () => {
    expect(group({ pullRequest: pr({ role: 'reviewer' }) })).toBe('finished')
    expect(group({ pullRequest: pr({ role: 'reviewer', prepared: { kind: 'review' } }) })).toBe('review')
  })

  it('keeps an auto-merge under Merging while its goal only waits for the checks', () => {
    const goalState = { status: 'active' } as Task['goalState']
    expect(group({ goalState, pullRequest: pr({ merging: 'auto', checks: 'pending' }) })).toBe('merging')
    expect(group({ goalState, pullRequest: pr({ checks: 'pending' }) })).toBe('waiting')
  })

  it('puts under Done exactly the threads marked done, and those that ended by themselves under Finished', () => {
    expect(group({})).toBe('finished')
    expect(group({ pullRequest: pr({ state: 'merged' }) })).toBe('finished')
    for (const patch of [
      { pullRequest: pr() },
      { status: 'running', executionState: 'running' },
      { status: 'failed', executionState: 'failed' },
      { goalState: { status: 'paused' } },
    ] as Partial<Task>[])
      expect(group({ doneAt: 5, ...patch })).toBe('done')
  })

  it('keeps a thread whose paused goal is cleared out of Done, whether or not it was opened since', () => {
    const paused = { status: 'ready-for-review', goalState: { status: 'paused' } } as Partial<Task>
    expect(group(paused)).toBe('idle')
    expect(group({ ...paused, goalState: null })).toBe('finished')
  })

  it('puts what was stopped, paused or never started under Idle', () => {
    expect(group({ executionState: 'stopped' })).toBe('idle')
    expect(group({ queueHeld: true })).toBe('idle')
    expect(group({ goalState: { status: 'paused' } as Task['goalState'] })).toBe('idle')
    expect(group({ executionState: undefined })).toBe('idle')
    // Its chat is paused: held, not finished, and its open pull request may be half done.
    expect(group({ paused: true })).toBe('idle')
    expect(group({ paused: true, pullRequest: pr() })).toBe('idle')
    expect(group({ paused: true, doneAt: 1 })).toBe('done')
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
      thread('done', { doneAt: 5 }),
      thread('ended'),
      thread('stopped', { executionState: 'stopped' }),
      thread('merging', { pullRequest: pr({ merging: 'auto' }) }),
      running('running', 1),
      thread('asks', { status: 'needs-input', inputSummary: ASKS }),
      thread('gone', { status: 'archived' }),
    ]
    const board = threadBoard(tasks)
    expect(board.map((section) => section.group)).toEqual([
      'needs-you',
      'working',
      'merging',
      'finished',
      'idle',
      'done',
    ])
    expect(board.flatMap((section) => section.threads.map((task) => task.id)).sort()).toEqual(
      ['asks', 'done', 'ended', 'merging', 'running', 'stopped'].sort(),
    )
  })

  it('keeps work in the order it was started, and what waits after it: a blocked goal, the line by place, the rest', () => {
    const held = (id: string, position: number) => thread(id, { hold: { kind: 'room', host: 'mac', position } })
    const board = threadBoard([
      thread('limit', { waitingUntil: 5 }),
      held('second', 2),
      running('b', 2, 9),
      thread('blocked', { goalState: { status: 'blocked' } as Task['goalState'] }),
      held('first', 1),
      running('a', 1, 1),
    ])
    expect(board.map(({ group: name, threads }) => [name, threads.map((task) => task.id)])).toEqual([
      ['working', ['a', 'b']],
      ['waiting', ['blocked', 'first', 'second', 'limit']],
    ])
  })

  it('says the chat’s own limit in place of how many of its threads wait, only while none of them works', () => {
    const waits = thread('w', { waitingUntil: 5 })
    const words = (...tasks: Task[]) => {
      const { own, parts } = chatRowStands(threadBoardStatus(threadBoard(tasks)), { kind: 'limit' })
      return [own, ...parts.map(({ text }) => text)]
    }
    expect(words(waits)).toEqual([true])
    expect(words(waits, thread('asks', { status: 'needs-input', inputSummary: ASKS }))).toEqual([true, '1 needs you'])
    expect(words(waits, running('a', 1))).toEqual([false, '{0} working', '{0} waiting'])
    expect(chatRowStands(threadBoardStatus(threadBoard([waits])), null)).toMatchObject({ own: false })
  })

  it('counts a host’s threads as its lists group them', () => {
    const tasks = [running('a', 1), thread('w', { waitingUntil: 5 }), thread('d', { doneAt: 1 }), thread('rests')]
    expect(standingCounts(tasks)).toEqual({ working: 1, waiting: 1 })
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

  it('gives a summary the pressing threads in order, and every total in words', () => {
    const board = threadBoard([
      thread('rests'),
      thread('done', { doneAt: 5 }),
      thread('review', { pullRequest: pr() }),
      thread('line', { hold: { kind: 'room', position: 1 } as Task['hold'] }),
      running('works', 1),
      thread('failed', { status: 'failed', lastActiveAt: 9 }),
      thread('asks', { status: 'needs-input', inputSummary: ASKS }),
    ])
    expect(summaryThreads(board).map((task) => task.id)).toEqual(['asks', 'failed', 'works', 'line', 'review'])
    expect(threadBoardTotals(board).map(({ text, values }) => text.replace('{0}', String(values[0])))).toEqual([
      '1 working',
      '1 waiting',
      '2 need you',
      '1 to review',
    ])
    expect(summaryThreads(threadBoard([thread('rests'), thread('done', { doneAt: 5 })]))).toEqual([])
  })

  it('counts every thread on a project’s card, those only its hosts know to be done included', () => {
    const counts = (done: number, ...tasks: Task[]) =>
      threadBoardCounts(threadBoard(tasks), done).map(({ text, values }) => [text, ...Object.values(values)])
    const review = thread('r', { pullRequest: pr() })
    expect(counts(41, running('a', 1), review, thread('d'), thread('old', { doneAt: 5 }))).toEqual([
      ['{0} working', 1],
      ['{0} to review', 1],
      ['{0} threads', 44],
    ])
    expect(counts(0, thread('d'))).toEqual([['1 thread']])
    expect(counts(0)).toEqual([])
  })
})
