import { randomBytes } from 'node:crypto'
import { expect, it } from 'vitest'
import {
  PAIR_REQUEST_PATH,
  PAIR_REVEAL_PATH,
  pairCommit,
  pairHybridCommit,
  pairHybridHost,
  pairKeys,
  pairRequestId,
  pairResultMac,
  pairSecrets,
  requestPairing,
  type PairPost,
} from '../src/pairRequest'

const random = (bytes: number) => new Uint8Array(randomBytes(bytes))

/** A host from before version 2 that approves at once. */
function host(options: { tamper?: boolean; hostId?: string } = {}) {
  const keys = pairKeys(random)
  let commit = ''
  let deviceKey = ''
  const secrets = () =>
    pairSecrets(keys.secret, deviceKey, { requestId: 'r1', hostId: 'h1', commit, deviceKey, hostKey: keys.publicKey })
  const post: PairPost = async (path, body) => {
    const input = body as Record<string, string>
    if (path === PAIR_REQUEST_PATH) {
      commit = input.commit!
      return {
        status: 200,
        body: { requestId: 'r1', hostKey: keys.publicKey, hostId: 'h1', expiresAt: Date.now() + 60_000 },
      }
    }
    if (path === PAIR_REVEAL_PATH) {
      if (pairCommit(input.key!) !== commit) return { status: 401, body: { error: 'mismatch' } }
      deviceKey = input.key!
      return { status: 200, body: { ok: true } }
    }
    const fields = {
      deviceId: 'd1',
      role: 'owner' as const,
      hostId: 'h1',
      expiresAt: null,
    }
    const mac = pairResultMac(secrets().macKey, fields)
    return {
      status: 200,
      body: {
        state: 'approved',
        ...fields,
        hostId: options.hostId ?? 'h1',
        mac: options.tamper ? (mac[0] === '0' ? '1' : '0') + mac.slice(1) : mac,
      },
    }
  }
  return { post, shown: () => secrets().code, token: () => secrets().token }
}

it('shows the same code on both sides and derives the same token without sending it', async () => {
  const fake = host()
  let code = ''
  const sent: unknown[] = []
  const result = await requestPairing({
    post: (path, body, signal) => {
      sent.push(body)
      return fake.post(path, body, signal)
    },
    name: 'Phone',
    random,
    onCode: (value) => (code = value),
    signal: new AbortController().signal,
  })
  expect(code).toMatch(/^\d{3} \d{3}$/)
  expect(code).toBe(fake.shown())
  expect(result).toMatchObject({ deviceId: 'd1', hostId: 'h1', role: 'owner', token: fake.token() })
  expect(JSON.stringify(sent)).not.toContain(result.token)
})

