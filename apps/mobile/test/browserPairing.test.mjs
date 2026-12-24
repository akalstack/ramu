import { test } from 'node:test'
import assert from 'node:assert/strict'
import { browserDevice } from '../src/runtime/browserDevice.ts'
import { browserReaches, savedHostFor } from '../src/runtime/browserPairing.ts'

test('a browser is named by what it is and what it runs on', () => {
  const name = (agent, touch) => browserDevice(agent, touch).name
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  assert.equal(name(`${mac}Version/26.0 Safari/605.1.15`), 'Safari on macOS')
  assert.equal(name(`${mac}Chrome/140.0.0.0 Safari/537.36`), 'Chrome on macOS')
  assert.equal(name(`${mac}Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`), 'Edge on macOS')
  assert.equal(name(`${mac}Version/26.0 Safari/605.1.15`, 5), 'Safari on iPadOS')
  const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  assert.equal(name(`${phone}CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`), 'Chrome on iOS')
  assert.equal(name('Mozilla/5.0 (Android 16; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0'), 'Firefox on Android')
  assert.equal(browserDevice('Mozilla/5.0 (Linux; Android 16; Pixel 10) Chrome/140 Mobile Safari/537').os.form, 'phone')
  assert.equal(browserDevice('Mozilla/5.0 (Linux; Android 16; Tab) Chrome/140 Safari/537').os.form, 'tablet')
  assert.deepEqual(browserDevice('something else'), {
    name: 'Browser',
    os: { os: 'unknown', form: 'computer', model: 'Browser' },
  })
})

test('a page served over https pairs only with an https address', () => {
  assert.equal(browserReaches('https://ramu-abc.akalstack.com', 'https:'), true)
  assert.equal(browserReaches('http://192.168.1.4:7788', 'https:'), false)
  assert.equal(browserReaches('http://127.0.0.1:7788', 'http:'), true)
})

test('opening a link again opens the host it already paired with, unless the host’s key changed', () => {
  const key = 'a'.repeat(64)
  const host = { id: '1', address: 'https://ramu-abc.akalstack.com', status: 'online', sealKey: key }
  const at = (offer) => savedHostFor({ url: host.address, ...offer }, [host])?.id
  assert.equal(at({}), '1')
  assert.equal(at({ key }), '1')
  assert.equal(at({ key, url: 'https://moved.example' }), '1')
  assert.equal(at({ key: 'b'.repeat(64) }), undefined)
  assert.equal(savedHostFor({ url: host.address }, [{ ...host, status: 'revoked' }]), undefined)
})
