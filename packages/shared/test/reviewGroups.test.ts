import { expect, it } from 'vitest'
import { reviewGroups, reviewsByTurn, turnChanges } from '../src/review/reviewGroups'
import type { ChangeReview } from '../src/types'

const revision = (id: string, taskId: string, createdAt: number, changed = true): ChangeReview => ({
  id,
  taskId,
  sessionId: id,
  createdAt,
  state: 'ready',
  error: null,
  comments: [],
  aiState: 'idle',
  aiSummary: null,
  files: changed
    ? [
        {
          id: 'file',
          repoId: 'general',
          repoName: 'Thread files',
          path: 'example.txt',
          status: 'modified',
          binary: false,
          oldContent: 'before',
          newContent: 'after',
        },
      ]
    : [],
})
it('places change summaries on the final turn covered by each run without leaking to later or other threads', () => {
  const first = { ...revision('first', 'chat', 1), sessionId: 'session', startSeq: 0, endSeq: 5 }
  const second = { ...revision('second', 'chat', 2), sessionId: 'session', startSeq: 5, endSeq: 9 }
  const empty = { ...revision('empty', 'chat', 3, false), sessionId: 'session', startSeq: 9, endSeq: 12 }
  const turns = [
    { key: 1, sequences: [1, 2] },
    { key: 2, sequences: [3, 4, 5] },
    { key: 3, sequences: [6, 7, 8] },
    { key: 4, sequences: [10, 11, 12] },
  ]
  expect([...reviewsByTurn([first, second, empty, revision('other-session', 'chat', 4)], 'session', turns)]).toEqual([
    [2, [first]],
    [3, [second]],
  ])
})
it('groups revisions across sessions by thread, keeps latest first, and excludes no-change runs', () => {
  const old = revision('old', 'chat', 1),
    other = revision('other', 'another-chat', 2),
    latest = revision('latest', 'chat', 3)
  const reviews = [old, other, revision('empty', 'empty-chat', 4, false), latest]
  expect(reviewGroups(reviews)).toEqual([
    { taskId: 'chat', revisions: [latest, old] },
    { taskId: 'another-chat', revisions: [other] },
  ])
  expect(reviews[0]).toBe(old)
})
it('shows one card for a turn recorded twice, keeping the copy a person worked on, and keeps different changes', () => {
  const run = (id: string, startSeq: number) => ({
    ...revision(id, 'chat', 1),
    sessionId: 'session',
    startSeq,
    endSeq: 9,
  })
  const first = run('first', 2)
  const copy = run('copy', 4)
  const turns = [{ key: 1, sequences: [5, 9] }]
  expect(reviewsByTurn([first, copy], 'session', turns).get(1)).toEqual([first])
  expect(reviewGroups([first, copy])[0]!.revisions).toHaveLength(1)
  const undone = { ...copy, undoFileIds: ['file'] }
  expect(reviewsByTurn([first, undone], 'session', turns).get(1)).toEqual([undone])
  const other = { ...copy, files: [{ ...copy.files[0]!, path: 'other.txt' }] }
  expect(reviewsByTurn([first, other], 'session', turns).get(1)).toEqual([first, other])
  expect(reviewsByTurn([first, { ...copy, endSeq: 8 }], 'session', turns).get(1)).toHaveLength(2)
})

it('shows a turn of several reviews as one set: each file once, newest copy opened, Undo from the newest edits back', () => {
  const file = (id: string, path: string, added: number, removed: number) => ({
    ...revision('x', 't', 0).files[0]!,
    id,
    path,
    addedLines: added,
    removedLines: removed,
  })
  const first = {
    ...revision('first', 't', 1),
    endSeq: 10,
    files: [file('a', 'a.ts', 1, 0), file('b1', 'b.ts', 2, 11)],
  }
  const second = { ...revision('second', 't', 2), endSeq: 20, files: [file('b2', 'b.ts', 8, 8)] }
  const turn = turnChanges([second, first])
  expect(turn.files.map((entry) => [entry.path, entry.reviewId, entry.fileId, entry.added, entry.removed])).toEqual([
    ['a.ts', 'first', 'a', 1, 0],
    ['b.ts', 'second', 'b2', 10, 19],
  ])
  expect(turn.files[1]!.copies).toEqual([
    { reviewId: 'first', fileId: 'b1' },
    { reviewId: 'second', fileId: 'b2' },
  ])
  expect(turn.latest?.id).toBe('second')
  expect(turn.undoNext?.id).toBe('second')
  const undoneSecond = { ...second, undoFileIds: ['b2'] }
  expect(turnChanges([first, undoneSecond]).undoNext?.id).toBe('first')
  expect(turnChanges([{ ...first, undoFileIds: ['a', 'b1'] }, undoneSecond])).toMatchObject({
    undoNext: undefined,
    undone: true,
  })
})

it('gives no turn the changes of a conversation that was cleared, however many there are', () => {
  const stale = Array.from({ length: 5 }, (_, at) => ({
    ...revision(`old-${at}`, 'chat', at),
    sessionId: 'session',
    startSeq: 500 + at,
    endSeq: 510 + at,
  }))
  const cut = { ...revision('cut', 'chat', 9), sessionId: 'session', startSeq: 0, endSeq: 0 }
  expect(reviewsByTurn([...stale, cut], 'session', [{ key: 1, sequences: [1, 2, 9] }]).size).toBe(0)
})
