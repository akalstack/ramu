import { test } from 'node:test'
import assert from 'node:assert/strict'
import { followsStarted, openStartedIds, reportsBack, startedLive } from '../src/runtime/startedThreads.ts'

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
