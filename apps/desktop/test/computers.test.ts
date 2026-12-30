import type { PushArgs } from '@ramu/shared/pushChannels'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RuntimeEndpoint } from '@ramu/contracts'
import { ComputerRegistry, LOCAL, networkSignature, upgradeWait, type ComputerDeps } from '../src/main/computers'
import { RemoteServers } from '../src/main/remoteServers'
import { deviceProofKey, hostProof, hostSealProof } from '@ramu/shared/hostProof'
import { OFFLINE_AFTER_MS } from '@ramu/shared/offlineHosts'

const dirs: string[] = []

it('detects address changes across Wi-Fi networks and ignores loopback interfaces', () => {
  const interfaces = (address: string) =>
    ({
      en0: [{ family: 'IPv4', address, netmask: '255.255.255.0', internal: false }],
      lo0: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }],
    }) as unknown as ReturnType<typeof import('node:os').networkInterfaces>
  expect(networkSignature(interfaces('192.168.1.8'))).not.toBe(networkSignature(interfaces('10.0.0.8')))
  expect(networkSignature(interfaces('192.168.1.8'))).toBe(networkSignature(interfaces('192.168.1.8')))
})

it('rechecks a verified LAN route as soon as a desktop interface changes', async () => {
  const { servers, streams, registry, deps } = setup()
  let address = '192.168.1.8'
  let lanAvailable = false
  deps.networkInterfaces = () =>
    ({
      en0: [{ family: 'IPv4', address, netmask: '255.255.255.0', internal: false }],
    }) as unknown as ReturnType<typeof import('node:os').networkInterfaces>
  // Paired on the local network, so its token may go back there; it is on its https address for now.
  const saved = await servers.add('http://192.168.1.9:7788', 'Studio', 'tok', Date.now(), undefined, {
    deviceId: 'dev1',
    hostId: HOST,
  })
  servers.setUrl(saved.id, 'https://studio.example')
  servers.setRoutes(saved.id, ['http://192.168.1.9:7788'])
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).startsWith('http://192.168.1.9') && !lanAvailable) throw new Error('LAN unavailable')
    const challenge = new URL(String(input)).searchParams.get('challenge')!
    return Response.json({
      hostId: HOST,
      proof: hostProof(deviceProofKey('tok'), HOST, challenge),
      routes: ['http://192.168.1.9:7788'],
    })
  })
  vi.stubGlobal('fetch', fetcher)
  registry.start()
  await vi.waitFor(() => expect(streams.has('https://studio.example')).toBe(true))
  streams.get('https://studio.example')!('background:connection', { connected: true })
  await vi.advanceTimersByTimeAsync(0)
  expect(servers.get(saved.id)?.url).toBe('https://studio.example')
  address = '10.0.0.8'
  lanAvailable = true
  await vi.advanceTimersByTimeAsync(2_000)
  expect(fetcher).toHaveBeenCalled()
  expect(servers.get(saved.id)?.url).toBe('http://192.168.1.9:7788')
  registry.stop()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  dirs.length = 0
})

const urlOf = (target: string | RuntimeEndpoint) =>
  typeof target === 'string' ? target : target.kind === 'http' ? target.url : target.path
/** Calls for one method, apart from the name each host is asked for when it connects. */
const callsOf = (invoke: ComputerDeps['invoke'], method = 'agent.counts') =>
  vi.mocked(invoke).mock.calls.filter((call) => call[1] === method)
/** Holds the first activity count until the test replies; the rest answer at once. */
function holdFirstCount(invoke: ComputerDeps['invoke']) {
  let reply!: (counts: { running: number; needsInput: number }) => void
  const answer = vi.mocked(invoke).getMockImplementation()!
  let held = false
  vi.mocked(invoke).mockImplementation(((target: string | RuntimeEndpoint, method: string, ...rest: unknown[]) => {
    if (method !== 'agent.counts' || held) return (answer as (...args: unknown[]) => unknown)(target, method, ...rest)
    held = true
    return new Promise((resolve) => {
      reply = resolve
    })
  }) as unknown as ComputerDeps['invoke'])
  return (counts: { running: number; needsInput: number }) => reply(counts)
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'ramu hosts '))
  dirs.push(dir)
  const servers = new RemoteServers(join(dir, 'remote-servers.json'), {
    available: async () => false,
    seal: async (t) => t,
    open: async (t) => t,
  })
  const streams = new Map<string, (...args: PushArgs) => void>(),
    stops: string[] = [],
    delivered: [string, string][] = []
  const counts = new Map<string, { running: number; needsInput: number }>()
  const ssh = { ensure: vi.fn(async () => {}), connect: vi.fn(), close: vi.fn(), closeAll: vi.fn() }
  const deps: ComputerDeps = {
    servers,
    deviceName: 'My Mac',
    localName: () => 'This host',
    local: '/tmp/local.sock',
    follow: async () => {},
    subscribe: (target: RuntimeEndpoint, receive) => {
      streams.set(urlOf(target), receive)
      return () => {
        stops.push(urlOf(target))
        streams.delete(urlOf(target))
      }
    },
    invoke: vi.fn(async (target: string | RuntimeEndpoint, method: string) => {
      if (method === 'agent.counts') return counts.get(urlOf(target)) ?? { running: 0, needsInput: 0 }
      return { running: true }
    }) as unknown as ComputerDeps['invoke'],
    pair: vi.fn(async () => ({ token: 'tok' })),
    renew: vi.fn(async (): Promise<{ token: string } | null> => null),
    ssh,
    deliver: (id, ...[channel]) => {
      delivered.push([id, channel])
    },
    changed: vi.fn(),
  }
  return { servers, streams, stops, delivered, counts, deps, ssh, registry: new ComputerRegistry(deps) }
}

it('lists this host first and connects every saved host at once', async () => {
  const { servers, streams, registry } = setup()
  const a = await servers.add('10.0.0.2:7788', 'Studio', 'a'),
    b = await servers.add('10.0.0.3:7788', 'Server', 'b')
  registry.start()
  expect([...streams.keys()].sort()).toEqual(['http://10.0.0.2:7788', 'http://10.0.0.3:7788'])
  const list = registry.list(LOCAL)
  expect(list.computers.map((c) => c.name)).toEqual(['This host', 'Studio', 'Server'])
  expect(list.computers.slice(1).map((c) => c.status)).toEqual(['connecting', 'connecting'])
  expect(list.current).toBe(LOCAL)
  expect(JSON.stringify(list)).not.toContain('"token"')
  expect([a.id, b.id]).toEqual(list.computers.slice(1).map((c) => c.id))
})

