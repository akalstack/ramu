import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  CHALLENGE_PATTERN,
  IDENTITY_PATH,
  PAIR_PATH,
  PROTOCOL_HEADER,
  PROTOCOL_VERSION,
  RENEW_PATH,
  SOCKET_PATH,
  UPDATE_APP_MESSAGE,
  type HealthResponse,
} from '@ramu/contracts'
import { PROOF_HEADER } from '@ramu/shared/deviceProof'
import { viewerMayInvoke } from '@ramu/shared/viewerAccess'
import {
  permissionFor,
  permissionRefusal,
  type AdministerBlock,
  type DevicePermission,
} from '@ramu/shared/devicePermissions'
import { hostProof, hostSealProof } from '@ramu/shared/hostProof'
import type { DeviceInfo, DeviceStore } from './devices'
import { PAIR_REQUEST_PATH, PAIR_REVEAL_PATH, PAIR_WAIT_PATH } from '@ramu/shared/pairRequest'
import { PairingError, type PairingRequests } from './pairingRequests'

/**
 * Everything a paired host may call here: start, check, message and stop the threads it started, read
 * one other thread by its whole id where this host's identity rules allow it (its state, report and conversation), read how its parts of
 * a request across projects stand (branch, checks, diff of the shared files, whether two of them merge) and link their
 * pull requests, send its threads' checkpoints so they can continue here, list projects to name them by name and models to pick one, read the host's resources with only its own threads named, offer its tools for a review here, keep,
 * move and watch over its routines, and agree which host tells the person about an event both saw. Nothing that reads
 * the files or Git of other threads, paths, terminals, settings or accounts, and nothing that installs.
 */
export const HOST_METHODS: ReadonlySet<string> = new Set([
  'hostThreads.start',
  'hostThreads.status',
  'hostThreads.find',
  'hostThreads.read',
  'hostThreads.message',
  'hostThreads.queue',
  'hostThreads.projects',
  'hostThreads.models',
  'hostThreads.stop',
  'hostThreads.pause',
  'hostThreads.resume',
  'hostThreads.resources',
  'hostThreads.part',
  'hostThreads.compare',
  'hostThreads.comment',
  'hostThreads.checkpoint',
  'hostTools.offer',
  'hostRoutines.hello',
  'hostRoutines.sync',
  'hostRoutines.adopt',
  'hostRoutines.reachable',
  'hostNotices.claim',
])

export const deviceMayInvoke = (device: DeviceInfo | undefined, method: string): boolean =>
  device?.kind === 'host'
    ? HOST_METHODS.has(method)
    : !method.startsWith('hostThreads.') &&
      !method.startsWith('hostTools.') &&
      !method.startsWith('hostRoutines.') &&
      !method.startsWith('hostNotices.') &&
      !method.startsWith('terminalThreads.') &&
      (device?.role !== 'viewer' || viewerMayInvoke(method))
/**
 * Why a paired device may not make this call here, or null when it may: the role and kind come first, then the
 * device's own grant for computer use, the browser, terminals, settings changes or agents. A missing grant is named so
 * the device can ask the person here for it.
 */
export function remoteRefusal(
  device: DeviceInfo | undefined,
  method: string,
  allows: (deviceId: string, permission: DevicePermission) => boolean,
): string | null {
  if (!deviceMayInvoke(device, method))
    return device?.kind === 'host'
      ? 'A paired host may only start, check and message the threads it starts here, read a thread it names, read this host’s resources, follow and link its parts of a request across repositories, list repositories and models, offer its tools, hand over its routines and settle which host sends a notice.'
      : method.startsWith('hostThreads.') ||
          method.startsWith('hostTools.') ||
          method.startsWith('hostRoutines.') ||
          method.startsWith('hostNotices.')
        ? 'Only a paired host can make this call.'
        : 'This device is a viewer. This action requires full access.'
  const needed = device ? permissionFor(method) : null
  return device && needed && !allows(device.id, needed) ? permissionRefusal(needed) : null
}
/** Events that carry what terminals print or how their commands ended; only `term.list` is open without a grant. */
const TERMINAL_OUTPUT = new Set(['term:data', 'term:exit', 'term:behind'])
const TERMINAL_GRANT_TTL_MS = 1000

