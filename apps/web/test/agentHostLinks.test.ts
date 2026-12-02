import { expect, it } from 'vitest'
import type { AgentHostSummary, Computer, NetworkDevice } from '@ramu/shared/types'
import {
  agentReachable,
  agentSenders,
  agentsOnEverywhere,
  linkedForListing,
  sameAddress,
  unlistedAgentHosts,
} from '../src/settings/agentHostLinks'

it('treats addresses that differ by a trailing slash as one host', () => {
  expect(sameAddress('http://mini:7788/', 'http://mini:7788')).toBe(true)
  expect(sameAddress('http://mini:7788', 'http://vps:7788')).toBe(false)
})

it('lists only agent hosts that have no row in the host list', () => {
  const hosts = [{ address: 'http://mini:7788/' }, { address: 'http://vps:7788' }] as AgentHostSummary[]
  const computers = [{ url: 'http://mini:7788' }, { url: null }] as Computer[]
  expect(unlistedAgentHosts(hosts, computers).map((host) => host.address)).toEqual(['http://vps:7788'])
  // Added for agents on its LAN address while the host list reaches it over the VPN: still the same host.
  const viaVpn = [
    { url: 'http://100.64.0.7:7788', routes: ['http://vps:7788'] },
    { url: 'http://mini:7788' },
  ] as Computer[]
  expect(unlistedAgentHosts(hosts, viaVpn)).toEqual([])
})

it('reads on for all only when agents use every reachable host', () => {
  const computer = (id: string, extra: Partial<Computer> = {}) =>
    ({ id, url: `http://${id}:7788`, local: false, status: 'connected', ...extra }) as Computer
  const reachable = agentReachable([
    computer('mini'),
    computer('vps'),
    computer('here', { local: true }),
    computer('tunnel', { ssh: 'box' }),
    computer('away', { status: 'offline' }),
  ])
  expect(reachable.map((entry) => entry.id)).toEqual(['mini', 'vps'])
  const mini = { address: 'http://mini:7788/' } as AgentHostSummary
  const vps = { address: 'http://vps:7788' } as AgentHostSummary
  expect(agentsOnEverywhere(reachable, [mini])).toBe(false)
  expect(agentsOnEverywhere(reachable, [mini, vps])).toBe(true)
  expect(agentsOnEverywhere([], [mini])).toBe(false)
})

it('lists every computer whose agents could start threads here, allowed yet or not, but no phone or viewer', () => {
  const device = (id: string, extra: Partial<NetworkDevice>) =>
    ({ id, name: id, role: 'owner', ...extra }) as NetworkDevice
  const senders = agentSenders([
    device('code-added', { kind: 'host' }),
    device('linked-mac', {
      os: { form: 'computer', os: 'macOS' } as unknown as NetworkDevice['os'],
      agentHost: { id: 'pair', maxAccess: 'edits' },
    }),
    device('asking-mac', { os: { form: 'computer', os: 'macOS' } as unknown as NetworkDevice['os'] }),
    device('phone', { os: { form: 'phone', os: 'iOS' } as unknown as NetworkDevice['os'] }),
    device('viewer-mac', { os: { form: 'computer', os: 'macOS' } as unknown as NetworkDevice['os'], role: 'viewer' }),
  ])
  expect(senders.map((entry) => entry.id)).toEqual(['code-added', 'linked-mac', 'asking-mac'])
})

it('finds a listed host already linked through the account, or added with a code under its name', () => {
  const hosts = [
    { id: 'a', name: 'Studio', listedId: 'l-1' },
    { id: 'b', name: 'Build box' },
  ] as AgentHostSummary[]
  // Renamed since it was linked: still the same listing.
  expect(linkedForListing({ id: 'l-1', name: 'Studio Mac' }, hosts)?.id).toBe('a')
  expect(linkedForListing({ id: 'l-2', name: 'build box' }, hosts)?.id).toBe('b')
  expect(linkedForListing({ id: 'l-3', name: 'Laptop' }, hosts)).toBeUndefined()
})