it('tracks each host’s connection independently, including a rejected token', async () => {
  const { servers, streams, registry, deps } = setup()
  const a = await servers.add('10.0.0.2:7788', 'Studio', 'a'),
    b = await servers.add('10.0.0.3:7788', 'Server', 'b')
  registry.start()
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: true })
  streams.get('http://10.0.0.3:7788')!('background:connection', { connected: false, rejected: true })
  const status = (id: string) => registry.list(LOCAL).computers.find((c) => c.id === id)!.status
  expect([status(a.id), status(b.id)]).toEqual(['connected', 'rejected'])
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: false, waiting: 'network' })
  expect(status(a.id)).toBe('offline')
  expect(deps.changed).toHaveBeenCalled()
})

it('shows a host on another Ramu version as such, and reads nothing from it until it reconnects on this one', async () => {
  const { servers, streams, registry, deps } = setup()
  const a = await servers.add('10.0.0.2:7788', 'Studio', 'a'),
    b = await servers.add('10.0.0.3:7788', 'Server', 'b')
  registry.start()
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: false, outdated: 'host' })
  streams.get('http://10.0.0.3:7788')!('background:connection', { connected: false, outdated: 'app' })
  expect([registry.status(a.id), registry.status(b.id)]).toEqual(['hostOutdated', 'appOutdated'])
  expect(deps.invoke).not.toHaveBeenCalled()
  // Updated, it restarts and connects on this version like any host.
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: true })
  expect(registry.status(a.id)).toBe('connected')
})

it('shows this host as connecting, not offline, while the app restarts its service', async () => {
  const { registry } = setup()
  const local = () => registry.list(LOCAL).computers.find((c) => c.id === LOCAL)!.status
  registry.setLocalStatus(false, true)
  expect(local()).toBe('connecting')
  registry.setLocalStatus(true)
  expect(local()).toBe('connected')
  // A drop nobody asked for has its time to come back; a service the person stopped does not come back by itself.
  registry.setLocalStatus(false)
  expect(local()).toBe('connecting')
  vi.advanceTimersByTime(OFFLINE_AFTER_MS)
  expect(local()).toBe('offline')
  registry.setLocalStatus(true)
  registry.setLocalStatus(false, false, true)
  expect(local()).toBe('offline')
})

it('keeps this host connecting through a restart that takes long, and offline once that restart failed', () => {
  const { registry } = setup()
  registry.setLocalStatus(false, true)
  vi.advanceTimersByTime(OFFLINE_AFTER_MS * 2)
  expect(registry.status(LOCAL)).toBe('connecting')
  registry.setLocalStatus(false)
  expect(registry.status(LOCAL)).toBe('offline')
})

describe('hosts that have not answered yet', () => {
  const at = (id: string) => `http://10.0.0.${id}:7788`
  const listed = (registry: ComputerRegistry) =>
    Object.fromEntries(registry.list(LOCAL).computers.map(({ name, status }) => [name, status]))

  it('are connecting in a list read before the connections start; a paused one is paused', async () => {
    const { servers, registry } = setup()
    const a = await servers.add(at('2'), 'Studio', 'a')
    const b = await servers.add(at('3'), 'Server', 'b')
    servers.update(b.id, { enabled: false })
    expect(listed(registry)).toMatchObject({ Studio: 'connecting', Server: 'paused' })
    expect([registry.status(a.id), registry.status(b.id)]).toEqual(['connecting', 'paused'])
  })

  it('stay connecting through failed tries, and each ends where it stands', async () => {
    const { servers, streams, registry } = setup()
    for (const [id, name] of [
      ['2', 'Slow'],
      ['3', 'Second try'],
      ['4', 'Off'],
      ['5', 'No network'],
      ['6', 'Refused'],
    ] as const)
      await servers.add(at(id), name, id)
    registry.start()
    const says = (id: string, payload: Parameters<Parameters<ComputerDeps['subscribe']>[1]>[1]) =>
      streams.get(at(id))!('background:connection', payload as never)
    for (const id of ['3', '4']) says(id, { connected: false, waiting: 'computer' })
    says('5', { connected: false, waiting: 'network' })
    says('6', { connected: false, rejected: true })
    const early = { Slow: 'connecting', Off: 'connecting', 'No network': 'offline', Refused: 'rejected' }
    expect(listed(registry)).toMatchObject({ ...early, 'Second try': 'connecting' })
    vi.advanceTimersByTime(5_000)
    says('3', { connected: true })
    vi.advanceTimersByTime(OFFLINE_AFTER_MS - 5_001)
    expect(listed(registry)).toMatchObject({ ...early, 'Second try': 'connected' })
    says('2', { connected: true })
    vi.advanceTimersByTime(1)
    expect(listed(registry)).toMatchObject({ Slow: 'connected', Off: 'offline' })
    // Later tries that fail do not bring Connecting back.
    says('4', { connected: false, waiting: 'computer' })
    expect(listed(registry)).toMatchObject({ Off: 'offline' })
  })

  it('are connecting again after a wake or a new network, and offline once that did not help', async () => {
    const { servers, streams, registry } = setup()
    const saved = await servers.add(at('2'), 'Studio', 'a')
    registry.start()
    const says = streams.get(at('2'))!
    says('background:connection', { connected: false, waiting: 'network' })
    expect(registry.status(saved.id)).toBe('offline')
    says('background:connection', { connected: false, connecting: true })
    expect(registry.list(LOCAL).computers[1]).toMatchObject({ status: 'connecting' })
    expect(registry.list(LOCAL).computers[1]!.again).toBeUndefined()
    vi.advanceTimersByTime(OFFLINE_AFTER_MS)
    expect(registry.status(saved.id)).toBe('offline')
  })

  it('stay listed as offline while the person tries them again, until they answer', async () => {
    const { servers, streams, registry } = setup()
    const saved = await servers.add(at('2'), 'Studio', 'a')
    registry.start()
    vi.advanceTimersByTime(OFFLINE_AFTER_MS)
    registry.retry(saved.id)
    expect(registry.list(LOCAL).computers[1]).toMatchObject({ status: 'connecting', again: true })
    streams.get(at('2'))!('background:connection', { connected: true })
    expect(registry.list(LOCAL).computers[1]!.again).toBeUndefined()
    streams.get(at('2'))!('background:connection', { connected: false, waiting: 'computer' })
    // Dropped just now, so this try is not one for a host that was offline.
    registry.retry(saved.id)
    expect(registry.list(LOCAL).computers[1]!.again).toBeUndefined()
    registry.stop()
  })
})

