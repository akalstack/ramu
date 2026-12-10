import { test } from 'node:test'
import assert from 'node:assert/strict'
import { followedName, savedHost } from '../src/runtime/hostName.ts'

test('a host not renamed on the phone takes the name it reports on every connection', () => {
  assert.deepEqual(followedName({ name: 'ip-172-31-5-9', named: false, address: 'https://a.example' }, 'Build box'), {
    name: 'Build box',
  })
  assert.deepEqual(followedName({ name: 'Build box', named: false, address: 'https://a.example' }, 'Build box'), {})
})

test('a name the person gave on the phone stays', () => {
  assert.deepEqual(followedName({ name: 'Mine', named: true, address: 'https://a.example' }, 'Build box'), {})
})

test('a 1.x save on its placeholder name follows the host; one that never said follows only a name the host went by', () => {
  const placeholder = savedHost({ name: '10.0.0.5', auto: true, address: 'http://10.0.0.5:7788' })
  assert.deepEqual(placeholder, { name: '10.0.0.5', named: false, address: 'http://10.0.0.5:7788', plainLan: true })
  assert.deepEqual(followedName(placeholder, 'Studio'), { name: 'Studio' })
  const copied = savedHost({ name: 'studio', auto: false, address: 'https://a.example' })
  assert.equal('auto' in copied, false)
  assert.deepEqual(followedName(copied, 'studio'), { named: false })
  assert.deepEqual(followedName({ name: 'My server', address: 'https://a.example' }, 'Build box'), { named: true })
  // A host that has not said its name leaves the save as it is.
  assert.deepEqual(followedName({ name: 'My server', address: 'https://a.example' }, undefined), {})
})

test('a save from before pairing recorded how the token travels keeps what it allowed, and records it once', () => {
  // The local-network choice older versions saved still counts as paired over plain http.
  assert.equal(savedHost({ name: 'a', address: 'https://ramu-abc.akalstack.com', plainLan: true }).plainLan, true)
  assert.equal(savedHost({ name: 'b', address: 'http://192.168.1.4:7788', plainLan: false }).plainLan, false)
  // Unsaid: a host working over plain http today keeps doing so; one on https or a VPN keeps to encrypted routes.
  assert.equal(savedHost({ name: 'c', address: 'http://192.168.1.4:7788' }).plainLan, true)
  assert.equal(savedHost({ name: 'd', address: 'https://ramu-abc.akalstack.com' }).plainLan, false)
  assert.equal(savedHost({ name: 'e', address: 'http://100.99.1.2:7788' }).plainLan, false)
})
