import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodePairLink, encodePairWebLink } from '../../../packages/contracts/src/index.ts'
import { pairCodeIn, pairProblem, pairedName, readPaste, readScan, showWelcome } from '../src/runtime/pairingModel.ts'

const http = (url) => url.startsWith('http:')
const soon = () => Date.now() + 60_000

test('a scanned code with an encrypted address pairs at once, as a getramu.dev or ramu:// link', () => {
  const offer = { url: 'https://studio.local:7788', code: 'ABCDE-FGHJK', expiresAt: soon() }
  for (const data of [encodePairWebLink(offer), encodePairLink(offer)])
    assert.deepEqual(readScan(data, http), { kind: 'pair', offer })
})

test('plain HTTP or a missing code goes to review, and an old or foreign code says why', () => {
  assert.equal(
    readScan(encodePairWebLink({ url: 'http://192.168.1.4:7788', code: 'ABCDE-FGHJK' }), http).kind,
    'review',
  )
  assert.equal(readScan('https://studio.local:7788', http).kind, 'review')
  const old = encodePairWebLink({ url: 'https://studio.local:7788', code: 'ABCDE-FGHJK', expiresAt: Date.now() - 1 })
  assert.deepEqual(readScan(old, http), { kind: 'expired' })
  assert.deepEqual(readScan('WIFI:S:home;T:WPA;P:secret;;', http), { kind: 'invalid' })
})

test('a link pasted into the address or code field reads as a scan; anything else stays as typed', () => {
  const offer = { url: 'https://studio.local:7788', code: 'ABCDE-FGHJK', expiresAt: soon() }
  assert.deepEqual(readPaste(encodePairWebLink(offer), http), { kind: 'pair', offer })
  assert.deepEqual(readPaste(`AB${encodePairLink(offer)}`, http), { kind: 'pair', offer })
  const plain = encodePairWebLink({ url: 'http://192.168.1.4:7788', code: 'ABCDE-FGHJK' })
  assert.equal(readPaste(plain, http)?.kind, 'review')
  const old = encodePairLink({ ...offer, expiresAt: Date.now() - 1 })
  assert.deepEqual(readPaste(old, http), { kind: 'expired' })
  for (const typed of ['https://studio.local:7788', 'ABCDE-FGHJK', 'studio.local'])
    assert.equal(readPaste(typed, http), null)
})

test('a pasted code is read however it is spaced or cased, and other text is not a code', () => {
  for (const text of ['ABCDE-FGHJK', ' abcde fghjk\n', 'abcdeFGHJK']) assert.equal(pairCodeIn(text), 'ABCDEFGHJK')
  for (const text of ['hello world!', '10010-10010', 'https://studio.local:7788', 'ABCDE-FGHJK-LMNOP', ''])
    assert.equal(pairCodeIn(text), null)
})

test('pairing failures read as what to do next, never as a bare status', () => {
  assert.deepEqual(pairProblem(new Error('That pairing code is wrong, already used or expired')), { kind: 'expired' })
  assert.deepEqual(pairProblem(new Error('Too many pairing attempts. Wait a minute.')), { kind: 'too-many' })
  assert.deepEqual(pairProblem(new TypeError('Network request failed')), { kind: 'unreachable' })
  assert.deepEqual(pairProblem(Object.assign(new Error('aborted'), { name: 'AbortError' })), { kind: 'unreachable' })
  assert.deepEqual(pairProblem(new Error('Pairing failed (403)')), { kind: 'other' })
  assert.deepEqual(pairProblem(new Error('Could not save the credential')), {
    kind: 'other',
    detail: 'Could not save the credential',
  })
})

test('the welcome screen shows only on a phone with no host that opened on the home list', () => {
  assert.equal(showWelcome({ hosts: 0, dismissed: false, start: true }), true)
  assert.equal(showWelcome({ hosts: 1, dismissed: false, start: true }), false)
  assert.equal(showWelcome({ hosts: 0, dismissed: true, start: true }), false)
  assert.equal(showWelcome({ hosts: 0, dismissed: false, start: false }), false)
})

test('a new host is named by its link, or by its address until it reports its own name', () => {
  assert.equal(pairedName({ url: 'https://studio.local:7788', name: 'Studio' }), 'Studio')
  assert.equal(pairedName({ url: 'https://studio.local:7788' }), 'studio.local')
})
