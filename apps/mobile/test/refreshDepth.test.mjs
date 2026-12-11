import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keepsRepositories, readsTranscript, rebuildDelay, THREAD_ROWS } from '../src/runtime/refreshDepth.ts'

const idle = { taskId: 't', state: 'idle', knownState: 'idle', awaitingDelivery: false }

test('booleans and task sets decide outright', () => {
  assert.equal(readsTranscript(true, idle), true)
  assert.equal(readsTranscript(false, { ...idle, state: 'running' }), false)
  assert.equal(readsTranscript(new Set(['t']), idle), true)
  assert.equal(readsTranscript(new Set(['other']), { ...idle, state: 'running' }), false)
})

test('the periodic refresh reads only threads that can have changed unseen', () => {
  assert.equal(readsTranscript('live', idle), false)
  assert.equal(readsTranscript('live', { ...idle, state: 'running', knownState: 'running' }), true)
  assert.equal(readsTranscript('live', { ...idle, state: 'stopped' }), true)
  assert.equal(readsTranscript('live', { ...idle, awaitingDelivery: true }), true)
})

test('rebuilds back off with their cost, within bounds', () => {
  assert.equal(rebuildDelay(0, true), 50)
  assert.equal(rebuildDelay(40, true), 160)
  assert.equal(rebuildDelay(1000, true), 500)
})

test('a thread that is not open rebuilds rarely, but at once for what its row or Needs you must show', () => {
  assert.equal(rebuildDelay(0, false, 'agent'), 2000)
  assert.equal(rebuildDelay(0, true, 'agent'), 50)
  for (const kind of ['state', 'permission-request', 'question', 'elicitation', 'secret-request', 'request-resolved'])
    assert.equal(rebuildDelay(0, false, kind), 50, kind)
  // A rewind removes what is shown, so it names no event and never waits.
  assert.equal(rebuildDelay(0, false), 50)
})

test('opening a thread keeps the repositories already known, and a change or a reconnect reads them again', () => {
  assert.equal(keepsRepositories(new Set(['task'])), true)
  assert.equal(keepsRepositories('live'), true)
  // What `workspace:changed` asks for, as when a repository is added, and a reconnect.
  assert.equal(keepsRepositories(false), false)
  assert.equal(keepsRepositories(true), false)
})

test('a change to threads’ own rows keeps every project’s repositories and reads no transcript again', () => {
  assert.equal(keepsRepositories(THREAD_ROWS), true)
  const thread = { taskId: 'task', state: 'running', knownState: 'idle', awaitingDelivery: true }
  assert.equal(readsTranscript(THREAD_ROWS, thread), false)
})
