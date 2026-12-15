// Computers this desktop app has paired with. The app stays connected to all of them while it runs.
// Tokens stay in the main process: the renderer only ever sees names and addresses.
import { chmodSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseRemoteUrl, type RuntimeEndpoint } from '@ramu/contracts'
import { followHostName } from '@ramu/shared/hostLabel'

/** A computer reached through an SSH tunnel: `target` is what ssh is given, `remote` the address the tunnel forwards to on that computer. */
export interface SshRoute {
  target: string
  remote: string
}
interface StoredServer {
  id: string
  name: string
  /**
   * The person renamed this host on this device, so the name stays theirs. False: it follows the host's own name and
   * its Ramu account listing. Absent when pairing could not tell or in a 1.x save, decided when the host's name is next
   * known.
   */
  named?: boolean
  url: string
  pairedAt: number
  token: string
  sealed: boolean
  /** When the token was last rotated; absent means never. */
  renewedAt?: number
  /** The host bound the token to this computer's device key. */
  keyBound?: boolean
  enabled?: boolean
  retryMode?: 'events' | 'periodic'
  ssh?: SshRoute
  /** What pairing bound: this device's id on the host and, when the host gave one, its durable id. */
  deviceId?: string
  hostId?: string
  /** The host's sealing key: once held, everything to this host travels sealed to it, whatever the address. */
  sealKey?: string
  /** Other addresses the host named in a proven identity answer; tried only when the saved one stops answering. */
  routes?: string[]
  /**
   * How this device picks among the routes: `auto` (absent) moves to the fastest that answers (LAN, then VPN, then the
   * internet); `manual` keeps the one the person chose, falling back only when it stops answering.
   */
  routeMode?: 'auto' | 'manual'
}
interface StoredFile {
  servers: StoredServer[]
}
export interface SavedServer {
  id: string
  name: string
  url: string
  pairedAt: number
  enabled: boolean
  retryMode: 'events' | 'periodic'
  ssh?: SshRoute
  /** The host's durable id, bound at pairing. */
  hostId?: string
  routeMode?: 'auto' | 'manual'
  /** Its connection is sealed to the host's key. */
  encrypted?: boolean
}
export interface PairedIdentity {
  deviceId?: string
  hostId?: string
  sealKey?: string
}
export interface ComputerUpdate {
  /** A name chosen on this device; `null` goes back to the host's own. */
  name?: string | null
  enabled?: boolean
  retryMode?: 'events' | 'periodic'
  /** `auto` hands the route back to this device, which moves to the fastest that answers. */
  routeMode?: 'auto' | 'manual'
}
/** The OS credential store's encryption (Electron's safeStorage), asynchronous as its current API is. */
export interface Sealer {
  available(): Promise<boolean>
  seal(text: string): Promise<string>
  open(text: string): Promise<string>
}

const MAX_NAME = 60
const clean = (text: string | undefined, fallback: string) =>
  (text ?? '')
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_NAME) || fallback

export class RemoteServers {
  private signature = ''
  private records = new Map<string, StoredServer>()
  private endpoints = new Map<string, RuntimeEndpoint & { kind: 'http' }>()
  /** Sealed tokens already opened, by their sealed text, so `endpoint` answers without waiting on the credential store. */
  private opened = new Map<string, string>()
  private unlocking: Promise<void> | null = null
  constructor(
    private readonly path: string,
    private readonly sealer: Sealer,
  ) {}

