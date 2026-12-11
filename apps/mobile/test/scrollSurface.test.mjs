import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pastScrollEdge, RETURN_SETTLE_MS, returnHold, returnOffset } from '../src/runtime/scrollSurface.ts'

test('header background changes only after leaving the actual resting inset', () => {
  for (const inset of [0, 44, 103]) {
    assert.equal(pastScrollEdge(-inset, inset), false)
    assert.equal(pastScrollEdge(-inset - 50, inset), false)
    assert.equal(pastScrollEdge(-inset + 9, inset), true)
    assert.equal(pastScrollEdge(-inset, inset), false)
  }
})

test('only a page left resting at its top is put back when it is shown again', () => {
  assert.equal(returnOffset(-156), -156)
  assert.equal(returnOffset(0), 0)
  assert.equal(returnOffset(480), null)
  assert.equal(returnOffset(null), null)
})

test('a page coming back is held where it was through the pop, not put back after it', () => {
  // iOS folds the large title as the bar animates back: each report is undone at once.
  assert.equal(returnHold(-156, -110, 16), -156)
  assert.equal(returnHold(-156, -156, 16), null)
  assert.equal(returnHold(-156, -100, RETURN_SETTLE_MS), -156)
  // Once the pop has ended, or for a move bigger than the bar makes, the scroll is the person's own.
  assert.equal(returnHold(-156, -110, RETURN_SETTLE_MS + 1), null)
  assert.equal(returnHold(-156, 200, 16), null)
  // A page read further down is left where iOS keeps it.
  assert.equal(returnHold(null, 30, 16), null)
})
