import { afterEach, expect, it, vi } from 'vitest'
import { LINK_LIMITS, LINK_URL, type LinkReply } from '@ramu/shared/ramuLink'
import { HostCredentialStore } from '../src/credentials/store'
import { LinkClient, RETRY_MS, parseRelay } from '../src/remote/ramuLink'

afterEach(() => vi.useRealTimers())

const usage = { bytes: 0, countedAt: 0 }

/** A relay that answers each POST with the next reply, and records every call. */
function relay(replies: LinkReply[]) {
  const calls: { method: string; path: string; body: unknown; auth: string | null }[] = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    calls.push({
      method: init?.method ?? 'GET',
      path: url.pathname,
      body: init?.body ? JSON.parse(String(init.body)) : null,
      auth: new Headers(init?.headers).get('authorization'),
    })
    if (url.pathname === '/v1/pool') return Response.json({ capacity: 950, used: 950, waiting: 3 })
    if (init?.method === 'POST' && url.pathname === '/v1/links') return Response.json(replies.shift())
    return new Response(null, { status: 204 })
  }) as typeof fetch
  return { calls, fetcher }
}

function client(
  fetcher: typeof fetch,
  bearer: string | null | (() => string | null) = 'session-token',
  wanted?: () => boolean,
) {
  const state = new Map<string, unknown>()
  const vault = new Map<string, string>()
  const changed = vi.fn()
  const make = () =>
    new LinkClient({
      hostId: 'host-1',
      hostName: () => 'Studio Mac',
      bearer: async () => (typeof bearer === 'function' ? bearer() : bearer),
      getState: (key, fallback) => (state.has(key) ? (structuredClone(state.get(key)) as never) : fallback),
      setState: (key, value) => void state.set(key, structuredClone(value)),
      changed,
      credentials: new HostCredentialStore(async (_service, key) => ({
        setPassword: async (value) => void vault.set(key, value),
        getPassword: async () => vault.get(key) ?? null,
        deletePassword: async () => vault.delete(key),
      })),
      fetch: fetcher,
      wanted,
    })
  return { link: make(), make, changed, vault }
}

it('asks the relay with the account session and the listener port, and keeps the token in the credential store', async () => {
  const { calls, fetcher } = relay([
    { state: 'active', hostname: 'ramu-abc.akalstack.com', token: 'tunnel-token', releasesAt: 99, usage },
  ])
  const { link, vault } = client(fetcher)
  const lease = await link.lease(LINK_URL, 'http://127.0.0.1:7788')
  expect(lease).toEqual({ token: 'tunnel-token', url: 'https://ramu-abc.akalstack.com' })
  expect(calls[0]).toMatchObject({
    method: 'POST',
    path: '/v1/links',
    auth: 'Bearer session-token',
    body: { hostId: 'host-1', name: 'Studio Mac', port: 7788, https: false },
  })
  expect([...vault.values()].join()).toContain('tunnel-token')
  expect(link.status()).toMatchObject({ state: 'active', hostname: 'ramu-abc.akalstack.com', releasesAt: 99 })
})

it('reconnects after a restart with the kept token before the relay answers, and follows a changed token', async () => {
  const first = relay([{ state: 'active', hostname: 'ramu-abc.akalstack.com', token: 'old', releasesAt: 1, usage }])
  const host = client(first.fetcher)
  await host.link.lease(LINK_URL, 'http://127.0.0.1:7788')
  let answer: (reply: Response) => void = () => {}
  const slow = vi.fn<typeof fetch>(async () => new Promise<Response>((resolve) => (answer = resolve)))
  const restarted = new LinkClient({ ...(host.link as unknown as { host: object }).host, fetch: slow } as never)
  const leased = vi.fn()
  restarted.onLease = leased
  expect(await restarted.lease(LINK_URL, 'http://127.0.0.1:7788')).toEqual({
    token: 'old',
    url: 'https://ramu-abc.akalstack.com',
  })
  await vi.waitFor(() => expect(slow).toHaveBeenCalled())
  answer(Response.json({ state: 'active', hostname: 'ramu-abc.akalstack.com', token: 'new', releasesAt: 2, usage }))
  await vi.waitFor(() => expect(leased).toHaveBeenCalledWith({ token: 'new', url: 'https://ramu-abc.akalstack.com' }))
})

