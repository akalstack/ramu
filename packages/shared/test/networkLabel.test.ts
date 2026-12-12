import { describe, expect, it } from 'vitest'
import {
  fasterRoutes,
  hostOfUrl,
  networkName,
  routeEncrypted,
  routeName,
  routeSpeed,
  upgradeRoutes,
  sendsTokenInClear,
  plainOverInternet,
  fallbackRoutes,
} from '../src/networkLabel'
import { linkHostname } from '../src/ramuLink'

it('names networks in plain words from the address and interface', () => {
  expect(networkName('192.168.1.20', 'en0')).toBe('Local network')
  expect(networkName('100.64.0.7', 'en0')).toBe('VPN')
  expect(networkName('10.8.0.2', 'wg0')).toBe('VPN')
  expect(networkName('172.17.0.1', 'docker0')).toBe('Virtual network')
  expect(networkName('8.8.8.8')).toBe('Other network')
})

it('names a tunnel address by the tunnel, never as a VPN', () => {
  expect(networkName('ramu-198535f899.akalstack.com', 'tunnel')).toBe('Ramu Link')
  expect(networkName('ramu-198535f899.akalstack.com')).toBe('Ramu Link')
  expect(networkName(linkHostname('198535f899'))).toBe('Ramu Link')
  expect(networkName('calm-river-1234.trycloudflare.com', 'tunnel')).toBe('Quick tunnel (Cloudflare)')
  expect(networkName('studio.tail1234.ts.net')).toBe('Tailscale')
  expect(networkName('abc123.ngrok-free.app')).toBe('ngrok')
  expect(networkName('ramu.example.com', 'tunnel')).toBe('Tunnel')
  // Only Ramu's own relay addresses are Ramu Link; one on another domain is the person's own relay.
  expect(networkName('ramu-abc.example.com')).toBe('Other network')
})
it('reads the host from a saved route, including IPv6', () => {
  expect(hostOfUrl('http://100.64.0.7:7788')).toBe('100.64.0.7')
  expect(hostOfUrl('http://[fd7a:115c:a1e0::1]:7788')).toBe('fd7a:115c:a1e0::1')
})

it('names the route a host is reached by', () => {
  expect(routeName('http://192.168.1.3:7788')).toBe('LAN')
  expect(routeName('http://ramu-753d.local:7788')).toBe('LAN')
  expect(routeName('http://100.101.2.3:7788')).toBe('VPN')
  expect(routeName('https://studio.tail1234.ts.net')).toBe('VPN')
  expect(routeName('https://ramu.example.com')).toBe('Internet')
  expect(routeName(null, 'me@studio')).toBe('SSH')
  expect(routeName('http://203.0.113.5:7788')).toBe('Internet')
  expect(routeName(null)).toBeNull()
  for (const url of ['http://127.0.0.1:7788', 'http://localhost:7788', 'http://[::1]:7788'])
    expect(routeName(url)).toBeNull()
})

describe('route speed', () => {
  it('ranks the local network over a VPN over the internet', () => {
    expect(
      ['https://ramu-abc.akalstack.com', 'http://100.99.1.2:7788', 'http://192.168.1.20:7788'].map(routeSpeed),
    ).toEqual([2, 1, 0])
    expect(
      fasterRoutes('https://ramu-abc.akalstack.com', [
        'https://ramu-abc.akalstack.com',
        'http://100.99.1.2:7788',
        'http://192.168.1.20:7788',
        'http://10.0.0.5:7788',
      ]),
    ).toEqual(['http://192.168.1.20:7788', 'http://10.0.0.5:7788', 'http://100.99.1.2:7788'])
    expect(fasterRoutes('http://192.168.1.20:7788', ['http://100.99.1.2:7788'])).toEqual([])
  })
  it('counts https and VPN routes as encrypted, and plain local http as not', () => {
    expect(routeEncrypted('https://ramu-abc.akalstack.com')).toBe(true)
    expect(routeEncrypted('http://100.99.1.2:7788')).toBe(true)
    expect(routeEncrypted('http://192.168.1.20:7788')).toBe(false)
  })
})

describe('routes a device takes on its own', () => {
  const link = 'https://ramu-abc.akalstack.com'
  const vpn = 'http://100.99.1.2:7788'
  const lan = 'http://192.168.1.20:7788'
  const internet = 'http://203.0.113.9:7788'
  it('sends a token in clear only over plain http beyond this device and a VPN', () => {
    expect(sendsTokenInClear(lan)).toBe(true)
    expect(sendsTokenInClear(internet)).toBe(true)
    expect(sendsTokenInClear('http://studio.local:7788')).toBe(true)
    expect(sendsTokenInClear(link)).toBe(false)
    expect(sendsTokenInClear(vpn)).toBe(false)
    expect(sendsTokenInClear('http://127.0.0.1:7788')).toBe(false)
  })
  it('counts plain http as crossing the internet only beyond this device, the local network and a VPN', () => {
    expect(plainOverInternet(internet)).toBe(true)
    expect(plainOverInternet('http://example.com:7788')).toBe(true)
    // A name that begins like a private address is still a public name.
    expect(plainOverInternet('http://10.example.com:7788')).toBe(true)
    expect(plainOverInternet('http://fd.example.com:7788')).toBe(true)
    expect(plainOverInternet('http://100.99.example.com:7788')).toBe(true)
    for (const local of [lan, vpn, 'http://10.0.0.5:7788', 'http://172.16.4.2:7788', 'http://169.254.10.2:7788'])
      expect(plainOverInternet(local)).toBe(false)
    expect(plainOverInternet('http://studio.local:7788')).toBe(false)
    expect(plainOverInternet('http://[fd12:3456::1]:7788')).toBe(false)
    expect(plainOverInternet('http://[fe80::1]:7788')).toBe(false)
    expect(plainOverInternet('http://127.0.0.1:7788')).toBe(false)
    expect(plainOverInternet('https://203.0.113.9')).toBe(false)
  })
  it('moves a host paired over https to its faster plain local network', () => {
    expect(upgradeRoutes(link, [link, vpn, lan, internet])).toEqual([lan, vpn])
    expect(upgradeRoutes(vpn, [link, lan, 'http://studio.local:7788'])).toEqual([lan, 'http://studio.local:7788'])
    expect(upgradeRoutes(lan, [lan, link, vpn])).toEqual([])
  })
  it('leaves plain http over the internet for any route that is not', () => {
    expect(upgradeRoutes(internet, [internet, 'http://198.51.100.4:7788', link, vpn, lan])).toEqual([lan, vpn, link])
  })
  it('falls back to every route but plain http over the internet', () => {
    expect(fallbackRoutes([lan, internet, vpn, link])).toEqual([lan, vpn, link])
  })
})
