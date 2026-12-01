import { expect, it } from 'vitest'
import { nextUnviewed } from '../src/review/nextUnviewed'

const files = ['a', 'b', 'c', 'd'].map((id) => ({ id }))

it('goes to the next file not viewed, then back to one skipped above, and nowhere once all are viewed', () => {
  expect(nextUnviewed(files, new Set(), 'a')).toBe('b')
  expect(nextUnviewed(files, new Set(['b', 'c']), 'a')).toBe('d')
  expect(nextUnviewed(files, new Set(['b', 'c']), 'd')).toBe('a')
  expect(nextUnviewed(files, new Set(['a', 'b', 'c']), 'd')).toBeNull()
})