/**
 * Whether a broadcast event may reach a paired device's stream. Terminal output needs the terminal permission, like
 * `term.snapshot` does, so viewers and devices without Terminals cannot watch commands and what they print. The
 * answer is kept for a second per device because output arrives in many small chunks.
 */
export function terminalEventGate(allows: (deviceId: string) => boolean, now: () => number = Date.now) {
  const recent = new Map<string, { allowed: boolean; at: number }>()
  return (deviceId: string | undefined, channel: string): boolean => {
    if (!deviceId || !TERMINAL_OUTPUT.has(channel)) return true
    const at = now()
    const known = recent.get(deviceId)
    if (known && at - known.at < TERMINAL_GRANT_TTL_MS) return known.allowed
    const allowed = allows(deviceId)
    recent.set(deviceId, { allowed, at })
    return allowed
  }
}
/** Tailscale's own addresses: its traffic is WireGuard-encrypted end to end, whatever the listener speaks. */
const TAILSCALE = /^(::ffff:)?100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|^fd7a:115c:a1e0:/i
const LOOPBACK = /^(::ffff:)?127\.|^::1$/

/**
 * Whether a connection keeps what crosses it private: TLS, this computer itself (a tunnel delivers here from loopback,
 * and a public address is always HTTPS), or Tailscale. A plain-HTTP listener on a trusted network is not.
 */

/** An address without an IPv4-in-IPv6 prefix or an interface zone, so the two ends of a connection compare. */
const bare = (address: string) =>
  address
    .replace(/^::ffff:/i, '')
    .replace(/%.*$/, '')
    .toLowerCase()

export function encryptedConnection(
  socket: { encrypted?: boolean; remoteAddress?: string; localAddress?: string } | undefined,
): boolean {
  if (!socket) return false
  if (socket.encrypted) return true
  const address = socket.remoteAddress ?? ''
  if (LOOPBACK.test(address) || TAILSCALE.test(address)) return true
  // A page opened on this computer through its own network address (its LAN IP or `name.local`) is still this
  // computer: the connection ends where it began and never crosses the network, so nobody else can read it.
  const local = socket.localAddress ? bare(socket.localAddress) : ''
  return !!address && !!local && bare(address) === local
}

/** This network's own addresses: RFC 1918, link-local, and IPv6 unique-local and link-local. */
const PRIVATE_NETWORK = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i

/**
 * Whether an unencrypted connection may still set up this host, because its owner chose to trust this network: they
 * let devices on it connect and accepted that Ramu does not encrypt that. Only a device on the network itself counts,
 * never one arriving from outside it (a tunnel reaches this host from loopback, not from one of these addresses).
 */
export function trustedNetworkConnection(
  socket: { remoteAddress?: string } | undefined,
  setting: { enabled: boolean; acceptUnencrypted: boolean },
): boolean {
  if (!setting.enabled || !setting.acceptUnencrypted) return false
  return PRIVATE_NETWORK.test(bare(socket?.remoteAddress ?? ''))
}

/**
 * Why a caller may not set up this host's providers, accounts, keys and connections, or null when it may. The person
 * here always may. From another device it takes full access, that device's Change settings permission, and an
 * encrypted connection or a network its owner trusts, since these calls carry sign-ins and keys; a key sent is stored here and never shown again.
 * Anything that is not a paired owner device counts as view-only here.
 */
export function administerBlock(
  caller: { network: boolean; device?: DeviceInfo; encrypted?: boolean; trustedNetwork?: boolean },
  allows: (deviceId: string, permission: DevicePermission) => boolean,
): AdministerBlock | null {
  if (!caller.network) return null
  const device = caller.device
  if (!device || device.kind === 'host' || device.role === 'viewer') return 'viewer'
  if (caller.encrypted !== true && caller.trustedNetwork !== true) return 'unencrypted'
  return allows(device.id, 'settings') ? null : 'permission'
}

export const mayAdministerIntegrations = (
  caller: { network: boolean; device?: DeviceInfo; encrypted?: boolean; trustedNetwork?: boolean },
  allows: (deviceId: string, permission: DevicePermission) => boolean,
): boolean => administerBlock(caller, allows) === null

/** What this device is told about its own access so clients can hide actions the server would refuse. Advisory only. */
export const accessOf = (device: DeviceInfo | undefined): 'owner' | 'viewer' =>
  device?.role === 'viewer' ? 'viewer' : 'owner'

