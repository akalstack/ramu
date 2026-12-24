import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { sealedHost, sealPublicKey } from '@ramu/shared/sealed'
import { holdSealKey, sealedHosts } from '../src/runtime/sealedHosts.ts'

const random = (bytes) => new Uint8Array(randomBytes(bytes))
const secret = random(32)
const key = sealPublicKey(secret)

/** A host at the far end of a byte socket: it keeps what crossed the wire and what was asked inside. */
function host() {
  const wire = []
  const asked = []
  const urls = []
  const sockets = (url, handlers) => {
    urls.push(url)
    let channel = null
    queueMicrotask(() => handlers.onopen())
    return {
      send(bytes) {
        wire.push(Buffer.from(bytes))
        queueMicrotask(() => {
          if (!channel) {
            const answer = sealedHost(secret, bytes, random)
            channel = answer.channel
            return handlers.onbytes(answer.hello)
          }
          const request = JSON.parse(Buffer.from(channel.open(bytes).payload).toString())
          asked.push(request)
          const reply =
            request.path === '/socket'
              ? { status: 101 }
              : { status: 200, headers: { 'x-test': 'yes' }, body: '{"ok":1}' }
          handlers.onbytes(channel.seal(new TextEncoder().encode(JSON.stringify(reply))))
        })
      },
      close() {},
    }
  }
  return { wire, asked, urls, sockets }
}

test('a request carrying a sealed host’s token travels sealed, and any other goes as it is', async () => {
  const far = host()
  const plain = []
  const fetch = sealedHosts({ random: async () => random, sockets: far.sockets }).fetch(async (url) => {
    plain.push(url)
    return { status: 204 }
  })
  holdSealKey('secret-token', key)

  await fetch('https://link.example/health', { headers: { Authorization: 'Bearer other-token' } })
  assert.deepEqual(plain, ['https://link.example/health'])
  assert.equal(far.urls.length, 0)

  const response = await fetch('https://link.example/identity?x=1', {
    headers: { Authorization: 'Bearer secret-token' },
  })
  assert.equal(response.ok, true)
  assert.equal(response.headers.get('X-Test'), 'yes')
  assert.deepEqual(await response.json(), { ok: 1 })
  assert.deepEqual(far.urls, ['wss://link.example/sealed'])
  assert.equal(far.asked[0].path, '/identity?x=1')
  assert.equal(far.asked[0].headers.authorization, 'Bearer secret-token')
  assert.equal(Buffer.concat(far.wire).includes('secret-token'), false)
  assert.equal(plain.length, 1)
})

test('a socket for a sealed host’s token is opened sealed', async () => {
  const far = host()
  const plain = []
  const factory = sealedHosts({ random: async () => random, sockets: far.sockets }).sockets((url) => {
    plain.push(url)
    return { send() {}, close() {} }
  })
  holdSealKey('socket-token', key)
  await new Promise((resolve, reject) => {
    factory(
      'wss://link.example/socket',
      { Authorization: 'Bearer socket-token' },
      { onopen: resolve, onmessage() {}, onclose: reject },
    )
  })
  assert.deepEqual(plain, [])
  assert.equal(far.asked[0].path, '/socket')
  assert.equal(Buffer.concat(far.wire).includes('socket-token'), false)
})

test('a phone without secure randomness refuses rather than send the token unsealed', async () => {
  const plain = []
  const fetch = sealedHosts({ random: async () => null, sockets: () => assert.fail('opened a socket') }).fetch(
    async (url) => plain.push(url),
  )
  holdSealKey('held-token', key)
  await assert.rejects(fetch('https://link.example/health', { headers: { Authorization: 'Bearer held-token' } }))
  assert.deepEqual(plain, [])
})