it('waits on the list when every slot is taken and starts the tunnel when a later check finds one', async () => {
  vi.useFakeTimers()
  const { fetcher } = relay([
    { state: 'waitlisted', position: 4, capacity: 950 },
    { state: 'active', hostname: 'ramu-new.akalstack.com', token: 't', releasesAt: 5, usage },
  ])
  const { link } = client(fetcher)
  const leased = vi.fn()
  link.onLease = leased
  expect(await link.lease(LINK_URL, 'http://127.0.0.1:7788')).toBeNull()
  expect(link.status()).toMatchObject({ state: 'waitlisted', position: 4 })
  await vi.advanceTimersByTimeAsync(LINK_LIMITS.waitlistCheckMs)
  expect(leased).toHaveBeenCalledWith({ token: 't', url: 'https://ramu-new.akalstack.com' })
  expect(link.status().state).toBe('active')
})

it('says why there is no link: signed out, suspended, or the account’s slot is on another host', async () => {
  expect(await client(relay([]).fetcher, null).link.lease(LINK_URL, 'http://127.0.0.1:7788')).toBeNull()
  const suspended = client(relay([{ state: 'suspended', until: 7, usage }]).fetcher).link
  await suspended.lease(LINK_URL, 'http://127.0.0.1:7788')
  expect(suspended.status()).toMatchObject({ state: 'suspended', until: 7 })
  const taken = client(relay([{ state: 'taken', hostName: 'Office PC' }]).fetcher).link
  await taken.lease(LINK_URL, 'http://127.0.0.1:7788')
  expect(taken.status()).toMatchObject({ state: 'taken', takenBy: 'Office PC' })
  const signedOut = client(relay([]).fetcher, null).link
  await signedOut.lease(LINK_URL, 'http://127.0.0.1:7788')
  expect(signedOut.status().state).toBe('signed-out')
})

it('asks again after the relay fails, waiting longer each time, and only while the link is still in use', async () => {
  vi.useFakeTimers()
  const { calls, fetcher } = relay([
    { state: 'unavailable', reason: 'relay-error' },
    { state: 'unavailable', reason: 'relay-error' },
    { state: 'active', hostname: 'ramu-back.akalstack.com', token: 't', releasesAt: 5, usage },
  ])
  let inUse = true
  const { link } = client(fetcher, 'session-token', () => inUse)
  const leased = vi.fn()
  link.onLease = leased
  expect(await link.lease(LINK_URL, 'http://127.0.0.1:7788')).toBeNull()
  expect(link.status()).toMatchObject({ state: 'unavailable', reason: 'relay-error' })
  await vi.advanceTimersByTimeAsync(RETRY_MS)
  expect(calls.filter((call) => call.path === '/v1/links')).toHaveLength(2)
  // The second failure waits twice as long.
  await vi.advanceTimersByTimeAsync(RETRY_MS)
  expect(calls.filter((call) => call.path === '/v1/links')).toHaveLength(2)
  await vi.advanceTimersByTimeAsync(RETRY_MS)
  expect(leased).toHaveBeenCalledWith({ token: 't', url: 'https://ramu-back.akalstack.com' })

  const idle = relay([{ state: 'unavailable', reason: 'relay-error' }])
  const unused = client(idle.fetcher, 'session-token', () => inUse).link
  await unused.lease(LINK_URL, 'http://127.0.0.1:7788')
  inUse = false
  await vi.advanceTimersByTimeAsync(RETRY_MS * 4)
  expect(idle.calls.filter((call) => call.path === '/v1/links')).toHaveLength(1)
})

it('asks the relay as soon as this host signs in, instead of waiting for the next start', async () => {
  let bearer: string | null = null
  const { calls, fetcher } = relay([
    { state: 'active', hostname: 'ramu-me.akalstack.com', token: 't', releasesAt: 5, usage },
  ])
  const { link } = client(fetcher, () => bearer)
  const leased = vi.fn()
  link.onLease = leased
  await link.lease(LINK_URL, 'http://127.0.0.1:7788')
  expect(link.status().state).toBe('signed-out')
  link.accountChanged()
  await Promise.resolve()
  expect(calls).toHaveLength(0)
  bearer = 'session-token'
  link.accountChanged()
  link.accountChanged()
  await vi.waitFor(() => expect(leased).toHaveBeenCalledWith({ token: 't', url: 'https://ramu-me.akalstack.com' }))
  expect(calls.filter((call) => call.path === '/v1/links')).toHaveLength(1)
  expect(link.status().state).toBe('active')
})

