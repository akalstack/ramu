import { expect, it } from 'vitest'
import type { ListedHostInfo } from '@ramu/shared/account'
import type { AgentHostSummary, Computer, NetworkDevice } from '@ramu/shared/types'
import { agentReachable, agentSenders, linkedAs, linkedHostRows, sameAddress } from '../src/settings/agentHostLinks'

it('treats addresses that differ by a trailing slash as one host', () => {
  expect(sameAddress('http://mini:7788/', 'http://mini:7788')).toBe(true)
  expect(sameAddress('http://mini:7788', 'http://vps:7788')).toBe(false)
})

it('offers only connected hosts this window reaches directly', () => {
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

it('finds the link a host already is: by its account listing, any of its addresses, or its name', () => {
  const hosts = [
    { id: 'a', name: 'Studio', address: 'http://studio:7788', listedId: 'l-1' },
    { id: 'b', name: 'Build box', address: 'http://box-lan:7788/' },
  ] as AgentHostSummary[]
  // Renamed since it was linked: still the same listing.
  expect(linkedAs({ name: 'Studio Mac', listed: { id: 'l-1' } as ListedHostInfo }, hosts)?.id).toBe('a')
  // Reached over the VPN here, linked on its LAN address.
  const box = { url: 'http://100.64.0.7:7788', routes: ['http://box-lan:7788'] } as Computer & { url: string }
  expect(linkedAs({ name: 'box', computer: box }, hosts)?.id).toBe('b')
  expect(linkedAs({ name: 'build box' }, hosts)?.id).toBe('b')
  expect(linkedAs({ name: 'Laptop' }, hosts)).toBeUndefined()
})

it('shows each other host once, with both directions, however this host knows it', () => {
  const computer = (id: string, name: string) =>
    ({ id, name, url: `http://${id}:7788`, local: false, status: 'connected' }) as Computer
  const rows = linkedHostRows({
    computers: [computer('studio', 'Studio'), computer('vps', 'VPS'), { ...computer('me', 'MacBook'), local: true }],
    listed: [{ id: 'l-1', name: 'studio' } as ListedHostInfo, { id: 'l-2', name: 'Laptop' } as ListedHostInfo],
    hosts: [
      { id: 'a', name: 'Studio', address: 'http://studio:7788' },
      { id: 'b', name: 'Pi', address: 'http://pi:7788' },
    ] as AgentHostSummary[],
    incoming: [
      { id: 'd-1', name: 'Studio', role: 'owner' },
      { id: 'd-2', name: 'Pi (agents)', kind: 'host' },
      { id: 'd-3', name: 'Old Mac', role: 'owner' },
    ] as NetworkDevice[],
  })
  expect(
    rows.map((row) => ({
      name: row.name,
      connected: !!row.target.computer,
      listed: row.target.listed?.id,
      out: row.outgoing?.id,
      in: row.incoming.map((device) => device.id),
    })),
  ).toEqual([
    { name: 'Studio', connected: true, listed: 'l-1', out: 'a', in: ['d-1'] },
    { name: 'VPS', connected: true, listed: undefined, out: undefined, in: [] },
    { name: 'Laptop', connected: false, listed: 'l-2', out: undefined, in: [] },
    { name: 'Pi', connected: false, listed: undefined, out: 'b', in: ['d-2'] },
    { name: 'Old Mac', connected: false, listed: undefined, out: undefined, in: ['d-3'] },
  ])
})
