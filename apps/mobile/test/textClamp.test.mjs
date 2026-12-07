import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampToggle } from '../src/runtime/textClamp.ts'

test('clamped text offers Show more only when it hides lines, and Show less once opened', () => {
  assert.equal(clampToggle(null, 6, false), null)
  assert.equal(clampToggle(6, 6, false), null)
  assert.equal(clampToggle(6, 6, true), null)
  assert.equal(clampToggle(14, 6, false), 'more')
  assert.equal(clampToggle(14, 6, true), 'less')
})