it('retrying an offline host keeps the other host connected and delivering events', async () => {
  const { servers, streams, stops, delivered, registry } = setup()
  const a = await servers.add('10.0.0.2:7788', 'Studio', 'a'),
    b = await servers.add('10.0.0.3:7788', 'Server', 'b')
  registry.start()
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: false, waiting: 'network' })
  const other = streams.get('http://10.0.0.3:7788')!
  other('background:connection', { connected: true })
  registry.retry(a.id)
  expect(stops).toEqual(['http://10.0.0.2:7788'])
  expect(streams.get('http://10.0.0.3:7788')).toBe(other)
  expect(registry.status(b.id)).toBe('connected')
  other('fs:changed', { cwd: '/repo', path: 'a.ts' })
  expect(delivered.at(-1)).toEqual([b.id, 'fs:changed'])
})

it('counts working and waiting threads per host when their state changes', async () => {
  const { servers, streams, counts, registry } = setup()
  const a = await servers.add('10.0.0.2:7788', 'Studio', 'a')
  registry.start()
  counts.set('http://10.0.0.2:7788', { running: 2, needsInput: 1 })
  streams.get('http://10.0.0.2:7788')!('agent:event', { sessionId: 's', event: { kind: 'state', state: 'running' } })
  streams.get('http://10.0.0.2:7788')!('agent:event', {
    sessionId: 's',
    event: { kind: 'state', state: 'needs-input' },
  })
  await vi.advanceTimersByTimeAsync(1000)
  expect(registry.list(LOCAL).computers.find((c) => c.id === a.id)).toMatchObject({ running: 2, needsInput: 1 })
  counts.set('/tmp/local.sock', { running: 1, needsInput: 0 })
  registry.observe(LOCAL, 'agent:event', { sessionId: 's', event: { kind: 'state', state: 'running' } })
  await vi.advanceTimersByTimeAsync(1000)
  expect(registry.list(a.id).computers[0]).toMatchObject({ id: LOCAL, running: 1 })
  expect(registry.list(a.id).current).toBe(a.id)
})

it('delivers each host’s events to that host only', async () => {
  const { servers, streams, delivered, registry } = setup()
  const a = await servers.add('10.0.0.2:7788', 'Studio', 'a')
  registry.start()
  streams.get('http://10.0.0.2:7788')!('fs:changed', { cwd: '/repo', path: 'a.ts' })
  expect(delivered).toEqual([[a.id, 'fs:changed']])
})

it('pairs, proves the token works, connects, and replaces a host paired again', async () => {
  const { servers, streams, stops, deps, registry } = setup()
  const first = await registry.pair('10.0.0.2:7788', ' ABCDE-FGHJK ', 'Studio')
  expect(deps.pair).toHaveBeenCalledWith('http://10.0.0.2:7788', 'ABCDE-FGHJK', 'My Mac')
  expect(first.name).toBe('Studio')
  expect(streams.has('http://10.0.0.2:7788')).toBe(true)
  const again = await registry.pair('http://10.0.0.2:7788', 'ZZZZZ-ZZZZZ', 'Studio 2')
  expect(again.id).not.toBe(first.id)
  expect(servers.list()).toHaveLength(1)
  expect(stops).toEqual(['http://10.0.0.2:7788'])
  expect(streams.has('http://10.0.0.2:7788')).toBe(true)
})

it('pairs at a link’s backup address when its own cannot be reached, and saves the host there', async () => {
  const { deps, registry } = setup()
  const noRoute = Object.assign(new Error('connect EHOSTUNREACH 192.168.1.4:7788'), { code: 'EHOSTUNREACH' })
  vi.mocked(deps.pair).mockRejectedValueOnce(noRoute)
  const paired = await registry.pair('192.168.1.4:7788', 'ABCDE-FGHJK', 'Studio', ['https://ramu-abc.akalstack.com'])
  expect(vi.mocked(deps.pair).mock.calls.map(([url]) => url)).toEqual([
    'http://192.168.1.4:7788',
    'https://ramu-abc.akalstack.com',
  ])
  expect(paired.url).toBe('https://ramu-abc.akalstack.com')
  // A refused code is the host's answer: the backup is never sent it.
  vi.mocked(deps.pair).mockClear()
  vi.mocked(deps.pair).mockRejectedValueOnce(new Error('The pairing code is wrong, already used or expired'))
  await expect(
    registry.pair('192.168.1.4:7788', 'ABCDE-FGHJK', 'Studio', ['https://ramu-abc.akalstack.com']),
  ).rejects.toThrow(/wrong/)
  expect(deps.pair).toHaveBeenCalledTimes(1)
})

it('does not save a host whose token fails the check', async () => {
  const { servers, deps, registry } = setup()
  vi.mocked(deps.invoke).mockRejectedValueOnce(new Error('The server rejected the access token'))
  await expect(registry.pair('10.0.0.2:7788', 'ABCDE-FGHJK', 'Studio')).rejects.toThrow(/rejected/)
  expect(servers.list()).toEqual([])
})

it('keeps a spent pairing credential when the first request cannot reach the host, and names it after the address', async () => {
  const { servers, deps, registry } = setup()
  vi.mocked(deps.invoke).mockRejectedValueOnce(new Error('Background service request timed out'))
  const paired = await registry.pair('10.0.0.2:7788', 'ABCDE-FGHJK', undefined)
  expect(paired.name).toBe('10.0.0.2')
  expect(servers.endpoint(paired.id)?.token).toBe('tok')
  // The grant is flagged until the host answers, and a confirmed pairing is never flagged.
  expect(paired.grantedUnreachable).toBe(true)
  expect(registry.list(LOCAL).computers.find((computer) => computer.id === paired.id)?.grantedUnreachable).toBe(true)
  registry.forget(paired.id)
  const confirmed = await registry.pair('10.0.0.3:7788', 'ABCDE-FGHJK', 'Verified')
  expect(confirmed.grantedUnreachable).toBeUndefined()
})

it('forgets a host and stops its connection, but never this host', async () => {
  const { servers, stops, registry } = setup()
  const a = await servers.add('10.0.0.2:7788', 'Studio', 'a')
  registry.start()
  registry.forget(a.id)
  expect(stops).toEqual(['http://10.0.0.2:7788'])
  expect(registry.list(LOCAL).computers).toHaveLength(1)
  expect(() => registry.forget(LOCAL)).toThrow()
  expect(registry.exists(a.id)).toBe(false)
  expect(() => registry.endpoint(a.id)).toThrow(/no longer saved/)
})

