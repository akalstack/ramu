// Every computer this app talks to: the one it runs on and each one it was paired with, all connected at once.
// All computers share one shell; this module owns the connections, their health and their activity counts.
import type { ListedHostInfo } from '@ramu/shared/account'
import type { RuntimeEndpoint } from '@ramu/contracts'
import type { RuntimeResult } from '@ramu/client-runtime'
import type { Computer, ComputerStatus, Computers, DeviceOs } from '@ramu/shared/types'
import type { PushArgs } from '@ramu/shared/pushChannels'
import type { ComputerUpdate, RemoteServers, SavedServer } from './remoteServers'
import type { SshComputers } from './sshComputers'
import { fallbackRoutes, routeSpeed, upgradeRoutes } from '@ramu/shared/networkLabel'
import { findHostRoute, ROUTE_HEAD_START_MS } from '@ramu/shared/hostRoutes'
import { connectGrace, hostAwayNow } from '@ramu/shared/offlineHosts'
import { networkInterfaces } from 'node:os'

export const LOCAL = 'local'
const COUNT_DELAY_MS = 800
const RETRY_MS = 20_000
/** After a few tries a host that does not answer is asked this rarely; a network change asks at once. */
const QUIET_RETRY_MS = 300_000
/** Rotate a paired computer's token weekly, well inside the host's default 30-day window. */
export const RENEW_EVERY_MS = 7 * 24 * 60 * 60_000

export function networkSignature(interfaces: ReturnType<typeof networkInterfaces>): string {
  return Object.values(interfaces)
    .flatMap((addresses) => addresses ?? [])
    .filter((address) => !address.internal)
    .map((address) => `${address.family}:${address.address}:${address.netmask}`)
    .sort()
    .join('|')
}

interface Live {
  status: ComputerStatus
  /** This try is the person's, for a host that was already offline. */
  again?: boolean
  waiting?: 'network' | 'computer'
  retryAt?: number
  /** How often a host without its key did not answer in a row. */
  tries?: number
  running: number
  needsInput: number
  stop: () => void
}
export interface ComputerDeps {
  servers: RemoteServers
  networkInterfaces?: typeof networkInterfaces
  deviceName: string
  localName: () => string
  /** What this computer is called in Ramu, once its service has said it. */
  ownName?: () => string | undefined
  /** This computer's own durable id, once its service has said it. */
  localHostId?: () => string | undefined
  /** The local server: a unix socket path. */
  local: string
  /** Tells a host which threads to stream in full; the rest arrive in brief. Resolves once the host has it. */
  follow(target: RuntimeEndpoint, sessionIds: string[]): Promise<unknown>
  subscribe(
    target: RuntimeEndpoint,
    receive: (...args: PushArgs) => void,
    options?: { retryMode: 'events' | 'periodic' },
  ): () => void
  invoke<M extends string>(
    target: string | RuntimeEndpoint,
    method: M,
    args?: unknown[],
    options?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<RuntimeResult<M>>
  pair(
    url: string,
    code: string,
    deviceName: string,
    sealKey?: string,
  ): Promise<{ token: string; deviceId?: string; hostId?: string; sealKey?: string }>
  /** Swaps a computer's token for a fresh one; null when it declines (no longer paired). */
  renew(url: string, token: string, sealKey?: string): Promise<{ token: string; bound?: boolean } | null>
  /** This computer holds a device key, so a token no host has bound to it yet is renewed at once to bind it. */
  holdsKey?: () => boolean
  /** Computers reached over SSH keep a tunnel; the registry asks for it before connecting. */
  ssh: Pick<SshComputers, 'ensure' | 'connect' | 'close' | 'closeAll'>
  /** What this computer runs on, told to each host it connects to so that host shows it with the right icon. */
  thisDevice?: () => DeviceOs | undefined
  /** An event from a computer, for its window and its notifier. */
  deliver(id: string, ...args: PushArgs): void
  /** The list, a status or a count changed. */
  changed(): void
}

/** How long a connected host waits before looking for a faster route again, after this many checks found none. */
export const upgradeWait = (misses: number) => Math.min(600_000, 60_000 * 2 ** Math.max(0, misses - 1))

export class ComputerRegistry {
  private scope: string | null = null
  private readonly live = new Map<string, Live>()
  /** Hosts whose pairing was accepted but whose first authenticated request could not reach them yet. */
  private readonly unverified = new Set<string>()
  private readonly local: { status: ComputerStatus; running: number; needsInput: number } = {
    status: 'connected',
    running: 0,
    needsInput: 0,
  }
  /** The app is restarting this computer's service, which may take longer than a host has to answer. */
  private restarting = false
  private readonly grace = connectGrace((id) => {
    const held = id === LOCAL ? this.local : this.live.get(id)
    if (held?.status !== 'connecting' || (id === LOCAL && this.restarting)) return
    held.status = 'offline'
    this.deps.changed()
  })
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly counts = new Map<string, AbortController>()
  private readonly countAgain = new Set<string>()
  private stopped = false
  private networkTimer: ReturnType<typeof setInterval> | undefined
  private networkSignature = ''

  constructor(private readonly deps: ComputerDeps) {}

