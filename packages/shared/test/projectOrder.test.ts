import { expect, it } from 'vitest'
import { moveProject } from '../src/workspace/projectOrder'

it('moves a project one place in its host’s order, and not past either end', () => {
  expect(moveProject(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
  expect(moveProject(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b'])
  expect(moveProject(['a', 'b', 'c'], 'a', -1)).toBeNull()
  expect(moveProject(['a', 'b', 'c'], 'c', 1)).toBeNull()
  expect(moveProject(['a', 'b'], 'gone', 1)).toBeNull()
})
