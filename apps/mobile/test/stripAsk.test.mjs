import { test } from 'node:test'
import assert from 'node:assert/strict'
import { choiceReply, stripAskMode } from '../src/runtime/stripAsk.ts'

const question = (extra = {}) => ({
  sessionId: 's1',
  requestId: 'q1',
  kind: 'question',
  title: 'One Astro app per repo, or one shared app?',
  choices: { key: 'layout', options: ['Per repo', 'Shared'] },
  ...extra,
})
const approval = { sessionId: 's1', requestId: 'p1', kind: 'approval', title: 'Run a database migration?' }

test('a single-choice question is answered from the strip with the reply the thread view sends', () => {
  assert.equal(stripAskMode([question()], { haveThread: false, writable: true }), 'choices')
  assert.deepEqual(choiceReply(question(), 'Shared'), ['s1', 'q1', { layout: 'Shared' }])
})

test('an option the question does not offer sends nothing', () => {
  assert.equal(choiceReply(question(), 'Neither'), null)
  assert.equal(choiceReply(approval, 'Per repo'), null)
})

test('an approval or a form shows the thread’s own cards once the phone has the thread, else opens it', () => {
  assert.equal(stripAskMode([approval], { haveThread: true, writable: true }), 'card')
  assert.equal(stripAskMode([question(), approval], { haveThread: true, writable: true }), 'card')
  assert.equal(stripAskMode([question({ choices: undefined })], { haveThread: false, writable: true }), 'open')
})

test('a view-only host is never answered from the strip', () => {
  assert.equal(stripAskMode([question()], { haveThread: true, writable: false }), 'open')
})
