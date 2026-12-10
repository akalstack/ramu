import { test } from 'node:test'
import assert from 'node:assert/strict'
import { knownRatio, PLACEHOLDER_RATIO, rememberRatio } from '../src/runtime/imageRatio.ts'

test('a picture opens at the placeholder shape until measured, then at its own every time it is drawn again', () => {
  assert.equal(knownRatio('screens/phone.png'), PLACEHOLDER_RATIO)
  assert.equal(knownRatio(undefined), PLACEHOLDER_RATIO)
  assert.equal(rememberRatio('screens/phone.png', 390, 844), 390 / 844)
  assert.equal(knownRatio('screens/phone.png'), 390 / 844)
  // A size that says nothing leaves the placeholder.
  assert.equal(rememberRatio('broken.png', 0, 0), undefined)
  assert.equal(knownRatio('broken.png'), PLACEHOLDER_RATIO)
})

test('long inline pictures are told apart without keeping their whole address', () => {
  const a = `data:image/png;base64,${'A'.repeat(4000)}B`
  const b = `data:image/png;base64,${'A'.repeat(4000)}C`
  rememberRatio(a, 200, 100)
  assert.equal(knownRatio(a), 2)
  assert.equal(knownRatio(b), PLACEHOLDER_RATIO)
})
