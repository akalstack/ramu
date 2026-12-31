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
  assert.equal(visibility.showing(), true, 'a row scrolled away is still in the open thread')
  visibility.focus(false)
  assert.equal(visibility.has('b'), false)
  assert.equal(visibility.showing(), false)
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

test('a row that takes over the key of one on screen is on screen, though the list reports no change', () => {
  const keys = new Map()
  const visibility = createRowVisibility((id) => keys.get(id) ?? id)
  visibility.focus(true)
  visibility.show(['turn-top:pending:a'])
  assert.equal(visibility.has('summary-4'), false)
  // The host's counting row arrives under the same key.
  keys.set('summary-4', 'turn-top:pending:a')
  assert.equal(visibility.has('summary-4'), true)
  // The list reports it under its own id the next time the reader scrolls.
  visibility.show(['summary-4', 'reply'])
  assert.equal(visibility.has('summary-4'), true)
  visibility.show(['reply'])
  assert.equal(visibility.has('summary-4'), false)
})
