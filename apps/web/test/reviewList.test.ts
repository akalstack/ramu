import { expect, it, vi } from 'vitest'
import type { ChangeReview, ReviewListChanges } from '@ramu/shared/types'
import { reviewListReader } from '../src/git/reviewList'

const review = (id: string, createdAt: number, more: Partial<ChangeReview> = {}) =>
  ({ id, createdAt, ...more }) as ChangeReview
const answers = (...list: (Partial<ReviewListChanges> | Error)[]) =>
  vi.fn(async () => {
    const next = list.shift()
    if (next instanceof Error) throw next
    return { full: false, reviews: [], removed: [], revision: 'r', ...next }
  })

it('keeps the list it has and applies only what changed, newest first', async () => {
  const read = answers(
    { full: true, revision: 'a:1', reviews: [review('two', 2), review('one', 1)] },
    { revision: 'a:2', reviews: [review('three', 3), review('one', 1, { aiSummary: 'Fine' })], removed: ['two'] },
    { full: true, revision: 'b:1', reviews: [review('four', 4)] },
  )
  const reader = reviewListReader(read as never)
  expect((await reader.load()).map((r) => r.id)).toEqual(['two', 'one'])
  expect(await reader.load()).toEqual([review('three', 3), review('one', 1, { aiSummary: 'Fine' })])
  // The host restarted and answers with the whole list again.
  expect((await reader.load()).map((r) => r.id)).toEqual(['four'])
  expect(read.mock.calls).toEqual([['reviews.changes'], ['reviews.changes', 'a:1'], ['reviews.changes', 'a:2']])
})

it('reads the whole list from a host that predates the change list, until it reconnects', async () => {
  const list = [review('one', 1)]
  let updated = false
  const read = vi.fn(async (method: string) => {
    if (method === 'reviews.list') return list
    if (!updated) throw new Error('Unknown method reviews.changes')
    return { full: true, revision: 'a:1', reviews: list, removed: [] }
  })
  const reader = reviewListReader(read as never)
  expect(await reader.load()).toEqual(list)
  await reader.load()
  expect(read.mock.calls.map(([method]) => method)).toEqual(['reviews.changes', 'reviews.list', 'reviews.list'])
  updated = true
  reader.reset()
  read.mockClear()
  expect(await reader.load()).toEqual(list)
  expect(read.mock.calls.map(([method]) => method)).toEqual(['reviews.changes'])
})

it('passes on any other failure and asks from the same revision next time', async () => {
  const read = answers({ full: true, revision: 'a:1', reviews: [review('one', 1)] }, new Error('Connection lost'), {})
  const reader = reviewListReader(read as never)
  await reader.load()
  await expect(reader.load()).rejects.toThrow('Connection lost')
  expect(await reader.load()).toHaveLength(1)
  expect(read).toHaveBeenLastCalledWith('reviews.changes', 'a:1')
})
