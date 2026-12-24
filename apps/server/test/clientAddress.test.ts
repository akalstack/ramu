import { expect, it, vi } from 'vitest'
import { networkInterfaces } from 'node:os'
import type { IncomingMessage } from 'node:http'
import { clientAddress } from '../src/remote/clientAddress'

vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  networkInterfaces: vi.fn(() => ({})),
}))

const request = (remoteAddress: string, headers: Record<string, string | string[]> = {}) =>
  ({ socket: { remoteAddress }, headers }) as unknown as IncomingMessage

it('uses the socket address when no tunnel is set up', () => {
  expect(clientAddress(request('127.0.0.1'), null)).toEqual({ address: '127.0.0.1', tunneled: false })
})

it.each([
  ['127.0.0.1', 'cf-connecting-ip'],
  ['127.0.0.1', 'x-forwarded-for'],
  ['192.168.1.20', 'x-forwarded-proto'],
  ['192.168.1.20', 'forwarded'],
  ['100.100.1.1', 'via'],
])('counts a request from %s with %s as from outside, though nobody declared a tunnel', (address, header) => {
  expect(clientAddress(request(address, { [header]: '203.0.113.9' }), null)).toEqual({ address, tunneled: true })
})

it('does not take strangers on a rented server’s public IPv4 range for its own network', () => {
  vi.mocked(networkInterfaces).mockReturnValue({
    eth0: [{ address: '203.0.113.5', cidr: '203.0.113.5/24', family: 'IPv4' }],
  } as unknown as ReturnType<typeof networkInterfaces>)
  expect(clientAddress(request('203.0.113.77'), null).tunneled).toBe(true)
})

it('names the visitor behind a tunnel on this computer', () => {
  expect(clientAddress(request('127.0.0.1', { 'cf-connecting-ip': '203.0.113.9' }), 'cloudflare')).toEqual({
    address: '203.0.113.9',
    tunneled: true,
  })
  // The tunnel appends what it saw; anything before that came from the visitor and could be made up.
  expect(clientAddress(request('::1', { 'x-forwarded-for': '10.0.0.1, 198.51.100.4' }), 'proxy').address).toBe(
    '198.51.100.4',
  )
  expect(clientAddress(request('::ffff:127.0.0.1', { 'x-forwarded-for': 'not-an-ip' }), 'proxy')).toEqual({
    address: '::ffff:127.0.0.1',
    tunneled: true,
  })
})

it('takes no visitor’s name from any other address, where the header could be forged', () => {
  expect(clientAddress(request('192.168.1.20', { 'cf-connecting-ip': '203.0.113.9' }), 'cloudflare')).toEqual({
    address: '192.168.1.20',
    tunneled: true,
  })
})

it('trusts CF-Connecting-IP only behind Cloudflare, since other proxies pass on what the visitor sent', () => {
  const forged = request('127.0.0.1', { 'cf-connecting-ip': '192.168.1.23', 'x-forwarded-for': '198.51.100.4' })
  expect(clientAddress(forged, 'proxy')).toEqual({ address: '198.51.100.4', tunneled: true })
  expect(clientAddress(request('127.0.0.1', { 'cf-connecting-ip': '192.168.1.23' }), 'proxy')).toEqual({
    address: '127.0.0.1',
    tunneled: true,
  })
})

it('counts a plain connection straight from the internet as from outside, unless this host’s own TLS carried it', () => {
  expect(clientAddress(request('203.0.113.9'), null)).toEqual({ address: '203.0.113.9', tunneled: true })
  const tls = { socket: { remoteAddress: '203.0.113.9', encrypted: true }, headers: {} } as unknown as IncomingMessage
  expect(clientAddress(tls, null).tunneled).toBe(false)
  for (const near of [
    '10.0.0.4',
    '172.20.0.4',
    '::ffff:192.168.1.4',
    '100.100.1.1',
    'fe80::1%en0',
    'fd7a:115c:a1e0::1',
  ])
    expect(clientAddress(request(near), null).tunneled, near).toBe(false)
})

it('knows a home’s public IPv6 addresses by the network this computer is on', () => {
  vi.mocked(networkInterfaces).mockReturnValue({
    en0: [{ address: '2001:db8:1:2::10', family: 'IPv6', cidr: '2001:db8:1:2::10/64' }],
  } as unknown as ReturnType<typeof networkInterfaces>)
  expect(clientAddress(request('2001:db8:1:2::77'), null).tunneled).toBe(false)
  expect(clientAddress(request('2001:db8:9:9::77'), null).tunneled).toBe(true)
})
