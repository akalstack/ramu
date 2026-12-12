import { expect, it } from 'vitest'
import { commentPlace, commentRange, commentSends, pendingComments, pendingCount } from '../src/review/pendingComments'
import type { ChangeReview, ReviewComment } from '../src/types/review'

const comment = (id: string, extra: Partial<ReviewComment> = {}): ReviewComment => ({
  id,
  fileId: 'f',
  side: 'new',
  line: 1,
  endLine: 1,
  text: id,
  author: 'human',
  state: 'draft',
  createdAt: 0,
  ...extra,
})

const review = (id: string, sessionId: string | null, createdAt: number, comments: ReviewComment[]) =>
  ({
    id,
    taskId: 't',
    sessionId,
    createdAt,
    state: 'ready',
    error: null,
    files: [],
    comments,
    aiState: 'idle',
    aiSummary: null,
  }) satisfies ChangeReview

it('collects unsent comments for the chat, newest run first, leaving out ones taken off the message', () => {
  const groups = pendingComments(
    [
      review('old', 's', 1, [comment('a'), comment('sent', { state: 'sent' })]),
      review('new', 's', 2, [comment('b'), comment('off', { readyToSend: false }), comment('c')]),
      review('other', 'x', 3, [comment('d')]),
      review('empty', 's', 4, [comment('done', { state: 'resolved' })]),
    ],
    's',
  )
  expect(groups.map((g) => [g.review.id, g.ids])).toEqual([
    ['new', ['b', 'c']],
    ['old', ['a']],
  ])
  expect(pendingCount(groups)).toBe(3)
  expect(pendingCount([])).toBe(0)
})

it('names where a comment sits', () => {
  expect(commentPlace('new', 4, 4)).toEqual({ source: 'Line {0}', values: { 0: '4' } })
  expect(commentPlace('new', 4, 9)).toEqual({ source: 'Lines {0}', values: { 0: '4–9' } })
  expect(commentPlace('old', 7, 7)).toEqual({ source: 'Old line {0}', values: { 0: '7' } })
  expect(commentPlace('old', 2, 3)).toEqual({ source: 'Old lines {0}', values: { 0: '2–3' } })
  expect(commentPlace('new', 1, 1, 'file')).toEqual({ source: 'File' })
})

it('turns a long-press and a tap into a block of lines on one side', () => {
  expect(commentRange(null, { side: 'new', line: 5 })).toEqual({ side: 'new', line: 5, endLine: 5 })
  expect(commentRange({ side: 'new', line: 9 }, { side: 'new', line: 5 })).toEqual({ side: 'new', line: 5, endLine: 9 })
  expect(commentRange({ side: 'old', line: 2 }, { side: 'old', line: 6 })).toEqual({ side: 'old', line: 2, endLine: 6 })
  expect(commentRange({ side: 'old', line: 2 }, { side: 'new', line: 6 })).toEqual({ side: 'new', line: 6, endLine: 6 })
})

it('sends the words, files and context once, with the first run', () => {
  expect(
    commentSends(
      [
        { reviewId: 'new', ids: ['b'] },
        { reviewId: 'old', ids: ['a'] },
      ],
      'fix these',
      ['file'],
      [{ path: 'x' }],
    ),
  ).toEqual([
    { reviewId: 'new', ids: ['b'], note: 'fix these', attachments: ['file'], context: [{ path: 'x' }] },
    { reviewId: 'old', ids: ['a'], note: '', attachments: [], context: [] },
  ])
})