it('lets any number of devices use the link, counts them, reports use at most hourly, and releases the slot', async () => {
  const { calls, fetcher } = relay([
    { state: 'active', hostname: 'ramu-abc.akalstack.com', token: 't', releasesAt: 1, usage },
  ])
  const { link } = client(fetcher)
  await link.lease(LINK_URL, 'http://127.0.0.1:7788')
  for (let i = 0; i < 8; i++) link.arrived(`d${i}`)
  link.arrived('d0')
  expect(link.status().devices).toBe(8)
  link.leave('d1')
  expect(link.status().devices).toBe(7)
  await vi.waitFor(() => expect(calls.filter((call) => call.path.endsWith('/seen'))).toHaveLength(1))
  expect(link.routed('RAMU-ABC.akalstack.com:443')).toBe(true)
  expect(link.routed('192.168.1.5:7788')).toBe(false)
  await link.release()
  expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: '/v1/links/host-1' })
  expect(link.status()).toMatchObject({ hostname: null })
})

it('names every host holding the account’s links, and gives one back from here to take this host’s own', async () => {
  const { calls, fetcher } = relay([
    {
      state: 'taken',
      hostName: 'Studio',
      hosts: [
        { hostId: 'studio', name: 'Studio' },
        { hostId: 'office', name: 'Office' },
        { hostId: 'server', name: 'Server' },
      ],
    },
    { state: 'active', hostname: 'ramu-new.akalstack.com', token: 't', releasesAt: 5, usage },
  ])
  const { link } = client(fetcher)
  const leased = vi.fn()
  link.onLease = leased
  await link.lease(LINK_URL, 'http://127.0.0.1:7788')
  expect(link.status()).toMatchObject({ state: 'taken', takenBy: 'Studio' })
  expect(link.status().holders?.map((held) => held.name)).toEqual(['Studio', 'Office', 'Server'])
  await expect(link.releaseOther('host-1')).rejects.toThrow(/does not hold/)
  await link.releaseOther('office')
  expect(calls.some((call) => call.method === 'DELETE' && call.path === '/v1/links/office')).toBe(true)
  expect(leased).toHaveBeenCalledWith({ token: 't', url: 'https://ramu-new.akalstack.com' })
  expect(link.status().state).toBe('active')
})

it('reads the pool once in a while and accepts only a well-formed answer', async () => {
  const { calls, fetcher } = relay([])
  const { link } = client(fetcher)
  expect(await link.pool(LINK_URL)).toEqual({ capacity: 950, used: 950, waiting: 3 })
  await link.pool(LINK_URL)
  expect(calls.filter((call) => call.path === '/v1/pool')).toHaveLength(1)
  expect(link.cachedPool()).toEqual({ capacity: 950, used: 950, waiting: 3 })
})

it('accepts a relay address with https and no path', () => {
  expect(parseRelay(undefined)).toBe(LINK_URL)
  expect(parseRelay('https://link.example.com/')).toBe('https://link.example.com')
  expect(parseRelay('http://localhost:8787')).toBe('http://localhost:8787')
  expect(() => parseRelay('http://link.example.com')).toThrow(/https/)
  expect(() => parseRelay('https://link.example.com/v1')).toThrow(/no path/)
})

it('shows the relay the same secret every time, kept in the credential store and nowhere else', async () => {
  const active: LinkReply = { state: 'active', hostname: 'ramu-abc.akalstack.com', token: 't', releasesAt: 1, usage }
  const { calls, fetcher } = relay([active, active])
  const { link, make, vault } = client(fetcher)
  await link.lease(LINK_URL, 'http://127.0.0.1:7788')
  await make().lease(LINK_URL, 'http://127.0.0.1:7788')
  await vi.waitFor(() => expect(calls.filter((call) => call.method === 'POST')).toHaveLength(2))
  const secrets = calls.filter((call) => call.method === 'POST').map((call) => (call.body as { secret: string }).secret)
  expect(secrets[0]).toMatch(/^[0-9a-f]{64}$/)
  expect(secrets[1]).toBe(secrets[0])
  expect([...vault.values()].join()).toContain(secrets[0])
})
