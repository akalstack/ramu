import assert from 'node:assert/strict'
import test from 'node:test'
import { afterEarlier, readSavedPage } from '../src/runtime/threadPages.ts'

test('a saved page cut short or of another shape is not used', () => {
  for (const text of [null, '', '{"version":1,"rows":[', '{"version":2,"position":{},"rows":[]}', '{"version":1}'])
    assert.equal(readSavedPage(text), null)
})

test('older rows on screen stay above the page, each once', () => {
  const user = (id) => ({ id, kind: 'user' })
  const text = (id) => ({ id, kind: 'text' })
  const shown = [user('a'), text('q'), user('b'), text('c')]
  const open = { ...text('q'), open: true }
  assert.deepEqual(afterEarlier(shown, [open, user('b'), text('d')]), [user('a'), open, user('b'), text('d')])
  const other = [user('z'), text('y')]
  assert.equal(afterEarlier(shown, other), other, 'another conversation takes the place of all of it')
})
