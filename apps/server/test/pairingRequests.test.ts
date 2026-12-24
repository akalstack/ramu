import { afterEach, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AUTH_SCHEME } from '@ramu/contracts'
import { DeviceStore } from '../src/remote/devices'
import { RemoteAccess } from '../src/remote/access'
import { PairingRequests } from '../src/remote/pairingRequests'
import { PROTOCOL_HEADER, PROTOCOL_VERSION } from '@ramu/contracts'
import { kemKeys } from '@ramu/shared/kem'
import {
  PAIR_REQUEST_PATH,
  PAIR_REVEAL_PATH,
  pairCommit,
  pairHybridCommit,
  pairKeys,
  requestPairing,
} from '@ramu/shared/pairRequest'

const random = (bytes: number) => new Uint8Array(randomBytes(bytes))
const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
})

const PAGE = 'https://app.example'

async function fixture(discoverable = true, tunneled = false, offered = false) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-pairing-'))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  const devices = new DeviceStore(join(dir, 'devices.json'))
  const pairing = new PairingRequests({ devices, hostId: 'host-1', accepting: () => discoverable })
  const access = new RemoteAccess({
    devices,
    hostId: 'host-1',
    pairing,
    browserOrigins: [PAGE],
    pairingOffered: () => offered,
    ...(tunneled ? { peer: () => ({ address: '192.168.1.23', tunneled: true }) } : {}),
  })
  const server: Server = createServer(async (req, res) => {
    const device = await access.accept(req, res)
    if (device === undefined) return
    res.writeHead(200).end(device.id)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(
    () =>
      new Promise<void>((resolve) => {
        server.close(resolve as () => void)
        server.closeAllConnections()
      }),
  )
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const post = async (path: string, body: unknown, signal?: AbortSignal, origin?: string) => {
    const response = await fetch(base + path, {
      method: 'POST',
      headers: { [PROTOCOL_HEADER]: String(PROTOCOL_VERSION), ...(origin ? { Origin: origin } : {}) },
      body: JSON.stringify(body),
      signal,
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : null }
  }
  return { devices, pairing, base, post }
}

it('refuses pairing requests that arrive through the public address, so nobody online can prompt the person', async () => {
  const { pairing, post } = await fixture(true, true)
  const keys = pairKeys(random)
  const response = await post(PAIR_REQUEST_PATH, { name: 'Not nearby', commit: pairCommit(keys.publicKey) })
  expect(response.status).toBe(401)
  expect(response.body.error).toMatch(/nearby/)
  expect(pairing.list()).toEqual([])
})

it('lets the browser page ask through the public address only while a person has a pairing offer open', async () => {
  const ask = async (offered: boolean, origin?: string) => {
    const { pairing, post } = await fixture(true, true, offered)
    const keys = pairKeys(random)
    const { status } = await post(
      PAIR_REQUEST_PATH,
      { name: 'Chrome on macOS', commit: pairCommit(keys.publicKey) },
      undefined,
      origin,
    )
    return { status, asked: pairing.list().length > 0 || status === 200 }
  }
  expect((await ask(true, PAGE)).status).toBe(200)
  expect(await ask(false, PAGE)).toEqual({ status: 401, asked: false })
  expect(await ask(true, 'https://elsewhere.example')).toMatchObject({ asked: false })
  expect(await ask(true)).toEqual({ status: 401, asked: false })
})

/** Waits until the request shows at the host, then answers it the way the person at the host would. */
async function answerAtHost(pairing: PairingRequests, decide: (id: string, code: string) => void) {
  for (let i = 0; i < 100; i++) {
    const [request] = pairing.list()
    if (request) return decide(request.id, request.code)
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('No request reached the host')
}

it('pairs a nearby device once a person at the host approves the matching code, with no code opened first', async () => {
  const { devices, pairing, base, post } = await fixture()
  let shown = ''
  const pairingDone = requestPairing({
    post: (path, body, signal) => post(path, body, signal),
    name: 'Ahmad’s iPhone',
    random,
    onCode: (code) => (shown = code),
    signal: new AbortController().signal,
  })
  let approvedCode = ''
  await answerAtHost(pairing, (id, code) => {
    approvedCode = code
    expect(pairing.list()[0]).toMatchObject({ name: 'Ahmad’s iPhone', address: '127.0.0.1' })
    pairing.approve(id, 'viewer')
  })
  const result = await pairingDone
  expect(shown).toBe(approvedCode)
  expect(result).toMatchObject({ hostId: 'host-1', role: 'viewer' })
  // Approval leaves no usable code behind.
  expect(devices.offers()).toEqual([])
  expect(() => pairing.approve(pairing.list()[0]?.id ?? 'gone', 'owner')).toThrow('expired')
  const authorized = await fetch(base + '/anything', { headers: { Authorization: `${AUTH_SCHEME} ${result.token}` } })
  expect(await authorized.text()).toBe(result.deviceId)
})

it('tells the device when the host declines', async () => {
  const { devices, pairing, post } = await fixture()
  const done = requestPairing({
    post: (path, body, signal) => post(path, body, signal),
    name: 'Phone',
    random,
    onCode() {},
    signal: new AbortController().signal,
  })
  await answerAtHost(pairing, (id) => pairing.deny(id))
  await expect(done).rejects.toThrow('declined')
  expect(devices.list()).toEqual([])
  // The same address waits a minute before it can raise the prompt again.
  const again = await post(PAIR_REQUEST_PATH, { name: 'Phone', commit: pairCommit(pairKeys(random).publicKey) })
  expect(again.status).toBe(429)
})

it('accepts requests only while the host is discoverable or has an offer open, and one matching reveal', async () => {
  const { devices, pairing, post } = await fixture(false)
  const keys = pairKeys(random)
  const commit = pairCommit(keys.publicKey)
  expect((await post(PAIR_REQUEST_PATH, { name: 'Phone', commit })).status).toBe(401)
  expect(pairing.list()).toEqual([])
  const open = new PairingRequests({ devices, hostId: 'host-1' })
  expect(() => open.begin('10.0.0.2', { name: 'Phone', commit })).toThrow('not discoverable')
  devices.createCode(Date.now(), 'owner')
  expect(open.begin('10.0.0.2', { name: 'Phone', commit }).requestId).toBeTruthy()
})

it('shows a request at the host only after one reveal that matches the commitment', async () => {
  const { pairing, post } = await fixture()
  const keys = pairKeys(random)
  const commit = pairCommit(keys.publicKey)
  const begun = await post(PAIR_REQUEST_PATH, { name: 'Phone', commit })
  expect(begun.status).toBe(200)
  // Nothing shows at the host until the device reveals the key it committed to.
  expect(pairing.list()).toEqual([])
  const other = pairKeys(random)
  expect((await post(PAIR_REVEAL_PATH, { requestId: begun.body.requestId, key: other.publicKey })).status).toBe(401)
  // A failed reveal ends the request; revealing the right key afterwards does not revive it.
  expect((await post(PAIR_REVEAL_PATH, { requestId: begun.body.requestId, key: keys.publicKey })).status).toBe(404)
  expect(pairing.list()).toEqual([])
})

it('a request the account relayed gets the host’s addresses sealed to that device', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-pair-relay-'))
  try {
    const devices = new DeviceStore(join(dir, 'devices.json'))
    const pairing = new PairingRequests({
      devices,
      hostId: 'host-1',
      accepting: (peer) => peer.startsWith('account:'),
      addresses: () => ['https://home.example.ts.net', 'http://192.168.1.20:7788'],
    })
    const seen: unknown[] = []
    const peer = 'account:device-a'
    const answer = async (path: string, body: unknown) => {
      seen.push(body)
      if (path === PAIR_REQUEST_PATH) return { status: 200, body: pairing.begin(peer, body) }
      if (path === PAIR_REVEAL_PATH) {
        const revealed = pairing.reveal(peer, body)
        void answerAtHost(pairing, (id) => pairing.approve(id, 'owner'))
        return { status: 200, body: revealed }
      }
      const waited = await pairing.wait(peer, body)
      seen.push(waited)
      return { status: 200, body: waited }
    }
    const result = await requestPairing({
      post: answer,
      name: 'Phone',
      random: (bytes) => new Uint8Array(randomBytes(bytes)),
      onCode: () => {},
      signal: new AbortController().signal,
    })
    expect(result.addresses).toEqual(['https://home.example.ts.net', 'http://192.168.1.20:7788'])
    // What crossed the relay never names an address in the clear.
    expect(JSON.stringify(seen)).not.toMatch(/ts\.net|192\.168/)
    // A nearby device is not let in by the account's door.
    expect(() =>
      pairing.begin('192.168.1.50', { commit: pairCommit(pairKeys((n) => new Uint8Array(randomBytes(n))).publicKey) }),
    ).toThrow(/not discoverable/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

/** A host that takes only what the account relays, and each way a sender named `peer` reaches it. */
function relayedHost(options: Partial<ConstructorParameters<typeof PairingRequests>[0]> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-pair-account-'))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  const devices = new DeviceStore(join(dir, 'devices.json'))
  const pairing = new PairingRequests({
    devices,
    hostId: 'host-1',
    accepting: (peer) => peer.startsWith('account:'),
    addresses: () => ['https://home.example.ts.net'],
    ...options,
  })
  const ask = (peer: string, name = 'Phone', kind?: 'host') => {
    const keys = pairKeys(random)
    const { requestId } = pairing.begin(peer, { name, kind, commit: pairCommit(keys.publicKey) })
    pairing.reveal(peer, { requestId, key: keys.publicKey })
    return requestId
  }
  return { devices, pairing, ask }
}

it('never lets in what the account relays until a person approves it: not a device, not another host', () => {
  const { devices, pairing, ask } = relayedHost({ hostLinkRefusal: () => null })
  ask('account:phone')
  ask('account:studio', 'Studio (agents)', 'host')
  expect(devices.list()).toEqual([])
  expect(pairing.list()).toMatchObject([
    { name: 'Phone', viaAccount: true },
    { name: 'Studio (agents)', viaAccount: true, kind: 'host' },
  ])
  // A host pairing has one kind of access, whatever is picked for it.
  pairing.approve(pairing.list()[1]!.id, 'viewer')
  expect(devices.list()).toMatchObject([{ kind: 'host', maxAccess: 'edits' }])
})

it('limits what the account can put in front of the person, whatever senders it names', () => {
  let now = 1_000
  const { pairing, ask } = relayedHost({ now: () => now })
  const first = ask('account:one')
  ask('account:two')
  expect(() => ask('account:three')).toThrow(/busy with other requests/)
  pairing.deny(first)
  // One decline holds off every sender the account can name, and a nearby device is not held up by it.
  expect(() => ask('account:four')).toThrow(/declined/)
  now += 5 * 60_000
  expect(pairing.list()).toEqual([])
  ask('account:four')
})

it('takes out of a device’s name what could rewrite the line it is shown in', () => {
  const { pairing, ask } = relayedHost()
  ask('account:phone', 'Ada\u001b[2K\u009b1A\u202e enohP\u2028x')
  expect(pairing.list()[0]!.name).toBe('Ada[2K1A enohPx')
})

it('refuses a relayed request while no other device can reach this host, so no pairing is left that cannot connect', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-pair-unreachable-'))
  try {
    const devices = new DeviceStore(join(dir, 'devices.json'))
    const pairing = new PairingRequests({
      devices,
      hostId: 'host-1',
      accepting: (peer) => peer.startsWith('account:'),
      addresses: () => [],
    })
    const keys = pairKeys(random)
    expect(() => pairing.begin('account:phone', { name: 'Phone', commit: pairCommit(keys.publicKey) })).toThrow(
      /This network or Anywhere/,
    )
    expect(devices.list()).toEqual([])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('links a host on the same account for its agents only while allowed here, as a host pairing under the usual ceiling', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-pair-host-'))
  try {
    const devices = new DeviceStore(join(dir, 'devices.json'))
    let allowed = false
    const pairing = new PairingRequests({
      devices,
      hostId: 'host-1',
      accepting: (peer) => peer.startsWith('account:'),
      addresses: () => ['https://home.example.ts.net'],
      hostLinkRefusal: () => (allowed ? null : 'Turn on “Let hosts on my Ramu account ask to link”.'),
    })
    const relay = (peer: string) => async (path: string, body: unknown) => {
      try {
        if (path === PAIR_REQUEST_PATH) return { status: 200, body: pairing.begin(peer, body) }
        if (path === PAIR_REVEAL_PATH) return { status: 200, body: pairing.reveal(peer, body) }
        return { status: 200, body: await pairing.wait(peer, body, AbortSignal.timeout(200)) }
      } catch (error) {
        return { status: (error as { status?: number }).status ?? 400, body: { error: (error as Error).message } }
      }
    }
    const link = (peer: string) =>
      requestPairing({
        post: relay(peer),
        name: 'Studio (agents)',
        kind: 'host',
        random,
        onCode: () => {},
        signal: AbortSignal.timeout(2_000),
      })

    await expect(link('account:studio')).rejects.toThrow(/Let hosts on my Ramu account ask to link/)
    // A nearby device can never ask for a host pairing, whatever is allowed.
    allowed = true
    await expect(link('192.168.1.50')).rejects.toThrow(/ramu pair/)
    expect(devices.list()).toEqual([])

    const linking = link('account:studio')
    await answerAtHost(pairing, (id) => pairing.approve(id, 'owner'))
    const result = await linking
    expect(result).toMatchObject({ kind: 'host', role: 'owner', addresses: ['https://home.example.ts.net'] })
    const [device] = devices.list()
    // A host pairing: no device permissions, Allow edits at most, and active on its own (no device's Agents to follow).
    expect(device).toMatchObject({ kind: 'host', maxAccess: 'edits', name: 'Studio (agents)' })
    expect(device!.permissions).toBeUndefined()
    expect(devices.hostPairingActive(device!)).toBe(true)
    expect(devices.authenticate(`${AUTH_SCHEME} ${result.token}`)?.id).toBe(device!.id)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('runs version 2 with a device that offers it, version 1 with an older one, and marks both', () => {
  const { pairing } = relayedHost()
  const keys = pairKeys(random)
  const commit = pairCommit(keys.publicKey)
  const older = pairing.begin('account:old', { name: 'Old', commit })
  expect(older).not.toHaveProperty('version')
  expect(older.requestId).toMatch(/^h2-/)
  expect(pairing.reveal('account:old', { requestId: older.requestId, key: keys.publicKey })).toEqual({ ok: true })
  expect(pairing.list()).toMatchObject([{ name: 'Old', code: expect.stringMatching(/^\d{3} \d{3}$/) }])

  const kemKey = Buffer.from(kemKeys(random).publicKey).toString('hex')
  const offer = { name: 'New', commit, hybridCommit: pairHybridCommit(keys.publicKey, kemKey) }
  const newer = pairing.begin('account:new', offer)
  expect(newer).toMatchObject({ version: 2, requestId: expect.stringMatching(/^h2-/) })
  const { kem } = pairing.reveal('account:new', { requestId: newer.requestId, key: keys.publicKey, kemKey })
  expect(kem).toHaveLength(1088 * 2)
})

it('refuses a reveal without, or with other than, the ML-KEM key committed to, and never goes on in version 1', () => {
  const [mine, other] = [kemKeys(random), kemKeys(random)].map((kem) => Buffer.from(kem.publicKey).toString('hex'))
  // The right length and committed to, but no ML-KEM key.
  const invalid = 'f'.repeat(mine!.length)
  for (const [committed, revealed] of [
    [mine, undefined],
    [mine, other],
    [mine, mine!.slice(2)],
    [mine, { length: 1 }],
    [invalid, invalid],
  ]) {
    const { pairing } = relayedHost()
    const keys = pairKeys(random)
    const { requestId } = pairing.begin('account:phone', {
      commit: pairCommit(keys.publicKey),
      hybridCommit: pairHybridCommit(keys.publicKey, committed as string),
    })
    expect(() => pairing.reveal('account:phone', { requestId, key: keys.publicKey, kemKey: revealed })).toThrow(
      'did not match',
    )
    expect(pairing.list()).toEqual([])
    expect(() => pairing.reveal('account:phone', { requestId, key: keys.publicKey, kemKey: mine })).toThrow('expired')
  }
  const { pairing } = relayedHost()
  for (const hybridCommit of ['zz', 7, null, 'a'.repeat(65)])
    expect(() => pairing.begin('account:phone', { commit: 'a'.repeat(64), hybridCommit })).toThrow(
      'Invalid pairing request',
    )
})

it('never shows a request whose ML-KEM ciphertext was changed on the way, so no stray device is left', async () => {
  const { devices, pairing } = relayedHost()
  const pair = (change: (kem: string) => string) =>
    requestPairing({
      post: async (path, body) => {
        try {
          if (path === PAIR_REQUEST_PATH) return { status: 200, body: pairing.begin('account:phone', body) }
          if (path === PAIR_REVEAL_PATH) {
            const { kem } = pairing.reveal('account:phone', body)
            // Nothing to approve until the device proved its side.
            expect(pairing.list()).toEqual([])
            return { status: 200, body: { ok: true, kem: change(kem!) } }
          }
          const waiting = pairing.wait('account:phone', body)
          if (pairing.list()[0]) pairing.approve(pairing.list()[0]!.id, 'viewer')
          return { status: 200, body: await waiting }
        } catch (error) {
          return { status: 401, body: { error: (error as Error).message } }
        }
      },
      name: 'Phone',
      random,
      onCode() {},
      signal: AbortSignal.timeout(2_000),
    })
  await expect(pair((kem) => (kem.startsWith('0') ? '1' : '0') + kem.slice(1))).rejects.toThrow('did not match')
  expect(devices.list()).toEqual([])
  await expect(pair((kem) => kem)).resolves.toMatchObject({ role: 'viewer' })
  expect(devices.list()).toHaveLength(1)
})