it('pauses one host persistently and resumes without disturbing another connection', async () => {
  const { servers, streams, stops, deps, registry } = setup()
  const a = await servers.add('10.0.0.2:7788', 'Studio', 'a'),
    b = await servers.add('10.0.0.3:7788', 'Server', 'b')
  registry.start()
  const other = streams.get(b.url)
  registry.update(a.id, { enabled: false, name: 'Workstation' })
  expect(registry.status(a.id)).toBe('paused')
  expect(streams.has(a.url)).toBe(false)
  expect(stops).toEqual([a.url])
  expect(streams.get(b.url)).toBe(other)
  registry.update(a.id, { enabled: true })
  expect(streams.has(a.url)).toBe(true)
  expect(streams.get(b.url)).toBe(other)
  const subscribe = vi.spyOn(deps, 'subscribe')
  registry.update(a.id, { name: 'Studio again' })
  expect(subscribe).not.toHaveBeenCalled()
})

it('does not connect a saved paused host at startup', async () => {
  const { servers, streams, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'a')
  servers.update(saved.id, { enabled: false })
  registry.start()
  expect(streams.size).toBe(0)
  expect(registry.list(LOCAL).computers[1]).toMatchObject({ status: 'paused', enabled: false, retryMode: 'events' })
})

it('cancels a pending activity refresh when a host is forgotten', async () => {
  const { servers, streams, deps, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'a')
  registry.start()
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: true })
  registry.forget(saved.id)
  await vi.advanceTimersByTimeAsync(1000)
  expect(callsOf(deps.invoke)).toHaveLength(0)
})

it('ignores activity replies from a connection that has gone offline', async () => {
  const { servers, streams, deps, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'a')
  const reply = holdFirstCount(deps.invoke)
  registry.start()
  const receive = streams.get('http://10.0.0.2:7788')!
  receive('background:connection', { connected: true })
  await vi.advanceTimersByTimeAsync(1000)
  receive('background:connection', { connected: false, waiting: 'network' })
  reply({ running: 2, needsInput: 1 })
  await Promise.resolve()
  expect(registry.list(LOCAL).computers.find((c) => c.id === saved.id)).toMatchObject({
    status: 'offline',
    running: 0,
    needsInput: 0,
  })
})

it('keeps only one activity request in flight and coalesces further changes', async () => {
  const { servers, streams, deps, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'a')
  const reply = holdFirstCount(deps.invoke)
  registry.start()
  const receive = streams.get(saved.url)!
  receive('background:connection', { connected: true })
  await vi.advanceTimersByTimeAsync(1000)
  for (let i = 0; i < 100; i++) {
    receive('agent:event', { sessionId: 's', event: { kind: 'state', state: 'running' } })
    await vi.advanceTimersByTimeAsync(20)
  }
  expect(callsOf(deps.invoke)).toHaveLength(1)
  reply({ running: 1, needsInput: 0 })
  await vi.advanceTimersByTimeAsync(1000)
  expect(callsOf(deps.invoke)).toHaveLength(2)
  registry.stop()
})

it('reciprocal A↔B connections stay direct and never echo events or counts back to their origin', async () => {
  const a = setup(),
    b = setup()
  const remoteB = await a.servers.add('10.0.0.2:7788', 'B', 'a-on-b')
  const remoteA = await b.servers.add('10.0.0.1:7788', 'A', 'b-on-a')
  a.counts.set(remoteB.url, { running: 2, needsInput: 1 })
  b.counts.set(remoteA.url, { running: 3, needsInput: 0 })
  a.registry.start()
  b.registry.start()
  a.streams.get(remoteB.url)!('background:connection', { connected: true })
  b.streams.get(remoteA.url)!('background:connection', { connected: true })
  a.streams.get(remoteB.url)!('agent:event', { sessionId: 'b-task', event: { kind: 'state', state: 'running' } })
  b.streams.get(remoteA.url)!('agent:event', { sessionId: 'a-task', event: { kind: 'state', state: 'running' } })
  await vi.advanceTimersByTimeAsync(3000)
  expect(a.registry.list(LOCAL).computers).toHaveLength(2)
  expect(b.registry.list(LOCAL).computers).toHaveLength(2)
  expect(a.delivered.filter(([, channel]) => channel === 'agent:event')).toEqual([[remoteB.id, 'agent:event']])
  expect(b.delivered.filter(([, channel]) => channel === 'agent:event')).toEqual([[remoteA.id, 'agent:event']])
  expect(callsOf(a.deps.invoke)).toHaveLength(1)
  expect(callsOf(b.deps.invoke)).toHaveLength(1)
  expect(a.deps.invoke).toHaveBeenCalledWith(
    expect.objectContaining({ url: remoteB.url, token: 'a-on-b' }),
    'agent.counts',
    [],
    expect.any(Object),
  )
  expect(a.registry.list(LOCAL).computers[1]).toMatchObject({ running: 2, needsInput: 1 })
  expect(b.registry.list(LOCAL).computers[1]).toMatchObject({ running: 3, needsInput: 0 })
  a.registry.forget(remoteB.id)
  expect(b.registry.status(remoteA.id)).toBe('connected')
  a.registry.stop()
  b.registry.stop()
})

it('brings up the tunnel before subscribing to an SSH host, and tears it down when forgotten', async () => {
  const { servers, streams, registry, ssh } = setup()
  const saved = await servers.add('http://127.0.0.1:49200', 'Build box', 'tok', 1, {
    target: 'build',
    remote: '127.0.0.1:7788',
  })
  registry.start()
  expect(ssh.ensure).toHaveBeenCalledWith(
    saved.id,
    expect.objectContaining({ ssh: { target: 'build', remote: '127.0.0.1:7788' } }),
  )
  expect(streams.size).toBe(0)
  await vi.advanceTimersByTimeAsync(0)
  expect([...streams.keys()]).toEqual(['http://127.0.0.1:49200'])
  expect(registry.list(LOCAL).computers[1]).toMatchObject({ ssh: 'build', url: 'http://127.0.0.1:49200' })
  registry.forget(saved.id)
  expect(ssh.close).toHaveBeenCalledWith(saved.id)
})

