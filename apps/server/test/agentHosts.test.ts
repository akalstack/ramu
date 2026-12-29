import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AUTH_SCHEME } from '@ramu/contracts'
import type { ListedHostInfo } from '@ramu/shared/account'
import { PAIR_REQUEST_PATH, PAIR_REVEAL_PATH } from '@ramu/shared/pairRequest'
import { deviceProofKey, hostProof } from '@ramu/shared/hostProof'
import type { HostCredentialStore } from '../src/credentials/store'
import type { Workspace } from '../src/workspace/workspace'

const runtime = vi.hoisted(() => ({
  answer: {} as unknown,
  runtimeInvoke: vi.fn(async () => runtime.answer),
  runtimePair: vi.fn(async () => ({ token: 'token', deviceId: 'device-1', expiresAt: null })),
}))
vi.mock('@ramu/client-runtime', () => ({
  runtimeInvoke: runtime.runtimeInvoke,
  runtimePair: runtime.runtimePair,
  runtimeRenew: vi.fn(),
  forgetHostSocket: vi.fn(),
  // A host from before identity checks, as these links without a host id are.
  fetchHost: vi.fn(async () => new Response(null, { status: 404 })),
}))
const { fetchHost } = await import('@ramu/client-runtime')
const { AgentHostService } = await import('../src/remote/agentHosts')
const { DeviceStore } = await import('../src/remote/devices')
const { PairingError, PairingRequests } = await import('../src/remote/pairingRequests')

function service(account?: ConstructorParameters<typeof AgentHostService>[2], stored?: string[]) {
  const state = new Map<string, unknown>()
  const workspace = {
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, value),
  } as unknown as Workspace
  const credentials = {
    put: async (_scope: unknown, token: string) => {
      stored?.push(token)
      return 'ref'
    },
    read: async () => 'token',
    update: async () => {},
    remove: async () => {},
  } as unknown as HostCredentialStore
  return new AgentHostService(workspace, credentials, account)
}

beforeEach(() => {
  runtime.answer = {}
  runtime.runtimeInvoke.mockClear()
})

it('takes the name a host reports with its projects, and still finds it by the name it was added under', async () => {
  const hosts = service()
  const added = await hosts.add('http://10.0.0.2:7788', 'ABCDE-FGHJK', 'ip-172-31-5-9')
  runtime.answer = { platform: 'linux', arch: 'x64', projects: [], hostName: 'Build box' }
  await hosts.invoke(added.id, 'hostThreads.projects', [])
  expect(hosts.list()[0]!.name).toBe('Build box')
  expect(hosts.find('Build box')?.id).toBe(added.id)
  expect(hosts.find('ip-172-31-5-9')?.id).toBe(added.id)
  runtime.answer = { platform: 'linux', arch: 'x64', projects: [], hostName: 'Builder' }
  await hosts.invoke(added.id, 'hostThreads.projects', [])
  expect(hosts.find('ip-172-31-5-9')?.id).toBe(added.id)
  expect(hosts.find('build box')?.id).toBe(added.id)
})

it('keeps its name when the host does not say one or another added host already has it', async () => {
  const hosts = service()
  const studio = await hosts.add('http://10.0.0.2:7788', 'ABCDE-FGHJK', 'Studio')
  await hosts.add('http://10.0.0.3:7788', 'ABCDE-FGHJK', 'Build box')
  runtime.answer = { platform: 'linux', arch: 'x64', projects: [] }
  await hosts.invoke(studio.id, 'hostThreads.projects', [])
  runtime.answer = { platform: 'linux', arch: 'x64', projects: [], hostName: 'build box' }
  await hosts.invoke(studio.id, 'hostThreads.projects', [])
  // Only the project list names the host; other answers never rename it.
  runtime.answer = [{ hostName: 'Other' }]
  await hosts.invoke(studio.id, 'hostThreads.status', [])
  expect(hosts.list().map((host) => host.name)).toEqual(['Studio', 'Build box'])
})

