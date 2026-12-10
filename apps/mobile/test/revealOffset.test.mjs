import { test } from 'node:test'
import assert from 'node:assert/strict'
import { revealOffset } from '../src/runtime/revealOffset.ts'

const band = { top: 140, bottom: 700 }

test('a message already in view stays where it is', () => {
  assert.equal(revealOffset({ top: 300, height: 80 }, band, 500), null)
})

test('a message scrolled above the header brings the page up to it', () => {
  // The error sits 600 points above the header while the person reads the bottom of the page.
  assert.equal(revealOffset({ top: -460, height: 120 }, band, 900), 300)
  // Never above the top of the page.
  assert.equal(revealOffset({ top: -40, height: 60 }, band, 100), 0)
})

test('a message under the floating action bar brings the page down to it', () => {
  assert.equal(revealOffset({ top: 690, height: 60 }, band, 0), 550)
})
