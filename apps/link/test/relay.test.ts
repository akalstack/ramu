import { beforeEach, expect, it } from 'vitest'
import { LINK_LIMITS, type LinkPool, type LinkReply } from '@ramu/shared/ramuLink'
import { createRelay } from '../src/relay'
import { TUNNEL_PREFIX, type Store } from '../src/pool'
import { fakeCloudflare, memoryStore, type FakeCloudflare } from './fakes'

const DAY = 24 * 60 * 60_000
let now = Date.UTC(2026, 10, 22, 12)
let store: Store
let cf: FakeCloudflare
let accountCalls = 0
let slugs = 0
const users: Record<string, string> = { 'token-alice': 'alice', 'token-bob': 'bob', 'token-carol': 'carol' }

const relayWith = (capacity: number) =>
  createRelay({
    store,
    cf,
    capacity,
    zone: 'akalstack.com',
    account: async (token) => {
      accountCalls++
      return users[token] ?? null
    },
    now: () => now,
    slug: () => `slug${++slugs}`,
  })

const ask = async (relay: ReturnType<typeof createRelay>, token: string, body: unknown, path = '/v1/links') => {
  const response = await relay.handle(
    new Request(`https://ramu-link.akalstack.com${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  return { status: response.status, body: (await response.json()) as LinkReply }
}
const send = (relay: ReturnType<typeof createRelay>, token: string, method: string, path: string) =>
  relay.handle(
    new Request(`https://ramu-link.akalstack.com${path}`, { method, headers: { Authorization: `Bearer ${token}` } }),
  )
const host = (hostId: string, port = 7788) => ({ hostId, name: `${hostId}-name`, port, https: false })

beforeEach(() => {
  now = Date.UTC(2026, 10, 22, 12)
  store = memoryStore()
  cf = fakeCloudflare()
  accountCalls = 0
  slugs = 0
})

it('gives a signed-in host a tunnel to its loopback port only, a CNAME and the token, idempotently', async () => {
  const relay = relayWith(2)
  const first = await ask(relay, 'token-alice', host('mac'))
  expect(first.status).toBe(200)
  expect(first.body).toMatchObject({
    state: 'active',
    hostname: 'ramu-slug1.akalstack.com',
    token: 'token-for-tunnel-1',
  })
  const tunnel = cf.tunnels.get('tunnel-1')!
  expect(tunnel.name).toBe(`${TUNNEL_PREFIX}slug1`)
  expect(tunnel.ingress).toEqual([
    { hostname: 'ramu-slug1.akalstack.com', service: 'http://localhost:7788' },
    { service: 'http_status:404' },
  ])
  expect([...cf.records.values()]).toEqual([{ name: 'ramu-slug1.akalstack.com', target: 'tunnel-1.cfargotunnel.com' }])
  const again = await ask(relay, 'token-alice', host('mac'))
  expect(again.body).toMatchObject({ state: 'active', hostname: 'ramu-slug1.akalstack.com' })
  expect(cf.calls.filter((call) => call.startsWith('create'))).toHaveLength(1)
  // Each request for a tunnel asks the account service, so a signed-out session never gets a new token.
  expect(accountCalls).toBe(2)
})

it('stops a signed-out session at once, and serves housekeeping from the cache meanwhile', async () => {
  const relay = relayWith(2)
  expect((await ask(relay, 'token-alice', host('mac'))).status).toBe(200)
  now += 2 * 60 * 60_000
  accountCalls = 0
  expect((await send(relay, 'token-alice', 'POST', '/v1/links/mac/seen')).status).toBe(204)
  expect((await send(relay, 'token-alice', 'POST', '/v1/links/mac/seen')).status).toBe(204)
  expect(accountCalls).toBe(1)
  delete users['token-alice']
  try {
    expect((await ask(relay, 'token-alice', host('mac'))).status).toBe(401)
    // The refusal also drops the cached session, so housekeeping stops too.
    expect((await send(relay, 'token-alice', 'POST', '/v1/links/mac/seen')).status).toBe(401)
  } finally {
    users['token-alice'] = 'alice'
  }
})

it('refuses a missing session and a bad body', async () => {
  const relay = relayWith(2)
  expect((await ask(relay, 'token-nobody', host('mac'))).status).toBe(401)
  expect((await ask(relay, 'token-alice', { hostId: 'mac', name: 'x', port: 99999, https: false })).status).toBe(400)
  expect((await ask(relay, 'token-alice', { ...host('../etc') })).status).toBe(400)
})

it('keeps a link for three hosts per account, each with its own address, and names them to a fourth', async () => {
  const relay = relayWith(10)
  const hostnames = []
  for (const id of ['mac', 'linux', 'server']) {
    const reply = await ask(relay, 'token-alice', host(id))
    expect(reply.body).toMatchObject({ state: 'active' })
    hostnames.push((reply.body as { hostname: string }).hostname)
  }
  expect(new Set(hostnames).size).toBe(3)
  const fourth = await ask(relay, 'token-alice', host('laptop'))
  expect(fourth).toEqual({
    status: 409,
    body: {
      state: 'taken',
      hostName: 'mac-name',
      hosts: [
        { hostId: 'mac', name: 'mac-name' },
        { hostId: 'linux', name: 'linux-name' },
        { hostId: 'server', name: 'server-name' },
      ],
    },
  })
  // Another account is unaffected, and giving one back from the fourth host makes room for it.
  expect((await ask(relay, 'token-bob', host('b'))).body).toMatchObject({ state: 'active' })
  expect((await send(relay, 'token-alice', 'DELETE', '/v1/links/server')).status).toBe(204)
  expect(store.slotOf('alice', 'server')).toBeNull()
  expect((await ask(relay, 'token-alice', host('laptop'))).body).toMatchObject({ state: 'active' })
  // Bob cannot give back Alice's slot by naming her host.
  expect((await send(relay, 'token-bob', 'DELETE', '/v1/links/mac')).status).toBe(204)
  expect(store.slotOf('alice', 'mac')).not.toBeNull()
})

it('waitlists when full and admits in order as slots free', async () => {
  const relay = relayWith(1)
  await ask(relay, 'token-alice', host('a'))
  expect((await ask(relay, 'token-bob', host('b'))).body).toEqual({ state: 'waitlisted', position: 1, capacity: 1 })
  expect((await ask(relay, 'token-carol', host('c'))).body).toEqual({ state: 'waitlisted', position: 2, capacity: 1 })
  expect((await send(relay, 'token-alice', 'DELETE', '/v1/links/a')).status).toBe(204)
  expect(cf.tunnels.size).toBe(0)
  expect(cf.records.size).toBe(0)
  // Carol cannot jump the queue; Bob, first in line, takes the slot.
  expect((await ask(relay, 'token-carol', host('c'))).body).toEqual({ state: 'waitlisted', position: 2, capacity: 1 })
  expect((await ask(relay, 'token-bob', host('b'))).body).toMatchObject({ state: 'active' })
  const pool = (await (await relay.handle(new Request('https://ramu-link.akalstack.com/v1/pool'))).json()) as LinkPool
  expect(pool).toEqual({ capacity: 1, used: 1, waiting: 1 })
})

it('deletes the tunnel on a clean shutdown and makes a new one under the same address on return', async () => {
  const relay = relayWith(1)
  await ask(relay, 'token-alice', host('mac'))
  expect((await send(relay, 'token-alice', 'DELETE', '/v1/links/mac/online')).status).toBe(204)
  expect(cf.tunnels.size).toBe(0)
  // The name still exists meanwhile, so no DNS cache remembers it as missing.
  expect([...cf.records.values()].map((record) => record.name)).toEqual(['ramu-slug1.akalstack.com'])
  const back = await ask(relay, 'token-alice', host('mac', 7790))
  expect(back.body).toMatchObject({
    state: 'active',
    hostname: 'ramu-slug1.akalstack.com',
    token: 'token-for-tunnel-3',
  })
  expect(cf.tunnels.get('tunnel-3')!.ingress).toContainEqual({
    hostname: 'ramu-slug1.akalstack.com',
    service: 'http://localhost:7790',
  })
  expect([...cf.records.values()]).toEqual([{ name: 'ramu-slug1.akalstack.com', target: 'tunnel-3.cfargotunnel.com' }])
  expect(cf.calls.filter((call) => call.startsWith('delete-record'))).toEqual([])
})

it('keeps an offline host’s address without a tunnel, so only hosts online fill the relay', async () => {
  const relay = relayWith(1)
  await ask(relay, 'token-alice', host('mac'))
  expect((await send(relay, 'token-alice', 'DELETE', '/v1/links/mac/online')).status).toBe(204)
  expect(cf.tunnels.size).toBe(0)
  // Alice's address is kept, but takes no room: Bob comes online.
  expect((await ask(relay, 'token-bob', host('b'))).body).toMatchObject({ state: 'active' })
  const pool = (await (await relay.handle(new Request('https://ramu-link.akalstack.com/v1/pool'))).json()) as LinkPool
  expect(pool).toEqual({ capacity: 1, used: 1, waiting: 0 })
  // Back while the relay is full, Alice waits in line and keeps her address.
  expect((await ask(relay, 'token-alice', host('mac'))).body).toEqual({ state: 'waitlisted', position: 1, capacity: 1 })
  expect(store.slotOf('alice', 'mac')).toMatchObject({ slug: 'slug1', tunnelId: null })
  expect((await send(relay, 'token-bob', 'DELETE', '/v1/links/b/online')).status).toBe(204)
  expect((await ask(relay, 'token-alice', host('mac'))).body).toMatchObject({
    state: 'active',
    hostname: 'ramu-slug1.akalstack.com',
  })
  expect(store.waiting()).toEqual([])
})

it('deletes the DNS record of a host that stays away for a week, counted from when it went, never of one online', async () => {
  const relay = relayWith(100)
  await ask(relay, 'token-alice', host('mac'))
  await ask(relay, 'token-bob', host('b'))
  now += 10 * DAY
  await send(relay, 'token-alice', 'DELETE', '/v1/links/mac/online')
  await relay.sweep()
  now += 6 * DAY
  await relay.sweep()
  expect(cf.records.size).toBe(2)
  now += DAY
  await relay.sweep()
  expect([...cf.records.values()].map((record) => record.name)).toEqual(['ramu-slug2.akalstack.com'])
  expect(store.slotOf('alice', 'mac')).toMatchObject({ slug: 'slug1', dnsRecordId: null })
  expect((await ask(relay, 'token-alice', host('mac'))).body).toMatchObject({ hostname: 'ramu-slug1.akalstack.com' })
  expect(cf.records.size).toBe(2)
})

it('gives up the records of the hosts offline longest when they near the capacity', async () => {
  const relay = relayWith(3)
  for (const [token, id] of [
    ['token-alice', 'a'],
    ['token-bob', 'b'],
    ['token-carol', 'c'],
  ] as const) {
    await ask(relay, token, host(id))
    now += 1000
  }
  await send(relay, 'token-bob', 'DELETE', '/v1/links/b/online')
  now += 1000
  await send(relay, 'token-alice', 'DELETE', '/v1/links/a/online')
  await relay.sweep()
  expect([...cf.records.values()].map((record) => record.name)).toEqual([
    'ramu-slug1.akalstack.com',
    'ramu-slug3.akalstack.com',
  ])
})

it('reports a relay error without losing the slot when Cloudflare fails', async () => {
  const relay = relayWith(1)
  cf.fail = true
  expect(await ask(relay, 'token-alice', host('mac'))).toEqual({
    status: 503,
    body: { state: 'unavailable', reason: 'relay-error' },
  })
  cf.fail = false
  expect((await ask(relay, 'token-alice', host('mac'))).body).toMatchObject({ state: 'active' })
})

it('sweeps tunnels down past the limit, never-connected ones and orphans, leaving others alone', async () => {
  const relay = relayWith(3)
  await ask(relay, 'token-alice', host('a'))
  await ask(relay, 'token-bob', host('b'))
  const old = now - 2 * 60 * 60_000
  cf.listed = [
    { id: 'tunnel-1', name: `${TUNNEL_PREFIX}slug1`, status: 'down', createdAt: old, connectedAt: old },
    { id: 'tunnel-3', name: `${TUNNEL_PREFIX}slug2`, status: 'inactive', createdAt: old, connectedAt: null },
    { id: 'stray', name: `${TUNNEL_PREFIX}gone`, status: 'inactive', createdAt: old, connectedAt: null },
    { id: 'mine', name: 'my-own-tunnel', status: 'down', createdAt: old, connectedAt: old },
  ]
  expect((await relay.sweep()).deleted).toBe(2)
  expect(cf.calls).toContain('delete tunnel-3')
  expect(cf.calls).toContain('delete stray')
  expect(cf.calls).not.toContain('delete mine')
  expect(store.slotOf('alice', 'a')!.tunnelId).toBe('tunnel-1')
  now += LINK_LIMITS.offlineReleaseMs
  expect((await relay.sweep()).deleted).toBe(1)
  expect(cf.calls).toContain('delete tunnel-1')
  expect(store.slotOf('alice', 'a')).toMatchObject({ tunnelId: null, slug: 'slug1' })
})

it('warns about and then releases an address no device used, unless the host reports use', async () => {
  const relay = relayWith(2)
  await ask(relay, 'token-alice', host('a'))
  await ask(relay, 'token-bob', host('b'))
  now += LINK_LIMITS.idleWarnDays * DAY
  expect((await send(relay, 'token-bob', 'POST', '/v1/links/b/seen')).status).toBe(204)
  const warned = await relay.sweep()
  expect(warned.warned).toBe(1)
  expect(store.slotOf('alice', 'a')!.warnedAt).toBe(now)
  now += (LINK_LIMITS.idleReleaseDays - LINK_LIMITS.idleWarnDays) * DAY
  const released = await relay.sweep()
  expect(released.released).toBe(1)
  expect(store.slotOf('alice', 'a')).toBeNull()
  expect(store.slotOf('bob', 'b')).not.toBeNull()
})

it('suspends a host over the month traffic until the next month, then lets it back', async () => {
  const relay = relayWith(1)
  await ask(relay, 'token-alice', host('a'))
  cf.bytes = new Map([['ramu-slug1.akalstack.com', LINK_LIMITS.monthlyBytes]])
  const summary = await relay.sweep()
  expect(summary).toMatchObject({ counted: true, suspended: 1 })
  expect(cf.tunnels.size).toBe(0)
  const refused = await ask(relay, 'token-alice', host('a'))
  expect(refused).toMatchObject({ status: 403, body: { state: 'suspended', until: Date.UTC(2026, 11, 1) } })
  now = Date.UTC(2026, 11, 1, 1)
  expect((await ask(relay, 'token-alice', host('a'))).body).toMatchObject({
    state: 'active',
    usage: { bytes: 0 },
  })
})

it('gives a host’s tunnel only to that host, not to every sign-in of its account', async () => {
  const relay = relayWith(2)
  const mac = { ...host('mac'), secret: 'a'.repeat(64) }
  expect((await ask(relay, 'token-alice', mac)).body).toMatchObject({ state: 'active' })
  for (const thief of [host('mac'), { ...host('mac', 9999), secret: 'b'.repeat(64) }]) {
    const reply = await ask(relay, 'token-alice', thief)
    expect(reply).toEqual({ status: 403, body: { state: 'unavailable', reason: 'not-this-host' } })
  }
  // The refused requests changed nothing: the host still gets its own tunnel on its own port.
  expect((await ask(relay, 'token-alice', mac)).body).toMatchObject({ state: 'active' })
  expect(store.slotOf('alice', 'mac')!.port).toBe(7788)
})

it('ends the tunnel an older request was handed once the host binds its address', async () => {
  const relay = relayWith(2)
  const before = (await ask(relay, 'token-alice', host('mac'))).body as { token: string; hostname: string }
  const after = (await ask(relay, 'token-alice', { ...host('mac'), secret: 'a'.repeat(64) })).body as typeof before
  expect(after.hostname).toBe(before.hostname)
  expect(after.token).not.toBe(before.token)
  expect((await ask(relay, 'token-alice', host('mac'))).status).toBe(403)
})
