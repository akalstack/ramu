import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrivedRow, handOver } from '../src/runtime/sentRow.ts'

const rows = [
  { id: 'event-1', kind: 'user', text: 'continue' },
  { id: 'event-2', kind: 'text', text: 'continue' },
]

test('a steered message takes over the row it was sent in, not an earlier message with the same words', () => {
  assert.equal(
    arrivedRow('continue', [{ id: 'q', text: 'continue' }], rows, () => false),
    'steering:q',
  )
})

test('a sent message is found as the newest host copy not standing for another, and nothing else', () => {
  const twice = [...rows, { id: 'event-9', kind: 'user', text: 'continue' }]
  assert.equal(
    arrivedRow('continue', [], twice, () => false),
    'event-9',
  )
  assert.equal(
    arrivedRow('continue', [], twice, (id) => id === 'event-9'),
    'event-1',
  )
  assert.equal(
    arrivedRow('other', [], twice, () => false),
    undefined,
  )
})

const left = (id, text = 'continue') => ({ id, text })

test('a message the host queued waits for its own row instead of renaming an earlier one with the same words', () => {
  const drawn = (id) => id === 'event-1'
  const queued = handOver([left('a')], [], ['continue'], rows, drawn)
  assert.deepEqual([...queued.arrived], [])
  assert.deepEqual(queued.waiting, [left('a')])
  const started = [...rows, { id: 'event-9', kind: 'user', text: 'continue' }]
  assert.deepEqual([...handOver(queued.waiting, [], [], started, drawn).arrived], [['event-9', 'a']])
})

test('a message removed before it was sent takes no row and is not waited for', () => {
  const gone = handOver([left('a')], [], [], rows, (id) => id === 'event-1')
  assert.deepEqual([[...gone.arrived], gone.waiting], [[], []])
})

test('two messages with the same words that arrive together keep their order', () => {
  const both = [...rows, { id: 'event-8', kind: 'user', text: 'go' }, { id: 'event-9', kind: 'user', text: 'go' }]
  const { arrived } = handOver([left('a', 'go'), left('b', 'go')], [], [], both, () => false)
  assert.equal(arrived.get('event-8'), 'a')
  assert.equal(arrived.get('event-9'), 'b')
})
