// Shared source of truth for linked hosts across server, desktop and phone:
// - how hosts are matched across devices, account listings and agent-host links
// - whether agents on one host can work on another, and if not, why
// - how Settings renders one row per host with plain states and two symmetric directions
//
// Imported by mobile Node tests directly, so runtime imports stay absent (types only).
import type { ListedHostInfo } from './account'
import type { AgentHostSummary, NetworkDevice, NetworkStatus } from './types'

/** The four plain states a host row shows. Offline or unreadable hosts never show as Not linked. */
export type HostRowState = 'linked' | 'not-linked' | 'offline' | 'needs-update'

/** Normalized reachability of a host across desktop (`Computer['status']` in `./types`) and phone (`status`). */
export type PeerReachability = 'online' | 'offline' | 'needs-update' | 'unknown'

/** Why agents on one host cannot work on another right now. */
export type HostLinkReason =
  | 'source-offline'
  | 'target-offline'
  | 'source-needs-update'
  | 'target-needs-update'
  | 'source-unreadable'
  | 'permission-required'
  | 'revoked-on-target'
  | 'not-linked'

/** Answer to "can agents on `from` work on `to`, and if not, why?" */
export type HostLinkCheck =
  | {
      ok: true
      state: 'linked'
      /** The sending host's record of the link, when its list was read. */
      link?: AgentHostSummary
      /** The link exists, though the target host is currently offline. */
      targetOffline?: boolean
    }
  | {
      ok: false
      state: 'not-linked' | 'offline' | 'needs-update'
      reason: HostLinkReason
      detail?: string
    }

/** What identifies a host across computers, account listings, agent hosts and paired devices. */
export interface HostIdentity {
  id?: string
  hostId?: string
  listedId?: string
  name: string
  formerNames?: readonly string[]
  address?: string
  routes?: readonly string[]
}

/** A host as either the desktop (`Computer`) or the phone knows it. */
export interface KnownPeerHost {
  id: string
  name: string
  hostId?: string
  local?: boolean
  ssh?: string
  url?: string | null
  routes?: readonly string[]
  /** Desktop status (`connected`, `offline`, `hostOutdated`, …) or phone status (`online`, `offline`, `revoked`, …). */
  status: string
}

/** Another host this host can link with, as far as the current device knows it. */
export interface LinkTarget {
  name: string
  hostId?: string
  /** Known in this app's host list (may be online, offline or outdated). */
  computer?: KnownPeerHost
  /** Listed in the host's Ramu account. */
  listed?: ListedHostInfo
}

/** One direction of a host link ("agents on A can start threads on B"). */
export interface HostDirectionState {
  linked: boolean
  check: HostLinkCheck
  /** The outgoing link record on the sending host, when known. */
  link?: AgentHostSummary
  /** The incoming device record(s) on the receiving host, when known. */
  devices: NetworkDevice[]
  /** A paired computer whose agents were switched off on the viewed host, which allowing them there resumes. */
  resume?: string
  /** Active threads depending on this direction; non-zero requires confirmation before turning off. */
  activeThreads: number
  /** Whether the user can toggle this direction from the current screen. */
  canToggle: boolean
  /** Why toggling is unavailable right now, when `canToggle` is false. */
  unavailableReason?: 'offline' | 'needs-update' | 'ssh-only' | 'connect-first' | 'permission-required' | 'view-only'
  /** The most access threads started by this host get on the receiving host (for the incoming direction). */
  ceiling?: { id: string; maxAccess: 'edits' | 'auto' | 'full'; readsThreads?: boolean }
  /** Pending incoming Agents permission requests from this host (legacy / account requests). */
  pendingRequests: NetworkStatus['permissionRequests']
}

/** One row under Linked hosts: one machine, one plain state, and both directions. */
export interface LinkedHostRow {
  key: string
  name: string
  hostId?: string
  state: HostRowState
  reachability: PeerReachability
  target: LinkTarget
  /** Agents on the viewed host -> this peer. */
  outgoing: HostDirectionState
  /** Agents on this peer -> the viewed host. */
  incoming: HostDirectionState
}

