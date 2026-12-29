// Pairing by request, on the host (see `@ramu/shared/pairRequest`). A nearby device asks while the host is discoverable
// (or has Pair a device open); the request shows at the host only once the device has revealed the key it committed
// to, with the six-digit code both screens show. A person approves it, at the host or on a device already paired with
// it, with the access it should have. A request the Ramu account relayed is answered the same way and never on its own:
// whoever holds the account, or the service that keeps it, must not be able to let themselves in.
import { randomBytes, randomUUID } from 'node:crypto'
import {
  PAIR_REQUEST_TTL_MS,
  isPairKey,
  pairCommit,
  pairConfirm,
  pairHybridCommit,
  pairHybridHost,
  pairKeys,
  pairRequestId,
  pairResultMac,
  pairSealMac,
  sealAddresses,
  pairSecrets,
  type PairRequestAnswer,
  type PairRevealAnswer,
  type PairSecrets,
  type PairWaitAnswer,
} from '@ramu/shared/pairRequest'
import type { DevicePermission } from '@ramu/shared/devicePermissions'
import type { DeviceInfo, DeviceRole, DeviceStore } from './devices'

/** A few at once, so one noisy neighbour cannot block a real request; one per network address. */
const MAX_REQUESTS = 4
/** How long one wait call holds before answering "pending"; the device simply asks again. */
const WAIT_MS = 25_000
/** After a decline the same address waits this long, so a neighbour cannot keep raising the prompt. */
const DECLINED_COOLDOWN_MS = 60_000
/** The account names whoever it likes as the sender, so its requests share a smaller limit and one cooldown. */
const MAX_ACCOUNT_REQUESTS = 2
/** A person may have to walk to the host or open another device; the account carries a request for ten minutes. */
const ACCOUNT_REQUEST_TTL_MS = 5 * 60_000
const ACCOUNT_PEERS = 'account:'
const fromAccount = (peer: string) => peer.startsWith(ACCOUNT_PEERS)

/** A name the asking device chose, without what could rewrite the line it is shown in: controls and text direction. */
const plainName = (name: string) =>
  name
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)

interface Request {
  id: string
  peer: string
  name: string
  commit: string
  /** The device's commitment to its ML-KEM key too; without one it is an older device and version 1 runs. */
  hybridCommit?: string
  hostSecret: Uint8Array
  hostKey: string
  expiresAt: number
  /** `unconfirmed`: a version 2 device revealed its keys but has not proved it derived the same secrets. */
  state: 'committed' | 'unconfirmed' | 'revealed' | 'approved' | 'denied'
  /** Another host asking for a host pairing for its agents, which only the account relays. */
  kind?: 'host'
  code?: string
  token?: string
  macKey?: Uint8Array
  result?: Extract<PairWaitAnswer, { state: 'approved' }>
  waiter?: (answer: PairWaitAnswer) => void
}

/** What the host shows for a request waiting for a person: never the key or token. */
export interface PairingRequestView {
  id: string
  name: string
  address: string
  code: string
  expiresAt: number
  /** Asked through the Ramu account, so `address` says nothing about where it is. */
  viaAccount?: true
  /** Another host asking to start threads here, not a device that would control this one. */
  kind?: 'host'
}

export class PairingError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export class PairingRequests {
  private readonly requests = new Map<string, Request>()
  private readonly declined = new Map<string, number>()
  constructor(
    private readonly options: {
      devices: DeviceStore
      hostId: string
      /** Whether a device at `peer` may ask now. Defaults to while a pairing offer is open. */
      accepting?: (peer: string) => boolean
      /** The addresses to seal into an approval for a request the account service relayed (`account:` peers). */
      addresses?: () => string[]
      /** This host's sealing key, once read, for the new device to pin. */
      sealKey?: () => string | null
      /**
       * Why a host on the same Ramu account may not ask to link itself here for its agents, or null when it may. Asked
       * only for relayed (`account:`) requests; without it, every such request is refused.
       */
      hostLinkRefusal?: (peer: string) => string | null
      changed?: () => void
      now?: () => number
      random?: (bytes: number) => Uint8Array
    },
  ) {}

  private readonly random = (bytes: number) => this.options.random?.(bytes) ?? new Uint8Array(randomBytes(bytes))

  private now() {
    return this.options.now?.() ?? Date.now()
  }

  private sweep() {
    const now = this.now()
    let removed = false
    for (const [id, request] of this.requests)
      if (request.expiresAt <= now) {
        removed ||= request.state === 'revealed'
        request.waiter?.({ state: 'expired' })
        this.requests.delete(id)
      }
    for (const [peer, until] of this.declined) if (until <= now) this.declined.delete(peer)
    if (removed) this.options.changed?.()
  }

