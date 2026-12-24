// Every way in (local network, VPN, tunnel) with every client of Ramu's own that makes network connections from Node,
// over real sockets, behind a carrier that keeps each byte it passes, as a tunnel or a listener on the network could.
import dns from 'node:dns'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { connect, createServer as createTcp, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { encodePairLink, PAIR_NEEDS_LINK_MESSAGE } from '@ramu/contracts'
import { closeHostSockets, runtimeInvoke, runtimePair } from '@ramu/client-runtime'
import { sealPublicKey } from '@ramu/shared/sealed'
import type { HostCredentialStore } from '../src/credentials/store'
import { RemoteAccess } from '../src/remote/access'
import { AgentHostService } from '../src/remote/agentHosts'
import { DeviceStore } from '../src/remote/devices'
import { serveSockets } from '../src/remote/socket'
import type { Workspace } from '../src/workspace/workspace'

const HOST_ID = 'd'.repeat(32)
/** Stands for a tunnel's public name: it resolves to this computer, so nothing leaves it. */
const TUNNEL = 'host.tunnel.example'

const cleanup: (() => void | Promise<void>)[] = []
beforeEach(() => {
  const lookup = dns.lookup
  vi.spyOn(dns, 'lookup').mockImplementation(((name: string, ...rest: unknown[]) =>
    (lookup as unknown as (...args: unknown[]) => void)(
      name === TUNNEL ? '127.0.0.1' : name,
      ...rest,
    )) as typeof dns.lookup)
})
afterEach(async () => {
  closeHostSockets()
  for (const fn of cleanup.splice(0).reverse()) await fn()
  vi.restoreAllMocks()
})

/** `old`: a host from before it could tell its key or refuse. */
async function startHost({ old = false, pairingOpen = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-sealed-routes-'))
  const devices = new DeviceStore(join(dir, 'devices.json'))
  const secret = new Uint8Array(randomBytes(32))
  const key = sealPublicKey(secret)
  const routes: string[] = []
  const access = new RemoteAccess({
    devices,
    browserOrigins: [],
    hostId: HOST_ID,
    routes: () => routes,
    peer: (req) => ({ address: '203.0.113.5', tunneled: String(req.headers.host).startsWith(TUNNEL) }),
    ...(old ? {} : { sealKey: () => key, sealedOnly: () => true, pairingOpen: () => pairingOpen }),
  })
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    if (await access.accept(req, res)) res.writeHead(404).end()
  }
  const server: Server = createServer(handle)
  const sockets = serveSockets(server, {
    accept: (req, res) => access.accept(req, res),
    epoch: 'epoch',
    attach: () => {},
    detach: () => {},
    invoke: async (_device, request) => ({
      ok: true,
      value: request.method === 'hostThreads.projects' ? { projects: [], hostName: 'Studio' } : request.args,
    }),
    ...(old ? {} : { sealed: { secret: async () => secret, request: handle } }),
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const seen: Buffer[] = []
  const carrier = createTcp((from) => {
    const to = connect((server.address() as AddressInfo).port, '127.0.0.1')
    from.on('data', (data: Buffer) => seen.push(data))
    to.on('data', (data: Buffer) => seen.push(data))
    from.pipe(to).pipe(from)
    from.on('error', () => to.destroy())
    to.on('error', () => from.destroy())
  })
  await new Promise<void>((resolve) => carrier.listen(0, '127.0.0.1', resolve))
  const port = (carrier.address() as AddressInfo).port
  cleanup.push(async () => {
    sockets.close()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    carrier.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    devices,
    key,
    routes,
    home: `http://127.0.0.1:${port}`,
    outside: `http://${TUNNEL}:${port}`,
    seen: () => Buffer.concat(seen).toString('latin1'),
  }
}

function linker() {
  const state = new Map<string, unknown>()
  const tokens = new Map<string, string>()
  const workspace = {
    getAppState: <T>(name: string, fallback: T) => (state.has(name) ? (state.get(name) as T) : fallback),
    setAppState: (name: string, value: unknown) => void state.set(name, value),
  } as unknown as Workspace
  const credentials = {
    put: async (_scope: unknown, token: string) => {
      const reference = randomBytes(8).toString('hex')
      tokens.set(reference, token)
      return reference
    },
    read: async (_scope: unknown, reference: string) => tokens.get(reference)!,
    update: async (_scope: unknown, reference: string, token: string) => void tokens.set(reference, token),
    remove: async (_scope: unknown, reference: string) => void tokens.delete(reference),
  } as unknown as HostCredentialStore
  /** A link as an earlier release saved it: no key. */
  const saveOld = (address: string, paired: { deviceId: string; token: string }) => {
    tokens.set('old', paired.token)
    state.set('agent-hosts', {
      hostId: 'me',
      hosts: [
        {
          id: 'link',
          name: 'Studio',
          address,
          deviceId: paired.deviceId,
          credential: 'old',
          expiresAt: null,
          addedAt: 1,
          hostId: HOST_ID,
        },
      ],
    })
  }
  const move = (address: string) => {
    const index = state.get('agent-hosts') as { hosts: { address: string }[] }
    state.set('agent-hosts', { ...index, hosts: index.hosts.map((host) => ({ ...host, address })) })
  }
  return { service: new AgentHostService(workspace, credentials), tokens, saveOld, move }
}

it('seals a typed code on the own network: neither the code nor the token can be read there', async () => {
  const host = await startHost()
  const { code } = host.devices.createCode()
  const paired = await runtimePair(host.home, code, 'Laptop')
  expect(paired.sealKey).toBe(host.key)
  await runtimeInvoke({ kind: 'http', url: host.home, token: paired.token, sealKey: paired.sealKey! }, 'echo', ['hi'])
  expect(host.seen()).not.toContain(code)
  expect(host.seen()).not.toContain(paired.token)
})

it('sends no typed code from outside, and says what to use', async () => {
  const host = await startHost()
  const { code } = host.devices.createCode()
  await expect(runtimePair(host.outside, code, 'Laptop')).rejects.toThrow(PAIR_NEEDS_LINK_MESSAGE)
  expect(host.seen()).not.toContain(code)
  expect(host.seen()).not.toContain(host.key)
  // The code was not used up: its link still pairs from there, sealed.
  const paired = await runtimePair(host.outside, code, 'Laptop', undefined, host.key)
  expect(paired.sealKey).toBe(host.key)
  expect(host.seen()).not.toContain(code)
  expect(host.seen()).not.toContain(paired.token)
})

it('tells its key only on its own network, and only while it is open to pairing', async () => {
  const health = async (url: string) => (await fetch(`${url}/health`)).json()
  const open = await startHost()
  expect(await health(open.home)).toEqual({ ok: true, protocol: 2, sealKey: open.key })
  expect(await health(open.outside)).toEqual({ ok: true, protocol: 2, sealedOnly: true })
  const closed = await startHost({ pairingOpen: false })
  expect(await health(closed.home)).toEqual({ ok: true, protocol: 2 })
})

it('still pairs with an older host on its own network, and sends it no typed code from outside', async () => {
  const host = await startHost({ old: true })
  expect((await runtimePair(host.home, host.devices.createCode().code, 'Laptop')).sealKey).toBeUndefined()
  // From outside, "older" could be the tunnel's claim.
  const { code } = host.devices.createCode()
  await expect(runtimePair(host.outside, code, 'Laptop')).rejects.toThrow(PAIR_NEEDS_LINK_MESSAGE)
  expect(host.seen()).not.toContain(code)
})

/** Something that answers every request with one status, and keeps what it was sent. */
async function impostor(status: number, body = '') {
  const seen: string[] = []
  const server = createServer((req, res) => {
    seen.push(`${req.url} ${JSON.stringify(req.headers)}`)
    req.on('data', (data: Buffer) => seen.push(data.toString()))
    res.writeHead(status).end(body)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => {
    server.closeAllConnections()
    return new Promise<void>((resolve) => server.close(() => resolve()))
  })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen: () => seen.join('\n') }
}

it.each([
  [502, ''],
  [200, '<html>'],
])('keeps a typed code to itself when the health answer is %i "%s"', async (status, body) => {
  const other = await impostor(status, body)
  await expect(runtimePair(other.url, 'ABCDE-FGHJK', 'Laptop')).rejects.toThrow(/No Ramu host answers/)
  expect(other.seen()).not.toContain('ABCDE')
})

it.each([
  ['another host', 200, '{"hostId":"other","proof":"x"}', /Another host answers/, false],
  ['a host that forgot it', 401, '', /no longer accepts this link/, true],
  ['something that proves nothing', 404, '', /did not answer/, false],
  ['a failing proxy', 502, '', /did not answer/, false],
] as const)(
  'sends a link’s token to no one who did not prove itself: %s',
  async (_who, status, body, says, refused) => {
    const other = await impostor(status, body)
    const { service, saveOld } = linker()
    const token = 'f'.repeat(64)
    saveOld(other.url, { deviceId: 'device', token })
    await expect(service.invoke('link', 'echo', [])).rejects.toThrow(says)
    // Asked again at the next call: a failed check never counts as one that passed.
    await expect(service.invoke('link', 'echo', [])).rejects.toThrow(says)
    expect(other.seen()).toContain('/identity')
    expect(other.seen()).not.toContain(token)
    expect(service.list()[0]?.refused ?? false).toBe(refused)
  },
)

it('fails as unreachable, so the next address is tried, when the host cannot be asked first', async () => {
  const host = await startHost()
  const { code } = host.devices.createCode()
  const gone = createTcp()
  await new Promise<void>((resolve) => gone.listen(0, '127.0.0.1', resolve))
  const { port } = gone.address() as AddressInfo
  await new Promise<void>((resolve) => gone.close(() => resolve()))
  await expect(runtimePair(`http://127.0.0.1:${port}`, code, 'Laptop')).rejects.toMatchObject({ code: 'ECONNREFUSED' })
})

it('links another host from outside with a pairing link, sealed from the first byte', async () => {
  const host = await startHost()
  const { service, tokens } = linker()
  const { code } = host.devices.createCode()
  const added = await service.add(encodePairLink({ url: host.outside, code, key: host.key }), '', 'Studio')
  await expect(service.invoke(added.id, 'echo', ['private words'])).resolves.toEqual(['private words'])
  for (const secret of [code, ...tokens.values(), 'private words']) expect(host.seen()).not.toContain(secret)
})

it('gives a link from before keys its host’s key at home, renews its token, and is sealed from then on', async () => {
  const host = await startHost()
  const { service, tokens, saveOld, move } = linker()
  const { device, token } = host.devices.redeem(host.devices.createCode().code, 'Laptop', Date.now(), 'host')!
  saveOld(host.home, { deviceId: device.id, token })
  await service.invoke('link', 'echo', ['private words'])
  expect(tokens.get('old')).not.toBe(token)
  move(host.outside)
  await service.invoke('link', 'echo', ['private words'])
  for (const secret of [token, tokens.get('old')!, 'private words']) expect(host.seen()).not.toContain(secret)
})

it('finds the key of a link saved from outside on the host’s own network when it can be reached there', async () => {
  const host = await startHost()
  host.routes.push(host.home)
  const { service, tokens, saveOld } = linker()
  const { device, token } = host.devices.redeem(host.devices.createCode().code, 'Laptop', Date.now(), 'host')!
  saveOld(host.outside, { deviceId: device.id, token })
  await service.invoke('link', 'echo', ['private words'])
  for (const secret of [token, tokens.get('old')!]) expect(host.seen()).not.toContain(secret)
})

it('keeps the token of a link without a key to itself outside, and says to link again', async () => {
  const host = await startHost()
  const { service, saveOld, move } = linker()
  const { device, token } = host.devices.redeem(host.devices.createCode().code, 'Laptop', Date.now(), 'host')!
  saveOld(host.outside, { deviceId: device.id, token })
  await expect(service.invoke('link', 'echo', [])).rejects.toThrow(/Link it again/)
  expect(host.seen()).not.toContain(token)
  expect(service.list()[0]?.refused).toBe(true)
  // Back on that host's network it works again without anyone linking it.
  move(host.home)
  await expect(service.invoke('link', 'echo', ['hi'])).resolves.toEqual(['hi'])
  expect(service.list()[0]?.refused).toBeUndefined()
})
