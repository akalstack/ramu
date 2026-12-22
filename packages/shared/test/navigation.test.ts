import { describe, expect, it } from 'vitest'
import { adjacentItem } from '../src/navigation'

describe('adjacentItem', () => {
  const ids = ['a', 'b', 'c']
  it('moves from the item on screen and stops at either end', () => {
    expect(adjacentItem(ids, 'a', 1)).toBe('b')
    expect(adjacentItem(ids, 'c', 1)).toBe('c')
    expect(adjacentItem(ids, 'a', -1)).toBe('a')
  })
  it('starts at an end with nothing chosen', () => {
    expect(adjacentItem(ids, null, 1)).toBe('a')
    expect(adjacentItem(ids, null, -1)).toBe('c')
  })
  it('takes the item that moved into the place of one that was dealt with', () => {
    expect(adjacentItem(['a', 'c'], 'b', 1, 1)).toBe('c')
    expect(adjacentItem(['a', 'c'], 'b', -1, 1)).toBe('a')
    expect(adjacentItem(['a'], 'b', 1, 1)).toBe('a')
  })
  it('has nothing to move to in an empty list', () => {
    expect(adjacentItem([], 'a', 1)).toBeNull()
  })
  it('wraps around from the end when asked', () => {
    expect(adjacentItem(ids, 'c', 1, null, { wrap: true })).toBe('a')
    expect(adjacentItem(ids, 'a', -1, null, { wrap: true })).toBe('c')
    expect(adjacentItem(['a', 'b'], 'c', 1, 2, { wrap: true })).toBe('a')
  })
})