/** Strips trailing slashes and lowercases scheme+host so equivalent URLs compare equal. */
export function sameAddress(a: string, b: string): boolean {
  const norm = (value: string) => {
    const trimmed = value.trim().replace(/\/+$/, '')
    try {
      const parsed = new URL(trimmed)
      return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}`
    } catch {
      return trimmed.toLowerCase()
    }
  }
  return norm(a) === norm(b)
}

/**
 * Normalizes a host name for matching across mDNS (`.local`), host-pairing suffixes (`(agents)`), casing and extra
 * whitespace. Keeps human display names untouched.
 */
export function normalizeHostName(name: string): string {
  return name
    .replace(/\s*\(agents\)\s*$/i, '')
    .trim()
    .replace(/\.local\.?$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Display name of an incoming paired host device without the internal "(agents)" suffix. */
export function hostDisplayNameOf(device: Pick<NetworkDevice, 'name'>): string {
  return device.name.replace(/\s*\(agents\)\s*$/i, '').trim() || device.name
}

/** Normalizes desktop (`connected`) and mobile (`online`) connection statuses into one reachability state. */
export function peerReachability(status: string | undefined): PeerReachability {
  if (!status) return 'unknown'
  if (status === 'connected' || status === 'online') return 'online'
  if (status === 'hostOutdated' || status === 'appOutdated') return 'needs-update'
  if (
    status === 'offline' ||
    status === 'keyMissing' ||
    status === 'connecting' ||
    status === 'paused' ||
    status === 'rejected' ||
    status === 'revoked'
  )
    return 'offline'
  return 'unknown'
}

/** Whether an error indicates the remote host runs an older Ramu that cannot serve or manage linked hosts. */
export function isNeedsUpdateError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? '')
  const status = (error as { status?: number } | null)?.status
  return (
    status === 426 ||
    /unknown method|method not found|older ramu|update ramu|network access is managed from the host/i.test(text)
  )
}

/** Whether an error indicates the host is offline or unreachable (never a reason to say "Not linked"). */
export function isOfflineError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? '')
  return /not reachable|not connected|could not connect|cannot connect|timed out|timeout|unreachable|offline|econnrefused|enotfound|ehostunreach|socket closed|connection closed|fetch failed/i.test(
    text,
  )
}

/** Whether an error indicates this device lacks permission (such as Change settings) to read or change links. */
export function isPermissionError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? '')
  return /needs the (settings|agents) permission|requires full access|full access and its change settings|only a device with full access|viewer/i.test(
    text,
  )
}

/**
 * Finds the outgoing link record matching `target` (either a name/id string or a full `HostIdentity`).
 * Priority: durable `hostId`, link `id`, account `listedId`, address/route, exact normalized name (ignoring `.local`),
 * exact normalized `formerNames`, then an unambiguous substring match on normalized name.
 */
export function findLinkedHost<T extends AgentHostSummary & { formerNames?: readonly string[] }>(
  target: string | HostIdentity,
  hosts: readonly T[],
): T | undefined {
  if (!hosts.length) return undefined
  const query: HostIdentity = typeof target === 'string' ? { name: target, id: target, hostId: target } : target
  const rawName = query.name.trim()
  const wanted = normalizeHostName(rawName)
  const wantedAddresses = [query.address, ...(query.routes ?? [])].filter((addr): addr is string => !!addr?.trim())

  if (query.hostId) {
    const byHostId = hosts.filter((host) => !!host.hostId && host.hostId === query.hostId)
    if (byHostId.length === 1) return byHostId[0]
  }
  if (query.id) {
    const byId = hosts.filter((host) => host.id === query.id)
    if (byId.length === 1) return byId[0]
  }
  if (query.listedId) {
    const byListed = hosts.filter((host) => !!host.listedId && host.listedId === query.listedId)
    if (byListed.length === 1) return byListed[0]
  }
  if (wantedAddresses.length) {
    const byAddress = hosts.filter((host) => wantedAddresses.some((addr) => sameAddress(addr, host.address)))
    if (byAddress.length === 1) return byAddress[0]
  }
  if (!wanted) return undefined

  const exact = hosts.filter((host) => normalizeHostName(host.name) === wanted)
  if (exact.length === 1) return exact[0]

  const former = hosts.filter((host) => host.formerNames?.some((name) => normalizeHostName(name) === wanted))
  if (!exact.length && former.length === 1) return former[0]

  const queryFormers = (query.formerNames ?? []).map(normalizeHostName).filter(Boolean)
  if (queryFormers.length) {
    const byQueryFormer = hosts.filter(
      (host) =>
        queryFormers.includes(normalizeHostName(host.name)) ||
        host.formerNames?.some((name) => queryFormers.includes(normalizeHostName(name))),
    )
    if (byQueryFormer.length === 1) return byQueryFormer[0]
  }

  const partial = hosts.filter((host) => normalizeHostName(host.name).includes(wanted))
  return partial.length === 1 ? partial[0] : undefined
}

/** Whether an incoming device record represents an active agent-host link on the receiving host. */
export function incomingDeviceActive(device: NetworkDevice, now = Date.now()): boolean {
  if (device.kind === 'host') return true
  if (!device.agentHost) return false
  const grant = device.permissions?.agents
  return !!grant && (grant.until === null || grant.until > now)
}

/**
 * The shared source of truth: answers "can agents on `from` work on `to`, and if not, why?"
 * Used by the server, desktop and phone alike. Never reports `'not-linked'` when either host is offline, outdated
 * or unreadable.
 */
export function canAgentsWorkOn(input: {
  from?: { status?: string; needsUpdate?: boolean }
  to: HostIdentity & { status?: string; needsUpdate?: boolean; listed?: boolean }
  /** `from`'s outgoing linked hosts. `null` means it could not be read (or has not loaded yet). */
  outgoing: readonly (AgentHostSummary & { formerNames?: readonly string[] })[] | null
  /** Error from reading `from`'s outgoing links, when `outgoing` is `null`. */
  outgoingError?: unknown
  /**
   * `to`'s own paired device list, when known, to detect a link that `from` still remembers but `to` revoked or
   * switched off.
   */
  incomingOnTarget?: readonly NetworkDevice[] | null
  now?: number
}): HostLinkCheck {
  const fromReach = input.from?.needsUpdate ? 'needs-update' : peerReachability(input.from?.status)
  if (fromReach === 'needs-update') return { ok: false, state: 'needs-update', reason: 'source-needs-update' }
  if (fromReach === 'offline') return { ok: false, state: 'offline', reason: 'source-offline' }

  if (input.outgoing === null) {
    if (input.outgoingError && isNeedsUpdateError(input.outgoingError))
      return { ok: false, state: 'needs-update', reason: 'source-needs-update' }
    if (input.outgoingError && isPermissionError(input.outgoingError))
      return { ok: false, state: 'offline', reason: 'permission-required' }
    return {
      ok: false,
      state: 'offline',
      reason: input.outgoingError && isOfflineError(input.outgoingError) ? 'source-offline' : 'source-unreadable',
    }
  }

  const toReach = input.to.needsUpdate ? 'needs-update' : peerReachability(input.to.status)
  const link = findLinkedHost(input.to, input.outgoing)
  if (link?.refused) return { ok: false, state: 'not-linked', reason: 'revoked-on-target' }
  if (link) {
    // If we have `to`'s current device list and the pairing `from` holds is missing or switched off there, report it.
    if (input.incomingOnTarget && toReach !== 'offline') {
      const now = input.now ?? Date.now()
      const matchingDevice = input.incomingOnTarget.find(
        (device) => device.id === link.deviceId || device.agentHost?.id === link.deviceId,
      )
      if (!matchingDevice || !incomingDeviceActive(matchingDevice, now)) {
        return { ok: false, state: 'not-linked', reason: 'revoked-on-target' }
      }
    }
    return { ok: true, state: 'linked', link, ...(toReach === 'offline' ? { targetOffline: true } : {}) }
  }

  if (toReach === 'needs-update') return { ok: false, state: 'needs-update', reason: 'target-needs-update' }
  if (toReach === 'offline' && !input.to.listed) {
    return { ok: false, state: 'offline', reason: 'target-offline' }
  }
  return { ok: false, state: 'not-linked', reason: 'not-linked' }
}

/**
 * Every computer device on a host that can represent an incoming host link: a `kind: 'host'` pairing or a full-access
 * computer device (not phones, tablets or view-only devices).
 */
export function agentSenders(devices: readonly NetworkDevice[]): NetworkDevice[] {
  return devices.filter(
    (device) =>
      device.kind === 'host' ||
      !!device.agentHost ||
      (device.role !== 'viewer' && device.os?.form !== 'phone' && device.os?.form !== 'tablet'),
  )
}

/** What identifies a link target to `canAgentsWorkOn`. */
export const targetIdentity = (target: LinkTarget) => {
  const hostId = target.hostId ?? target.computer?.hostId ?? target.listed?.hostKey
  return {
    name: target.name,
    ...(hostId ? { hostId } : {}),
    ...(target.listed ? { listedId: target.listed.id, listed: true } : {}),
    ...(target.computer?.url ? { address: target.computer.url } : {}),
    ...(target.computer?.routes ? { routes: target.computer.routes } : {}),
    ...(target.computer ? { status: target.computer.status } : {}),
  }
}

/** The one known host or account listing a name in an agent's words points at, for the card that links it. */
export function linkTargetNamed(
  name: string,
  hosts: readonly KnownPeerHost[],
  listed: readonly ListedHostInfo[],
): LinkTarget {
  const wanted = normalizeHostName(name)
  const pick = <T extends { name: string }>(entries: readonly T[]) => {
    const exact = entries.filter((entry) => normalizeHostName(entry.name) === wanted)
    const found = exact.length ? exact : entries.filter((entry) => normalizeHostName(entry.name).includes(wanted))
    return found.length === 1 ? found[0] : undefined
  }
  const computer = pick(hosts)
  const listing = (computer?.hostId && listed.find((host) => host.hostKey === computer.hostId)) || pick(listed)
  return {
    name: computer?.name ?? listing?.name ?? name,
    ...(computer ? { computer } : {}),
    // Two entries only describe one machine when their ids do not say otherwise.
    ...(listing && (!computer?.hostId || computer.hostId === listing.hostKey) ? { listed: listing } : {}),
  }
}

/** What this app additionally knows about a peer host when connected to it (its own outgoing links and devices). */
export interface PeerLinkSnapshot {
  outgoing: readonly AgentHostSummary[] | null
  outgoingError?: unknown
  devices?: readonly NetworkDevice[] | null
}

/**
 * Merges all known peers of the viewed host into one row per machine, with one plain state (`linked`, `not-linked`,
 * `offline`, `needs-update`) and two symmetric directions (`outgoing` and `incoming`).
 *
 * Shared between desktop and phone so both show identical truth and rules.
 */
export function linkedHostRows(input: {
  /** The host whose Linked hosts page is being shown. */
  viewedHost: { id?: string; hostId?: string; name: string; status?: string; local?: boolean }
  /** All hosts known to this app (including offline and outdated ones). */
  computers: readonly KnownPeerHost[]
  /** Outgoing links reported by `viewedHost`'s `network.agentHosts`, or `null` when unreadable. */
  hosts: readonly AgentHostSummary[] | null
  /** Error from reading `viewedHost`'s `network.agentHosts`, if any. */
  hostsError?: unknown
  /** Account hosts listed for `viewedHost`. */
  listed: readonly ListedHostInfo[]
  /** Incoming host-capable devices on `viewedHost` (from `network.status`), or `null` when unreadable. */
  incoming: readonly NetworkDevice[] | null
  /** Pending permission requests on `viewedHost`. */
  permissionRequests?: NetworkStatus['permissionRequests']
  /** Optional snapshots read from connected peers (`computer.id` -> its own outgoing links & devices). */
  peers?: Readonly<Record<string, PeerLinkSnapshot>>
  /** Whether the current device is view-only on `viewedHost`. */
  viewOnly?: boolean
  /** Whether the current device can administer `viewedHost` (local or has Change settings permission). */
  canManage?: boolean
  now?: number
}): LinkedHostRow[] {
  const now = input.now ?? Date.now()
  const selfHostId = input.viewedHost.hostId
  const selfName = normalizeHostName(input.viewedHost.name)
  const isSelf = (candidate: { id?: string; hostId?: string; name?: string }) =>
    (!!input.viewedHost.id && candidate.id === input.viewedHost.id) ||
    (!!selfHostId && !!candidate.hostId && candidate.hostId === selfHostId)

  interface Bucket {
    key: string
    name: string
    hostId?: string
    target: LinkTarget
    outgoingHost?: AgentHostSummary
    incomingDevices: NetworkDevice[]
  }

  const buckets: Bucket[] = []
  const findBucket = (candidate: {
    hostId?: string
    listedId?: string
    address?: string
    routes?: readonly string[]
    name: string
  }) => {
    if (candidate.hostId) {
      const byHostId = buckets.find((bucket) => bucket.hostId && bucket.hostId === candidate.hostId)
      if (byHostId) return byHostId
    }
    if (candidate.listedId) {
      const byListed = buckets.find((bucket) => bucket.target.listed?.id === candidate.listedId)
      if (byListed) return byListed
    }
    const addresses = [candidate.address, ...(candidate.routes ?? [])].filter((a): a is string => !!a)
    if (addresses.length) {
      const byAddr = buckets.find((bucket) => {
        const known = [
          bucket.target.computer?.url,
          ...(bucket.target.computer?.routes ?? []),
          bucket.outgoingHost?.address,
        ].filter((a): a is string => !!a)
        return known.some((existing) => addresses.some((addr) => sameAddress(existing, addr)))
      })
      if (byAddr) return byAddr
    }
    const norm = normalizeHostName(candidate.name)
    if (!norm) return undefined
    return buckets.find(
      (bucket) =>
        normalizeHostName(bucket.name) === norm ||
        !!bucket.outgoingHost?.formerNames?.some((former) => normalizeHostName(former) === norm),
    )
  }

  // 1. All paired computers in this app (except the viewed host itself), INCLUDING offline & outdated ones.
  for (const computer of input.computers) {
    if (isSelf(computer)) continue
    if (input.viewedHost.local && computer.local) continue
    buckets.push({
      key: computer.hostId ? `hostId:${computer.hostId}` : `computer:${computer.id}`,
      name: computer.name,
      ...(computer.hostId ? { hostId: computer.hostId } : {}),
      target: { name: computer.name, ...(computer.hostId ? { hostId: computer.hostId } : {}), computer },
      incomingDevices: [],
    })
  }

  // 2. Account-listed hosts (excluding the viewed host itself).
  for (const host of input.listed) {
    if (isSelf({ hostId: host.hostKey, name: host.name })) continue
    const existing = findBucket({ hostId: host.hostKey, listedId: host.id, name: host.name })
    if (existing) {
      existing.hostId ??= host.hostKey
      existing.target = { ...existing.target, hostId: existing.hostId, listed: host }
    } else {
      buckets.push({
        key: `listed:${host.id}`,
        name: host.name,
        hostId: host.hostKey,
        target: { name: host.name, hostId: host.hostKey, listed: host },
        incomingDevices: [],
      })
    }
  }

  // 3. Outgoing linked hosts saved on `viewedHost`.
  for (const host of input.hosts ?? []) {
    if (isSelf({ hostId: host.hostId })) continue
    const existing = findBucket({
      hostId: host.hostId,
      listedId: host.listedId,
      address: host.address,
      name: host.name,
    })
    if (existing && !existing.outgoingHost) {
      existing.outgoingHost = host
      existing.hostId ??= host.hostId
      if (existing.hostId) existing.target = { ...existing.target, hostId: existing.hostId }
    } else if (!existing) {
      buckets.push({
        key: host.hostId ? `hostId:${host.hostId}` : `host:${host.id}`,
        name: host.name,
        ...(host.hostId ? { hostId: host.hostId } : {}),
        target: { name: host.name, ...(host.hostId ? { hostId: host.hostId } : {}) },
        outgoingHost: host,
        incomingDevices: [],
      })
    }
  }

  // 4. Incoming host-capable devices paired with `viewedHost`.
  for (const device of input.incoming ?? []) {
    const name = hostDisplayNameOf(device)
    if (selfName && normalizeHostName(name) === selfName && !device.kind) continue
    const existing = findBucket({ name })
    if (existing) existing.incomingDevices.push(device)
    else
      buckets.push({
        key: `device:${device.id}`,
        name,
        target: { name },
        incomingDevices: [device],
      })
  }

  const canManage = input.canManage !== false && !input.viewOnly
  const viewedReach = peerReachability(input.viewedHost.status)

  return buckets.map((bucket): LinkedHostRow => {
    const computer = bucket.target.computer
    const peerSnap = computer ? input.peers?.[computer.id] : undefined
    const reachability = computer ? peerReachability(computer.status) : 'unknown'
    const isSshOnly = !!computer?.ssh && !bucket.target.listed

    const outgoingCheck = canAgentsWorkOn({
      from: { status: input.viewedHost.status },
      to: targetIdentity({ ...bucket.target, name: bucket.name, ...(bucket.hostId ? { hostId: bucket.hostId } : {}) }),
      outgoing: input.hosts,
      outgoingError: input.hostsError,
      incomingOnTarget: peerSnap?.devices ?? null,
      now,
    })

    const outgoingLinked = outgoingCheck.ok
    const outgoingLink = outgoingCheck.ok ? outgoingCheck.link : bucket.outgoingHost

    // Incoming (`peer -> viewedHost`): active when `viewedHost` has an active incoming host pairing OR when `peer`'s
    // own outgoing links confirm it points at `viewedHost` and is not revoked on `viewedHost`.
    const activeIncomingDevice = bucket.incomingDevices.find((device) => incomingDeviceActive(device, now))
    const peerOutgoingCheck =
      peerSnap !== undefined
        ? canAgentsWorkOn({
            from: { status: computer?.status },
            to: {
              name: input.viewedHost.name,
              ...(selfHostId ? { hostId: selfHostId } : {}),
              status: input.viewedHost.status,
            },
            outgoing: peerSnap.outgoing,
            outgoingError: peerSnap.outgoingError,
            incomingOnTarget: input.incoming,
            now,
          })
        : null

    // The viewed host's own device list decides: it is the one that lets those agents in. The peer's list only adds a
    // link it holds that this host still accepts.
    const incomingLinked = !!activeIncomingDevice || !!peerOutgoingCheck?.ok
    const incomingCheck: HostLinkCheck = activeIncomingDevice
      ? { ok: true, state: 'linked' }
      : (peerOutgoingCheck ??
        (reachability === 'needs-update'
          ? { ok: false, state: 'needs-update', reason: 'source-needs-update' }
          : reachability === 'offline'
            ? { ok: false, state: 'offline', reason: 'source-offline' }
            : input.incoming === null
              ? { ok: false, state: 'offline', reason: 'source-unreadable' }
              : { ok: false, state: 'not-linked', reason: 'not-linked' }))

    const pendingRequests = (input.permissionRequests ?? []).filter(
      (request) =>
        request.permission === 'agents' && bucket.incomingDevices.some((device) => device.id === request.deviceId),
    )

    const ceilingDevice =
      activeIncomingDevice ??
      bucket.incomingDevices.find((device) => device.kind === 'host' || !!device.agentHost) ??
      bucket.incomingDevices[0]
    const ceiling = ceilingDevice
      ? (ceilingDevice.agentHost ?? {
          id: ceilingDevice.id,
          maxAccess: ceilingDevice.maxAccess ?? 'edits',
          ...(ceilingDevice.readsThreads ? { readsThreads: true } : {}),
        })
      : undefined

    const outgoingCanToggle = (() => {
      if (input.viewOnly) return { ok: false as const, reason: 'view-only' as const }
      if (!canManage) return { ok: false as const, reason: 'permission-required' as const }
      if (outgoingCheck.state === 'needs-update') return { ok: false as const, reason: 'needs-update' as const }
      if (viewedReach === 'offline' || input.hosts === null) return { ok: false as const, reason: 'offline' as const }
      // Turning OFF an existing link always works on `viewedHost` even if the peer is currently offline.
      if (outgoingLinked) return { ok: true as const }
      if (isSshOnly) return { ok: false as const, reason: 'ssh-only' as const }
      if (reachability === 'offline' && !bucket.target.listed) return { ok: false as const, reason: 'offline' as const }
      if (!computer && !bucket.target.listed) return { ok: false as const, reason: 'connect-first' as const }
      return { ok: true as const }
    })()

    const paused = input.viewedHost.local
      ? bucket.incomingDevices.find((device) => !!device.agentHost && !incomingLinked)
      : undefined
    const incomingCanToggle = (() => {
      if (input.viewOnly) return { ok: false as const, reason: 'view-only' as const }
      if (!canManage) return { ok: false as const, reason: 'permission-required' as const }
      if (viewedReach === 'offline' || input.incoming === null)
        return { ok: false as const, reason: 'offline' as const }
      // Turning OFF an existing incoming link always works on `viewedHost`, even if the peer is offline.
      if (incomingLinked || paused) return { ok: true as const }
      if (reachability === 'needs-update' || peerOutgoingCheck?.state === 'needs-update')
        return { ok: false as const, reason: 'needs-update' as const }
      if (reachability === 'offline') return { ok: false as const, reason: 'offline' as const }
      if (isSshOnly) return { ok: false as const, reason: 'ssh-only' as const }
      if (!computer || reachability !== 'online') return { ok: false as const, reason: 'connect-first' as const }
      return { ok: true as const }
    })()

    const outgoingActiveThreads = outgoingLink?.activeThreads ?? 0
    const incomingActiveThreads = bucket.incomingDevices.reduce((sum, device) => sum + (device.activeThreads ?? 0), 0)

    // Plain row state: exact 4 states. Never show "Not linked" because a host is offline or unreadable.
    const state: HostRowState =
      outgoingCheck.state === 'needs-update' ||
      incomingCheck.state === 'needs-update' ||
      reachability === 'needs-update'
        ? 'needs-update'
        : viewedReach === 'offline' || reachability === 'offline' || (input.hosts === null && !incomingLinked)
          ? 'offline'
          : outgoingLinked || incomingLinked
            ? 'linked'
            : 'not-linked'

    return {
      key: bucket.key,
      name: bucket.name,
      ...(bucket.hostId ? { hostId: bucket.hostId } : {}),
      state,
      reachability,
      target: bucket.target,
      outgoing: {
        linked: outgoingLinked,
        check: outgoingCheck,
        ...(outgoingLink ? { link: outgoingLink } : {}),
        devices: [],
        activeThreads: outgoingActiveThreads,
        canToggle: outgoingCanToggle.ok,
        ...(!outgoingCanToggle.ok ? { unavailableReason: outgoingCanToggle.reason } : {}),
        pendingRequests: [],
      },
      incoming: {
        linked: incomingLinked,
        check: incomingCheck,
        ...(peerOutgoingCheck?.ok && peerOutgoingCheck.link ? { link: peerOutgoingCheck.link } : {}),
        devices: bucket.incomingDevices,
        activeThreads: incomingActiveThreads,
        ...(paused ? { resume: paused.id } : {}),
        canToggle: incomingCanToggle.ok,
        ...(!incomingCanToggle.ok ? { unavailableReason: incomingCanToggle.reason } : {}),
        ...(ceiling ? { ceiling } : {}),
        pendingRequests,
      },
    }
  })
}

/**
 * Turns a linking error into a plain, human-readable sentence with no raw HTTP codes, stack traces or internal jargon.
 * Returns a `{ text, values? }` pair so both desktop `t()` and mobile `say()` translate it identically.
 */
export function plainLinkError(
  error: unknown,
  hostName: string,
  fromName?: string,
): { text: string; values?: Record<string, string> } {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  const about = (error as { linkHost?: string } | null)?.linkHost
  if (about) hostName = about
  if (/cancelled|canceled|aborted/i.test(raw)) return { text: 'Linking was cancelled.' }
  if (isNeedsUpdateError(error))
    return { text: '{0} runs an older Ramu. Update Ramu on {0}, then try again.', values: { 0: hostName } }
  if (isPermissionError(error))
    return {
      text: 'This device needs the Change settings permission on {0} to link hosts.',
      values: { 0: about ?? fromName ?? hostName },
    }
  if (/not known here/.test(raw))
    return { text: 'Connect to {0} under Settings → Hosts and phones first, then link it.', values: { 0: hostName } }
  if (/over SSH/.test(raw))
    return {
      text: '{0} is connected over SSH, which other hosts cannot use. Add it by its network address first.',
      values: { 0: hostName },
    }
  if (isOfflineError(error))
    return { text: '{0} could not be reached. Make sure it is online, then try again.', values: { 0: hostName } }
  if (/\bdeclined\b|\brefused\b/i.test(raw)) {
    if (/ask to link|account/i.test(raw))
      return {
        text: '{0} does not accept link requests from your Ramu account. Turn that on in its Linked hosts settings, or connect to {0} directly.',
        values: { 0: hostName },
      }
    return { text: '{0} declined the link request.', values: { 0: hostName } }
  }
  if (/not approved in time/i.test(raw))
    return { text: '{0} did not approve the link in time. Try again and allow it there.', values: { 0: hostName } }
  if (/network access|no reachable address/i.test(raw))
    return {
      text: 'Turn on network access on {0} so other hosts can reach it, then try again.',
      values: { 0: hostName },
    }
  if (/credential store/i.test(raw))
    return {
      text: 'Could not save the link in the credential store. Unlock it or restart Ramu, then try again.',
    }
  return { text: 'Could not link {0}. Make sure both hosts are online, then try again.', values: { 0: hostName } }
}

const HOST_STATE_LABEL: Record<HostRowState, string> = {
  linked: 'Linked',
  'not-linked': 'Not linked',
  offline: 'Offline',
  'needs-update': 'Needs an update',
}

/**
 * The words for a card's one state, the same on the desktop and the phone. A link in one direction alone says so, unless
 * the other direction could not be read.
 */
export function hostRowLabel(row: LinkedHostRow): string {
  const oneWay =
    row.state === 'linked' &&
    [row.outgoing, row.incoming].some((direction) => !direction.linked && direction.check.state === 'not-linked')
  return oneWay ? 'Linked one way' : HOST_STATE_LABEL[row.state]
}

/** Why a direction's switch is off or cannot be used, in words to translate; null when nothing needs saying. */
export function directionNote(
  direction: HostDirectionState,
  names: { host: string; viewed: string; receiver: string },
): { text: string; values?: Record<string, string> } | null {
  const reason = direction.canToggle ? undefined : direction.unavailableReason
  if (reason === 'offline') return { text: '{0} is offline.', values: { 0: names.host } }
  if (reason === 'needs-update') return { text: 'Update Ramu on {0} to link it.', values: { 0: names.host } }
  if (reason === 'ssh-only') return { text: 'SSH connections cannot be linked for agents.' }
  if (reason === 'connect-first')
    return { text: 'Connect this app to {0} to link this direction.', values: { 0: names.host } }
  if (reason === 'permission-required')
    return { text: 'Allow Change settings on {0} to change this.', values: { 0: names.viewed } }
  if (reason === 'view-only') return { text: 'View-only access cannot change linked hosts.' }
  if (!direction.check.ok && direction.check.reason === 'revoked-on-target')
    // Turned on at the host that turned it off, it is allowed at once; from the other one, that host is asked first.
    return names.receiver === names.viewed
      ? { text: 'Turned off on {0}. Turn it on to allow it again.', values: { 0: names.receiver } }
      : { text: 'Turned off on {0}, which has to allow it again. Turn it on to ask.', values: { 0: names.receiver } }
  return null
}
