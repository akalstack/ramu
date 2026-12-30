import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  attemptStatus,
  connectionGate,
  connectionPending,
  hostWaits,
  mayConnect,
  protocolStatus,
  restoredStatus,
} from '../src/runtime/hostConnection.ts'
import { OFFLINE_AFTER_MS } from '../../../packages/shared/src/offlineHosts.ts'

test('a host switched off stays off after the app restarts, and is never retried', () => {
  assert.equal(restoredStatus('paused'), 'paused')
  assert.equal(mayConnect('paused'), false)
})

test('a revoked pairing stays revoked; every other host reconnects on start', () => {
  assert.equal(restoredStatus('revoked'), 'revoked')
  for (const status of ['online', 'offline', 'connecting']) {
    assert.equal(restoredStatus(status), 'connecting')
    assert.equal(mayConnect(status), true)
  }
})

test('background retries of an offline host keep it offline instead of flickering to Connecting', () => {
  assert.equal(attemptStatus('offline', true), null)
  assert.equal(attemptStatus('offline', false), 'connecting')
  assert.equal(attemptStatus('connecting', true), 'connecting')
  assert.equal(attemptStatus('online', false), 'connecting')
})

/** Hosts as the store shows them, driven by what their attempts come to, on a fake clock. */
function shownHosts(t, ...ids) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const seen = Object.fromEntries(ids.map((id) => [id, ['connecting']]))
  const show = (id, status) => seen[id].at(-1) === status || seen[id].push(status)
  const waits = hostWaits((id) => show(id, 'offline'))
  return {
    seen,
    waits,
    fail: (id) => show(id, waits.failed(id)),
    answer(id) {
      waits.end(id)
      show(id, 'online')
    },
  }
}

test('at start a host stays Connecting through failed tries, and connects without ever reading Offline', (t) => {
  const { seen, waits, fail, answer } = shownHosts(t, 'mac')
  waits.begin('mac')
  fail('mac')
  t.mock.timers.tick(20_000)
  fail('mac')
  answer('mac')
  t.mock.timers.tick(OFFLINE_AFTER_MS)
  assert.deepEqual(seen.mac, ['connecting', 'online'])
})

test('hosts that differ: one answers, and one that is off reads Offline once, however often it is retried', (t) => {
  const { seen, waits, fail, answer } = shownHosts(t, 'mac', 'server')
  for (const id of ['mac', 'server']) waits.begin(id)
  answer('mac')
  for (let second = 0; second < 90; second += 5) {
    fail('server')
    t.mock.timers.tick(5_000)
  }
  assert.deepEqual(seen, { mac: ['connecting', 'online'], server: ['connecting', 'offline'] })
})

test('without a network a host is offline at once, and has its time again once one is back', (t) => {
  const { waits } = shownHosts(t, 'mac')
  waits.begin('mac')
  waits.setNetwork(false)
  assert.equal(waits.failed('mac'), 'offline')
  waits.begin('mac')
  assert.equal(waits.failed('mac'), 'offline')
  waits.setNetwork(true)
  waits.begin('mac')
  assert.equal(waits.failed('mac'), 'connecting')
})

test('time in the background does not count: the app opens with every host connecting again', (t) => {
  const { seen, waits } = shownHosts(t, 'mac')
  waits.begin('mac')
  waits.endAll()
  t.mock.timers.tick(OFFLINE_AFTER_MS * 10)
  waits.begin('mac')
  assert.equal(waits.failed('mac'), 'connecting')
  assert.deepEqual(seen.mac, ['connecting'])
})

test('only a host shown online or connecting is worth waiting for', () => {
  assert.equal(connectionPending('online'), true)
  assert.equal(connectionPending('connecting'), true)
  for (const status of ['offline', 'paused', 'revoked', undefined]) assert.equal(connectionPending(status), false)
})

test('a call made while the connection re-opens runs once it is there', async () => {
  const gate = connectionGate(1000)
  let connection
  const waiting = gate.wait(
    'host',
    () => connection,
    () => true,
  )
  connection = 'open'
  gate.settle('host')
  assert.equal(await waiting, 'open')
})

test('a call is refused at once when no attempt is under way, and as soon as the attempt fails', async () => {
  const gate = connectionGate(1000)
  assert.equal(
    await gate.wait(
      'host',
      () => undefined,
      () => false,
    ),
    undefined,
  )
  let pending = true
  const waiting = gate.wait(
    'host',
    () => undefined,
    () => pending,
  )
  pending = false
  gate.settle('host')
  assert.equal(await waiting, undefined)
})

test('a connection that never opens stops holding the call after the wait, and another host does not release it', async () => {
  const gate = connectionGate(20)
  const started = Date.now()
  const waiting = gate.wait(
    'host',
    () => undefined,
    () => true,
  )
  gate.settle('other')
  assert.equal(await waiting, undefined)
  assert.ok(Date.now() - started >= 15)
})

test('a host is used only on this protocol: an older one is kept for its update, a newer one waits for this app', () => {
  assert.equal(protocolStatus(2), 'online')
  assert.equal(protocolStatus(1), 'hostOutdated')
  assert.equal(protocolStatus(undefined), 'hostOutdated')
  assert.equal(protocolStatus(3), 'appOutdated')
  // Checked again in the background without flickering, until it updates.
  assert.equal(mayConnect('hostOutdated'), true)
  assert.equal(attemptStatus('hostOutdated', true), null)
  // Nothing on this phone changes a newer host's answer until the app updates, which starts it again.
  assert.equal(mayConnect('appOutdated'), false)
  assert.equal(restoredStatus('appOutdated'), 'connecting')
})