describe('when the saved address of a linked host leads nowhere', () => {
  const LINK = 'https://ramu-example.akalstack.com'
  const HOME = 'http://192.168.1.20:7788'
  const answers = (url: string) =>
    (runtime.runtimeInvoke.mock.calls as unknown as [{ url: string; sealKey?: string }][]).filter(
      ([to]) => to.url === url,
    )
  const notFound = Object.assign(new Error('This host is not reachable yet: its address could not be looked up'), {
    notSent: true,
  })
  /** A host linked over Ramu Link that also listens at home, where `at` says which host answers. */
  const linked = async (at: string, extra: { sealKey?: string } = { sealKey: 'a'.repeat(64) }) => {
    runtime.runtimePair.mockResolvedValueOnce({
      token: 'token',
      deviceId: 'device-1',
      expiresAt: null,
      hostId: 'studio-host',
      ...extra,
    } as never)
    vi.mocked(fetchHost).mockImplementation(async (input) => {
      const url = new URL(String(input))
      const hostId = url.origin === LINK ? 'studio-host' : at
      return Response.json({
        hostId,
        proof: hostProof(deviceProofKey('token'), hostId, url.searchParams.get('challenge')!),
        routes: [LINK, HOME, 'http://203.0.113.9:7788'],
      })
    })
    const hosts = service()
    const { id } = await hosts.add(LINK, 'ABCDE-FGHJK', 'Studio')
    await hosts.invoke(id, 'hostThreads.status', [])
    // Its addresses are read after the answer, without holding it up.
    await new Promise((resolve) => setTimeout(resolve, 10))
    runtime.runtimeInvoke.mockClear()
    vi.mocked(fetchHost).mockClear()
    return { hosts, id }
  }
  const down = (error: Error) =>
    runtime.runtimeInvoke.mockImplementation((async (to: { url: string }) => {
      if (to.url === LINK) throw error
      return ['home']
    }) as never)
  afterEach(() => {
    runtime.runtimeInvoke.mockImplementation(async () => runtime.answer)
    vi.mocked(fetchHost).mockImplementation(async () => new Response(null, { status: 404 }))
  })

  it('reaches it at home once it proves itself there, sealed, and goes on there for the next calls', async () => {
    const { hosts, id } = await linked('studio-host')
    down(notFound)
    await expect(hosts.invoke(id, 'hostThreads.status', [])).resolves.toEqual(['home'])
    await expect(hosts.invoke(id, 'hostThreads.status', [])).resolves.toEqual(['home'])
    expect(answers(LINK)).toHaveLength(1)
    expect(answers(HOME)).toHaveLength(2)
    expect(answers(HOME)[0]![0]).toMatchObject({ sealKey: 'a'.repeat(64) })
    // An address on the public internet over plain HTTP is never tried.
    expect(vi.mocked(fetchHost).mock.calls.every(([url]) => String(url).startsWith(HOME))).toBe(true)
  })

  it('sends nothing to another host that answers there, and says what was wrong', async () => {
    const { hosts, id } = await linked('someone-else')
    down(notFound)
    await expect(hosts.invoke(id, 'hostThreads.status', [])).rejects.toThrow('its address could not be looked up')
    expect(answers(HOME)).toHaveLength(0)
  })

  it('never repeats a call that may have reached the host', async () => {
    const { hosts, id } = await linked('studio-host')
    down(new Error('Connection lost before the host answered'))
    await expect(hosts.invoke(id, 'hostThreads.start', [])).rejects.toThrow('Connection lost')
    expect(answers(HOME)).toHaveLength(0)
  })
})

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * Another host listed in the same Ramu account, with its own device list, answering relayed pairing messages as that
 * host does; `allowed` is its "Let hosts on my Ramu account ask to link", and `person` is whether someone there
 * approves what is asked.
 */
function listedHost(allowed: () => boolean, person = { approves: true }) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-agent-hosts-'))
  dirs.push(dir)
  const devices = new DeviceStore(join(dir, 'devices.json'))
  const pairing: InstanceType<typeof PairingRequests> = new PairingRequests({
    devices,
    hostId: 'build-host',
    changed: () =>
      queueMicrotask(() => {
        if (person.approves) for (const request of pairing.list()) pairing.approve(request.id, 'viewer')
      }),
    accepting: (peer) => peer.startsWith('account:'),
    addresses: () => ['http://127.0.0.1:9'],
    hostLinkRefusal: () => (allowed() ? null : 'Turn on “Hosts on my Ramu account link without asking” on that host.'),
  })
  const listing: ListedHostInfo = {
    id: '00000000-0000-4000-8000-0000000000b1',
    name: 'Build box',
    hostKey: 'build-host',
    lastSeen: 1,
    trust: 'ask',
  }
  const relayed: string[] = []
  const account = {
    hosts: async () => [listing],
    relay: async (hostId: string, path: string, body: unknown) => {
      relayed.push(path)
      expect(hostId).toBe(listing.id)
      const peer = 'account:this-host'
      try {
        if (path === PAIR_REQUEST_PATH) return { status: 200, body: pairing.begin(peer, body) }
        if (path === PAIR_REVEAL_PATH) return { status: 200, body: pairing.reveal(peer, body) }
        return { status: 200, body: await pairing.wait(peer, body, AbortSignal.timeout(200)) }
      } catch (error) {
        return {
          status: error instanceof PairingError ? error.status : 400,
          body: { error: error instanceof Error ? error.message : String(error) },
        }
      }
    },
  }
  return { devices, pairing, listing, account, relayed }
}