  start() {
    this.networkSignature = this.readNetworkSignature()
    this.networkTimer ??= setInterval(() => {
      const next = this.readNetworkSignature()
      if (next === this.networkSignature) return
      this.networkSignature = next
      for (const id of this.live.keys()) {
        this.routeTimes.delete(`upgrade:${id}`)
        this.upgradeMisses.delete(id)
        // This device may have come home, where the host tells its key, or a host waiting for its next try may answer now.
        if (this.live.get(id)?.status === 'keyMissing' || this.timers.has(`retry:${id}`)) {
          this.routeTimes.delete(`try:${id}`)
          this.connect(id)
        }
      }
      this.upgradeConnected()
    }, 2_000)
    for (const server of this.deps.servers.list()) this.connect(server.id)
  }

  /** The computer woke: hosts waiting for their next try are tried at once, as `watchWake` does for the others. */
  wake() {
    for (const id of this.live.keys()) if (this.timers.has(`retry:${id}`)) this.connect(id)
  }

  private readNetworkSignature() {
    return networkSignature((this.deps.networkInterfaces ?? networkInterfaces)())
  }

  stop() {
    this.stopped = true
    this.grace.endAll()
    clearInterval(this.upgradeTimer)
    clearInterval(this.networkTimer)
    for (const timer of this.timers.values()) clearTimeout(timer)
    for (const count of this.counts.values()) count.abort()
    this.counts.clear()
    this.countAgain.clear()
    for (const live of this.live.values()) live.stop()
    this.live.clear()
    this.deps.ssh.closeAll()
  }

  /**
   * Starts a new connection, which gives the host its time to answer. `retry` is a timed retry, which does not: a host
   * already shown offline stays offline until it answers, rather than flickering. `again` is the person's own try.
   */
  private connect(id: string, how: 'new' | 'again' | 'retry' = 'new') {
    const retry = how === 'retry'
    const previous = this.live.get(id)
    const again = retry ? !!previous?.again : how === 'again' && !!previous && hostAwayNow(previous)
    this.clearCount(id)
    clearTimeout(this.timers.get(`retry:${id}`))
    this.timers.delete(`retry:${id}`)
    clearTimeout(this.timers.get(`route:${id}`))
    this.timers.delete(`route:${id}`)
    this.live.get(id)?.stop()
    const saved = this.deps.servers.get(id)
    if (saved && !saved.enabled) {
      this.grace.end(id)
      this.live.set(id, { status: 'paused', running: 0, needsInput: 0, stop: () => {} })
      this.deps.deliver(id, 'background:connection', { connected: false, paused: true })
      return
    }
    if (!retry) this.grace.begin(id)
    if (saved?.ssh) {
      const live: Live =
        retry && previous?.status === 'offline'
          ? { status: 'offline', waiting: previous.waiting, running: 0, needsInput: 0, stop: () => {} }
          : { status: 'connecting', again, running: 0, needsInput: 0, stop: () => {} }
      this.live.set(id, live)
      let cancelled = false,
        detach = () => {}
      live.stop = () => {
        cancelled = true
        detach()
      }
      this.deps.changed()
      void this.deps.ssh.ensure(id, saved).then(
        () => {
          if (cancelled || this.live.get(id) !== live) return
          detach = this.attach(id, live, this.deps.servers.get(id) ?? saved)
        },
        (error) => {
          if (cancelled || this.live.get(id) !== live || this.stopped) return
          this.retryLater(id, live, RETRY_MS, error instanceof Error ? error.message : String(error))
        },
      )
      return
    }
    const endpoint = this.deps.servers.endpoint(id)
    if (!endpoint) {
      this.grace.end(id)
      this.live.set(id, { status: 'rejected', running: 0, needsInput: 0, stop: () => {} })
      return
    }
    const live: Live = {
      status: retry && previous?.status === 'offline' ? 'offline' : 'connecting',
      again,
      running: 0,
      needsInput: 0,
      stop: () => {},
    }
    this.live.set(id, live)
    if (saved) this.tryRoutesSoon(id, live, saved)
    if (!saved || endpoint.sealKey || !this.deps.servers.deviceIdOf(id)) {
      live.stop = this.attach(id, live, saved)
      return
    }
    // Without its key the token would travel readable, so the host is asked first who it is and what it takes.
    let cancelled = false,
      detach = () => {}
    live.stop = () => {
      cancelled = true
      detach()
    }
    void this.askKey(id, saved).then((answer) => {
      if (cancelled || this.stopped || this.live.get(id) !== live) return
      if (answer === 'ready') {
        detach = this.attach(id, live, this.deps.servers.get(id) ?? saved)
        return
      }
      if (answer === 'keyMissing') return this.needsKey(id, live)
      if (answer === 'rejected') {
        live.status = 'rejected'
        this.grace.end(id)
        this.deps.deliver(id, 'background:connection', { connected: false, rejected: true })
        this.deps.changed()
      } else {
        live.tries = (retry ? (previous?.tries ?? 0) : 0) + 1
        this.retryLater(id, live, live.tries > 3 ? QUIET_RETRY_MS : RETRY_MS)
      }
      // The host may have moved, and another one may answer at its old address.
      this.routeWork('try', id, 3_000, (host) => this.tryRoutes(host))
    })
  }

