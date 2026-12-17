import { test } from 'node:test'
import assert from 'node:assert/strict'
import { feedEndInset, pillRowHeight } from '../src/runtime/feedEnd.ts'

test('the pill row takes its height and the gap above the box only while a pill shows', () => {
  assert.equal(pillRowHeight(44, 8, true), 52)
  assert.equal(pillRowHeight(44, 8, false), 0)
})

test('the end inset follows the box and includes the pill row, so the last line clears the pill', () => {
  assert.equal(feedEndInset({ composerHeight: 120, pillRow: 0, endGap: 8 }), 128)
  assert.equal(feedEndInset({ composerHeight: 120, pillRow: 52, endGap: 8 }), 180)
  // A collapsed box moves the pill and the end together.
  assert.equal(feedEndInset({ composerHeight: 70, pillRow: 52, endGap: 8 }), 130)
})
