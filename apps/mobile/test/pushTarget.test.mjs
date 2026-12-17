import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pushHref, pushTarget, readPushes } from '../src/runtime/pushTarget.ts'

const hosts = ['host-a', 'host-b']

test('a push about one thread opens that thread', () => {
  assert.deepEqual(pushTarget({ computerId: 'host-a', taskId: 't1', sessionId: 's', kind: 'done' }, hosts), {
    kind: 'thread',
    computerId: 'host-a',
    taskId: 't1',
  })
})

test('a routine run that could not start opens the routines, with no thread to find', () => {
  assert.deepEqual(pushTarget({ computerId: 'host-b', kind: 'scheduled', target: 'routines' }, hosts), {
    kind: 'routines',
    computerId: 'host-b',
  })
})

test('a push from a host this phone does not know, or with data it cannot read, opens nothing', () => {
  assert.equal(pushTarget({ computerId: 'elsewhere', target: 'routines' }, hosts), null)
  assert.equal(pushTarget({ computerId: 'host-a' }, hosts), null)
  assert.equal(pushTarget({ computerId: 'host-a', target: 'settings' }, hosts), null)
  // An older host's daily-recap push has nowhere to go.
  assert.equal(pushTarget({ computerId: 'host-a', kind: 'digest', target: 'recaps' }, hosts), null)
  assert.equal(pushTarget({ taskId: 't1' }, hosts), null)
  assert.equal(pushTarget(null, hosts), null)
  assert.equal(pushTarget('x', hosts), null)
})

test('a delivered push leaves once its notice is read elsewhere, but not before the host listed it', () => {
  const push = (id, sessionId, computerId = 'host-a') => ({ id, data: { computerId, taskId: 't', sessionId } })
  const presented = [push('p1', 's1'), push('p2', 's2'), push('p3', 's3', 'host-b'), { id: 'p4', data: null }]
  const listed = new Map([['host-a', new Set(['agent:s1'])]])
  assert.deepEqual(readPushes(presented, listed, { 'host-a': [] }), ['p1'])
  assert.deepEqual(readPushes(presented, listed, { 'host-a': [{ id: 'agent:s1' }] }), [])
  // A host whose Needs you has not loaded decides nothing.
  assert.deepEqual(readPushes(presented, listed, {}), [])
})

test('a push is over once the host says so, even if this phone was closed, and never before', () => {
  const push = (id, key, sentAt) => ({ id, data: { computerId: 'host-a', sessionId: 's1', key, sentAt } })
  const presented = [
    push('finished', 'agent:s1', 100),
    push('again', 'agent:s1', 201),
    push('answered', 'question:s1:q1', 100),
    push('open', 'question:s1:q2', 100),
  ]
  const settled = { 'host-a': { 'agent:s1': 200, 'question:s1:q1': 150 } }
  // This phone never listed any of it.
  assert.deepEqual(readPushes(presented, new Map(), { 'host-a': [] }, settled), ['finished', 'answered'])
  // Away, or from before it could say: nothing is guessed.
  assert.deepEqual(readPushes(presented, new Map(), { 'host-a': [] }, { 'host-a': undefined }), [])
  // The thread's own notice going away says nothing of a question it can go on working without.
  const listed = new Map([['host-a', new Set(['agent:s1'])]])
  assert.deepEqual(readPushes(presented, listed, { 'host-a': [] }), ['finished', 'again'])
})

test("an artifact's notification opens that artifact", () => {
  assert.deepEqual(
    pushTarget({ computerId: 'host-a', kind: 'artifacts', target: 'artifact', artifactId: 'p-1' }, hosts),
    {
      kind: 'artifact',
      computerId: 'host-a',
      artifactId: 'p-1',
    },
  )
  assert.equal(pushTarget({ computerId: 'host-a', target: 'page', artifactId: 'p-1' }, hosts), null)
  assert.equal(pushTarget({ computerId: 'host-a', target: 'artifact', artifactId: '../x' }, hosts), null)
})

test('several notices sent as one open Needs you and leave once every one of them is dealt with', () => {
  assert.deepEqual(pushTarget({ computerId: 'host-a', kind: 'done', target: 'needs-you', keys: ['agent:a'] }, hosts), {
    kind: 'needs-you',
    computerId: 'host-a',
  })
  const presented = [
    { id: 'merged', data: { computerId: 'host-a', target: 'needs-you', keys: ['agent:a', 'agent:b'], sentAt: 100 } },
    { id: 'alert', data: { computerId: 'host-a', target: 'needs-you', key: 'check:x', sentAt: 100 } },
  ]
  const partly = { 'host-a': { 'agent:a': 150 } }
  assert.deepEqual(readPushes(presented, new Map(), { 'host-a': [] }, partly), [])
  const all = { 'host-a': { 'agent:a': 150, 'agent:b': 150, 'check:x': 100 } }
  assert.deepEqual(readPushes(presented, new Map(), { 'host-a': [] }, all), ['merged', 'alert'])
})

test('a push that is not about a thread opens the list that holds what it is about', () => {
  const route = (target) => pushTarget({ computerId: 'host-a', target }, hosts)
  assert.deepEqual(route('needs-you'), { kind: 'needs-you', computerId: 'host-a' })
  assert.deepEqual(pushHref(route('pull-requests')), { pathname: '/pulls', params: {} })
  assert.deepEqual(pushHref(route('usage')), { pathname: '/usage', params: {} })
  assert.deepEqual(pushHref(route('devices')), { pathname: '/devices', params: {} })
  assert.deepEqual(pushHref(route('work')), { pathname: '/work', params: {} })
})
