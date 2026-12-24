import { test } from 'node:test'
import assert from 'node:assert/strict'
import { actionPlaceStep, stepLeavesSheet, threadViewerParam } from '../src/runtime/actionPlace.ts'
import { sectionById } from '../src/runtime/settingsModel.ts'

const inThread = { viewerHere: true, threadReachable: false, knownSection: (id) => id === 'browser' }
const inNeedsYou = { viewerHere: false, threadReachable: true, knownSection: () => true }
const nowhere = { viewerHere: false, threadReachable: false, knownSection: () => true }

test('a sign-in tab opens the thread’s browser on that tab, after the question sheet has gone', () => {
  const step = actionPlaceStep({ kind: 'browser', tabId: 'tab-7', label: 'Open LinkedIn' }, inThread)
  assert.deepEqual(step, { kind: 'viewer', viewer: 'browser', tabId: 'tab-7' })
  assert.equal(stepLeavesSheet(step), true)
  assert.deepEqual(actionPlaceStep({ kind: 'browser', label: 'Open' }, inThread), { kind: 'viewer', viewer: 'browser' })
})

test('the computer and test device open their viewers in the thread, or the thread with them from Needs you', () => {
  assert.deepEqual(actionPlaceStep({ kind: 'computer', label: 'Open' }, inThread), {
    kind: 'viewer',
    viewer: 'computer',
  })
  assert.deepEqual(actionPlaceStep({ kind: 'device', label: 'Open' }, inNeedsYou), { kind: 'thread', viewer: 'device' })
  assert.deepEqual(actionPlaceStep({ kind: 'browser', tabId: 't', label: 'Open' }, inNeedsYou), {
    kind: 'thread',
    viewer: 'browser',
    tabId: 't',
  })
})

test('with no thread to open, the button says so instead of doing nothing', () => {
  const step = actionPlaceStep({ kind: 'browser', label: 'Open' }, nowhere)
  assert.equal(step.kind, 'unavailable')
  assert.equal(stepLeavesSheet(step), false)
})

test('a web page opens in the system browser at once; only https pages are opened', () => {
  const step = actionPlaceStep({ kind: 'url', url: 'https://bank.example/approve', label: 'Approve' }, inThread)
  assert.deepEqual(step, { kind: 'link', url: 'https://bank.example/approve' })
  assert.equal(stepLeavesSheet(step), false)
  assert.equal(actionPlaceStep({ kind: 'url', url: 'tel:123', label: 'Call' }, inThread).kind, 'unavailable')
  assert.equal(
    actionPlaceStep({ kind: 'url', url: 'http://plain.example', label: 'Open' }, inThread).kind,
    'unavailable',
  )
})

test('a Settings section opens when this phone has it, else Settings itself', () => {
  const known = actionPlaceStep({ kind: 'settings', section: 'browser', label: 'Turn on' }, inThread)
  assert.deepEqual(known, { kind: 'settings', section: 'browser' })
  assert.equal(stepLeavesSheet(known), true)
  assert.deepEqual(actionPlaceStep({ kind: 'settings', section: 'nope', label: 'Open' }, inThread), {
    kind: 'settings',
    section: null,
  })
  assert.deepEqual(actionPlaceStep({ kind: 'settings', label: 'Open' }, inThread), { kind: 'settings', section: null })
})

test('a thread link names only a real viewer', () => {
  assert.equal(threadViewerParam('browser'), 'browser')
  assert.equal(threadViewerParam('device'), 'device')
  assert.equal(threadViewerParam('terminal'), null)
  assert.equal(threadViewerParam(undefined), null)
})

test('a thread can send the person to Providers, where Claude signs in', () => {
  const step = actionPlaceStep(
    { kind: 'settings', section: 'providers', label: 'Sign in' },
    { ...inThread, knownSection: (id) => !!sectionById(id) },
  )
  assert.deepEqual(step, { kind: 'settings', section: 'providers' })
})