  /** A host that has not answered by now may have moved: its other addresses are tried while this one still is. */
  private tryRoutesSoon(id: string, live: Live, saved: SavedServer) {
    if (saved.routeMode === 'manual' || !this.deps.servers.routesOf(id).length) return
    this.timers.set(
      `route:${id}`,
      setTimeout(() => {
        this.timers.delete(`route:${id}`)
        if (this.stopped || this.live.get(id) !== live) return
        if (live.status === 'connecting' || live.status === 'offline')
          this.routeWork('try', id, 3_000, (host) => this.tryRoutes(host))
      }, ROUTE_HEAD_START_MS),
    )
  }

  /** Where a host stands after a try failed: still connecting while it has time left, then offline. */
  private unanswered(id: string): ComputerStatus {
    return this.grace.holds(id) ? 'connecting' : 'offline'
  }

  /** Notes that a host did not answer and tries it again shortly, for a connection no socket is retrying. */
  private retryLater(id: string, live: Live, wait: number, error?: string) {
    live.status = this.unanswered(id)
    live.waiting = 'computer'
    live.retryAt = Date.now() + wait
    this.deps.deliver(id, 'background:connection', {
      connected: false,
      waiting: 'computer',
      retryAt: live.retryAt,
      ...(error ? { error } : {}),
    })
    this.deps.changed()
    clearTimeout(this.timers.get(`retry:${id}`))
    this.timers.set(
      `retry:${id}`,
      setTimeout(() => {
        this.timers.delete(`retry:${id}`)
        if (!this.stopped && this.live.get(id) === live) this.connect(id, 'retry')
      }, wait),
    )
  }

  /**
   * Asks a host whose key is not held to prove itself and tell it. The token is sent only on `ready`; `keyMissing` is a
   * host that takes only sealed connections where it was reached, with no key to take from there.
   */
  private async askKey(id: string, saved: SavedServer): Promise<'ready' | 'keyMissing' | 'rejected' | 'offline'> {
    const endpoint = this.deps.servers.endpoint(id)
    const deviceId = this.deps.servers.deviceIdOf(id)
    if (!endpoint || !deviceId) return 'ready'
    const result = await this.verify(saved.url, deviceId, endpoint.token, saved.hostId).catch(() => null)
    if (result?.state === 'forgotten') return 'rejected'
    // Only a pairing from before hosts had an id is one whose host may be too old to prove itself.
    if (result?.state === 'unsupported' && !saved.hostId) return 'ready'
    if (result?.state !== 'verified') return 'offline'
    if (saved.hostId) this.deps.servers.setRoutes(id, result.routes)
    return (await this.learnSealKey(id, saved.url, result.sealKey)) || !result.sealedOnly ? 'ready' : 'keyMissing'
  }

  /** Stops at a host that needs a key this device never got, and looks for it on the host's own network. */
  private needsKey(id: string, live: Live) {
    live.status = 'keyMissing'
    this.grace.end(id)
    live.waiting = undefined
    live.retryAt = undefined
    this.unverified.delete(id)
    this.routeWork('try', id, 3_000, (host) => this.tryRoutes(host))
    this.deps.deliver(id, 'background:connection', { connected: false })
    this.deps.changed()
  }

  /** A host that turned this app away as too old may only be asking for the key, which its health says. */
  private async refusedUnsealed(id: string, live: Live, url: string) {
    const { fetchHost, hostSealing } = await import('@ramu/client-runtime')
    const { sealedOnly } = await hostSealing(url, fetchHost, 4000).catch(() => ({ sealedOnly: false }))
    if (!sealedOnly || this.stopped || this.live.get(id) !== live) return
    live.stop()
    this.needsKey(id, live)
  }

  /** Subscribes to a computer's events; the returned function unsubscribes. */
  private attach(id: string, live: Live, saved: SavedServer | undefined): () => void {
    const endpoint = this.deps.servers.endpoint(id)
    if (!endpoint) {
      live.status = 'rejected'
      this.grace.end(id)
      this.deps.changed()
      return () => {}
    }
    return this.deps.subscribe(
      endpoint,
      (...[channel, payload]) => {
        if (this.live.get(id) !== live) return
        if (channel === 'background:connection') {
          const final = payload.rejected
            ? 'rejected'
            : payload.outdated === 'host'
              ? 'hostOutdated'
              : payload.outdated === 'app'
                ? 'appOutdated'
                : payload.connected
                  ? 'connected'
                  : null
          if (final || payload.waiting === 'network') this.grace.end(id)
          else if (payload.connecting || live.status === 'connected') this.grace.begin(id)
          if (final || payload.connecting) live.again = false
          live.status = final ?? this.unanswered(id)
          live.waiting = payload.waiting
          live.retryAt = payload.retryAt
          if (payload.connected) {
            // The token rotates after the first connection. A call with the token captured above would open a socket
            // for that old credential, replacing the live one, whose next connection would land here again.
            const current = this.deps.servers.endpoint(id) ?? endpoint
            void this.deps.follow(current, this.followed.get(id) ?? []).catch(() => {})
            const os = this.deps.thisDevice?.()
            if (os) void this.deps.invoke(current, 'device.describe', [os, this.deps.deviceName]).catch(() => {})
            this.routeWork('learn', id, 3_600_000, (host) => this.learnRoutes(host))
            // A new connection, often after a network change, looks for a faster route straight away again.
            this.upgradeMisses.delete(id)
            this.routeWork('upgrade', id, 60_000, (host) => this.upgradeRoute(host))
            this.upgradeTimer ??= setInterval(() => this.upgradeConnected(), 60_000)
            this.countSoon(id)
            void this.renewIfDue(id)
            void this.readName(id, current)
          } else if (!payload.connected) {
            if (payload.outdated === 'app' && !endpoint.sealKey) void this.refusedUnsealed(id, live, endpoint.url)
            // A host that answered on another protocol is reachable where it is; only an update changes it.
            if (!payload.rejected && !payload.paused && !payload.outdated && !payload.connecting)
              this.routeWork('try', id, 3_000, (host) => this.tryRoutes(host))
            this.clearCount(id)
            live.running = 0
            live.needsInput = 0
          }
          this.deps.changed()
        } else this.observe(id, ...([channel, payload] as PushArgs))
        this.deps.deliver(id, ...([channel, payload] as PushArgs))
      },
      { retryMode: saved?.retryMode ?? 'events' },
    )
  }

