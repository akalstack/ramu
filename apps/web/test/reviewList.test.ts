import { expect, it, vi } from 'vitest'
import type { ChangeReview, ReviewListChanges } from '@ramu/shared/types'
import { reviewListReader } from '../src/git/reviewList'

const review = (id: string, createdAt: number, more: Partial<ChangeReview> = {}) =>
  ({ id, createdAt, taskId: 't', ...more }) as ChangeReview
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
  const reader = reviewListReader(read as never, 't')
  expect((await reader.load()).map((r) => r.id)).toEqual(['two', 'one'])
  expect(await reader.load()).toEqual([review('three', 3), review('one', 1, { aiSummary: 'Fine' })])
  // The host restarted and answers with the whole list again.
  expect((await reader.load()).map((r) => r.id)).toEqual(['four'])
  expect(read.mock.calls).toEqual([
    ['reviews.threadChanges', 't'],
    ['reviews.threadChanges', 't', 'a:1'],
    ['reviews.threadChanges', 't', 'a:2'],
  ])
})

it('keeps only its thread from a host that predates reading one thread, until it reconnects', async () => {
  const list = [review('one', 1), review('else', 2, { taskId: 'other' })]
  let knows = ['reviews.list']
  const read = vi.fn(async (method: string) => {
    if (!knows.includes(method)) throw new Error(`Unknown method ${method}`)
    return method === 'reviews.list' ? list : { full: true, revision: 'a:1', reviews: list, removed: [] }
  })
  const asked = () => read.mock.calls.splice(0).map(([method]) => method)
  const reader = reviewListReader(read as never, 't')
  expect(await reader.load()).toEqual([list[0]])
  await reader.load()
  expect(asked()).toEqual(['reviews.threadChanges', 'reviews.changes', 'reviews.list', 'reviews.list'])
  knows = ['reviews.list', 'reviews.changes']
  reader.reset()
  expect(await reader.load()).toEqual([list[0]])
  expect(asked()).toEqual(['reviews.threadChanges', 'reviews.changes'])
  knows = ['reviews.list', 'reviews.changes', 'reviews.threadChanges']
  reader.reset()
  expect(await reader.load()).toEqual([list[0]])
  expect(asked()).toEqual(['reviews.threadChanges'])
})

it('passes on any other failure and asks from the same revision next time', async () => {
  const read = answers({ full: true, revision: 'a:1', reviews: [review('one', 1)] }, new Error('Connection lost'), {})
  const reader = reviewListReader(read as never, 't')
  await reader.load()
  await expect(reader.load()).rejects.toThrow('Connection lost')
  expect(await reader.load()).toHaveLength(1)
  expect(read).toHaveBeenLastCalledWith('reviews.threadChanges', 't', 'a:1')
})
