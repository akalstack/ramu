import { expect, it } from 'vitest'
import { listSteps, type ListNow } from '../src/listSteps'

const now = (more: Partial<ListNow> = {}): ListNow => ({
  view: '',
  current: 'b',
  currentDone: false,
  open: ['a', 'b', 'c'],
  done: ['x', 'y'],
  ...more,
})

it('keeps its order while items change places, drops those that leave and adds new ones at the end', () => {
  const first = listSteps(null, now())
  expect(first).toEqual({ view: '', part: 'open', keys: ['a', 'b', 'c'] })
  expect(listSteps(first, now({ open: ['c', 'a', 'b'] }))).toBe(first)
  expect(listSteps(first, now({ open: ['new', 'c', 'b'] })).keys).toEqual(['b', 'c', 'new'])
})

it('keeps the open item’s place once it is finished, until the person steps away', () => {
  const first = listSteps(null, now())
  const finished = { open: ['a', 'c'], done: ['b', 'x', 'y'], currentDone: true }
  expect(listSteps(first, now(finished))).toBe(first)
  expect(listSteps(first, now({ ...finished, current: 'c' })).keys).toEqual(['a', 'c'])
})

it('goes through the finished ones when a finished one is open, longer as more are read', () => {
  const first = listSteps(null, now({ current: 'y' }))
  expect(first).toMatchObject({ part: 'done', keys: ['x', 'y'] })
  expect(listSteps(first, now({ current: 'y', done: ['x', 'y', 'z'] })).keys).toEqual(['x', 'y', 'z'])
  // One not read yet is known to be finished, and found once the list reaches it.
  const far = listSteps(null, now({ current: 'z', currentDone: true }))
  expect(far).toMatchObject({ part: 'done', keys: ['x', 'y'] })
  expect(listSteps(far, now({ current: 'z', currentDone: true }))).toBe(far)
})

it('takes the other part when an item of it is chosen, and starts over for another view', () => {
  const first = listSteps(null, now({ open: ['c', 'b', 'a'] }))
  expect(listSteps(first, now({ current: 'x' }))).toMatchObject({ part: 'done' })
  expect(listSteps(first, now({ view: 'api', open: ['a', 'b'] }))).toEqual({
    view: 'api',
    part: 'open',
    keys: ['a', 'b'],
  })
})
