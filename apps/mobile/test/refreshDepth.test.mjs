import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  heldEventApplies,
  holdsTranscript,
  keepsRepositories,
  listedThread,
  readsTranscript,
  rebuildDelay,
  showsStaleWork,
  THREAD_ROWS,
  transcriptMark,
} from '../src/runtime/refreshDepth.ts'

const idle = { taskId: 't', state: 'idle', knownState: 'idle', awaitingDelivery: false }

test('booleans and task sets decide, unless the phone shows work the host has finished', () => {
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

test('a thread the host says is at rest while the phone still shows it working is read again by any refresh', () => {
  const running = { status: 'running', executionState: 'running', queue: [], queuePaused: false }
  assert.equal(showsStaleWork(running, 'idle'), true)
  assert.equal(showsStaleWork(running, 'running'), false)
  assert.equal(showsStaleWork({ ...running, status: 'idle', executionState: 'idle' }, 'idle'), false)
  const queued = { status: 'idle', executionState: 'idle', queue: [{ id: 'q', text: 'next' }] }
  assert.equal(showsStaleWork(queued, 'idle'), true)
  // A queue held on purpose waits for the person.
  assert.equal(showsStaleWork({ ...queued, queuePaused: true }, 'idle'), false)
  assert.equal(showsStaleWork({ ...queued, queue: [{ id: 'q', text: 'next', held: true }] }, 'idle'), false)
  for (const depth of [false, THREAD_ROWS, 'live'])
    assert.equal(readsTranscript(depth, { ...idle, staleWork: true }), true)
})

test('a thread a refresh did not read takes its status and state from the host', () => {
  const known = {
    id: 'host:t',
    taskId: 't',
    status: 'running',
    executionState: 'running',
    activityLabel: 'Working',
    queue: [{ id: 'q', text: 'next' }],
    items: [],
    title: 'Old',
  }
  const task = { id: 't', title: 'New', status: 'ready-for-review', executionState: 'idle' }
  const row = listedThread(known, task, { id: 'host:t', sessionId: 's', projectId: 'p', computerId: 'host' })
  assert.equal(row.status, 'ready-for-review')
  assert.equal(row.executionState, 'idle')
  assert.equal(row.activityLabel, null)
  assert.equal(row.title, 'New')
  assert.equal(row.items, known.items)
})

test('a change of state that arrived during a read applies after it, whatever the read already held', () => {
  assert.equal(heldEventApplies({ event: { kind: 'state' }, revision: 3 }, 9), true)
  assert.equal(heldEventApplies({ event: { kind: 'text' }, revision: 3 }, 9), false)
  assert.equal(heldEventApplies({ event: { kind: 'text' }, revision: 10 }, 9), true)
  assert.equal(heldEventApplies({ event: { kind: 'text' } }, 9), true)
})

test('a thread at rest is read again only when its transcript, state or the app moved on', () => {
  const task = { mainSession: { id: 's', settings: {}, cursor: 9, lastSeq: 7 }, lastActiveAt: 5 }
  const mark = transcriptMark(task, '1.1.0')
  const known = { readMark: mark, executionState: 'idle', items: [{}] }
  assert.equal(holdsTranscript(known, mark, 'idle'), true)
  for (const changed of [
    { ...task, mainSession: { ...task.mainSession, cursor: 10 } },
    { ...task, mainSession: { ...task.mainSession, lastSeq: 6 } },
    { ...task, mainSession: { ...task.mainSession, id: 'other' } },
    { ...task, lastActiveAt: 6 },
  ])
    assert.equal(holdsTranscript(known, transcriptMark(changed, '1.1.0'), 'idle'), false)
  assert.equal(holdsTranscript(known, transcriptMark(task, '1.2.0'), 'idle'), false, 'another app version')
  assert.equal(holdsTranscript(known, mark, 'failed'), false)
  assert.equal(holdsTranscript({ ...known, executionState: 'running' }, mark, 'running'), false, 'still working')
  assert.equal(holdsTranscript({ ...known, items: [] }, mark, 'idle'), false, 'its saved messages were lost')
  assert.equal(holdsTranscript({ executionState: 'idle', items: [{}] }, transcriptMark({}, '1.1.0'), 'idle'), false)
})