  private followed = new Map<string, string[]>()

  /** Each listed host's name on the Ramu account, by host id, as this device last read the listing. */
  private listing = new Map<string, string>()

  /**
   * The hosts this device's Ramu account lists, read again: their names there are the ones saved hosts go by, unless
   * renamed on this device. An empty listing (signed out) leaves each host its own name.
   */
  useListing(hosts: { hostKey: string; name: string }[]) {
    this.listing = new Map(hosts.map((host) => [host.hostKey, host.name]))
    let changed = false
    for (const server of this.deps.servers.list()) changed = this.followName(server.id) || changed
    if (changed) this.deps.changed()
  }

  /** A host answered with the name it goes by: a saved host not renamed here takes it, unless the account names it. */
  sawName(id: string, own: string | undefined) {
    if (id !== LOCAL && this.followName(id, own)) this.deps.changed()
  }

  private followName(id: string, own?: string): boolean {
    const saved = this.deps.servers.get(id)
    if (!saved) return false
    const listed = saved.hostId ? this.listing.get(saved.hostId) : undefined
    return this.deps.servers.followName(id, { ...(own ? { own } : {}), ...(listed ? { listed } : {}) })
  }

  /** Reads what a host that just connected calls itself. A failure waits for the next connection or status read. */
  private async readName(id: string, endpoint: RuntimeEndpoint) {
    const status = await this.deps
      .invoke(endpoint, 'background.status', [], { timeoutMs: 10_000 })
      .catch(() => undefined)
    if (status && !this.stopped) this.sawName(id, status.hostname)
  }

  /** Which of a host's threads this window shows. Remembered, so a new connection starts narrowed too. */
  follow(id: string, sessionIds: string[]) {
    this.followed.set(id, sessionIds)
    const endpoint = id === LOCAL ? undefined : this.deps.servers.endpoint(id)
    return endpoint && this.status(id) === 'connected' ? this.deps.follow(endpoint, sessionIds) : undefined
  }

  /** Rotates the stored token when it is due. Any failure just retries at the next connection. */
  private async renewIfDue(id: string, now = Date.now()) {
    const renewedAt = this.deps.servers.renewedAt(id)
    const binds = !!this.deps.holdsKey?.() && !this.deps.servers.keyBound(id)
    if (!binds && renewedAt !== null && renewedAt <= now && now - renewedAt < RENEW_EVERY_MS) return
    const endpoint = this.deps.servers.endpoint(id)
    if (!endpoint) return
    try {
      const renewed = await this.deps.renew(
        endpoint.url,
        endpoint.token,
        ...(endpoint.sealKey ? [endpoint.sealKey] : []),
      )
      if (renewed && !this.stopped && this.deps.servers.get(id))
        await this.deps.servers.rotate(id, renewed.token, now, renewed.bound === true)
    } catch {
      // Offline: keep the current token.
    }
  }

  /** Chats starting, finishing or asking something change what the switcher shows. */
  observe(id: string, ...[channel, payload]: PushArgs) {
    if (channel === 'agent:event' && payload.event.kind === 'state') this.countSoon(id)
  }

  /**
   * The local computer's connection, which the app itself already holds. A service the app is restarting on purpose
   * reads as connecting until it is back, and one the person `stopped` as offline at once.
   */
  setLocalStatus(connected: boolean, restarting = false, stopped = false) {
    if (connected || stopped) this.grace.end(LOCAL)
    else if (this.local.status === 'connected') this.grace.begin(LOCAL)
    this.restarting = restarting && !connected
    this.local.status = connected ? 'connected' : restarting ? 'connecting' : this.unanswered(LOCAL)
    if (connected) this.countSoon(LOCAL)
    else {
      this.clearCount(LOCAL)
      this.local.running = 0
      this.local.needsInput = 0
    }
    this.deps.changed()
  }

  private clearCount(id: string) {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
    this.counts.get(id)?.abort()
    this.counts.delete(id)
    this.countAgain.delete(id)
  }

