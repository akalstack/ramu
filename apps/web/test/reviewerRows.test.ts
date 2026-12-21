import { expect, it } from 'vitest'
import { capped, reviewerRows } from '../src/git/reviewerRows'

it('orders reviewers by how they stand and counts a login once', () => {
  const rows = reviewerRows(['ann', 'Bob', 'cy'], ['bob', 'dee'], ['cy'])
  expect(rows).toEqual([
    { value: 'cy', status: 'changes' },
    { value: 'Bob', status: 'approved' },
    { value: 'dee', status: 'approved' },
    { value: 'ann', status: 'pending' },
  ])
})

it('names a few and keeps the rest', () => {
  expect(capped(['a', 'b', 'c', 'd', 'e'], 3)).toEqual({ shown: ['a', 'b', 'c'], hidden: ['d', 'e'] })
  expect(capped(['a'], 3)).toEqual({ shown: ['a'], hidden: [] })
})
