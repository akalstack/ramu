import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fieldScrolls } from '../src/runtime/messageField.ts'

const sizes = { line: 21, max: 126 }
const at = (lines) => ({ width: 340, height: lines * 21 })

test('the message box scrolls at its full height', () => {
  assert.equal(fieldScrolls('Any words', at(6), sizes), true)
  assert.equal(fieldScrolls('Any words', { width: 340, height: 125.67 }, sizes), true)
})

test('text that fits its box does not scroll, so its first line stays in view', () => {
  assert.equal(fieldScrolls('', at(1), sizes), false)
  assert.equal(fieldScrolls('Write the tests, then open a pull request', at(2), sizes), false)
  assert.equal(fieldScrolls('One\nTwo\nThree', at(3), sizes), false)
})

test('text taller than its box can always be scrolled to, whatever height the box was given', () => {
  assert.equal(fieldScrolls('One\nTwo\nThree', at(1), sizes), true)
  assert.equal(
    fieldScrolls('Fix the failing check, write a test for it and then open a pull request. '.repeat(2), at(1), sizes),
    true,
  )
  // Nothing is known before the first layout.
  assert.equal(fieldScrolls('One\nTwo', { width: 0, height: 0 }, sizes), false)
})
