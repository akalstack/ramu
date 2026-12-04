import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rowOverflow, rowStep } from '../src/runtime/rowOverflow.ts'

test('a row that fits shows no hint, even when it is a pixel wider after rounding', () => {
  assert.deepEqual(rowOverflow({ offset: 0, content: 300, viewport: 320 }), { before: false, after: false })
  assert.deepEqual(rowOverflow({ offset: 0, content: 321, viewport: 320 }), { before: false, after: false })
  // Not measured yet.
  assert.deepEqual(rowOverflow({ offset: 0, content: 500, viewport: 0 }), { before: false, after: false })
})

test('a row wider than the screen says which ends have pills out of sight', () => {
  assert.deepEqual(rowOverflow({ offset: 0, content: 600, viewport: 320 }), { before: false, after: true })
  assert.deepEqual(rowOverflow({ offset: 140, content: 600, viewport: 320 }), { before: true, after: true })
  assert.deepEqual(rowOverflow({ offset: 280, content: 600, viewport: 320 }), { before: true, after: false })
  // iOS bounces past the end.
  assert.deepEqual(rowOverflow({ offset: 310, content: 600, viewport: 320 }), { before: true, after: false })
})

test('a tap on a hint scrolls most of a screen that way and stops at the ends', () => {
  const row = { content: 600, viewport: 320 }
  assert.equal(rowStep({ ...row, offset: 0 }, 'after'), 256)
  assert.equal(rowStep({ ...row, offset: 256 }, 'after'), 280)
  assert.equal(rowStep({ ...row, offset: 100 }, 'before'), 0)
})
