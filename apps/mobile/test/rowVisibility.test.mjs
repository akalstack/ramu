import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRowVisibility } from '../src/runtime/rowVisibility.ts'

test('a row is on screen only while it is in view and its thread is showing', () => {
  const visibility = createRowVisibility()
  visibility.show(['a', 'b'])
  assert.equal(visibility.has('a'), false)
  visibility.focus(true)
  assert.deepEqual(['a', 'b', 'c'].map(visibility.has), [true, true, false])
  visibility.show(['b', 'c'])
  assert.deepEqual(['a', 'b', 'c'].map(visibility.has), [false, true, true])
  visibility.focus(false)
  assert.equal(visibility.has('b'), false)
})

test('rows hear about what came into view and left it until they stop listening', () => {
  const visibility = createRowVisibility()
  const seen = []
  const stop = visibility.subscribe(() => seen.push(visibility.has('a')))
  visibility.show(['a'])
  visibility.focus(true)
  visibility.focus(true)
  visibility.show([])
  stop()
  visibility.show(['a'])
  assert.deepEqual(seen, [true, false])
})
