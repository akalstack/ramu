import { createHash } from 'node:crypto'
import { debuglog } from 'node:util'
import { BANNERS_HEADER, type RuntimeEndpoint } from '@ramu/contracts'
import { deviceProver } from './deviceProver'
import { localSocketUrl } from './localSocket'
import { nodeSealedSocketFactory, nodeSocketFactory } from './nodeSocket'
import { RuntimeSocket, type SocketState } from './socket'

/** What a consumer of a host's socket hears: its events and its connection state. */
export interface HostListener {
  event(channel: string, payload: unknown): void
  state?(state: SocketState, resumed?: boolean): void
  /** The host restarted: every cursor held against it is void. */
  restart?(): void
  /** Events were held back while this process was behind: what it shows may be stale. */
  catchUp?(): void
}
interface Entry {
  socket: RuntimeSocket
  listeners: Set<HostListener>
  options: HostSocketOptions
}
/** Per-connection details a consumer may add. */
export interface HostSocketOptions {
  /** The desktop's presence port, told to a remote host. */
  presencePort?: number
  /** The desktop's private identity, told to the local service. */
  clientId?: string
  /** This app answers a host that asks whether it showed a notice's banner. */
  banners?: boolean
}

/**
 * One WebSocket per host and credential carries every call and every event for all of this process's consumers, as in
 * T3 Code's single RPC socket: calls wait for it to be ready rather than falling back to another transport. HTTP stays
 * for pairing, renewal and health, which happen before a socket can be authenticated.
 */
const hosts = new Map<string, Entry>()

/** Run with `NODE_DEBUG=ramu` to see why a host connection was dropped or replaced. */
const debug = debuglog('ramu')

let crowdedAt = 0
let noteCrowded = (line: string) => console.warn(line)
/** Sends the line that names the reads piling up to an app's own log. */
export const onCrowdedReads = (note: (line: string) => void) => void (noteCrowded = note)
/** One line a minute at most: enough to see which screen asks too often, without filling the log while it does. */
function tellCrowded(host: string, counts: string) {
  if (Date.now() - crowdedAt < 60_000) return
  crowdedAt = Date.now()
  noteCrowded(`Many reads wait for ${host}: ${counts}`)
}

const keyOf = (endpoint: RuntimeEndpoint) =>
  // The key never holds the token itself: a rotated token is a new socket, and the old one is closed with its entry.
  endpoint.kind === 'socket'
    ? `unix:${endpoint.path}#`
    : `${new URL(endpoint.url).origin}#${createHash('sha256')
        .update(`${endpoint.token}:${endpoint.sealKey ?? ''}`)
        .digest('hex')
        .slice(0, 16)}`

const same = (held: Entry, options: HostSocketOptions) =>
  (options.presencePort === undefined || held.options.presencePort === options.presencePort) &&
  (options.clientId === undefined || held.options.clientId === options.clientId) &&
  (options.banners === undefined || held.options.banners === options.banners)

export function hostSocket(endpoint: RuntimeEndpoint, options: HostSocketOptions = {}): RuntimeSocket {
  const key = keyOf(endpoint)
  const origin = key.slice(0, key.indexOf('#'))
  const held = hosts.get(key)
  if (held && same(held, options)) return held.socket
  // A rotated token or a new presence port replaces the connection but keeps its listeners.
  const listeners = held?.listeners ?? new Set<HostListener>()
  for (const [k, old] of hosts)
    if (k === key || k.startsWith(`${origin}#`)) {
      debug('host connection replaced: its token, presence port or client identity changed')
      old.socket.close()
      hosts.delete(k)
      for (const l of old.listeners) listeners.add(l)
    }
  return open(endpoint, listeners, {
    presencePort: options.presencePort ?? held?.options.presencePort,
    clientId: options.clientId ?? held?.options.clientId,
    banners: options.banners ?? held?.options.banners,
  }).socket
}

