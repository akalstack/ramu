import { describe, expect, it } from 'vitest'
import {
  diskLow,
  doneByItself,
  dueForArchive,
  dueForDelete,
  heldStillDue,
  lowDiskOrder,
  type CleanupThread,
  type HeldThread,
} from '../src/threadCleanup'

const DAY = 86_400_000
const NOW = 100 * DAY
const days = { done: 7, archived: 30 }

const thread = (id: string, fields: Partial<CleanupThread> = {}): CleanupThread => ({
  id,
  projectId: 'p',
  archived: false,
  createdAt: 0,
  lastActiveAt: 0,
  pinned: false,
  doneAt: null,
  openedAt: null,
  archivedAt: null,
  routineId: null,
  parentId: null,
  pullRequests: [],
  outcome: 'completed',
  resultAt: null,
  messageAt: null,
  kept: false,
  autoDone: false,
  ...fields,
})

describe('done by itself', () => {
  it('marks a thread done once its pull requests are merged or closed, not while one is open', () => {
    expect(
      doneByItself(
        [
          thread('merged', { pullRequests: ['merged'] }),
          thread('closed', { pullRequests: ['closed'] }),
          thread('open', { pullRequests: ['open'] }),
          thread('none'),
        ],
        NOW,
      ),
    ).toEqual([
      { id: 'merged', reason: 'pull-request' },
      { id: 'closed', reason: 'pull-request' },
    ])
  })

  it('marks a chore or routine run done a day after its result when nobody wrote in it since', () => {
    const result = NOW - DAY
    const marked = doneByItself(
      [
        thread('chore', { projectId: 'no-project', resultAt: result }),
        thread('run', { routineId: 's', resultAt: result }),
        thread('fresh', { projectId: 'no-project', resultAt: NOW - DAY + 1 }),
        thread('written', { routineId: 's', resultAt: result, messageAt: NOW - 1000 }),
        thread('project work', { resultAt: result }),
        thread('failed', { projectId: 'no-project', resultAt: result, outcome: 'failed' }),
      ],
      NOW,
    )
    expect(marked).toEqual([
      { id: 'chore', reason: 'result' },
      { id: 'run', reason: 'result' },
    ])
  })

  it('marks reviews and handoffs done with their parent, down a chain in one pass', () => {
    const marked = doneByItself(
      [
        thread('grandchild', { parentId: 'child', outcome: 'none' }),
        thread('child', { parentId: 'parent', outcome: 'none' }),
        thread('parent', { pullRequests: ['merged'] }),
        thread('other', { parentId: 'open-parent' }),
        thread('open-parent'),
      ],
      NOW,
    )
    expect(marked).toEqual([
      { id: 'parent', reason: 'pull-request' },
      { id: 'child', reason: 'parent' },
      { id: 'grandchild', reason: 'parent' },
    ])
  })

  it('never touches a running, pinned or kept thread, nor one it marked done before', () => {
    const merged = { pullRequests: ['merged' as const] }
    expect(
      doneByItself(
        [
          thread('busy', { ...merged, outcome: 'busy' }),
          thread('pinned', { ...merged, pinned: true }),
          thread('kept', { ...merged, kept: true }),
          thread('reopened', { ...merged, autoDone: true }),
        ],
        NOW,
      ),
    ).toEqual([])
  })
})

describe('archiving', () => {
  it('archives a thread done for a week that nobody opened since', () => {
    expect(
      dueForArchive(
        [
          thread('old', { doneAt: NOW - 7 * DAY }),
          thread('recent', { doneAt: NOW - 6 * DAY }),
          thread('opened', { doneAt: NOW - 30 * DAY, openedAt: NOW - 2 * DAY }),
          thread('pinned', { doneAt: NOW - 30 * DAY, pinned: true }),
          thread('archived', { doneAt: NOW - 30 * DAY, archived: true }),
        ],
        7,
        NOW,
      ),
    ).toEqual([{ id: 'old', reason: 'done' }])
  })

  it('archives done threads after the chosen days, and never when set to 0', () => {
    const threads = [thread('a', { doneAt: NOW - 3 * DAY }), thread('b', { doneAt: NOW - 60 * DAY })]
    expect(dueForArchive(threads, 3, NOW).map((entry) => entry.id)).toEqual(['a', 'b'])
    expect(dueForArchive(threads, 14, NOW).map((entry) => entry.id)).toEqual(['b'])
    expect(dueForArchive(threads, 0, NOW)).toEqual([])
  })

  it('keeps a routine’s newest 20 runs and every failed run nobody opened', () => {
    const runs = Array.from({ length: 24 }, (_, index) =>
      thread(`run${index}`, { routineId: 's', createdAt: index, resultAt: index }),
    )
    runs[1] = { ...runs[1]!, outcome: 'failed' }
    runs[2] = { ...runs[2]!, outcome: 'failed', openedAt: 10 }
    const due = dueForArchive([...runs, thread('other', { routineId: 't' })], 0, NOW)
    expect(due.map((entry) => entry.id).sort()).toEqual(['run0', 'run2', 'run3'])
    expect(due.every((entry) => entry.reason === 'routine')).toBe(true)
  })
})