  private countSoon(id: string) {
    if (this.stopped || this.timers.has(id)) return
    if (this.counts.has(id)) {
      this.countAgain.add(id)
      return
    }
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id)
        if (this.stopped || !this.exists(id)) return
        const expected = id === LOCAL ? this.local : this.live.get(id)
        const status = expected?.status
        const request = new AbortController()
        this.counts.set(id, request)
        void this.deps
          .invoke(this.endpoint(id), 'agent.counts', [], { signal: request.signal, timeoutMs: 10000 })
          .then(
            (counts) => {
              const target = id === LOCAL ? this.local : this.live.get(id)
              if (
                this.stopped ||
                !target ||
                target !== expected ||
                target.status !== status ||
                (target.running === counts.running && target.needsInput === counts.needsInput)
              )
                return
              target.running = counts.running
              target.needsInput = counts.needsInput
              this.deps.changed()
            },
            () => {},
          )
          .finally(() => {
            if (this.counts.get(id) !== request) return
            this.counts.delete(id)
            if (this.countAgain.delete(id) && !this.stopped) this.countSoon(id)
          })
      }, COUNT_DELAY_MS),
    )
  }

  endpoint(id: string): string | RuntimeEndpoint {
    if (id === LOCAL) return this.deps.local
    const endpoint = this.deps.servers.endpoint(id)
    if (!endpoint) throw new Error('That host is no longer saved')
    return endpoint
  }

  status(id: string): ComputerStatus {
    if (id === LOCAL) return this.local.status
    return this.live.get(id)?.status ?? this.untried(this.deps.servers.get(id))
  }

  /** A saved host whose connection has not been started yet: that says nothing about the host. */
  private untried(saved: { enabled: boolean } | undefined): ComputerStatus {
    return !saved ? 'offline' : saved.enabled ? 'connecting' : 'paused'
  }

  exists(id: string) {
    return id === LOCAL || !!this.deps.servers.get(id)
  }

  setScope(id: string | null) {
    if (id !== null && !this.exists(id)) throw new Error('That host is no longer saved')
    this.scope = id
    this.deps.changed()
  }

  list(current: string): Computers {
    const localHostId = this.deps.localHostId?.()
    const computers: Computer[] = [
      {
        id: LOCAL,
        name: this.deps.localName(),
        ownName: this.deps.ownName?.() || this.deps.deviceName,
        local: true,
        url: null,
        ...this.local,
        ...(localHostId ? { hostId: localHostId } : {}),
        pairedAt: null,
      },
      ...this.deps.servers.list().map((server): Computer => {
        const live = this.live.get(server.id)
        return {
          id: server.id,
          name: server.name,
          local: false,
          url: server.url,
          routes: this.deps.servers.routesOf(server.id),
          ...(server.routeMode === 'manual' ? { routeMode: 'manual' as const } : {}),
          ...(server.encrypted ? { encrypted: true } : {}),
          ...(server.hostId ? { hostId: server.hostId } : {}),
          status: live?.status ?? this.untried(server),
          ...(live?.again && live.status === 'connecting' ? { again: true } : {}),
          enabled: server.enabled,
          retryMode: server.retryMode,
          waiting: live?.waiting,
          retryAt: live?.retryAt,
          running: live?.running ?? 0,
          needsInput: live?.needsInput ?? 0,
          pairedAt: server.pairedAt,
          ...(server.ssh ? { ssh: server.ssh.target } : {}),
          ...(this.grantedUnreachable(server.id, live?.status) ? { grantedUnreachable: true } : {}),
        }
      }),
    ]
    return {
      computers,
      current,
      scope: this.scope && this.exists(this.scope) ? this.scope : null,
      deviceName: this.deps.deviceName,
    }
  }

  /** True from a pairing that could not be confirmed until the host first answers; a refusal clears it too. */
  private grantedUnreachable(id: string, status: ComputerStatus | undefined): boolean {
    if (!this.unverified.has(id)) return false
    if (status === 'connected' || status === 'rejected' || status === 'hostOutdated' || status === 'appOutdated') {
      this.unverified.delete(id)
      return false
    }
    return true
  }

  /**
   * Pairs with a code, proves the new token works, then connects. A pairing link's backup addresses are tried in turn
   * when the one before cannot be reached; the host is saved at the one that answered.
   */
  async pair(
    address: string,
    code: string,
    label: string | undefined,
    alternates: string[] = [],
    /** The host's key from its link or QR code: pairing itself then travels sealed. */
    key?: string,
  ): Promise<Computer> {
    const { pairAtFirstReachable, parseRemoteUrl } = await import('@ramu/contracts')
    const { isTransportFailure } = await import('@ramu/client-runtime')
    const urls = [parseRemoteUrl(address), ...alternates.map(parseRemoteUrl)]
    // A local address away from its network has no route, and a tunnel name may not resolve: both mean try the next.
    const unreachable = (error: unknown) =>
      isTransportFailure(error) ||
      ['ENOTFOUND', 'EHOSTUNREACH', 'EAI_AGAIN'].includes(String((error as NodeJS.ErrnoException).code))
    const { url, result } = await pairAtFirstReachable(
      [...new Set(urls)],
      (next) => this.deps.pair(next, code.trim(), this.deps.deviceName, ...(key ? [key] : [])),
      unreachable,
    )
    const { onOwnNetwork } = await import('@ramu/shared/sealed')
    // A key told in an unsealed answer is believed only where no public tunnel stood between.
    const sealKey = key ?? (onOwnNetwork(url) ? result.sealKey : undefined)
    return this.savePaired(url, label, { ...result, sealKey })
  }

  /**
   * Asks a nearby host to pair this computer: `onCode` shows the number a person at the host must see before allowing
   * it. Rejects with the host's message when it refuses.
   */
  async pairByRequest(
    address: string,
    label: string | undefined,
    onCode: (code: string) => void,
    signal: AbortSignal,
  ): Promise<Computer> {
    const [{ parseRemoteUrl, PROTOCOL_HEADER, PROTOCOL_VERSION }, { requestPairing }, { randomBytes }] =
      await Promise.all([import('@ramu/contracts'), import('@ramu/shared/pairRequest'), import('node:crypto')])
    const url = parseRemoteUrl(address)
    const result = await requestPairing({
      post: async (path, body, aborted) => {
        const response = await fetch(new URL(path, url), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', [PROTOCOL_HEADER]: String(PROTOCOL_VERSION) },
          body: JSON.stringify(body),
          signal: aborted,
        })
        const text = await response.text()
        let parsed: unknown = null
        try {
          parsed = text ? JSON.parse(text) : null
        } catch {}
        return { status: response.status, body: parsed }
      },
      name: this.deps.deviceName,
      random: (bytes) => new Uint8Array(randomBytes(bytes)),
      onCode,
      signal,
    })
    return this.savePaired(url, label, result)
  }

  /**
   * Asks a host listed in this person's Ramu account to pair, with no code to copy: the same exchange as a nearby
   * request, carried by the account through this computer's own host. The host's addresses come back sealed to this
   * exchange; the first that answers is used, and its identity is checked as after any pairing.
   */
  async pairThroughAccount(
    listedId: string,
    label: string | undefined,
    onCode: (code: string) => void,
    signal: AbortSignal,
  ): Promise<Computer> {
    const [{ requestPairing }, { randomBytes }] = await Promise.all([
      import('@ramu/shared/pairRequest'),
      import('node:crypto'),
    ])
    const listed = ((await this.deps.invoke(this.deps.local, 'account.hosts')) as ListedHostInfo[]).find(
      (host) => host.id === listedId,
    )
    if (!listed) throw new Error('That host is not listed in your Ramu account.')
    const result = await requestPairing({
      post: async (path, body) =>
        (await this.deps.invoke(this.deps.local, 'account.relay', [listedId, path, body])) as {
          status: number
          body: unknown
        },
      name: this.deps.deviceName,
      random: (bytes) => new Uint8Array(randomBytes(bytes)),
      onCode,
      signal,
    })
    // The account lists hosts, so it could name one of its own: the answer has to come from the host that was asked
    // for, never from one posing as a computer already saved here.
    if (result.hostId !== listed.hostKey) throw new Error('That is not the host your Ramu account listed.')
    const addresses = result.addresses ?? []
    if (!addresses.length) throw new Error('The host paired but sent no address. Turn on network access there.')
    let url = addresses[0]!
    for (const address of addresses) {
      const reachable = await fetch(new URL('/health', address), { signal: AbortSignal.timeout(4000) })
        .then(() => true)
        .catch(() => false)
      if (reachable) {
        url = address
        break
      }
    }
    return this.savePaired(url, label, result)
  }

  private async savePaired(
    url: string,
    label: string | undefined,
    { token, deviceId, hostId, sealKey }: { token: string; deviceId?: string; hostId?: string; sealKey?: string },
  ): Promise<Computer> {
    // The code is spent once the token exists. If the first request fails, keep the credential and let the normal
    // connection retry reach the host, rather than discarding a valid grant the person cannot get again.
    const status = (await this.deps
      .invoke({ kind: 'http', url, token, ...(sealKey ? { sealKey } : {}) }, 'background.status')
      .catch((error: unknown) => {
        // A refused token is a real failure; an unreachable or slow host is not.
        if (/rejected|revoked|unauthori[sz]ed/i.test(error instanceof Error ? error.message : String(error)))
          throw error
        return undefined
      })) as { hostname?: string } | undefined
    // Like Tailscale and NetBird: unless you name it, a computer is called what it calls itself.
    const saved = await this.deps.servers.add(
      url,
      label?.trim() || status?.hostname,
      token,
      Date.now(),
      undefined,
      { deviceId, hostId, sealKey },
      this.chosenHere(label, status?.hostname, hostId),
    )
    // Access was granted but never confirmed by a normal request: say so until the host answers, instead of
    // showing a connected host or asking for the spent code again.
    if (!status) this.unverified.add(saved.id)
    // Pairing an address again replaces its entry under a new id; pairing a known host again keeps its id, so its old
    // connection (to the previous address and token) is stopped here and `connect` below starts one with the new ones.
    const ids = new Set(this.deps.servers.list().map((server) => server.id))
    for (const [id, live] of this.live)
      if (!ids.has(id) || id === saved.id) {
        this.clearCount(id)
        live.stop()
        this.live.delete(id)
        this.unverified.delete(id)
      }
    this.connect(saved.id)
    this.deps.changed()
    return this.list(LOCAL).computers.find((computer) => computer.id === saved.id)!
  }

  /**
   * Whether a name given at pairing was chosen on this device rather than copied from the host or its account listing.
   * Unknown while the host has not said its name; its first answer decides.
   */
  private chosenHere(label: string | undefined, own: string | undefined, hostId?: string): boolean | undefined {
    const chosen = label?.trim().toLowerCase()
    if (!chosen) return false
    const listed = hostId ? this.listing.get(hostId) : undefined
    if (listed?.trim().toLowerCase() === chosen) return false
    return own ? own.trim().toLowerCase() !== chosen : undefined
  }

  /** Adds a computer by SSH: provisions it, tunnels to it and pairs through the tunnel. */
  async pairSsh(target: string, label: string | undefined): Promise<Computer> {
    const opened = await this.deps.ssh.connect(target, this.deps.deviceName, this.deps.pair)
    let status: { hostname?: string } | undefined
    try {
      status = (await this.deps.invoke(
        {
          kind: 'http',
          url: opened.url,
          token: opened.token,
          ...(opened.identity.sealKey ? { sealKey: opened.identity.sealKey } : {}),
        },
        'background.status',
      )) as { hostname?: string } | undefined
    } catch (error) {
      opened.discard()
      throw error
    }
    const saved = await this.deps.servers.add(
      opened.url,
      label?.trim() || status?.hostname,
      opened.token,
      Date.now(),
      opened.route,
      opened.identity,
      this.chosenHere(label, status?.hostname),
    )
    opened.release(saved.id)
    const ids = new Set(this.deps.servers.list().map((server) => server.id))
    for (const [id, live] of this.live)
      if (!ids.has(id)) {
        this.clearCount(id)
        live.stop()
        this.live.delete(id)
        this.deps.ssh.close(id)
      }
    this.connect(saved.id)
    this.deps.changed()
    return this.list(LOCAL).computers.find((computer) => computer.id === saved.id)!
  }

  /** The saved computer whose pairing was bound to this host id, to mark a nearby result as already paired. */
  byHostId(hostId: string): string | null {
    return this.deps.servers.byHostId(hostId)?.id ?? null
  }

  /**
   * Moves a saved computer to a new address, but only after that address proves it is the host this device paired
   * with. Nothing is sent to it except this device's id and a fresh challenge; a different or silent host leaves the
   * working address alone and the person pairs again deliberately. `manual` is the person's pick, which this device then
   * keeps, plain http included.
   */
  async reviewAddress(
    id: string,
    address: string,
    manual = false,
  ): Promise<'moved' | 'unchanged' | 'mismatch' | 'unsupported' | 'unreachable'> {
    if (id === LOCAL) throw new Error('This host has no address to review')
    const saved = this.deps.servers.get(id)
    const endpoint = this.deps.servers.endpoint(id)
    const deviceId = this.deps.servers.deviceIdOf(id)
    if (!saved || !endpoint || saved.ssh) throw new Error('That host is no longer saved')
    const { parseRemoteUrl } = await import('@ramu/contracts')
    const url = parseRemoteUrl(address)
    if (url === saved.url) {
      if (manual) this.deps.servers.setRouting(id, 'manual')
      return 'unchanged'
    }
    if (!saved.hostId || !deviceId) return 'unsupported'
    const result = await this.verify(url, deviceId, endpoint.token, saved.hostId)
    // A host that does not have this device paired cannot prove it is the saved one.
    if (result.state !== 'verified') return result.state === 'forgotten' ? 'mismatch' : result.state
    await this.learnSealKey(id, url, result.sealKey)
    this.deps.servers.setRoutes(id, result.routes)
    this.deps.servers.setUrl(id, url)
    if (manual) this.deps.servers.setRouting(id, 'manual')
    this.connect(id)
    this.deps.changed()
    return 'moved'
  }

  private async verify(url: string, deviceId: string, token: string, hostId?: string, timeout = 8000) {
    const { verifyHost } = await import('@ramu/shared/hostProof')
    const { randomBytes } = await import('node:crypto')
    return verifyHost({
      fetch: (target, init) => fetch(target, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeout) }),
      baseUrl: url,
      deviceId,
      token,
      ...(hostId ? { expectedHostId: hostId } : {}),
      challenge: randomBytes(16).toString('hex'),
    })
  }

  /** While the host answers, keep the other addresses it names. Only a proven answer is believed. */
  private async learnRoutes(id: string) {
    const saved = this.deps.servers.get(id)
    const endpoint = this.deps.servers.endpoint(id)
    const deviceId = this.deps.servers.deviceIdOf(id)
    if (!saved?.hostId || !endpoint || !deviceId || saved.ssh) return
    const result = await this.verify(saved.url, deviceId, endpoint.token, saved.hostId)
    if (result.state !== 'verified' || !this.deps.servers.get(id)) return
    this.deps.servers.setRoutes(id, result.routes)
    if (await this.learnSealKey(id, saved.url, result.sealKey)) this.connect(id)
  }

  /** A host paired before now tells its key from the person's own network; from there on it is only spoken to sealed. */
  private async learnSealKey(id: string, url: string, sealKey: string | undefined): Promise<boolean> {
    if (!sealKey) return false
    const { onOwnNetwork } = await import('@ramu/shared/sealed')
    if (!onOwnNetwork(url) || !this.deps.servers.learnSealKey(id, sealKey)) return false
    this.deps.changed()
    return true
  }

  /**
   * Moves a connected host to the fastest route that proves its identity, its plain local network included.
   * Not while the person keeps a route they chose. Short checks keep an absent LAN from delaying other routes.
   */
  private async upgradeRoute(id: string) {
    const saved = this.deps.servers.get(id)
    const endpoint = this.deps.servers.endpoint(id)
    const deviceId = this.deps.servers.deviceIdOf(id)
    if (!saved?.hostId || !endpoint || !deviceId || saved.ssh || saved.routeMode === 'manual') return
    if (this.live.get(id)?.status !== 'connected') return
    const routes = upgradeRoutes(saved.url, this.deps.servers.routesOf(id))
    if (routes.length) this.upgradeMisses.set(id, (this.upgradeMisses.get(id) ?? 0) + 1)
    for (const route of routes) {
      if (this.stopped || this.deps.servers.get(id)?.url !== saved.url) return
      const result = await this.verify(route, deviceId, endpoint.token, saved.hostId, 2500).catch(() => null)
      if (result?.state !== 'verified') continue
      if (this.deps.servers.get(id)?.url !== saved.url || this.deps.servers.get(id)?.routeMode === 'manual') return
      this.deps.servers.setRoutes(id, result.routes)
      await this.learnSealKey(id, route, result.sealKey)
      this.deps.servers.setUrl(id, route)
      this.connect(id)
      this.deps.changed()
      return
    }
  }

  private upgradeTimer: ReturnType<typeof setInterval> | undefined
  /** Checks in a row that found no faster route; each doubles the wait before the next, up to ten minutes. */
  private readonly upgradeMisses = new Map<string, number>()
  private upgradeConnected() {
    for (const [id, live] of this.live)
      if (live.status === 'connected')
        this.routeWork('upgrade', id, upgradeWait(this.upgradeMisses.get(id) ?? 0), (host) => this.upgradeRoute(host))
  }

  /** When the saved address stops answering, try the learned ones, fastest first; each must prove it is this host. */
  private async tryRoutes(id: string) {
    const saved = this.deps.servers.get(id)
    const endpoint = this.deps.servers.endpoint(id)
    const deviceId = this.deps.servers.deviceIdOf(id)
    if (!saved?.hostId || !endpoint || !deviceId || saved.ssh) return
    const sealKeys = new Map<string, string | undefined>()
    const found = await findHostRoute({
      address: saved.url,
      routes: fallbackRoutes(this.deps.servers.routesOf(id)),
      rank: routeSpeed,
      signal: new AbortController().signal,
      verify: async (route) => {
        const result = await this.verify(route, deviceId, endpoint.token, saved.hostId, 4000)
        if (result.state === 'verified') sealKeys.set(route, result.sealKey)
        return result
      },
    })
    // The address in use may have answered meanwhile, or the person changed the connection.
    if (!found || this.stopped || this.deps.servers.get(id)?.url !== saved.url || this.status(id) === 'connected')
      return
    await this.learnSealKey(id, found.address, sealKeys.get(found.address))
    this.deps.servers.setRoutes(id, found.routes)
    this.deps.servers.setUrl(id, found.address)
    this.connect(id)
    this.deps.changed()
  }

  private routeTimes = new Map<string, number>()
  /** Runs `work` for a host at most once per `every` ms. */
  private routeWork(kind: 'learn' | 'try' | 'upgrade', id: string, every: number, work: (id: string) => Promise<void>) {
    const now = Date.now()
    const key = `${kind}:${id}`
    if (now - (this.routeTimes.get(key) ?? -Infinity) < every) return
    this.routeTimes.set(key, now)
    void work(id).catch(() => {})
  }

  forget(id: string) {
    if (id === LOCAL) throw new Error('This host cannot be removed')
    this.deps.ssh.close(id)
    clearTimeout(this.timers.get(`retry:${id}`))
    this.timers.delete(`retry:${id}`)
    clearTimeout(this.timers.get(`route:${id}`))
    this.timers.delete(`route:${id}`)
    this.grace.end(id)
    this.clearCount(id)
    this.live.get(id)?.stop()
    this.live.delete(id)
    this.deps.servers.forget(id)
    this.unverified.delete(id)
    this.deps.changed()
  }

  retry(id: string) {
    if (id !== LOCAL && this.exists(id)) {
      this.connect(id, 'again')
      this.deps.changed()
    }
  }

  update(id: string, changes: ComputerUpdate) {
    if (id === LOCAL) throw new Error('Manage this host on its own settings screen')
    const before = this.deps.servers.get(id)
    const saved = this.deps.servers.update(id, changes)
    if (saved.enabled !== before?.enabled || saved.retryMode !== before?.retryMode) this.connect(id)
    else if (changes.name === null) {
      // Back to the host's own name: the account's listing has it at once, a connected host says it.
      this.followName(id)
      const endpoint = this.deps.servers.endpoint(id)
      if (endpoint && this.status(id) === 'connected') void this.readName(id, endpoint)
    }
    // Handing the route back looks for a faster one now rather than within the minute.
    if (changes.routeMode === 'auto' && before?.routeMode === 'manual') {
      this.routeTimes.delete(`upgrade:${id}`)
      this.routeWork('upgrade', id, 60_000, (host) => this.upgradeRoute(host))
    }
    this.deps.changed()
  }
}
