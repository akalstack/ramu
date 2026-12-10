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
  plainAllowed,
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
  it('lets a token travel over plain http only when it was paired that way', () => {
    expect(plainAllowed(link, true)).toBe(true)
    expect(plainAllowed(lan, false)).toBe(false)
    // Saved before pairing recorded it: what the host uses now decides, so a host working over plain http keeps working.
    expect(plainAllowed(lan, undefined)).toBe(true)
    expect(plainAllowed(link, undefined)).toBe(false)
    expect(plainAllowed(vpn, undefined)).toBe(false)
  })
  it('moves a host paired over plain http to the faster local network', () => {
    expect(upgradeRoutes(link, [link, vpn, lan], true)).toEqual([lan, vpn])
    expect(upgradeRoutes(vpn, [lan], true)).toEqual([lan])
    expect(upgradeRoutes(internet, [lan, vpn], true)).toEqual([lan, vpn])
  })
  it('never moves a host paired over https or a VPN to plain http on its own', () => {
    expect(upgradeRoutes(link, [link, vpn, lan], false)).toEqual([vpn])
    expect(upgradeRoutes(vpn, [link, vpn, lan], false)).toEqual([])
    expect(upgradeRoutes(vpn, [lan, 'http://studio.local:7788'], false)).toEqual([])
  })
  it('leaves a plain route picked by hand for the fastest encrypted one once routing is automatic', () => {
    expect(upgradeRoutes(lan, [lan, link, vpn], false)).toEqual([vpn, link])
    expect(upgradeRoutes(lan, [lan], false)).toEqual([])
  })
  it('falls back to the plain local network only for a host paired over plain http', () => {
    expect(fallbackRoutes([lan, internet, vpn, link], true)).toEqual([lan, vpn, link])
    expect(fallbackRoutes([lan, internet, vpn, link], false)).toEqual([vpn, link])
  })
})