function open(
  endpoint: RuntimeEndpoint,
  listeners: Set<HostListener>,
  options: HostSocketOptions,
  epoch: string | null = null,
): Entry {
  const local = endpoint.kind === 'socket'
  const { presencePort, clientId, banners } = options
  const entry: Entry = {
    listeners,
    options,
    socket: new RuntimeSocket({
      url: local ? localSocketUrl(endpoint.path) : endpoint.url,
      token: local ? '' : endpoint.token,
      factory: !local && endpoint.sealKey ? nodeSealedSocketFactory(endpoint.sealKey) : nodeSocketFactory,
      epoch,
      // This device's key, when the app holds one; the service on this machine has no token to prove.
      ...(local ? {} : { prover: deviceProver() ?? undefined }),
      // The service on this machine comes back quickly after a restart; a remote host backs off further.
      ...(local ? { maxBackoffMs: 2000 } : {}),
      // A long reply streams as what each update adds, not its whole text again many times a second.
      textDeltas: true,
      headers: {
        ...(presencePort && !local ? { 'X-Ramu-Presence-Port': String(presencePort) } : {}),
        // A private desktop identity binds only to the local service, never to a remote host.
        ...(clientId && local ? { 'X-Ramu-Desktop-Client': clientId } : {}),
        ...(banners ? { [BANNERS_HEADER]: '1' } : {}),
      },
      onEvent: (channel, payload) => {
        for (const l of [...listeners]) l.event(channel, payload)
      },
      // Below what the service takes from one connection, so a burst while the app starts is not refused.
      maxInFlight: 24,
      onCrowded: (counts) => tellCrowded(local ? 'this computer' : 'another host', counts),
      onDrop: (reason) => debug('host connection lost, reconnecting: %s', reason),
      onState: (state, resumed) => {
        for (const l of [...listeners]) l.state?.(state, resumed)
      },
      onRestart: () => {
        for (const l of [...listeners]) l.restart?.()
      },
      // A host holds events back from a consumer that falls behind instead of dropping it; listeners refetch on `catchUp`.
      onCatchUp: () => {
        for (const l of [...listeners]) l.catchUp?.()
      },
    }),
  }
  hosts.set(keyOf(endpoint), entry)
  entry.socket.start()
  return entry
}

/** Hears a host's events and state until the returned function is called; the socket itself is shared and stays open. */
export function listenToHost(
  endpoint: RuntimeEndpoint,
  listener: HostListener,
  options: HostSocketOptions = {},
): { socket: RuntimeSocket; stop(): void } {
  const socket = hostSocket(endpoint, options)
  const entry = hosts.get(keyOf(endpoint))!
  entry.listeners.add(listener)
  return {
    socket,
    stop() {
      entry.listeners.delete(listener)
      if (endpoint.kind === 'socket' || entry.listeners.size) return
      // Nobody hears it any more, and one that is not connected would keep trying an address the host may have left. The
      // next one to ask starts at once instead of waiting out this one's pause.
      for (const [key, held] of hosts)
        if (held.listeners === entry.listeners && ['connecting', 'closed'].includes(held.socket.state)) {
          held.socket.close()
          hosts.delete(key)
        }
    },
  }
}

/** Closes every host socket: on shutdown, and between tests. */
export function closeHostSockets() {
  for (const entry of hosts.values()) entry.socket.close()
  hosts.clear()
}

/**
 * Forgets one host's socket (closing it), for a one-shot caller whose connection attempt failed. The service on this
 * machine keeps its listeners on a fresh connection: the desktop's event stream must hear that service again once it
 * is back, as after a restart, rather than wait on a socket nobody reopens.
 */
export function forgetHostSocket(endpoint: RuntimeEndpoint) {
  const key = keyOf(endpoint)
  const held = hosts.get(key)
  if (!held) return
  held.socket.close()
  hosts.delete(key)
  if (endpoint.kind === 'socket' && held.listeners.size) open(endpoint, held.listeners, held.options, held.socket.runId)
}
