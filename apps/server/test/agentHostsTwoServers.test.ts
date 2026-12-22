import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forgetHostSocket } from '@ramu/client-runtime'
import { canAgentsWorkOn } from '@ramu/shared/hostLinks'
import type { HostCredentialStore } from '../src/credentials/store'
import { DeviceStore, ORPHAN_GRANT_MS } from '../src/remote/devices'
import { RemoteAccess, deviceMayInvoke } from '../src/remote/access'
import { serveSockets } from '../src/remote/socket'
import { AgentHostService } from '../src/remote/agentHosts'
import type { Workspace } from '../src/workspace/workspace'

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close()
})

/**
 * One isolated Ramu host in a temporary folder, serving real HTTP pairing and WebSocket `hostThreads.*` RPCs so two
 * hosts link and talk over loopback without touching any real Ramu profile.
 */
async function isolatedHost(hostId: string, displayName: string) {
  const dir = mkdtempSync(join(tmpdir(), `ramu-host-${hostId}-`))
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
  const devices = new DeviceStore(join(dir, 'devices.json'))
  const access = new RemoteAccess({ devices, browserOrigins: [], hostId })
  const state = new Map<string, unknown>()
  const tokens = new Map<string, string>()
  let nextRef = 0
  let changes = 0
  const workspace = {
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, value),
  } as unknown as Workspace
  const credentials = {
    put: async (_scope: unknown, token: string) => {
      const ref = `00000000-0000-4000-8000-${String(++nextRef).padStart(12, '0')}`
      tokens.set(ref, token)
      return ref
    },
    read: async (_scope: unknown, ref: string) => {
      const value = tokens.get(ref)
      if (!value) throw new Error('Credential missing')
      return value
    },
    update: async (_scope: unknown, ref: string, token: string) => {
      tokens.set(ref, token)
    },
    remove: async (_scope: unknown, ref: string) => {
      tokens.delete(ref)
    },
  } as unknown as HostCredentialStore
  const agentHosts = new AgentHostService(workspace, credentials, undefined, undefined, () => {
    changes += 1
  })

  const server: Server = createServer(async (req, res) => {
    const device = await access.accept(req, res)
    if (device === undefined) return
    res.writeHead(404).end()
  })
  const sockets = serveSockets(server, {
    accept: (req, res) => access.accept(req, res),
    epoch: `epoch-${hostId}`,
    attach: () => {},
    detach: () => {},
    invoke: async (device, request) => {
      const method = request.method
      if (!deviceMayInvoke(device, method)) return { ok: false, status: 403, error: 'Forbidden' }
      if (device?.kind === 'host' && !devices.hostPairingActive(device))
        return { ok: false, status: 403, error: 'Agents off' }
      if (method === 'hostThreads.projects')
        return {
          ok: true,
          value: { platform: 'darwin', arch: 'arm64', projects: [], hostName: displayName, hostId },
        }
      return { ok: false, status: 400, error: `Unknown ${method}` }
    },
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  const url = `http://127.0.0.1:${port}`
  cleanup.push(async () => {
    for (const token of tokens.values()) forgetHostSocket({ kind: 'http', url, token })
    sockets.close()
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    })
  })
  /** Drops this host's open connections to `to`, as the other host does when it removes a pairing. */
  const disconnect = (to: string) => {
    for (const token of tokens.values()) forgetHostSocket({ kind: 'http', url: to, token })
  }
  return { hostId, displayName, url, devices, agentHosts, disconnect, changes: () => changes }
}

