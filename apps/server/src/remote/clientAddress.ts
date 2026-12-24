import type { IncomingMessage } from 'node:http'
import { BlockList, isIP, isIPv6 } from 'node:net'
import { networkInterfaces } from 'node:os'

const isLoopback = (address: string) => /^(::ffff:)?127\./.test(address) || address === '::1'

/** Addresses only a local network or a VPN hands out: RFC 1918, link-local, CGNAT (Tailscale, NetBird), unique-local. */
const PRIVATE =
  /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i

/**
 * Whether an address is on a network this computer is on. A home's IPv6 addresses are public ones, so those are compared.
 * Public IPv4 neighbours are not: a rented server shares its range with strangers.
 */
function nearby(address: string): boolean {
  const from = address.replace(/^::ffff:/i, '').replace(/%.*$/, '')
  if (!isIP(from) || PRIVATE.test(from)) return true
  if (!isIPv6(from)) return false
  const own = new BlockList()
  for (const entry of Object.values(networkInterfaces()).flatMap((entries) => entries ?? [])) {
    const [network, prefix] = entry.cidr?.split('/') ?? []
    if (network && prefix && entry.family === 'IPv6') own.addSubnet(network, Number(prefix), 'ipv6')
  }
  return own.check(from, 'ipv6')
}

/** What proxies and tunnels add to the requests they pass on; none of Ramu's own clients sends one. */
const FORWARDED = [
  'cf-connecting-ip',
  'cf-ray',
  'forwarded',
  'via',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
]

const lastHeader = (req: IncomingMessage, name: string) => {
  const value = req.headers[name]
  return Array.isArray(value) ? value.at(-1) : value
}

/**
 * What delivers public requests to this host's listener: `cloudflare` for the tunnels Ramu runs through Cloudflare (Ramu
 * Link and quick tunnels), whose edge overwrites `CF-Connecting-IP`; `proxy` for any other public address (Tailscale
 * Funnel, ngrok, an address set by hand), which only appends to `X-Forwarded-For`; `null` with no public address.
 */
export type PublicTunnel = 'cloudflare' | 'proxy' | null

/**
 * Where a request came from, for per-address limits and pairing requests. A tunnel on this computer delivers every
 * request from loopback, so while a public address is set the tunnel's header names the visitor. Only Cloudflare's edge
 * sets `CF-Connecting-IP` itself; any other proxy passes through whatever the visitor sent, so there only the last
 * `X-Forwarded-For` entry, which the proxy appends, counts. From any other address a header could be forged, so it names
 * nobody. `tunneled` requests did not come straight from this network: a tunnel or proxy brought them, declared here or
 * given away by the headers it adds, or a router that forwards its port from the internet, unless this host's own TLS
 * carried them here.
 */
export function clientAddress(req: IncomingMessage, tunnel: PublicTunnel): { address: string; tunneled: boolean } {
  const socket = req.socket.remoteAddress ?? 'unknown'
  const forwarded = FORWARDED.some((name) => req.headers[name] !== undefined)
  if (!isLoopback(socket)) {
    const direct = (req.socket as { encrypted?: boolean }).encrypted === true || nearby(socket)
    return { address: socket, tunneled: forwarded || !direct }
  }
  if (!tunnel) return { address: socket, tunneled: forwarded }
  const visitor = [
    tunnel === 'cloudflare' ? lastHeader(req, 'cf-connecting-ip')?.trim() : undefined,
    lastHeader(req, 'x-forwarded-for')?.split(',').at(-1)?.trim(),
  ].find((value) => value && isIP(value))
  return { address: visitor ?? socket, tunneled: true }
}
