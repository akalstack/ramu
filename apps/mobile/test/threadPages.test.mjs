import assert from 'node:assert/strict'
import test from 'node:test'
import { pageToSave as saved, rowsToApply } from '@ramu/shared/transcriptPage'
import { afterEarlier, readSavedPage, SAVED_LIMITS } from '../src/runtime/threadPages.ts'

const turn = (seq, size = 4, text = 'x') =>
  Array.from({ length: size }, (_, at) => [
    seq + at,
    at ? { kind: 'text', text } : { kind: 'user', text: `Q${seq}`, at: seq, messageId: `m${seq}` },
  ])
const pageToSave = (rows, position) => saved(rows, position, SAVED_LIMITS)
const position = { cursor: 9, mark: 'm', from: 1, complete: true }

test('what is saved starts with a turn, and its position says where', () => {
  const rows = new Map(Array.from({ length: 300 }, (_, at) => turn(at * 4 + 1)).flat())
  const page = pageToSave(rows, position)
  assert.ok(page.rows.length <= 600 && page.rows.length > 590)
  assert.equal(page.rows[0].event.kind, 'user')
  assert.deepEqual([page.position.from, page.position.complete], [page.rows[0].seq, false])
  assert.deepEqual(readSavedPage(JSON.stringify({ version: 1, ...page })), { version: 1, ...page })

  const short = pageToSave(new Map(turn(1)), position)
  assert.deepEqual([short.position.from, short.position.complete, short.rows.length], [1, true, 4])
  const whole = pageToSave(new Map([...turn(1), ...turn(5, 700)]), position)
  assert.equal(whole.rows[0].seq, 5, 'the last turn is saved whole')
  assert.equal(
    pageToSave(new Map(turn(1, 20, 'x'.repeat(100_000))), position),
    null,
    'not one too large to be worth it',
  )
})

test('rows held apart from the page are not saved as part of it', () => {
  const page = pageToSave(new Map([[2, { kind: 'queue' }], ...turn(40)]), { ...position, from: 40, complete: false })
  assert.deepEqual([page.rows[0].seq, page.position.complete], [40, false])
})

test('a saved page cut short or of another shape is not used', () => {
  for (const text of [null, '', '{"version":1,"rows":[', '{"version":2,"position":{},"rows":[]}', '{"version":1}'])
    assert.equal(readSavedPage(text), null)
})

test('a changed row older than what is held waits for its page, unless it is held apart', () => {
  const event = { kind: 'text', text: 'new' }
  const page = { reset: false, from: 10, apart: [{ seq: 3, event }], events: [2, 3, 12].map((seq) => ({ seq, event })) }
  assert.deepEqual(
    rowsToApply(page, new Map([[3, event]])).map(({ seq }) => seq),
    [3, 12],
  )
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