it('retries an SSH host whose tunnel cannot open, still connecting while it has time', async () => {
  const { servers, streams, registry, ssh } = setup()
  ssh.ensure.mockRejectedValueOnce(new Error('build is not a trusted host yet'))
  const saved = await servers.add('http://127.0.0.1:49200', 'Build box', 'tok', 1, {
    target: 'build',
    remote: '127.0.0.1:7788',
  })
  registry.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(registry.status(saved.id)).toBe('connecting')
  expect(streams.size).toBe(0)
  await vi.advanceTimersByTimeAsync(20_000)
  expect(ssh.ensure).toHaveBeenCalledTimes(2)
  expect([...streams.keys()]).toEqual(['http://127.0.0.1:49200'])
})

it('keeps an unreachable SSH host offline through its retries instead of flickering to connecting', async () => {
  const { servers, registry, ssh } = setup()
  let fail: (error: Error) => void = () => {}
  ssh.ensure.mockRejectedValueOnce(new Error('down'))
  ssh.ensure.mockRejectedValueOnce(new Error('down'))
  ssh.ensure.mockImplementationOnce(() => new Promise<void>((_, reject) => (fail = reject)))
  const saved = await servers.add('http://127.0.0.1:49200', 'Build box', 'tok', 1, {
    target: 'build',
    remote: '127.0.0.1:7788',
  })
  registry.start()
  await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS)
  expect(registry.status(saved.id)).toBe('offline')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(ssh.ensure).toHaveBeenCalledTimes(3)
  expect(registry.status(saved.id)).toBe('offline')
  fail(new Error('still down'))
  await vi.advanceTimersByTimeAsync(0)
  expect(registry.status(saved.id)).toBe('offline')
})

it('defaults browsing to all hosts and shares the filter without changing workspace ownership', async () => {
  const { registry, servers } = setup()
  const remote = await servers.add('10.0.0.9:7788', 'Studio', 'token')
  expect(registry.list(LOCAL).scope).toBeNull()
  expect(registry.list(remote.id).scope).toBeNull()
  registry.setScope(remote.id)
  expect(registry.list(LOCAL)).toMatchObject({ current: LOCAL, scope: remote.id })
  expect(registry.list(remote.id)).toMatchObject({ current: remote.id, scope: remote.id })
  registry.setScope(null)
  expect(registry.list(remote.id)).toMatchObject({ current: remote.id, scope: null })
  expect(() => registry.setScope('missing')).toThrow('no longer saved')
  registry.setScope(remote.id)
  registry.forget(remote.id)
  expect(registry.list(LOCAL).scope).toBeNull()
})

it('rotates a host token after connecting, once a month, and keeps the old one when the host declines', async () => {
  const flush = () => vi.advanceTimersByTimeAsync(0)
  const { servers, streams, deps, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'old')
  vi.mocked(deps.renew).mockResolvedValue({ token: 'n'.repeat(64) })
  registry.start()
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: true })
  await flush()
  expect(deps.renew).toHaveBeenCalledWith('http://10.0.0.2:7788', 'old')
  expect(servers.endpoint(saved.id)?.token).toBe('n'.repeat(64))
  expect(servers.renewedAt(saved.id)).not.toBeNull()
  // Reconnecting soon after does not rotate again.
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: true })
  await flush()
  expect(deps.renew).toHaveBeenCalledTimes(1)

  // The next connection follows threads and describes this device with the new token, not the one captured before
  // rotating: a call with the old one would replace the live socket and land here again, so the host never settles.
  const follow = vi.fn(async () => {})
  const rotated = setup()
  rotated.deps.follow = follow
  rotated.deps.thisDevice = () => ({ os: 'macos', form: 'computer' })
  await rotated.servers.add('10.0.0.4:7788', 'Laptop', 'first')
  vi.mocked(rotated.deps.renew).mockResolvedValue({ token: 'r'.repeat(64) })
  const registry3 = new ComputerRegistry(rotated.deps)
  registry3.start()
  rotated.streams.get('http://10.0.0.4:7788')!('background:connection', { connected: true })
  await flush()
  rotated.streams.get('http://10.0.0.4:7788')!('background:connection', { connected: true })
  await flush()
  const tokens = (calls: unknown[][]) => calls.map(([target]) => (target as { token: string }).token)
  expect(tokens(follow.mock.calls)).toEqual(['first', 'r'.repeat(64)])
  const describes = vi.mocked(rotated.deps.invoke).mock.calls.filter(([, method]) => method === 'device.describe')
  expect(tokens(describes).at(-1)).toBe('r'.repeat(64))
  // With this computer's own name, which replaces one the host kept from a pairing over a VPN.
  expect(describes.at(-1)![2]).toEqual([{ os: 'macos', form: 'computer' }, 'My Mac'])
  registry3.stop()

  const declined = setup()
  const second = await declined.servers.add('10.0.0.3:7788', 'Server', 'keep')
  vi.mocked(declined.deps.renew).mockResolvedValueOnce(null)
  declined.registry.start()
  declined.streams.get('http://10.0.0.3:7788')!('background:connection', { connected: true })
  await flush()
  expect(declined.deps.renew).toHaveBeenCalledTimes(1)
  expect(declined.servers.endpoint(second.id)?.token).toBe('keep')
  expect(declined.servers.renewedAt(second.id)).toBeNull()
})

const HOST = 'c'.repeat(32)
function answeringAs(hostId: string, token = 'tok', routes: string[] = []) {
  const seen: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      seen.push(url)
      const challenge = new URL(url).searchParams.get('challenge')!
      return Response.json({ hostId, proof: hostProof(deviceProofKey(token), hostId, challenge), routes })
    }),
  )
  return seen
}

it('moves a saved host to a new address only after the address proves it is the paired host', async () => {
  const { servers, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'tok', Date.now(), undefined, {
    deviceId: 'dev1',
    hostId: HOST,
  })
  const seen = answeringAs(HOST)
  expect(await registry.reviewAddress(saved.id, '10.0.0.9:7788')).toBe('moved')
  expect(servers.get(saved.id)?.url).toBe('http://10.0.0.9:7788')
  // Only the device id and a challenge were sent; no credential travelled to the new address.
  expect(seen[0]).toMatch(/^http:\/\/10\.0\.0\.9:7788\/identity\?device=dev1&challenge=[0-9a-f]{32}$/)
  vi.unstubAllGlobals()
})

