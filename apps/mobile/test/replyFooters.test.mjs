import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replyFooters } from '../src/runtime/replyFooters.ts'

const user = (id, steered) => ({ kind: 'user', id, text: id, ...(steered ? { steered: true } : {}) })
const reply = (id) => ({ kind: 'text', id, text: id })

test("each finished turn's last reply gets its time and Copy", () => {
  assert.deepEqual(replyFooters([user('u1'), reply('a'), reply('b'), user('u2'), reply('c')], false), ['c', 'b'])
})

test('a message sent into a running turn does not end it: the reply before it gets no footer', () => {
  const rows = [user('u1'), reply('step'), user('steer', true), reply('more')]
  assert.deepEqual(replyFooters(rows, true), [])
  // Once the turn ends, only its last reply has one.
  assert.deepEqual(replyFooters(rows, false), ['more'])
})
