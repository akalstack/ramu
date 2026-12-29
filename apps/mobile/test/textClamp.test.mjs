import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampText, foldsText } from '../src/runtime/textClamp.ts'

test('clamped text offers Show more only when it hides lines, and Show less once opened', () => {
  assert.deepEqual(clampText('Short', 6, 6, false), { cut: false, toggle: null })
  assert.deepEqual(clampText('Short', 6, 6, true), { cut: false, toggle: null })
  assert.deepEqual(clampText('Long', 14, 6, false), { cut: true, toggle: 'more' })
  assert.deepEqual(clampText('Long', 14, 6, true), { cut: false, toggle: 'less' })
})

test('text not measured yet, or never, is not cut without a way to open it', () => {
  assert.deepEqual(clampText('Two short\nlines', null, 6, false), { cut: false, toggle: null })
  for (const text of ['word '.repeat(80), 'a\n'.repeat(9)])
    assert.deepEqual(clampText(text, null, 6, false), { cut: true, toggle: 'more' })
})

test('a formatted message folds to four lines, but not to hide a line or so', () => {
  const line = 24
  const paragraphs = 'Move the save button beside the title.\n\nThe list, with a picture of the row, shows it below.'
  // Two paragraphs, a list and code are taller than their lines by the space between them.
  assert.equal(foldsText(paragraphs, 4 * line + 12, 4, line), false)
  assert.equal(foldsText(paragraphs, 5 * line, 4, line), false)
  assert.equal(foldsText('- one\n- two\n- three\n- four\n- five\n- six', 6 * line + 20, 4, line), true)
  assert.equal(foldsText('```\na\nb\nc\nd\ne\nf\n```', 7 * line, 4, line), true)
})

test('a formatted message with no height yet folds only when it may be long', () => {
  assert.equal(foldsText('Rebased on main.', null, 4, 24), false)
  assert.equal(foldsText('word '.repeat(60), null, 4, 24), true)
  assert.equal(foldsText('- one\n- two\n- three\n- four\n- five\n- six', null, 4, 24), true)
})