  begin(peer: string, body: unknown): PairRequestAnswer {
    this.sweep()
    const input = body as { name?: unknown; commit?: unknown; hybridCommit?: unknown; kind?: unknown } | null
    if (typeof input?.commit !== 'string' || !/^[0-9a-f]{64}$/.test(input.commit))
      throw new PairingError(400, 'Invalid pairing request')
    const { hybridCommit } = input
    if (hybridCommit !== undefined && (typeof hybridCommit !== 'string' || !/^[0-9a-f]{64}$/.test(hybridCommit)))
      throw new PairingError(400, 'Invalid pairing request')
    if (input.kind !== undefined && input.kind !== 'host') throw new PairingError(400, 'Invalid pairing request')
    const kind = input.kind === 'host' ? ('host' as const) : undefined
    // A host pairing by request is only for a host the account vouches is the same person's; it is never asked for.
    if (kind) {
      const refused = fromAccount(peer)
        ? this.hostLinkRefusal(peer)
        : 'Pair another host with a code from `ramu pair` on this host and `ramu hosts add` on that one.'
      if (refused) throw new PairingError(403, refused)
    }
    const accepting = this.options.accepting?.(peer) ?? this.options.devices.offers(this.now()).length > 0
    if (!accepting)
      throw new PairingError(
        403,
        'This host is not discoverable. Turn on Discoverable in its Devices & access settings, or pair with its code.',
      )
    // A device the account lets in reaches this host only at the addresses sealed into the answer. With none, it would
    // be paired here yet unable to connect, and removing that stray pairing makes its next request ask the person.
    if (fromAccount(peer) && this.options.addresses && !this.options.addresses().length)
      throw new PairingError(
        409,
        'Other devices can’t reach this computer yet. On it, open Settings → Hosts and phones and choose This network or Anywhere, then try again.',
      )
    const cooldown = fromAccount(peer) ? ACCOUNT_PEERS : peer
    if (this.declined.has(cooldown)) throw new PairingError(429, 'The host declined. Try again in a minute.')
    // A new request from the same address replaces its unanswered one.
    for (const [id, request] of this.requests)
      if (request.peer === peer && request.state !== 'approved') {
        request.waiter?.({ state: 'expired' })
        this.requests.delete(id)
      }
    const fromSameRoute = [...this.requests.values()].filter((request) => fromAccount(request.peer)).length
    if (this.requests.size >= MAX_REQUESTS || (fromAccount(peer) && fromSameRoute >= MAX_ACCOUNT_REQUESTS))
      throw new PairingError(429, 'The host is busy with other requests.')
    const keys = pairKeys(this.random)
    const request: Request = {
      id: pairRequestId(randomUUID()),
      peer,
      name: typeof input.name === 'string' ? plainName(input.name) : '',
      commit: input.commit,
      ...(hybridCommit ? { hybridCommit } : {}),
      hostSecret: keys.secret,
      hostKey: keys.publicKey,
      expiresAt: this.now() + (fromAccount(peer) ? ACCOUNT_REQUEST_TTL_MS : PAIR_REQUEST_TTL_MS),
      state: 'committed',
      ...(kind ? { kind } : {}),
    }
    this.requests.set(request.id, request)
    return {
      requestId: request.id,
      hostKey: keys.publicKey,
      hostId: this.options.hostId,
      expiresAt: request.expiresAt,
      ...(hybridCommit ? { version: 2 } : {}),
    }
  }

  reveal(peer: string, body: unknown): PairRevealAnswer {
    this.sweep()
    const input = body as { requestId?: unknown; key?: unknown; kemKey?: unknown } | null
    const request = typeof input?.requestId === 'string' ? this.requests.get(input.requestId) : undefined
    if (!request || request.peer !== peer) throw new PairingError(404, 'That request expired. Try again.')
    // Exactly one reveal, matching the keys committed to before the host's key was sent.
    const secrets = request.state === 'committed' ? this.exchange(request, input?.key, input?.kemKey) : null
    if (!secrets) {
      this.requests.delete(request.id)
      throw new PairingError(401, 'The pairing request did not match.')
    }
    request.state = secrets.kem ? 'unconfirmed' : 'revealed'
    request.code = secrets.code
    request.token = secrets.token
    request.macKey = secrets.macKey
    // Checked again here: the person may have turned it off since it asked.
    if (request.kind === 'host') {
      const refused = this.hostLinkRefusal(peer)
      if (refused) {
        this.requests.delete(request.id)
        throw new PairingError(403, refused)
      }
    }
    if (request.state === 'revealed') this.options.changed?.()
    return { ok: true, ...(secrets.kem ? { kem: secrets.kem } : {}) }
  }

  /** The secrets of an exchange whose revealed keys are the ones committed to, in the version the device asked for. */
  private exchange(request: Request, key: unknown, kemKey: unknown): (PairSecrets & { kem?: string }) | null {
    if (!isPairKey(key) || pairCommit(key) !== request.commit) return null
    const transcript = {
      requestId: request.id,
      hostId: this.options.hostId,
      commit: request.commit,
      deviceKey: key,
      hostKey: request.hostKey,
    }
    try {
      const { hybridCommit } = request
      if (!hybridCommit) return pairSecrets(request.hostSecret, key, transcript)
      if (typeof kemKey !== 'string' || pairHybridCommit(key, kemKey) !== hybridCommit) return null
      return pairHybridHost(request.hostSecret, { ...transcript, hybridCommit, kemKey }, this.random)
    } catch {
      // Committed to, but not keys an exchange can run with.
      return null
    }
  }