it('links a host from the account listing as a host pairing and keeps its token in the credential store', async () => {
  const other = listedHost(() => true)
  const stored: string[] = []
  const hosts = service(other.account, stored)
  const linked = await hosts.addViaAccount(other.listing.id)
  expect(linked).toMatchObject({ name: 'Build box', address: 'http://127.0.0.1:9', listedId: other.listing.id })
  const [device] = other.devices.list()
  expect(device).toMatchObject({ kind: 'host', maxAccess: 'edits', id: linked.deviceId })
  // The token both sides derived is the one kept, and the other host knows this host by it.
  expect(stored).toHaveLength(1)
  expect(other.devices.authenticate(`${AUTH_SCHEME} ${stored[0]}`)?.id).toBe(device!.id)
  // Linking again uses the same link.
  expect((await hosts.addViaAccount(other.listing.id)).id).toBe(linked.id)
  expect(other.devices.list()).toHaveLength(1)
})

it('links a listed host an agent names that is not added yet, and passes on its refusal when it does not allow it', async () => {
  let allowed = false
  const other = listedHost(() => allowed)
  const hosts = service(other.account)
  // Not in the account at all: nothing to link.
  expect(await hosts.resolve('Laptop')).toBeNull()
  expect(other.relayed).toEqual([])

  await expect(hosts.resolve('build box')).rejects.toThrow(
    /Build box refused the link: .*Hosts on my Ramu account link without asking/,
  )
  expect(hosts.list()).toEqual([])
  expect(other.devices.list()).toEqual([])

  allowed = true
  const linked = await hosts.resolve('Build')
  expect(linked).toMatchObject({ name: 'Build box', listedId: other.listing.id })
  expect(hosts.find('Build box')?.id).toBe(linked!.id)
  // Once added, naming it again finds it here without asking the account.
  other.relayed.length = 0
  expect((await hosts.resolve('Build box'))?.id).toBe(linked!.id)
  expect(other.relayed).toEqual([])
})

it('does not look in the account for a host when signed out', async () => {
  const hosts = service({ hosts: async () => [], relay: vi.fn() })
  expect(await hosts.resolve('Build box')).toBeNull()
})

it('gets nothing until a person at the other host approves, and tells an agent which number to approve', async () => {
  const person = { approves: false }
  const other = listedHost(() => true, person)
  const codes: string[] = []
  const stored: string[] = []
  const workspaceState = new Map<string, unknown>()
  const hosts = new AgentHostService(
    {
      getAppState: <T>(key: string, fallback: T) => (workspaceState.get(key) as T | undefined) ?? fallback,
      setAppState: (key: string, value: unknown) => void workspaceState.set(key, value),
    } as unknown as Workspace,
    { put: async (_scope: unknown, token: string) => (stored.push(token), 'ref') } as unknown as HostCredentialStore,
    other.account,
    (_listedId, code) => codes.push(code),
  )
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const asked = expect(hosts.resolve('Build box')).rejects.toThrow(/has not approved this link yet/)
    await vi.waitFor(() => expect(other.pairing.list()).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(20_000)
    await asked
  } finally {
    vi.useRealTimers()
  }
  const [request] = other.pairing.list()
  expect(request).toMatchObject({ kind: 'host', viaAccount: true })
  expect(codes).toEqual([request!.code])
  expect(other.devices.list()).toEqual([])
  expect(stored).toEqual([])

  // Approved later: the link that was left waiting finishes by itself.
  other.pairing.approve(request!.id, 'viewer', undefined, true)
  await vi.waitFor(() => expect(hosts.list()).toHaveLength(1))
  expect(other.devices.list()[0]).toMatchObject({ kind: 'host', maxAccess: 'edits', readsThreads: true })
})

it('refuses an answer from a host other than the one the account listed', async () => {
  const other = listedHost(() => true)
  other.listing.hostKey = 'the-host-the-person-meant'
  const stored: string[] = []
  const hosts = service(other.account, stored)
  await expect(hosts.addViaAccount(other.listing.id)).rejects.toThrow(/not the host your Ramu account listed/)
  expect(hosts.list()).toEqual([])
  expect(stored).toEqual([])
})