  private load() {
    let signature: string
    try {
      const stat = statSync(this.path)
      signature = `${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`
    } catch {
      signature = 'missing'
    }
    if (signature === this.signature) return
    this.signature = signature
    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8'))
      const entries: StoredServer[] = Array.isArray(parsed.servers)
        ? parsed.servers.filter(
            (s: StoredServer) =>
              s && typeof s.id === 'string' && typeof s.url === 'string' && typeof s.token === 'string',
          )
        : []
      const nextRecords = new Map(entries.map((entry) => [entry.id, entry]))
      for (const [id] of this.endpoints) {
        const next = nextRecords.get(id),
          previous = this.records.get(id)
        if (
          !next ||
          !previous ||
          next.token !== previous.token ||
          next.sealed !== previous.sealed ||
          next.url !== previous.url
        )
          this.endpoints.delete(id)
      }
      this.records = nextRecords
    } catch {
      this.records.clear()
      this.endpoints.clear()
    }
  }

  private read(): StoredFile {
    this.load()
    return { servers: [...this.records.values()].map((entry) => ({ ...entry })) }
  }

  private write(file: StoredFile) {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    const temp = `${this.path}.${process.pid}.tmp`
    writeFileSync(temp, JSON.stringify(file, null, 2), { mode: 0o600 })
    chmodSync(temp, 0o600)
    renameSync(temp, this.path)
    this.signature = ''
    this.load()
  }

  list(): SavedServer[] {
    return this.read().servers.map(
      ({ id, name, url, pairedAt, enabled, retryMode, ssh, hostId, routeMode, sealKey }) => ({
        id,
        name,
        url,
        pairedAt,
        enabled: enabled !== false,
        retryMode: retryMode === 'periodic' ? 'periodic' : 'events',
        ...(ssh ? { ssh } : {}),
        ...(hostId ? { hostId } : {}),
        ...(routeMode === 'manual' ? { routeMode } : {}),
        ...(sealKey ? { encrypted: true } : {}),
      }),
    )
  }
  get(id: string): SavedServer | undefined {
    this.load()
    const server = this.records.get(id)
    return server
      ? {
          id,
          name: server.name,
          url: server.url,
          pairedAt: server.pairedAt,
          enabled: server.enabled !== false,
          retryMode: server.retryMode === 'periodic' ? 'periodic' : 'events',
          ...(server.ssh ? { ssh: server.ssh } : {}),
          ...(server.hostId ? { hostId: server.hostId } : {}),
          ...(server.routeMode === 'manual' ? { routeMode: server.routeMode } : {}),
          ...(server.sealKey ? { encrypted: true } : {}),
        }
      : undefined
  }

  /** The saved computer a host id was bound to at pairing, if any. A hint only: it never authorizes a credential. */
  byHostId(hostId: string): SavedServer | undefined {
    return this.list().find((server) => server.hostId === hostId)
  }

  /** This device's id on the host, kept in the main process to ask the host for its identity proof. */
  deviceIdOf(id: string): string | undefined {
    this.load()
    return this.records.get(id)?.deviceId
  }

  /** What it takes to connect to a saved computer. */
  endpoint(id: string): (RuntimeEndpoint & { kind: 'http' }) | null {
    this.load()
    const cached = this.endpoints.get(id)
    if (cached) return { ...cached }
    const server = this.records.get(id)
    if (!server) return null
    try {
      const endpoint = {
        kind: 'http' as const,
        url: server.url,
        token: server.sealed ? this.opened.get(server.token) : server.token,
        ...(server.sealKey ? { sealKey: server.sealKey } : {}),
      }
      if (endpoint.token === undefined) {
        // Not opened yet, as when the keychain was locked at startup: try again, so a later call finds it.
        if (!this.unlocking) void this.unlock()
        return null
      }
      const ready = { ...endpoint, token: endpoint.token }
      this.endpoints.set(id, ready)
      return { ...ready }
    } catch {
      return null
    }
  }

  /**
   * Opens every saved sealed token with the credential store; call before the first `endpoint`. A call while one runs
   * waits for it and tries again, so it sees tokens the keychain refused a moment ago.
   */
  unlock(): Promise<void> {
    const run = (this.unlocking ?? Promise.resolve()).then(() => this.openAll())
    const tracked = run.finally(() => {
      if (this.unlocking === tracked) this.unlocking = null
    })
    this.unlocking = tracked
    return tracked
  }

  private async openAll(): Promise<void> {
    this.load()
    for (const server of this.records.values()) {
      if (!server.sealed || this.opened.has(server.token)) continue
      try {
        this.opened.set(server.token, await this.sealer.open(server.token))
      } catch {
        // The credential store would not open it just now (a locked keychain); the next unlock tries again.
      }
    }
  }

  /** Seals a token when the credential store can, remembering what it opens to. */
  private async sealToken(token: string): Promise<{ token: string; sealed: boolean }> {
    if (!(await this.sealer.available())) return { token, sealed: false }
    const sealed = await this.sealer.seal(token)
    this.opened.set(sealed, token)
    return { token: sealed, sealed: true }
  }

  /** Saves a computer after it accepted a pairing code. Pairing the same address again replaces the old entry. */
  async add(
    address: string,
    name: string | undefined,
    token: string,
    now = Date.now(),
    ssh?: SshRoute,
    identity: PairedIdentity = {},
    /** Whether `name` was chosen on this device; undefined when that is known only once the host answers. */
    named: boolean | undefined = false,
  ): Promise<SavedServer> {
    const url = parseRemoteUrl(address)
    // Sealed first: the file is read and written with no wait between, so concurrent saves never undo each other.
    const stored = await this.sealToken(token)
    const file = this.read()
    // The host's own id says which computer this is, so pairing it again at a new address keeps the saved entry's id and
    // everything keyed to it (drafts, unread state, queued messages). Without an id the address or tunnel target decides.
    const sameHost = identity.hostId
      ? file.servers.find((s) => s.hostId === identity.hostId && !s.ssh === !ssh)
      : undefined
    const sameRoute = file.servers.find((s) => (ssh ? s.ssh?.target === ssh.target : s.url === url))
    const previous = sameHost ?? sameRoute
    // Pairing a renamed host again with no name of its own keeps the name the person gave it.
    const kept = !name?.trim() && sameHost?.named ? sameHost.name : undefined
    const server: StoredServer = {
      id: sameHost?.id ?? randomUUID().slice(0, 8),
      ...(sameHost?.enabled === false ? { enabled: false } : {}),
      ...(sameHost?.retryMode ? { retryMode: sameHost.retryMode } : {}),
      name: kept ?? clean(name, ssh?.target.replace(/^.*@/, '') ?? new URL(url).hostname),
      ...(kept ? { named: true } : named === undefined ? {} : { named: named && !!name?.trim() }),
      url,
      pairedAt: now,
      token: stored.token,
      sealed: stored.sealed,
      ...(ssh ? { ssh } : {}),
      ...(identity.deviceId ? { deviceId: identity.deviceId } : {}),
      ...(identity.hostId ? { hostId: identity.hostId } : {}),
      // A host this device already seals to stays sealed, even if pairing it again brought no key.
      ...((identity.sealKey ?? sameHost?.sealKey) ? { sealKey: identity.sealKey ?? sameHost!.sealKey } : {}),
    }
    // The same tunnel target replaces its entry even when the local tunnel port changed.
    this.write({
      servers: [
        ...file.servers.filter(
          (s) => s !== previous && s.id !== server.id && (ssh ? s.ssh?.target !== ssh.target : s.url !== url),
        ),
        server,
      ],
    })
    return {
      id: server.id,
      name: server.name,
      url,
      pairedAt: now,
      enabled: server.enabled !== false,
      retryMode: server.retryMode ?? 'events',
      ...(ssh ? { ssh } : {}),
      ...(identity.hostId ? { hostId: identity.hostId } : {}),
      ...(server.sealKey ? { encrypted: true } : {}),
    }
  }

  /**
   * Keeps the key of a host paired before this device could know it. Only a first one: a key never changes on an
   * address's say-so. The token may have been read on the way until now, so it is due for renewal. True when kept.
   */
  learnSealKey(id: string, sealKey: string): boolean {
    const file = this.read(),
      server = file.servers.find((entry) => entry.id === id)
    if (!server || server.sealKey) return false
    server.sealKey = sealKey
    delete server.renewedAt
    this.endpoints.delete(id)
    this.write(file)
    return true
  }

  /** When this computer's token was last rotated, or null. */
  renewedAt(id: string): number | null {
    this.load()
    return this.records.get(id)?.renewedAt ?? null
  }

  /** Whether the host bound this computer's token to its device key at the last renewal. */
  keyBound(id: string): boolean {
    this.load()
    return this.records.get(id)?.keyBound === true
  }

  /**
   * Stores a renewed token. The write completes before the token is ever used, so a crash leaves the previous token
   * (which the host keeps until the new one's first use) working.
   */
  async rotate(id: string, token: string, now = Date.now(), keyBound = false) {
    const stored = await this.sealToken(token)
    const file = this.read(),
      server = file.servers.find((entry) => entry.id === id)
    if (!server) return
    server.sealed = stored.sealed
    server.token = stored.token
    server.renewedAt = now
    if (keyBound) server.keyBound = true
    else delete server.keyBound
    this.write(file)
  }

  routesOf(id: string): string[] {
    this.load()
    return this.records.get(id)?.routes ?? []
  }

  setRoutes(id: string, routes: string[]) {
    const file = this.read(),
      server = file.servers.find((entry) => entry.id === id)
    if (!server) return
    if (JSON.stringify(server.routes ?? []) === JSON.stringify(routes)) return
    server.routes = routes
    this.write(file)
  }

  /** How this device picks the host's route: `manual` keeps the one the person chose, `auto` the fastest. */
  setRouting(id: string, routeMode: 'auto' | 'manual') {
    const file = this.read(),
      server = file.servers.find((entry) => entry.id === id)
    if (!server) return
    if (routeMode === 'manual') server.routeMode = 'manual'
    else delete server.routeMode
    this.write(file)
  }

  /**
   * Brings a saved host's name in line with what the host calls itself (`own`) and its Ramu account listing (`listed`),
   * unless the person renamed it here. True when the saved name or choice changed.
   */
  followName(id: string, seen: { own?: string; listed?: string }): boolean {
    const file = this.read(),
      server = file.servers.find((entry) => entry.id === id)
    if (!server) return false
    let copies: string[] = []
    try {
      copies = [new URL(server.url).hostname, ...(server.ssh ? [server.ssh.target.replace(/^.*@/, '')] : [])]
    } catch {}
    const next = followHostName(server, { ...seen, copies })
    if (next.name === server.name && next.named === server.named) return false
    server.name = next.name
    if (next.named !== undefined) server.named = next.named
    this.write(file)
    return true
  }

  /** A tunnel that could not reuse its last local port moves to a new one. */
  setUrl(id: string, address: string) {
    const file = this.read(),
      server = file.servers.find((entry) => entry.id === id)
    if (!server) return
    server.url = parseRemoteUrl(address)
    this.write(file)
  }

  update(id: string, changes: ComputerUpdate): SavedServer {
    const file = this.read(),
      server = file.servers.find((entry) => entry.id === id)
    if (!server) throw new Error('That host is no longer saved')
    if (changes.name === null) server.named = false
    else if (changes.name !== undefined) {
      if (typeof changes.name !== 'string' || !clean(changes.name, '')) throw new Error('Enter a host name')
      // Saving the settings with the name untouched is no rename.
      if (clean(changes.name, server.name) !== server.name) {
        server.name = clean(changes.name, server.name)
        server.named = true
      }
    }
    if (changes.enabled !== undefined) {
      if (typeof changes.enabled !== 'boolean') throw new Error('Invalid connection setting')
      server.enabled = changes.enabled
    }
    if (changes.retryMode !== undefined) {
      if (!['events', 'periodic'].includes(changes.retryMode)) throw new Error('Invalid retry setting')
      server.retryMode = changes.retryMode
    }
    if (changes.routeMode !== undefined) {
      if (!['auto', 'manual'].includes(changes.routeMode)) throw new Error('Invalid network setting')
      if (changes.routeMode === 'manual') server.routeMode = 'manual'
      else delete server.routeMode
    }
    this.write(file)
    return this.list().find((entry) => entry.id === id)!
  }

  forget(id: string) {
    this.write({ servers: this.read().servers.filter((s) => s.id !== id) })
  }
}
