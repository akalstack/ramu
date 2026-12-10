import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { changeOffset, stepChange, tappedChange } = appModule('runtime/diffStrip')
const { diffChanges, overviewMarks } = appModule('../../../packages/shared/src/review/diffOverview')

const ctx = { type: 'ctx' }
const add = { type: 'add' }
// Changes at rows 10, 40 and 98 of 100 rows, each 20pt tall below a 60pt header.
const lines = Array.from({ length: 100 }, (_, row) => ([10, 40, 98].includes(row) ? add : ctx))
const changes = diffChanges(lines)
const rows = { top: 60, rowHeight: 20 }
const maxOffset = 60 + 100 * 20 - 600

test('a jump leaves two rows of context above the change, within what the view can scroll', () => {
  assert.equal(changeOffset(changes[0], rows, maxOffset), 60 + 8 * 20)
  assert.equal(changeOffset({ start: 0 }, rows, maxOffset), 20)
  assert.equal(changeOffset(changes[2], rows, maxOffset), maxOffset)
})

test('Next and Previous go from where the reader is, and reach changes the view cannot bring to the top', () => {
  assert.equal(stepChange(changes, 'next', 0, rows, null), 0)
  const first = changeOffset(changes[0], rows, maxOffset)
  assert.equal(stepChange(changes, 'next', first, rows, null), 1)
  assert.equal(stepChange(changes, 'previous', first, rows, null), -1)
  // Scrolled to the bottom by the last jump: the last change is still next.
  assert.equal(stepChange(changes, 'next', maxOffset, rows, { index: 1, offset: maxOffset }), 2)
  assert.equal(stepChange(changes, 'next', maxOffset, rows, { index: 2, offset: maxOffset }), -1)
  // Scrolled away by hand since: the reader's place decides again.
  assert.equal(stepChange(changes, 'previous', maxOffset, rows, { index: 0, offset: first }), 1)
})

test('a tap near a thin mark goes to its change; one on empty track does not', () => {
  const marks = overviewMarks(changes, 100, 500, { minPx: 3 })
  assert.equal(tappedChange(marks, 52, 500, 10), 0)
  assert.equal(tappedChange(marks, 215, 500, 10), 1)
  assert.equal(tappedChange(marks, 300, 500, 10), -1)
})
