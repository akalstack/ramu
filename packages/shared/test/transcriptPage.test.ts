import assert from 'node:assert/strict'
import { it as test } from 'vitest'
import type { AgentEvent } from '../src/types'
import { pageToSave, rowsToApply, type TranscriptPage } from '../src/transcriptPage'

const limits = { rows: 600, chars: 600_000, most: 1_500_000 }
const turn = (seq: number, size = 4, text = 'x') =>
  Array.from({ length: size }, (_, at): [number, AgentEvent] => [
    seq + at,
    at ? { kind: 'text', text } : { kind: 'user', text: `Q${seq}`, at: seq, messageId: `m${seq}` },
  ])
const position = { cursor: 9, mark: 'm', from: 1, complete: true }

test('what is saved starts with a turn, and its position says where', () => {
  const rows = new Map(Array.from({ length: 300 }, (_, at) => turn(at * 4 + 1)).flat())
  const page = pageToSave(rows, position, limits)!
  assert.ok(page.rows.length <= 600 && page.rows.length > 590)
  assert.equal(page.rows[0]!.event.kind, 'user')
  assert.deepEqual([page.position.from, page.position.complete], [page.rows[0]!.seq, false])

  const short = pageToSave(new Map(turn(1)), position, limits)!
  assert.deepEqual([short.position.from, short.position.complete, short.rows.length], [1, true, 4])
  const whole = pageToSave(new Map([...turn(1), ...turn(5, 700)]), position, limits)!
  assert.equal(whole.rows[0]!.seq, 5, 'the last turn is saved whole')
  assert.equal(
    pageToSave(new Map(turn(1, 20, 'x'.repeat(100_000))), position, limits)!,
    null,
    'not one too large to be worth it',
  )
})

test('rows held apart from the page are not saved as part of it', () => {
  const page = pageToSave(
    new Map([[2, { kind: 'queue', messages: [] }], ...turn(40)]),
    { ...position, from: 40, complete: false },
    limits,
  )!
  assert.deepEqual([page.rows[0]!.seq, page.position.complete], [40, false])
})

test('a changed row older than what is held waits for its page, unless it is held apart', () => {
  const event: AgentEvent = { kind: 'text', text: 'new' }
  const page = {
    reset: false,
    from: 10,
    apart: [{ seq: 3, event }],
    events: [2, 3, 12].map((seq) => ({ seq, event })),
  } as TranscriptPage
  assert.deepEqual(
    rowsToApply(page, new Map([[3, event]])).map(({ seq }) => seq),
    [3, 12],
  )
})
