import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrivedRow } from '../src/runtime/sentRow.ts'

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