it('remembers the other addresses a verified host names, and uses them only after they prove it too', async () => {
  const { servers, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'tok', Date.now(), undefined, {
    deviceId: 'dev1',
    hostId: HOST,
  })
  answeringAs(HOST, 'tok', ['http://10.0.0.9:7788'])
  expect(await registry.reviewAddress(saved.id, '10.0.0.5:7788')).toBe('moved')
  expect(servers.routesOf(saved.id)).toEqual(['http://10.0.0.9:7788'])
  // Another host answering on a learned address is not followed.
  answeringAs('d'.repeat(32))
  expect(await registry.reviewAddress(saved.id, servers.routesOf(saved.id)[0]!)).toBe('mismatch')
  expect(servers.get(saved.id)?.url).toBe('http://10.0.0.5:7788')
  vi.unstubAllGlobals()
})

it('keeps the working address when the new one is another host, or the pairing predates host identity', async () => {
  const { servers, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'tok', Date.now(), undefined, {
    deviceId: 'dev1',
    hostId: HOST,
  })
  answeringAs('d'.repeat(32))
  expect(await registry.reviewAddress(saved.id, '10.0.0.9:7788')).toBe('mismatch')
  expect(servers.get(saved.id)?.url).toBe('http://10.0.0.2:7788')
  const old = await servers.add('10.0.0.3:7788', 'Old', 'tok')
  expect(await registry.reviewAddress(old.id, '10.0.0.8:7788')).toBe('unsupported')
  expect(servers.get(old.id)?.url).toBe('http://10.0.0.3:7788')
  expect(await registry.reviewAddress(saved.id, '10.0.0.2:7788')).toBe('unchanged')
  vi.unstubAllGlobals()
})

it('moves a host paired over https to the plain local network when the person picks it, without asking', async () => {
  const { servers, registry } = setup()
  const secure = await servers.add('https://studio.example', 'Secure', 'tok', Date.now(), undefined, {
    deviceId: 'dev2',
    hostId: HOST,
  })
  answeringAs(HOST, 'tok', ['http://10.0.0.5:7788', 'http://100.99.1.2:7788'])
  expect(await registry.reviewAddress(secure.id, 'http://100.99.1.2:7788')).toBe('moved')
  expect(servers.get(secure.id)?.routeMode).toBeUndefined()
  expect(await registry.reviewAddress(secure.id, 'http://10.0.0.5:7788', true)).toBe('moved')
  expect(servers.get(secure.id)).toMatchObject({ url: 'http://10.0.0.5:7788', routeMode: 'manual' })
  vi.unstubAllGlobals()
})

it('moves a host paired over plain http to its local network on its own', async () => {
  const { servers, streams, registry } = setup()
  const lan = 'http://192.168.1.9:7788'
  const link = 'https://studio.link.ramu.app'
  const saved = await servers.add(lan, 'Studio', 'tok', Date.now(), undefined, { deviceId: 'dev1', hostId: HOST })
  servers.setUrl(saved.id, link)
  servers.setRoutes(saved.id, [lan])
  answeringAs(HOST, 'tok', [lan])
  registry.start()
  await vi.waitFor(() => expect(streams.has(link)).toBe(true))
  streams.get(link)!('background:connection', { connected: true })
  await vi.advanceTimersByTimeAsync(0)
  expect(servers.get(saved.id)?.url).toBe(lan)
  registry.stop()
  vi.unstubAllGlobals()
})

it('moves a host paired over https to its plain local network on its own, never to plain http over the internet', async () => {
  const { servers, streams, registry } = setup()
  const lan = 'http://192.168.1.9:7788'
  const internet = 'http://203.0.113.9:7788'
  const link = 'https://studio.link.ramu.app'
  const saved = await servers.add(link, 'Studio', 'tok', Date.now(), undefined, { deviceId: 'dev1', hostId: HOST })
  servers.setRoutes(saved.id, [internet, lan])
  const seen = answeringAs(HOST, 'tok', [internet, lan])
  registry.start()
  await vi.waitFor(() => expect(streams.has(link)).toBe(true))
  streams.get(link)!('background:connection', { connected: true })
  await vi.advanceTimersByTimeAsync(0)
  expect(servers.get(saved.id)?.url).toBe(lan)
  expect(seen.some((url) => url.startsWith(internet))).toBe(false)
  registry.stop()
  vi.unstubAllGlobals()
})

it('keeps a host on the plain local network picked by hand once it routes on its own again', async () => {
  const { servers, streams, registry } = setup()
  const lan = 'http://192.168.1.9:7788'
  const vpn = 'http://100.99.1.2:7788'
  const link = 'https://studio.link.ramu.app'
  const saved = await servers.add(link, 'Studio', 'tok', Date.now(), undefined, { deviceId: 'dev1', hostId: HOST })
  servers.setUrl(saved.id, lan)
  servers.setRouting(saved.id, 'manual')
  servers.setRoutes(saved.id, [vpn, link])
  answeringAs(HOST, 'tok', [vpn, link])
  registry.start()
  await vi.waitFor(() => expect(streams.has(lan)).toBe(true))
  streams.get(lan)!('background:connection', { connected: true })
  registry.update(saved.id, { routeMode: 'auto' })
  await vi.advanceTimersByTimeAsync(0)
  expect(servers.get(saved.id)?.url).toBe(lan)
  registry.stop()
  vi.unstubAllGlobals()
})

it('tries a verified VPN route immediately after a LAN connection drops', async () => {
  const { servers, streams, registry } = setup()
  const lan = 'http://192.168.1.9:7788'
  const vpn = 'http://100.99.1.2:7788'
  const link = 'https://studio.link.ramu.app'
  const saved = await servers.add(lan, 'Studio', 'tok', Date.now(), undefined, { deviceId: 'dev1', hostId: HOST })
  servers.setRoutes(saved.id, [link, vpn])
  answeringAs(HOST, 'tok', [link, vpn])
  registry.start()
  await vi.waitFor(() => expect(streams.has(lan)).toBe(true))
  streams.get(lan)!('background:connection', { connected: true })
  streams.get(lan)!('background:connection', { connected: false, waiting: 'network' })
  await vi.advanceTimersByTimeAsync(0)
  expect(servers.get(saved.id)?.url).toBe(vpn)
  registry.stop()
  vi.unstubAllGlobals()
})