  private hostLinkRefusal(peer: string): string | null {
    return this.options.hostLinkRefusal
      ? this.options.hostLinkRefusal(peer)
      : 'This host does not let other hosts link themselves for their agents.'
  }

  /** Requests waiting for a person at the host. */
  list(): PairingRequestView[] {
    this.sweep()
    return [...this.requests.values()].flatMap((request) =>
      request.state === 'revealed'
        ? [
            {
              id: request.id,
              name: request.name,
              address: request.peer,
              code: request.code!,
              expiresAt: request.expiresAt,
              ...(fromAccount(request.peer) ? { viaAccount: true as const } : {}),
              ...(request.kind ? { kind: request.kind } : {}),
            },
          ]
        : [],
    )
  }

  /**
   * Pairs the device with the given access. It goes through a one-time offer like a typed code, so the device is
   * created in the same single write. A host pairing has one kind of access, so `access` does not apply to it.
   * `ceiling` caps the permissions of a device another paired device lets in. `readsThreads` lets a host's agents read
   * a thread here by its link, for an approval that said so.
   */
  approve(id: string, access: DeviceRole, ceiling?: DevicePermission[], readsThreads = false): DeviceInfo {
    this.sweep()
    const request = this.requests.get(id)
    if (!request || request.state !== 'revealed') throw new Error('That request expired. Ask the device to try again.')
    const now = this.now()
    const role = request.kind === 'host' ? 'owner' : access
    const { offerId } = this.options.devices.createCode(now, role, `request:${id}`, ceiling)
    const device = this.options.devices.redeemOffer(
      offerId,
      request.name || undefined,
      request.token!,
      now,
      request.kind,
    )
    if (!device) throw new Error('That request expired. Ask the device to try again.')
    if (device.kind === 'host' && readsThreads) this.options.devices.setReadsThreads(device.id, true)
    const fields = {
      deviceId: device.id,
      role: device.role ?? ('owner' as const),
      hostId: this.options.hostId,
      expiresAt: device.expiresAt,
      ...(device.kind === 'host' ? { kind: device.kind } : {}),
    }
    request.state = 'approved'
    const relayed = fromAccount(request.peer) && this.options.addresses
    request.result = {
      state: 'approved',
      ...fields,
      mac: pairResultMac(request.macKey!, fields),
      ...this.seal(request.macKey!),
      ...(relayed
        ? {
            addresses: sealAddresses(request.macKey!, this.options.addresses!(), this.random),
          }
        : {}),
    }
    request.token = undefined
    request.waiter?.(request.result)
    request.waiter = undefined
    this.options.changed?.()
    return device
  }

  deny(id: string): void {
    const request = this.requests.get(id)
    if (!request || request.state === 'approved') return
    request.state = 'denied'
    request.token = undefined
    this.declined.set(fromAccount(request.peer) ? ACCOUNT_PEERS : request.peer, this.now() + DECLINED_COOLDOWN_MS)
    request.waiter?.({ state: 'denied' })
    request.waiter = undefined
    this.options.changed?.()
  }

  /** Answers when the person at the host decides, or `pending` after a while so the device asks again. */
  wait(peer: string, body: unknown, signal?: AbortSignal): Promise<PairWaitAnswer> {
    this.sweep()
    const input = body as { requestId?: unknown; confirm?: unknown } | null
    const request = typeof input?.requestId === 'string' ? this.requests.get(input.requestId) : undefined
    if (!request || request.peer !== peer) return Promise.resolve({ state: 'expired' })
    if (request.state === 'unconfirmed') {
      if (input?.confirm !== pairConfirm(request.macKey!)) {
        this.requests.delete(request.id)
        return Promise.reject(new PairingError(401, 'The pairing request did not match.'))
      }
      request.state = 'revealed'
      this.options.changed?.()
    }
    const settled = (answer: PairWaitAnswer): PairWaitAnswer => {
      if (answer.state !== 'pending') this.requests.delete(request.id)
      return answer
    }
    if (request.state === 'approved') return Promise.resolve(settled(request.result!))
    if (request.state === 'denied') return Promise.resolve(settled({ state: 'denied' }))
    // One waiter per request: an older wait gives way.
    request.waiter?.({ state: 'pending' })
    return new Promise((resolve) => {
      const finish = (answer: PairWaitAnswer) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', aborted)
        if (request.waiter === finish) request.waiter = undefined
        resolve(settled(answer))
      }
      const aborted = () => finish({ state: 'pending' })
      const timer = setTimeout(() => finish({ state: 'pending' }), Math.min(WAIT_MS, request.expiresAt - this.now()))
      signal?.addEventListener('abort', aborted)
      request.waiter = finish
    })
  }

  private seal(macKey: Uint8Array): { sealKey: string; sealMac: string } | undefined {
    const sealKey = this.options.sealKey?.()
    return sealKey ? { sealKey, sealMac: pairSealMac(macKey, sealKey) } : undefined
  }
}
