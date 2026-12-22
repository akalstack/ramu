import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { foregroundNotificationBehavior } = appModule('runtime/foregroundNotification.ts')
const { focusedStack } = appModule('runtime/threadOpening.ts')

const SHOW = { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }
const HIDE = { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }

const knownComputers = ['host-a', 'host-b']
const resolveChat = (computerId, taskId) => `${computerId}:${taskId}`
const decide = (data, stack) =>
  foregroundNotificationBehavior({ data, knownComputers, focusedStack: stack, resolveChat })

test('hides a push for the thread currently on screen', () => {
  const payload = { computerId: 'host-a', taskId: 'task-1', sessionId: 's1', kind: 'done' }
  assert.deepEqual(
    decide(payload, [{ name: '(tabs)' }, { name: 'chat/[id]/index', params: { id: 'host-a:task-1' } }]),
    HIDE,
  )
  assert.deepEqual(decide(payload, [{ name: '(tabs)' }, { name: 'chat/[id]', params: { id: 'host-a:task-1' } }]), HIDE)
})

test('hides a push while on a detail or aside screen of the same thread', () => {
  const payload = { computerId: 'host-a', taskId: 'task-1', sessionId: 's1', kind: 'input' }
  for (const screen of [
    'chat/[id]/aside',
    'chat/[id]/changes',
    'chat/[id]/file',
    'chat/[id]/agent',
    'chat/[id]/terminal',
    'chat/[id]/scm',
    'chat/[id]/revision',
    'chat/[id]/pull-request',
    'chat/[id]/pull-requests',
    'chat/[id]/conflict',
  ]) {
    assert.deepEqual(
      decide(payload, [
        { name: '(tabs)' },
        { name: 'chat/[id]/index', params: { id: 'host-a:task-1' } },
        { name: screen, params: { id: 'host-a:task-1' } },
      ]),
      HIDE,
      screen,
    )
  }
})

test('shows a push for a different thread, or when the same thread is only mounted underneath', () => {
  const payload = { computerId: 'host-a', taskId: 'task-1', sessionId: 's1', kind: 'failed' }
  assert.deepEqual(
    decide(payload, [{ name: '(tabs)' }, { name: 'chat/[id]/index', params: { id: 'host-a:task-2' } }]),
    SHOW,
  )
  assert.deepEqual(
    decide(payload, [{ name: '(tabs)' }, { name: 'chat/[id]/aside', params: { id: 'host-b:task-1' } }]),
    SHOW,
  )
  assert.deepEqual(
    decide(payload, [
      { name: '(tabs)' },
      { name: 'chat/[id]/index', params: { id: 'host-a:task-1' } },
      { name: 'activity' },
    ]),
    SHOW,
  )
  assert.deepEqual(
    decide(payload, [
      { name: '(tabs)' },
      { name: 'chat/[id]/index', params: { id: 'host-a:task-1' } },
      { name: 'settings/[section]', params: { section: 'general' } },
    ]),
    SHOW,
  )
})

test('shows a push when on a non-thread screen or when the nested focused route is not the thread', () => {
  const payload = { computerId: 'host-a', taskId: 'task-1', sessionId: 's1', kind: 'done' }
  const state = {
    index: 0,
    routes: [{ name: '(tabs)', state: { index: 1, routes: [{ name: 'work' }, { name: 'needs-you' }] } }],
  }
  assert.deepEqual(decide(payload, focusedStack(state)), SHOW)
  assert.deepEqual(decide(payload, []), SHOW)
})

test('shows pushes without a thread target, from older hosts, or with non-thread targets', () => {
  const onThread = [{ name: '(tabs)' }, { name: 'chat/[id]/index', params: { id: 'host-a:task-1' } }]
  assert.deepEqual(decide(null, onThread), SHOW)
  assert.deepEqual(decide(undefined, onThread), SHOW)
  assert.deepEqual(decide({}, onThread), SHOW)
  assert.deepEqual(decide({ computerId: 'host-a' }, onThread), SHOW)
  assert.deepEqual(decide({ computerId: 'unknown', taskId: 'task-1' }, onThread), SHOW)
  assert.deepEqual(decide({ computerId: 'host-a', target: 'needs-you', kind: 'done' }, onThread), SHOW)
  assert.deepEqual(decide({ computerId: 'host-a', target: 'routines', kind: 'scheduled' }, onThread), SHOW)
  assert.deepEqual(
    decide({ computerId: 'host-a', target: 'artifact', artifactId: 'a-1', kind: 'artifacts' }, onThread),
    SHOW,
  )
})

test('uses resolveChat when route id differs from the scoped fallback', () => {
  const payload = { computerId: 'host-a', taskId: 'task-1', sessionId: 's1', kind: 'input' }
  const result = foregroundNotificationBehavior({
    data: payload,
    knownComputers,
    focusedStack: [{ name: 'chat/[id]/index', params: { id: 'local-chat-99' } }],
    resolveChat: () => 'local-chat-99',
  })
  assert.deepEqual(result, HIDE)
})