it('tries a host’s other addresses together, soon after a start on one that never answers', async () => {
  const { servers, streams, registry } = setup()
  const lan = 'http://192.168.1.9:7788'
  const otherLan = 'http://192.168.1.10:7788'
  const vpn = 'http://100.99.1.2:7788'
  const saved = await servers.add(lan, 'Studio', 'tok', Date.now(), undefined, {
    deviceId: 'dev1',
    hostId: HOST,
    sealKey: 'c'.repeat(64),
  })
  servers.setRoutes(saved.id, [otherLan, vpn])
  answeringAs(HOST, 'tok', [otherLan, vpn])
  const answer = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation((input, init) =>
    String(input).startsWith(vpn) ? answer(input, init) : new Promise(() => {}),
  )
  registry.start()
  expect([...streams.keys()]).toEqual([lan])
  await vi.advanceTimersByTimeAsync(2_500)
  expect(servers.get(saved.id)?.url).toBe(vpn)
  expect([...streams.keys()]).toEqual([vpn])
  expect(registry.status(saved.id)).toBe('connecting')
  registry.stop()
  vi.unstubAllGlobals()
})

it('recognizes a nearby result by the host id bound at pairing', async () => {
  const { servers, registry } = setup()
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'tok', Date.now(), undefined, { hostId: HOST })
  expect(registry.byHostId(HOST)).toBe(saved.id)
  expect(registry.byHostId('e'.repeat(32))).toBeNull()
})

it('renews at once to bind a token to this computer’s key', async () => {
  const flush = () => vi.advanceTimersByTimeAsync(0)
  const { servers, streams, deps, registry } = setup()
  deps.holdsKey = () => true
  const saved = await servers.add('10.0.0.2:7788', 'Studio', 'old')
  // Renewed a moment ago, before this computer had a key: not due by time, due because nothing is bound.
  await servers.rotate(saved.id, 'a'.repeat(64))
  vi.mocked(deps.renew).mockResolvedValue({ token: 'b'.repeat(64), bound: true })
  registry.start()
  const connect = async () => {
    streams.get('http://10.0.0.2:7788')!('background:connection', { connected: true })
    await flush()
  }
  await connect()
  expect(deps.renew).toHaveBeenCalledTimes(1)
  expect(servers.keyBound(saved.id)).toBe(true)
  // Bound now, so the weekly rhythm applies again.
  await connect()
  expect(deps.renew).toHaveBeenCalledTimes(1)
})

it('waits longer each time no faster route answers, up to ten minutes', async () => {
  expect([0, 1, 2, 3, 5, 9].map(upgradeWait)).toEqual([60_000, 60_000, 120_000, 240_000, 600_000, 600_000])
})

it('takes a host’s own name when it connects, the account’s name over it, and keeps a name given here', async () => {
  const { servers, streams, registry, deps } = setup()
  const own = new Map([
    ['http://10.0.0.2:7788', 'Build box'],
    ['http://10.0.0.3:7788', 'studio'],
  ])
  deps.invoke = vi.fn(async (target: string | RuntimeEndpoint, method: string) =>
    method === 'background.status'
      ? { running: true, hostname: own.get(urlOf(target)) }
      : { running: 0, needsInput: 0 },
  ) as unknown as ComputerDeps['invoke']
  const copied = await servers.add('10.0.0.2:7788', 'ip-172-31-5-9', 'a', 1, undefined, { hostId: 'host-a' })
  const chosen = await servers.add('10.0.0.3:7788', 'Desk', 'b', 1, undefined, {}, true)
  registry.start()
  streams.get('http://10.0.0.2:7788')!('background:connection', { connected: true })
  streams.get('http://10.0.0.3:7788')!('background:connection', { connected: true })
  await vi.waitFor(() => expect(servers.get(copied.id)!.name).toBe('Build box'))
  expect(servers.get(chosen.id)!.name).toBe('Desk')
  registry.useListing([{ hostKey: 'host-a', name: 'Builder' }])
  expect(registry.list(LOCAL).computers.find((c) => c.id === copied.id)!.name).toBe('Builder')
  // A status read the window makes names it too; the listing still comes first.
  registry.sawName(copied.id, 'Something else')
  expect(servers.get(copied.id)!.name).toBe('Builder')
  registry.useListing([])
  registry.sawName(copied.id, 'Something else')
  expect(servers.get(copied.id)!.name).toBe('Something else')
  // Going back to the host's own name drops the one given here.
  registry.update(chosen.id, { name: null })
  await vi.waitFor(() => expect(servers.get(chosen.id)!.name).toBe('studio'))
})

it('a name typed at pairing that differs from the host’s stays; one copied from it follows the host', async () => {
  const { servers, registry, deps } = setup()
  let hostname = 'studio'
  deps.invoke = vi.fn(async (_target: string | RuntimeEndpoint, method: string) =>
    method === 'background.status' ? { running: true, hostname } : { running: 0, needsInput: 0 },
  ) as unknown as ComputerDeps['invoke']
  const typed = await registry.pair('10.0.0.2:7788', 'ABCDE-FGHJK', 'Desk')
  const copied = await registry.pair('10.0.0.3:7788', 'ABCDE-FGHJK', 'studio')
  hostname = 'Studio Max'
  registry.sawName(typed.id, hostname)
  registry.sawName(copied.id, hostname)
  expect(servers.get(typed.id)!.name).toBe('Desk')
  expect(servers.get(copied.id)!.name).toBe('Studio Max')
})

it('keeps a host key from a link, and pairs sealed to it', async () => {
  const { servers, deps, registry } = setup()
  const key = 'c'.repeat(64)
  const paired = await registry.pair('https://ramu-abc.example.com', 'ABCDE-FGHJK', 'Studio', [], key)
  expect(deps.pair).toHaveBeenCalledWith('https://ramu-abc.example.com', 'ABCDE-FGHJK', 'My Mac', key)
  expect(servers.endpoint(paired.id)?.sealKey).toBe(key)
  expect(paired.encrypted).toBe(true)
})

it('believes a key told in an answer only on the person’s own network', async () => {
  const { servers, deps, registry } = setup()
  const key = 'c'.repeat(64)
  vi.mocked(deps.pair).mockResolvedValue({ token: 't'.repeat(64), deviceId: 'd1', hostId: 'h1', sealKey: key })
  const far = await registry.pair('https://ramu-abc.example.com', 'ABCDE-FGHJK', 'Far')
  expect(servers.endpoint(far.id)?.sealKey).toBeUndefined()
  const near = await registry.pair('http://10.0.0.2:7788', 'ABCDE-FGHJK', 'Near')
  expect(servers.endpoint(near.id)?.sealKey).toBe(key)
})