const UNSEALED_OUTSIDE_MESSAGE =
  'From outside its network, this host takes only encrypted connections. Update Ramu on this device, then connect once on the host’s network, or pair again with its link or QR code.'
const UNSEALED_AGAIN_MESSAGE =
  'This device connected without the encryption it used before. Update Ramu on it, then pair it again if that does not help.'

/** HTTP authentication shared by production and route tests. No cookies or implicit browser origins. */
export class RemoteAccess {
  private failures = new Map<string, { count: number; until: number; updatedAt: number }>()
  constructor(
    private options: {
      devices: DeviceStore
      browserOrigins: string[]
      /** The host's durable id, proved to a paired device on request. */
      hostId?: string
      /** This host's own addresses, named in the identity answer so a paired device can find it when its address changes. */
      routes?: () => string[]
      /** Pairing by request from a nearby device. Absent: those endpoints do not exist and devices type a code. */
      pairing?: PairingRequests
      /** This host's sealing key, once read: told to a device as it pairs and as it checks who answers. */
      sealKey?: () => string | null
      /** A person here is adding a device, or devices may ask to pair: a typed code is then offered the key to travel under. */
      pairingOpen?: () => boolean
      /** A device paired with a typed code, so the host can stop advertising itself for pairing. */
      paired?: () => void
      /**
       * Where a request came from; defaults to its socket's address, not tunneled. Behind a tunnel, the visitor's (see
       * `clientAddress`).
       */
      peer?: (req: IncomingMessage) => { address: string; tunneled: boolean }
      now?: () => number
    },
  ) {}

  /** Whether a connection that proved itself when it opened still belongs to a paired device. */
  authorized(header: string | undefined): boolean {
    return this.options.devices.authenticate(header, this.options.now?.() ?? Date.now(), 'proven') !== null
  }

  private sealed() {
    const sealKey = this.options.sealKey?.()
    return sealKey ? { sealKey } : {}
  }

