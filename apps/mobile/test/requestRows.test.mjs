import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { readRequestRows } = appModule('runtime/requestRows')

const question = (id) => ({ kind: 'question', requestId: id, questions: [{ question: id, options: [] }] })
const row = (seq, event) => ({ seq, event })
const summary = (...ids) => ({
  count: ids.length,
  approvals: 0,
  connectors: 0,
  requests: ids.slice(0, 3).map((requestId) => ({ sessionId: 's', requestId, kind: 'question', title: requestId })),
})
const thread = [row(1, question('old')), row(2, { kind: 'text', text: 'on' }), row(3, question('new'))]
const snapshot = (events) => ({ reset: true, cursor: 9, lastSeq: events.at(-1).seq, revision: 1, events })

/** A host holding `thread`, whose last turns are `tail`, counting the full reads asked of it. */
function host(tail, all = thread) {
  const full = []
  return {
    full,
    tail: async () => ({ complete: false, events: tail }),
    changes: async (cursor) => {
      full.push(cursor)
      return snapshot(all)
    },
  }
}
const read = (input) => readRequestRows({ held: undefined, cursor: undefined, onScreen: false, ...input })
const seqs = (result, current) => [...result.apply(current).keys()].sort((a, b) => a - b)

test('the last turns are enough when they hold everything that waits', async () => {
  const from = host(thread.slice(1))
  const result = await read({ waiting: summary('new'), tail: from.tail, changes: from.changes })
  assert.equal(result.found, true)
  assert.deepEqual(seqs(result), [2, 3])
  assert.deepEqual(from.full, [])
})

test('a question older than the last turns is read with the whole thread', async () => {
  const from = host(thread.slice(1))
  const result = await read({ waiting: summary('old', 'new'), tail: from.tail, changes: from.changes })
  assert.equal(result.found, true)
  assert.equal(result.cursor, 9)
  assert.deepEqual(seqs(result), [1, 2, 3])
})

test('more waiting than the summary names also reads the whole thread', async () => {
  const from = host(thread.slice(1))
  await read({ waiting: { ...summary('new'), count: 2 }, tail: from.tail, changes: from.changes })
  assert.deepEqual(from.full, [0])
})

test('rows that arrived while it read are kept', async () => {
  const from = host(thread.slice(1))
  const live = new Map([[4, { kind: 'text', text: 'live' }]])
  const short = await read({ waiting: summary('new'), tail: from.tail, changes: from.changes })
  assert.deepEqual(seqs(short, live), [2, 3, 4])
  const whole = await read({ waiting: summary('old'), tail: from.tail, changes: from.changes })
  assert.deepEqual(seqs(whole, live), [1, 2, 3, 4])
})

test('a thread read before catches up from where it stopped, and an open one is never cut to its last turns', async () => {
  const from = host([], thread)
  from.tail = async () => assert.fail('read only the last turns')
  from.changes = async (cursor) => {
    from.full.push(cursor)
    return { reset: false, cursor: 12, lastSeq: 3, revision: 1, events: [thread[2]] }
  }
  const held = new Map([[1, thread[0].event]])
  const caughtUp = await read({
    held,
    cursor: 7,
    waiting: summary('old', 'new'),
    tail: from.tail,
    changes: from.changes,
  })
  assert.deepEqual([from.full, caughtUp.cursor, seqs(caughtUp, held)], [[7], 12, [1, 3]])
  const open = host([])
  const shown = await read({ onScreen: true, waiting: summary('new'), tail: from.tail, changes: open.changes })
  assert.deepEqual([open.full, shown.found], [[0], true])
})

test('a question the thread does not hold is not found, and a failed read is told', async () => {
  const from = host([])
  const result = await read({ waiting: summary('elsewhere'), tail: from.tail, changes: from.changes })
  assert.equal(result.found, false)
  const offline = async () => {
    throw Error('offline')
  }
  await assert.rejects(read({ waiting: summary('new'), tail: offline, changes: offline }), /offline/)
})