describe('two isolated hosts linking end to end', () => {
  it('recognises a linked host by its durable hostId, its .local hostname, and its own display name right after linking', async () => {
    const macbook = await isolatedHost('host-macbook', 'Ahmads-MacBook-Pro-14')
    const mini = await isolatedHost('host-mini', 'Ahmads-mini-m4')

    const { code } = mini.devices.createCode()
    // Linked with a local alias ("Mini") while the machine's own name is "Ahmads-mini-m4".
    const linked = await macbook.agentHosts.add(mini.url, code, 'Mini')

    expect(linked.hostId).toBe('host-mini')
    expect(macbook.changes()).toBeGreaterThan(0)
    // Must match by local alias, actual host name, .local suffix, and durable hostId immediately.
    expect(macbook.agentHosts.find('Mini')?.id).toBe(linked.id)
    expect(macbook.agentHosts.find('Ahmads-mini-m4')?.id).toBe(linked.id)
    expect(macbook.agentHosts.find('Ahmads-mini-m4.local')?.id).toBe(linked.id)
    expect(macbook.agentHosts.find('host-mini')?.id).toBe(linked.id)

    // The shared link-state check agrees with the server.
    expect(
      canAgentsWorkOn({
        to: { name: 'Ahmads-mini-m4.local', hostId: 'host-mini', status: 'connected' },
        outgoing: macbook.agentHosts.list(),
        incomingOnTarget: mini.devices.panel(),
      }),
    ).toMatchObject({ ok: true, state: 'linked' })

    // The pairing on mini is claimed right away so orphan cleanup never drops it after 7 days.
    expect(mini.devices.list(Date.now() + ORPHAN_GRANT_MS + 60_000).some((d) => d.id === linked.deviceId)).toBe(true)

    // Real authenticated WebSocket call works across the two servers.
    const projects = (await macbook.agentHosts.invoke(linked.id, 'hostThreads.projects', [])) as { hostName: string }
    expect(projects.hostName).toBe('Ahmads-mini-m4')
  })

  it('keeps the two directions independent and detects when the receiving host revokes the link', async () => {
    const macbook = await isolatedHost('host-macbook', 'Ahmads-MacBook-Pro-14')
    const mini = await isolatedHost('host-mini', 'Ahmads-mini-m4')

    const { code } = mini.devices.createCode()
    const out = await macbook.agentHosts.add(mini.url, code, 'Ahmads-mini-m4')

    expect(macbook.agentHosts.find('Ahmads-mini-m4')).not.toBeNull()
    expect(mini.agentHosts.find('Ahmads-MacBook-Pro-14')).toBeNull()

    // Explicitly linking the reverse direction B -> A makes both work independently.
    const backCode = macbook.devices.createCode().code
    const back = await mini.agentHosts.add(macbook.url, backCode, 'Ahmads-MacBook-Pro-14')
    expect(mini.agentHosts.find('Ahmads-MacBook-Pro-14')?.id).toBe(back.id)
    expect(macbook.devices.list().some((d) => d.id === back.deviceId && d.kind === 'host')).toBe(true)

    // Revoking A -> B on mini immediately registers as revoked-on-target in the shared check, while B -> A keeps working.
    mini.devices.stopAgentHost(out.deviceId)
    expect(
      canAgentsWorkOn({
        to: { name: 'Ahmads-mini-m4', hostId: 'host-mini', status: 'connected' },
        outgoing: macbook.agentHosts.list(),
        incomingOnTarget: mini.devices.panel(),
      }),
    ).toEqual({ ok: false, state: 'not-linked', reason: 'revoked-on-target' })

    // Re-linking A -> B replaces the revoked credential cleanly without duplicate-name errors.
    const relinkCode = mini.devices.createCode().code
    const relinked = await macbook.agentHosts.add(mini.url, relinkCode, 'Ahmads-mini-m4')
    expect(macbook.agentHosts.list()).toHaveLength(1)
    expect(relinked.deviceId).not.toBe(out.deviceId)
    expect(
      canAgentsWorkOn({
        to: { name: 'Ahmads-mini-m4', hostId: 'host-mini', status: 'connected' },
        outgoing: macbook.agentHosts.list(),
        incomingOnTarget: mini.devices.panel(),
      }),
    ).toMatchObject({ ok: true, state: 'linked' })

    // Turning off A -> B leaves B -> A intact.
    await macbook.agentHosts.forget(relinked.id)
    expect(macbook.agentHosts.find('Ahmads-mini-m4')).toBeNull()
    const projects = (await mini.agentHosts.invoke(back.id, 'hostThreads.projects', [])) as { hostName: string }
    expect(projects.hostName).toBe('Ahmads-MacBook-Pro-14')
  })

  it('keeps a working link when a new pairing code is asked for but never used', async () => {
    const macbook = await isolatedHost('host-macbook', 'Ahmads-MacBook-Pro-14')
    const mini = await isolatedHost('host-mini', 'Ahmads-mini-m4')
    // The MacBook's app is paired with the mini, and its agents pair through it, as Link does on the desktop.
    const app = mini.devices.redeem(mini.devices.createCode().code, 'Ahmads-MacBook-Pro-14')!.device
    mini.devices.describe(app.id, { form: 'computer', os: 'macos' } as unknown as Parameters<
      DeviceStore['describe']
    >[1])
    mini.devices.setPermission(app.id, 'agents', { until: null })
    const linked = await macbook.agentHosts.add(mini.url, mini.devices.agentPairingCode(app.id), 'Ahmads-mini-m4')

    // Link is pressed again and stops before the code is used.
    const unused = mini.devices.agentPairingCode(app.id)
    macbook.disconnect(mini.url)
    await expect(macbook.agentHosts.invoke(linked.id, 'hostThreads.projects', [])).resolves.toMatchObject({
      hostId: 'host-mini',
    })
    expect(macbook.agentHosts.find('Ahmads-mini-m4')?.id).toBe(linked.id)

    // Switched off on the mini, its agents are refused; allowed again there, the same link works with no new pairing.
    const linkedNow = () =>
      canAgentsWorkOn({
        to: { name: 'Ahmads-mini-m4', hostId: 'host-mini', status: 'connected' },
        outgoing: macbook.agentHosts.list(),
        incomingOnTarget: mini.devices.panel(),
      }).ok
    mini.devices.stopAgentHost(app.id)
    await expect(macbook.agentHosts.invoke(linked.id, 'hostThreads.projects', [])).rejects.toThrow()
    expect(linkedNow()).toBe(false)
    mini.devices.setState(app.id, 'agents', 'allowed')
    await expect(macbook.agentHosts.invoke(linked.id, 'hostThreads.projects', [])).resolves.toBeTruthy()
    expect(linkedNow()).toBe(true)

    // Used, it takes the earlier pairing's place on both hosts, and the link keeps its id so its threads stay followed.
    const again = await macbook.agentHosts.add(mini.url, unused, 'Ahmads-mini-m4')
    expect(again.id).toBe(linked.id)
    expect(macbook.agentHosts.list()).toHaveLength(1)
    expect(mini.devices.list().filter((device) => device.kind === 'host')).toHaveLength(1)
  })

  it('stops calling a link linked once the other host turns it away, until it is linked again', async () => {
    const macbook = await isolatedHost('host-macbook', 'Ahmads-MacBook-Pro-14')
    const mini = await isolatedHost('host-mini', 'Ahmads-mini-m4')
    const linked = await macbook.agentHosts.add(mini.url, mini.devices.createCode().code, 'Ahmads-mini-m4')
    mini.devices.revoke(linked.deviceId)
    macbook.disconnect(mini.url)

    await expect(macbook.agentHosts.invoke(linked.id, 'hostThreads.projects', [])).rejects.toThrow(
      'Ahmads-mini-m4 no longer accepts this link',
    )
    expect(macbook.agentHosts.find('Ahmads-mini-m4')).toBeNull()
    expect(
      canAgentsWorkOn({ to: { name: 'Ahmads-mini-m4', status: 'connected' }, outgoing: macbook.agentHosts.list() }),
    ).toMatchObject({ ok: false, reason: 'revoked-on-target' })

    const again = await macbook.agentHosts.add(mini.url, mini.devices.createCode().code, 'Ahmads-mini-m4')
    expect(again.refused).toBeUndefined()
    expect(macbook.agentHosts.find('Ahmads-mini-m4')?.id).toBe(linked.id)
  })
})