describe('deleting', () => {
  it('deletes threads archived for the set number of days, by when they were archived', () => {
    const threads = [
      thread('due', { archived: true, archivedAt: NOW - 30 * DAY }),
      thread('young', { archived: true, archivedAt: NOW - 29 * DAY }),
      thread('legacy', { archived: true, lastActiveAt: NOW - 40 * DAY }),
      thread('running', { archived: true, archivedAt: 0, outcome: 'busy' }),
      thread('live', { archivedAt: 0 }),
    ]
    expect(dueForDelete(threads, 30, NOW)).toEqual(['due', 'legacy'])
    expect(dueForDelete(threads, 0, NOW)).toEqual([])
  })
})

describe('held threads', () => {
  const held = (taskId: string, due: HeldThread['due']): HeldThread => ({
    taskId,
    title: taskId,
    projectId: 'p',
    reason: 'unpushed',
    due,
    at: NOW,
  })
  const done = { doneAt: NOW - 8 * DAY }

  it('stay held only while cleanup would still archive or delete them', () => {
    const threads = [
      thread('still', done),
      thread('archived', { ...done, archived: true, archivedAt: NOW }),
      thread('reopened'),
      thread('redone', { doneAt: NOW }),
      thread('pinned', { ...done, pinned: true }),
      thread('kept', { ...done, kept: true }),
      thread('working', { ...done, outcome: 'busy' }),
      thread('old', { archived: true, archivedAt: NOW - 40 * DAY }),
      thread('back', { archivedAt: NOW - 40 * DAY }),
    ]
    const entries = [
      ...['still', 'archived', 'reopened', 'redone', 'pinned', 'kept', 'working', 'deleted'].map((id) =>
        held(id, 'archive'),
      ),
      held('old', 'delete'),
      held('back', 'delete'),
    ]
    expect(heldStillDue(entries, threads, days, false, NOW).map((entry) => entry.taskId)).toEqual(['still', 'old'])
  })

  it('stay held for low disk while the disk is still low', () => {
    const threads = [thread('early', { doneAt: NOW - DAY })]
    expect(heldStillDue([held('early', 'archive')], threads, days, true, NOW)).toHaveLength(1)
    expect(heldStillDue([held('early', 'archive')], threads, days, false, NOW)).toEqual([])
  })
})

describe('low disk', () => {
  it('is low below a tenth free', () => {
    expect(diskLow({ free: 9, total: 100 })).toBe(true)
    expect(diskLow({ free: 10, total: 100 })).toBe(false)
    expect(diskLow(null)).toBe(false)
  })

  it('takes finished threads oldest first: archived ones, then done ones, never open ones', () => {
    const threads = [
      thread('done-new', { doneAt: 50 }),
      thread('archived-new', { archived: true, archivedAt: 40 }),
      thread('open'),
      thread('done-old', { doneAt: 10 }),
      thread('archived-old', { archived: true, archivedAt: 20 }),
      thread('pinned', { archived: true, archivedAt: 1, pinned: true }),
    ]
    expect(lowDiskOrder(threads, days)).toEqual(['archived-old', 'archived-new', 'done-old', 'done-new'])
    expect(lowDiskOrder(threads, { done: 0, archived: 30 })).toEqual(['archived-old', 'archived-new'])
    expect(lowDiskOrder(threads, { done: 7, archived: 0 })).toEqual([])
  })
})