it('takes a first key for a host paired before, renews its token, and never swaps a held key', async () => {
  const { servers, registry } = setup()
  const paired = await registry.pair('10.0.0.2:7788', 'ABCDE-FGHJK', 'Studio')
  await servers.rotate(paired.id, 'r'.repeat(64))
  expect(servers.learnSealKey(paired.id, 'c'.repeat(64))).toBe(true)
  expect(servers.renewedAt(paired.id)).toBeNull()
  expect(servers.learnSealKey(paired.id, 'd'.repeat(64))).toBe(false)
  expect(servers.endpoint(paired.id)?.sealKey).toBe('c'.repeat(64))
})

/** Answers identity checks as the host does since it tells what it takes: sealed only when reached at `outside`. */
function answeringWithKey(outside: string, home: string, key: string) {
  const reach = { home: false }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith(home) && !reach.home) throw new Error('not on that network')
      const challenge = new URL(url).searchParams.get('challenge') ?? ''
      return Response.json({
        ok: true,
        hostId: HOST,
        proof: hostProof(deviceProofKey('tok'), HOST, challenge),
        routes: [home],
        sealKey: key,
        sealProofs: [hostSealProof(deviceProofKey('tok'), HOST, challenge, key)],
        ...(url.startsWith(outside) ? { sealedOnly: true } : {}),
      })
    }),
  )
  return reach
}

it('sends no token to a host that needs a key it never got, and connects sealed once it is home', async () => {
  const { servers, streams, registry, deps } = setup()
  let address = '172.20.10.2'
  deps.networkInterfaces = () =>
    ({ en0: [{ family: 'IPv4', address, netmask: '255.255.255.0', internal: false }] }) as unknown as ReturnType<
      typeof import('node:os').networkInterfaces
    >
  const link = 'https://studio.link.ramu.app'
  const lan = 'http://192.168.1.9:7788'
  const key = 'c'.repeat(64)
  const saved = await servers.add(link, 'Studio', 'tok', Date.now(), undefined, { deviceId: 'dev1', hostId: HOST })
  const reach = answeringWithKey(link, lan, key)
  registry.start()
  await vi.waitFor(() => expect(registry.status(saved.id)).toBe('keyMissing'))
  expect(streams.size).toBe(0)
  expect(deps.invoke).not.toHaveBeenCalled()
  // Nothing tries again on its own while the network stays the same.
  await vi.advanceTimersByTimeAsync(120_000)
  expect(streams.size).toBe(0)

  reach.home = true
  address = '192.168.1.20'
  await vi.advanceTimersByTimeAsync(2_000)
  await vi.waitFor(() => expect(streams.has(lan)).toBe(true))
  expect(servers.endpoint(saved.id)).toMatchObject({ url: lan, sealKey: key })
  registry.stop()
  vi.unstubAllGlobals()
})

it('sends no token to an address that does not prove itself, and tries again until it does', async () => {
  const { servers, streams, registry } = setup()
  const lan = 'http://192.168.1.9:7788'
  const saved = await servers.add(lan, 'Studio', 'tok', Date.now(), undefined, { deviceId: 'dev1', hostId: HOST })
  answeringAs('e'.repeat(32))
  registry.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(registry.status(saved.id)).toBe('connecting')
  // A host that cannot prove itself at all is not taken for an old one: this pairing knows its host's id.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  )
  await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS)
  expect(registry.status(saved.id)).toBe('offline')
  expect(streams.size).toBe(0)

  answeringAs(HOST)
  await vi.advanceTimersByTimeAsync(20_000)
  await vi.waitFor(() => expect(streams.has(lan)).toBe(true))
  registry.stop()
  vi.unstubAllGlobals()
})

it('says a host no longer has this device paired without sending it the token', async () => {
  const { servers, streams, registry } = setup()
  const saved = await servers.add('http://192.168.1.9:7788', 'Studio', 'tok', Date.now(), undefined, {
    deviceId: 'dev1',
    hostId: HOST,
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 401 })),
  )
  registry.start()
  await vi.waitFor(() => expect(registry.status(saved.id)).toBe('rejected'))
  expect(streams.size).toBe(0)
  registry.stop()
  vi.unstubAllGlobals()
})

it('learns the key on the local network before its first connection there', async () => {
  const { servers, streams, registry } = setup()
  const lan = 'http://192.168.1.9:7788'
  const key = 'c'.repeat(64)
  const saved = await servers.add(lan, 'Studio', 'tok', Date.now(), undefined, { deviceId: 'dev1' })
  answeringWithKey('https://none.example', lan, key).home = true
  registry.start()
  await vi.waitFor(() => expect(streams.has(lan)).toBe(true))
  expect(servers.endpoint(saved.id)?.sealKey).toBe(key)
  registry.stop()
  vi.unstubAllGlobals()
})

it('says a host needs its key, not that the app is old, when an unsealed connection is turned away', async () => {
  const { servers, streams, registry } = setup()
  const link = 'https://studio.link.ramu.app'
  // Paired before pairing gave a device id, so it cannot be asked first.
  const saved = await servers.add(link, 'Studio', 'tok')
  answeringWithKey(link, 'http://192.168.1.9:7788', 'c'.repeat(64))
  registry.start()
  streams.get(link)!('background:connection', { connected: false, outdated: 'app' })
  await vi.waitFor(() => expect(registry.status(saved.id)).toBe('keyMissing'))
  expect(streams.size).toBe(0)
  registry.stop()
  vi.unstubAllGlobals()
})

it('keeps the key an SSH pairing brought, and calls the host sealed to it', async () => {
  const { servers, registry, ssh, deps } = setup()
  const key = 'c'.repeat(64)
  ssh.connect.mockResolvedValue({
    token: 'tok',
    identity: { deviceId: 'dev1', sealKey: key },
    url: 'http://127.0.0.1:40000',
    route: { target: 'me@studio', remote: '127.0.0.1:7788' },
    release: () => {},
    discard: () => {},
  })
  const paired = await registry.pairSsh('me@studio', 'Studio')
  expect(servers.endpoint(paired.id)?.sealKey).toBe(key)
  expect(deps.invoke).toHaveBeenCalledWith(expect.objectContaining({ sealKey: key }), 'background.status')
  registry.stop()
})

it('lists this computer with the name it has in Ramu, else its own', () => {
  const { deps } = setup()
  const own = (ownName?: string) =>
    new ComputerRegistry({ ...deps, ownName: () => ownName }).list('local').computers.find(({ local }) => local)
  expect(own('Studio')).toMatchObject({ name: 'This host', ownName: 'Studio' })
  expect(own()).toMatchObject({ name: 'This host', ownName: 'My Mac' })
})
