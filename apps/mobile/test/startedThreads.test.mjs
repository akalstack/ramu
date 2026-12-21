import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  anyStoppable,
  deliveryLines,
  followsStarted,
  openStartedIds,
  reportsBack,
  startedAsk,
  startedReported,
  startedLive,
} from '../src/runtime/startedThreads.ts'

const chats = [
  { computerId: 'h', taskId: 'a', status: 'running', doneAt: null, followedBy: [{ taskId: 'starter', title: 'S' }] },
  { computerId: 'h', taskId: 'b', status: 'idle', doneAt: 5 },
  { computerId: 'h', taskId: 'c', status: 'archived', doneAt: null },
  { computerId: 'other', taskId: 'd', status: 'running', doneAt: null },
]

test('Stop and Undo act only on started threads still going on this host', () => {
  const threads = [
    { taskId: 'a', title: 'A' },
    { taskId: 'b', title: 'B' },
    { taskId: 'c', title: 'C' },
    { taskId: 'd', title: 'D' },
    { taskId: 'e', title: 'E', host: 'Laptop' },
    { taskId: 'f', title: 'F', error: 'No room' },
  ]
  assert.deepEqual(openStartedIds(threads, chats, 'h'), ['a'])
  assert.equal(startedLive({ taskId: 'e', title: 'E', host: 'Laptop' }, chats, 'h'), undefined)
  assert.equal(startedLive({ taskId: 'a', title: 'A' }, chats, 'h')?.taskId, 'a')
})

test('Unfollow shows only where the starting thread follows the started one', () => {
  assert.equal(followsStarted(chats[0], 'starter'), true)
  assert.equal(followsStarted(chats[0], 'someone-else'), false)
  assert.equal(followsStarted(chats[1], 'starter'), false)
  assert.equal(followsStarted(chats[0], undefined), false)
  assert.equal(followsStarted(undefined, 'starter'), false)
})

test("Don't report back is offered only while a started thread reports to a thread on its host", () => {
  assert.equal(reportsBack({ startedFrom: { groupId: 'g', taskId: 'starter', title: 'S' } }), true)
  // Taken over, started with reportBack false, or started by another host's agent: nothing to stop here.
  assert.equal(reportsBack({ startedFrom: undefined }), false)
  assert.equal(reportsBack({ startedFrom: { groupId: 'g', taskId: null, title: null } }), false)
  assert.equal(reportsBack({ startedFrom: { groupId: 'g', taskId: 'far', title: 'S', host: 'Laptop' } }), false)
  assert.equal(reportsBack(undefined), false)
})

test('Stop is offered only while a started thread has something to stop', () => {
  const live = (status, extra = {}) => [{ computerId: 'h', taskId: 'a', status, doneAt: null, ...extra }]
  const threads = [{ taskId: 'a', title: 'A' }]
  assert.equal(anyStoppable(threads, live('running'), 'h'), true)
  assert.equal(anyStoppable(threads, live('needs-input'), 'h'), true)
  assert.equal(anyStoppable(threads, live('idle', { hold: { kind: 'room', host: 'Mac' } }), 'h'), true)
  // A thread that finished its turn, or is done, has nothing to stop.
  assert.equal(anyStoppable(threads, live('idle'), 'h'), false)
  assert.equal(anyStoppable(threads, live('ready-for-review'), 'h'), false)
  assert.equal(anyStoppable(threads, live('running', { doneAt: 5 }), 'h'), false)
})

test('a started card shrinks only once its thread settled and reports back', () => {
  const reporting = { startedFrom: { taskId: 'starter' } }
  assert.equal(startedReported(reporting, false), true)
  assert.equal(startedReported(reporting, true), false)
  assert.equal(startedReported({}, false), false)
  assert.equal(startedReported(undefined, false), false)
  assert.equal(startedReported({ startedFrom: { taskId: 'starter', host: 'Laptop' } }, false), false)
})

test('where the work stands is said once: an open pull request line replaces the delivery line and carries the commit', () => {
  const commit = { kind: 'commit', text: 'abc1234', label: 'Commit abc1234' }
  const pr = [{ url: 'u', number: 4 }]
  const merged = { state: 'landed', text: 'Merged into main', tone: 'good', link: commit, commit }
  const open = { state: 'pull-request', text: 'Pull request open', tone: 'accent', link: commit, commit }
  assert.deepEqual(deliveryLines(null, pr), { line: null, commit: null })
  assert.deepEqual(deliveryLines(merged, []), { line: merged, commit: null })
  assert.deepEqual(deliveryLines(open, pr), { line: null, commit: 'abc1234' })
  assert.deepEqual(deliveryLines(merged, pr), {
    line: { state: 'landed', text: 'Merged into main', tone: 'good', commit },
    commit: 'abc1234',
  })
  assert.deepEqual(deliveryLines({ ...open, link: undefined, commit: undefined }, pr), { line: null, commit: null })
})

test('a started thread asks only while it waits for the person', () => {
  assert.equal(startedAsk({ waiting: { on: 'person', why: 'approval' } }), 'approval')
  assert.equal(startedAsk({ waiting: { on: 'person', why: 'input' } }), 'input')
  assert.equal(startedAsk({ waiting: { on: 'person', why: 'goal-blocked' } }), null)
  assert.equal(startedAsk({ waiting: { on: 'checks' } }), null)
  assert.equal(startedAsk(undefined), null)
})