it('refuses an approval that does not come from the host that ran the exchange', async () => {
  for (const options of [{ tamper: true }, { hostId: 'other' }])
    await expect(
      requestPairing({
        post: host(options).post,
        name: 'Phone',
        random,
        onCode() {},
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('did not match')
})

it('gives each side of a relay a different code', () => {
  const device = pairKeys(random)
  const relay = pairKeys(random)
  const realHost = pairKeys(random)
  const deviceSide = {
    requestId: 'r',
    hostId: 'h',
    commit: pairCommit(device.publicKey),
    deviceKey: device.publicKey,
    hostKey: relay.publicKey,
  }
  const hostSide = {
    requestId: 'r',
    hostId: 'h',
    commit: pairCommit(relay.publicKey),
    deviceKey: relay.publicKey,
    hostKey: realHost.publicKey,
  }
  const seen = pairSecrets(device.secret, relay.publicKey, deviceSide)
  const approved = pairSecrets(realHost.secret, relay.publicKey, hostSide)
  expect(seen.code).not.toBe(approved.code)
  expect(seen.token).not.toBe(approved.token)
  // Both honest sides of one exchange agree.
  expect(pairSecrets(relay.secret, device.publicKey, deviceSide)).toEqual(seen)
})

it('rejects malformed and low-order keys and passes on what the host says', async () => {
  const keys = pairKeys(random)
  const transcript = { requestId: 'r', hostId: 'h', commit: 'c', deviceKey: keys.publicKey, hostKey: '0'.repeat(64) }
  expect(() => pairSecrets(keys.secret, '0'.repeat(64), transcript)).toThrow('Invalid pairing key')
  expect(() => pairSecrets(keys.secret, 'zz', transcript)).toThrow('Invalid pairing key')
  expect(() => pairKeys(() => new Uint8Array(4))).toThrow('Secure random')
  await expect(
    requestPairing({
      post: async () => ({ status: 403, body: { error: 'This host is not discoverable.' } }),
      name: 'Phone',
      random,
      onCode() {},
      signal: new AbortController().signal,
    }),
  ).rejects.toThrow('This host is not discoverable.')
})

it('makes the number and token of version 1 as released apps do', () => {
  // Made by v1.1.0-rc.8 with these keys.
  const [device, other] = [4, 5].map((seed) => pairKeys((length) => new Uint8Array(length).fill(seed))) as [
    ReturnType<typeof pairKeys>,
    ReturnType<typeof pairKeys>,
  ]
  const secrets = pairSecrets(device.secret, other.publicKey, {
    requestId: 'r1',
    hostId: 'h1',
    commit: pairCommit(device.publicKey),
    deviceKey: device.publicKey,
    hostKey: other.publicKey,
  })
  expect({ ...secrets, macKey: Buffer.from(secrets.macKey).toString('hex') }).toEqual({
    code: '902 346',
    token: '1267ca05fe218b435e4eec3371460223981cf59db35af4894e058ee2ad08881c',
    macKey: '4fccfb70f072f8842059926c5fe476b30768072bc65f0f171ca225c91a47e5e5',
  })
})

type Message = Record<string, unknown>
/**
 * A host that knows version 2 and approves at once, reached through someone who may change each message on its way in
 * (`asked`) and out (`answered`).
 */
function newHost(
  between: { asked?(path: string, body: Message): Message; answered?(path: string, body: Message): Message } = {},
) {
  const keys = pairKeys(random)
  const requestId = pairRequestId('one')
  let begun: Message = {}
  let secrets: ReturnType<typeof pairSecrets> | null = null
  const answer = (path: string, input: Message): Message => {
    if (path === PAIR_REQUEST_PATH) {
      begun = input
      return {
        requestId,
        hostKey: keys.publicKey,
        hostId: 'h1',
        expiresAt: Date.now() + 60_000,
        ...(input.hybridCommit ? { version: 2 } : {}),
      }
    }
    if (path === PAIR_REVEAL_PATH) {
      const transcript = {
        requestId,
        hostId: 'h1',
        commit: String(begun.commit),
        deviceKey: String(input.key),
        hostKey: keys.publicKey,
      }
      if (!begun.hybridCommit) {
        secrets = pairSecrets(keys.secret, transcript.deviceKey, transcript)
        return { ok: true }
      }
      const kemKey = String(input.kemKey)
      const hybridCommit = String(begun.hybridCommit)
      expect(pairHybridCommit(transcript.deviceKey, kemKey)).toBe(hybridCommit)
      const made = pairHybridHost(keys.secret, { ...transcript, hybridCommit, kemKey }, random)
      secrets = made
      return { ok: true, kem: made.kem }
    }
    const fields = { deviceId: 'd1', role: 'owner' as const, hostId: 'h1', expiresAt: null }
    return { state: 'approved', ...fields, mac: pairResultMac(secrets!.macKey, fields) }
  }
  const post: PairPost = async (path, body) => {
    const asked = between.asked?.(path, body as Message) ?? (body as Message)
    const answered = answer(path, asked)
    return { status: 200, body: between.answered?.(path, answered) ?? answered }
  }
  const pair = (onCode: (code: string) => void = () => {}) =>
    requestPairing({ post, name: 'Phone', random, onCode, signal: new AbortController().signal })
  return { pair, secrets: () => secrets! }
}

it('pairs in version 2 when both sides know it: the same number and token, neither of them sent', async () => {
  const sent: string[] = []
  const keep = (_path: string, body: Message) => (sent.push(JSON.stringify(body)), body)
  const host = newHost({ asked: keep, answered: keep })
  let code = ''
  const result = await host.pair((shown) => (code = shown))
  expect(code).toBe(host.secrets().code)
  expect(result.token).toBe(host.secrets().token)
  expect(sent.join()).not.toContain(result.token)
  expect(sent.join()).toContain('"kem"')
  // The account service passes on messages of at most 4096 characters, and answers of at most 16,384.
  expect(Math.max(...sent.map((body) => body.length))).toBeLessThan(4096)
})

it('refuses when someone in between hides that both sides know version 2', async () => {
  const withoutOffer = (path: string, { hybridCommit, ...body }: Message) =>
    path === PAIR_REQUEST_PATH ? body : { hybridCommit, ...body }
  await expect(newHost({ asked: withoutOffer }).pair()).rejects.toThrow(/changed the pairing/)
  await expect(newHost({ answered: (_path, { version: _version, ...body }) => body }).pair()).rejects.toThrow(
    /changed the pairing/,
  )
})

it('shows different numbers when the mark of a newer host is taken off too', async () => {
  const strip = {
    asked: (path: string, { hybridCommit, ...body }: Message) =>
      path === PAIR_REQUEST_PATH ? body : { ...(hybridCommit ? { hybridCommit } : {}), ...body },
    answered: (path: string, body: Message) =>
      path === PAIR_REQUEST_PATH ? { ...body, requestId: String(body.requestId).replace('h2-', '') } : body,
  }
  const host = newHost(strip)
  let code = ''
  await expect(host.pair((shown) => (code = shown))).rejects.toThrow('did not match')
  expect(code).not.toBe(host.secrets().code)
  // Moving the mark into the host's id, which stands beside it, does not bring the numbers together either.
  const moved = newHost({
    ...strip,
    answered: (path, body) =>
      path === PAIR_REQUEST_PATH
        ? { ...body, requestId: 'h2', hostId: `${String(body.requestId).slice(3)}:${String(body.hostId)}` }
        : body,
  })
  await expect(moved.pair((shown) => (code = shown))).rejects.toThrow('did not match')
  expect(code).not.toBe(moved.secrets().code)
})

it('gives another token, and no pairing, for a changed ML-KEM ciphertext, though the number cannot show it', async () => {
  const flip = (hex: string) => (hex.startsWith('0') ? '1' : '0') + hex.slice(1)
  const host = newHost({
    answered: (path, body) => (path === PAIR_REVEAL_PATH ? { ...body, kem: flip(String(body.kem)) } : body),
  })
  let code = ''
  await expect(host.pair((shown) => (code = shown))).rejects.toThrow('did not match')
  expect(code).toBe(host.secrets().code)
})

it('refuses a missing, cut or oversized ML-KEM ciphertext', async () => {
  for (const change of [() => undefined, (hex: string) => hex.slice(2), (hex: string) => `${hex}00`, () => 7])
    await expect(
      newHost({
        answered: (path, body) => (path === PAIR_REVEAL_PATH ? { ok: true, kem: change(String(body.kem)) } : body),
      }).pair(),
    ).rejects.toThrow('invalid pairing answer')
})