  /**
   * Answers an unsealed request that must not be used, and says what to do instead. From outside this network whoever
   * carries it can read it, so nothing with a code or a token is taken; on this network only a device that has
   * connected sealed is held to it, so one from before that can still connect at home, learn the key and be updated.
   */
  private async turnedAway(
    req: IncomingMessage,
    res: ServerResponse,
    path: string | undefined,
    outside: boolean,
  ): Promise<boolean> {
    const now = this.options.now?.() ?? Date.now()
    const header = req.headers.authorization
    const refused = header ? this.options.devices.turnAway(header, outside, now) : null
    if (!refused && !(outside && (path === PAIR_PATH || path === RENEW_PATH || path === SOCKET_PATH))) return false
    if (path === PAIR_PATH && req.method === 'POST') await this.spoilSent(req, now)
    // An app from before this asks here why its connection failed, and only stops trying when the host seems newer.
    if (path === '/session' && refused === 'outside')
      res
        .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify({ protocol: PROTOCOL_VERSION + 1, sealedOnly: true }))
    else
      res
        .writeHead(426, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: refused === 'unsealed' ? UNSEALED_AGAIN_MESSAGE : UNSEALED_OUTSIDE_MESSAGE }))
    return true
  }

  /** Ends the code in a pairing request that came where someone could read it. */
  private async spoilSent(req: IncomingMessage, now: number): Promise<void> {
    const body = (await readJson(req)) as { code?: unknown } | undefined
    if (typeof body?.code === 'string') this.options.devices.spoil(body.code, now)
  }

  /** undefined means this response has already been sent. */
  async accept(req: IncomingMessage, res: ServerResponse): Promise<DeviceInfo | undefined> {
    const path = (req.url ?? '/').split('?')[0]
    const from = this.options.peer?.(req) ?? { address: req.socket.remoteAddress ?? 'unknown', tunneled: false }
    const sealed = (req.socket as { sealed?: boolean }).sealed === true
    // Said where it applies, so a device without the key keeps its code or token to itself instead of being refused.
    const sealedOnly = from.tunneled && !sealed
    const origin = req.headers.origin
    if (origin) {
      if (!this.options.browserOrigins.includes(origin)) {
        if (sealedOnly && path === PAIR_PATH && req.method === 'POST')
          await this.spoilSent(req, this.options.now?.() ?? Date.now())
        res.writeHead(403).end()
        return
      }
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Ramu-Protocol, X-Ramu-Proof')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      // A browser hides an answer's time from a page unless told: a device whose clock is off corrects itself by it.
      res.setHeader('Access-Control-Expose-Headers', 'Date')
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(origin ? 204 : 403).end()
      return
    }
    if (path === '/health' && req.method === 'GET') {
      const health: HealthResponse = {
        ok: true,
        protocol: PROTOCOL_VERSION,
        // Through a tunnel the key could be swapped on the way, so it is told only on this network.
        ...(!from.tunneled && this.options.pairingOpen?.() ? this.sealed() : {}),
        ...(sealedOnly ? { sealedOnly } : {}),
      }
      res
        .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify(health))
      return
    }
    const now = this.options.now?.() ?? Date.now()
    // Bound attacker-controlled keys, and forget inactive peers so a past failure is not a permanent penalty.
    for (const [key, state] of this.failures) if (now - state.updatedAt > 15 * 60_000) this.failures.delete(key)
    // Pairing and signed-in requests back off apart: a device still checking with a stale token or a host it was removed
    // from fails on every try, and on the same address (this computer, a home network's router, a tunnel) it would
    // otherwise keep a person with a fresh code from pairing. Wrong codes still back off just as fast on their own.
    // Unsealed requests from outside count apart too, and the identity checks a sealed app makes there apart from those
    // that are refused, so an old app behind the same router can't hold up one that seals.
    const pairs =
      path === PAIR_PATH || path === PAIR_REQUEST_PATH || path === PAIR_REVEAL_PATH || path === PAIR_WAIT_PATH
    const peer = from.address
    const bucket = `${sealedOnly ? (path === IDENTITY_PATH ? 'identity' : 'plain') : pairs ? 'pair' : 'auth'}:${peer}`
    const limit = this.failures.get(bucket)
    if (limit && limit.until > now) {
      if (sealedOnly && path === PAIR_PATH && req.method === 'POST') await this.spoilSent(req, now)
      res.writeHead(429, { 'Retry-After': String(Math.ceil((limit.until - now) / 1000)) }).end()
      return
    }
    const failed = () => {
      const count = Math.min(20, (limit?.count ?? 0) + 1)
      if (this.failures.size >= 4096 && !this.failures.has(bucket))
        this.failures.delete(this.failures.keys().next().value!)
      this.failures.set(bucket, {
        count,
        until: count >= 5 ? now + Math.min(60_000, 1000 * 2 ** (count - 5)) : 0,
        updatedAt: now,
      })
    }
    const rejected = (message?: string) => {
      failed()
      res
        .writeHead(401, { 'Content-Type': 'application/json' })
        .end(message ? JSON.stringify({ error: message }) : undefined)
    }
    if (!sealed && (await this.turnedAway(req, res, path, sealedOnly))) {
      if (sealedOnly) failed()
      return
    }
    // A device on another protocol would half work: it is refused where it starts, and told to update. Health and the
    // identity proof stay open, so discovery and route checks still find this host.
    if (
      (path === PAIR_PATH || path === RENEW_PATH || path === SOCKET_PATH || path === PAIR_REQUEST_PATH) &&
      req.headers[PROTOCOL_HEADER] !== String(PROTOCOL_VERSION)
    ) {
      res.writeHead(426, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: UPDATE_APP_MESSAGE }))
      return
    }
    if (path === IDENTITY_PATH && req.method === 'GET' && this.options.hostId) {
      const query = new URL(req.url ?? '/', 'http://host').searchParams
      const deviceId = query.get('device') ?? ''
      const challenge = query.get('challenge') ?? ''
      const [key, ...others] = CHALLENGE_PATTERN.test(challenge) ? this.options.devices.presenceKeys(deviceId) : []
      if (!key) {
        rejected()
        return
      }
      const { sealKey } = this.sealed()
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(
        JSON.stringify({
          hostId: this.options.hostId,
          proof: hostProof(key, this.options.hostId, challenge),
          // The same proof for a renewed token the device may not have used yet; a client that holds that token checks it.
          ...(others.length
            ? { alternates: others.map((other) => hostProof(other, this.options.hostId!, challenge)) }
            : {}),
          routes: this.options.routes?.() ?? [],
          ...(sealKey
            ? {
                sealKey,
                sealProofs: [key, ...others].map((held) =>
                  hostSealProof(held, this.options.hostId!, challenge, sealKey),
                ),
              }
            : {}),
          ...(sealedOnly ? { sealedOnly } : {}),
        }),
      )
      return
    }
    const pairing = this.options.pairing
    if (
      pairing &&
      req.method === 'POST' &&
      path &&
      [PAIR_REQUEST_PATH, PAIR_REVEAL_PATH, PAIR_WAIT_PATH].includes(path)
    ) {
      // Pairing by request is for a nearby device. Through a public address anyone on the internet could put a request
      // in front of the person, and whoever carries the tunnel could show them a copy of Ramu's page with the right
      // number, so a device out there uses a pairing link or code, or asks through the Ramu account instead.
      if (from.tunneled) {
        rejected('Pairing requests are accepted only from nearby devices. Use a pairing link or QR code instead.')
        return
      }
      const body = await readJson(req)
      if (body === undefined) {
        rejected('Invalid pairing request')
        return
      }
      const reply = (value: unknown) =>
        res
          .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          .end(JSON.stringify(value))
      try {
        if (path === PAIR_REQUEST_PATH) reply(pairing.begin(peer, body))
        else if (path === PAIR_REVEAL_PATH) reply(pairing.reveal(peer, body))
        else {
          const closed = new AbortController()
          res.once('close', () => closed.abort())
          reply(await pairing.wait(peer, body, closed.signal))
        }
      } catch (error) {
        const status = error instanceof PairingError ? error.status : 400
        const message = error instanceof Error ? error.message : 'Invalid pairing request'
        // Refusals count toward the same back-off as wrong codes, so nobody can probe or flood the host.
        if (status === 401 || status === 403 || status === 400) rejected(message)
        else res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: message }))
      }
      return
    }
    if (path === PAIR_PATH && req.method === 'POST') {
      let bytes = 0
      const chunks: Buffer[] = []
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 4096) {
          res.writeHead(413).end()
          return
        }
        chunks.push(chunk)
      }
      let request: { code?: unknown; name?: unknown; kind?: unknown }
      try {
        request = JSON.parse(Buffer.concat(chunks).toString() || '{}') ?? {}
      } catch {
        rejected('Invalid pairing request')
        return
      }
      const paired =
        typeof request.code === 'string'
          ? this.options.devices.redeem(
              request.code,
              typeof request.name === 'string' ? request.name : undefined,
              now,
              request.kind === 'host' ? 'host' : undefined,
            )
          : null
      if (!paired) {
        rejected('That pairing code is wrong, already used or expired')
        return
      }
      this.failures.delete(bucket)
      this.options.paired?.()
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(
        JSON.stringify({
          deviceId: paired.device.id,
          token: paired.token,
          ...(this.options.hostId ? { hostId: this.options.hostId } : {}),
          role: paired.device.role,
          expiresAt: paired.device.expiresAt,
          ...this.sealed(),
        }),
      )
      return
    }
    const proofHeader = typeof req.headers[PROOF_HEADER] === 'string' ? req.headers[PROOF_HEADER] : undefined
    // A right token with a wrong proof says why, so a device whose clock is off corrects for it instead of giving up.
    const refused = () => {
      const reason = this.options.devices.lastProofRefusal
      rejected(reason ? `proof-${reason}` : undefined)
    }
    if (path === RENEW_PATH && req.method === 'POST') {
      // The body is optional: a device that binds its token to a key names the key there.
      const body = (await readJson(req)) as { key?: unknown } | undefined
      const renewed = this.options.devices.renew(req.headers.authorization, now, {
        key: body?.key,
        proof: proofHeader,
      })
      if (!renewed) {
        refused()
        return
      }
      this.failures.delete(bucket)
      res
        .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify(renewed))
      return
    }
    const device = this.options.devices.authenticate(
      req.headers.authorization,
      now,
      { header: proofHeader, purpose: path === SOCKET_PATH ? 'socket' : 'request' },
      sealed,
    )
    if (!device) {
      refused()
      return
    }
    this.failures.delete(bucket)
    res.setHeader('X-Ramu-Device-Role', device.role)
    if (device.expiresAt !== null) res.setHeader('X-Ramu-Token-Expires', String(device.expiresAt))
    return device
  }
}

/** A small JSON body, or undefined when it is too large or not JSON. */
async function readJson(req: IncomingMessage): Promise<unknown> {
  let bytes = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 4096) return undefined
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString() || '{}') ?? {}
  } catch {
    return undefined
  }
}
