// Turning one direction of a host link on and off, the same way on the desktop and the phone. Each app passes how it
// calls a host; the host decides whether this device may.
import {
  canAgentsWorkOn,
  isOfflineError,
  isPermissionError,
  linkTargetNamed,
  peerReachability,
  targetIdentity,
  type KnownPeerHost,
  type LinkTarget,
} from './hostLinks'
import { encodePairLink } from '@ramu/contracts'
import type { ListedHostInfo } from './account'
import type { AgentHostSummary, NetworkDevice, NetworkStatus, PairingOffer } from './types'

/**
 * How a link is going, for the row or card that shows it: `waiting` for the other host to allow Agents, `approve` for it
 * to allow the request showing the code.
 */
export type LinkProgress = 'linking' | 'waiting' | 'approve'

export interface LinkTransport {
  call<T>(hostId: string, method: string, ...args: unknown[]): Promise<T>
  /** Hears the number a link through the Ramu account waits for on `hostId`. */
  onLinkCode(hostId: string, listener: (listedId: string, code: string) => void): () => void
  /** The desktop's own way from its computer, through the pairing it already holds; null when this link is not that. */
  ownPairing?(from: string, to: KnownPeerHost): Promise<AgentHostSummary[]> | null
}

/** How many of a host's addresses to try before giving up. */
const MAX_ADDRESSES = 4

const isLoopback = (url: string) => /^https?:\/\/(localhost|127\.|\[::1\])/i.test(url)

/** An error that says which host it is about, since a link involves two. */
const about = (host: string, error: unknown) =>
  Object.assign(error instanceof Error ? error : new Error(String(error)), { linkHost: host })

/** The addresses another host may reach `to` on: its own list first, the one this app uses after; loopback last. */
function addressesOf(to: KnownPeerHost, offer: PairingOffer): string[] {
  const all = [...new Set([...offer.urls.map((entry) => entry.url), to.url, ...(to.routes ?? [])])].filter(
    (url): url is string => !!url && /^https?:\/\//i.test(url),
  )
  const reachable = all.filter((url) => !isLoopback(url))
  return (reachable.length ? reachable : all).slice(0, MAX_ADDRESSES)
}

/**
 * Lets agents on `from` start threads on `to`, and nothing the other way. Resolves with the hosts agents on `from` can
 * use. A link that already works stays as it is; one the other host ended is made again.
 */
export async function linkDirection({
  transport: { call, onLinkCode, ownPairing },
  from,
  to,
  onProgress,
  signal,
}: {
  transport: LinkTransport
  from: { id: string; name: string }
  to: LinkTarget
  onProgress: (progress: LinkProgress, code?: string) => void
  signal?: AbortSignal
}): Promise<AgentHostSummary[]> {
  const stopIfCancelled = () => {
    if (signal?.aborted) throw new Error('Linking was cancelled.')
  }
  onProgress('linking')
  const target = to.computer
  const online = !!target && peerReachability(target.status) === 'online'
  const [current, devices] = await Promise.all([
    call<AgentHostSummary[]>(from.id, 'network.agentHosts').catch((error: unknown) => {
      throw about(from.name, error)
    }),
    online
      ? call<NetworkStatus>(target.id, 'network.status').then(
          (status) => status.devices,
          () => null,
        )
      : null,
  ])
  if (canAgentsWorkOn({ to: targetIdentity(to), outgoing: current, incomingOnTarget: devices }).ok) return current
  stopIfCancelled()

  const throughAccount = async (listedId: string) => {
    const stop = onLinkCode(from.id, (id, code) => {
      if (id === listedId) onProgress('approve', code)
    })
    try {
      return await call<AgentHostSummary[]>(from.id, 'network.linkAccountHost', listedId)
    } finally {
      stop()
    }
  }
  if (!target || !online || target.ssh) {
    if (to.listed) return throughAccount(to.listed.id)
    throw about(to.name, new Error(target?.ssh ? 'Connected over SSH.' : 'That host is offline.'))
  }
  const own = ownPairing?.(from.id, target)
  if (own) return own

  let offer: PairingOffer
  try {
    offer = await call<PairingOffer>(target.id, 'network.pair', 'owner', 'host-link')
  } catch (error) {
    // This device may not add devices there, but a person there can still allow a request from the account.
    if (to.listed && isPermissionError(error)) return throughAccount(to.listed.id)
    throw about(to.name, error)
  }
  try {
    const addresses = addressesOf(target, offer)
    let failure: unknown = about(to.name, new Error('No reachable address.'))
    for (const address of addresses) {
      stopIfCancelled()
      try {
        const add = (target: string) =>
          call<AgentHostSummary[]>(from.id, 'network.addAgentHost', target, offer.code, to.name)
        if (!offer.sealKey) return await add(address)
        // The link carries the host's key, so the code and every call after it travel sealed from any address.
        return await add(
          encodePairLink({ url: address, code: offer.code, expiresAt: offer.expiresAt, key: offer.sealKey }),
        ).catch((error: unknown) => {
          // A host from before links worked here reads only an address, and says so before using the code.
          if (!/Enter the host.s address/i.test(error instanceof Error ? error.message : '')) throw error
          return add(address)
        })
      } catch (error) {
        // An address that does not answer leaves the code unused, so the next one may still work.
        if (!isOfflineError(error)) throw about(from.name, error)
        failure = isLoopback(address) ? failure : about(to.name, error)
      }
    }
    throw failure
  } catch (error) {
    await call(target.id, 'network.cancelOffer', offer.offerId).catch(() => {})
    throw error
  }
}

/**
 * The Link on a thread's card: lets agents on the thread's host start threads on the host they named. The other
 * direction is linked only when the person also chose it; it failing is told apart, since the thread can go on.
 */
export async function linkNamedHost({
  transport,
  from,
  name,
  hosts,
  alsoBack,
  onBackFailed,
  onProgress,
  signal,
}: {
  transport: LinkTransport
  from: KnownPeerHost
  name: string
  /** Every host this app knows. */
  hosts: readonly KnownPeerHost[]
  alsoBack: boolean
  onBackFailed: (error: unknown, to: string) => void
  onProgress: (progress: LinkProgress, code?: string) => void
  signal?: AbortSignal
}): Promise<void> {
  onProgress('linking')
  const listed = await transport.call<ListedHostInfo[]>(from.id, 'account.hosts').catch(() => [])
  const to = linkTargetNamed(
    name,
    hosts.filter((host) => host.id !== from.id),
    listed,
  )
  if (!to.computer && !to.listed) throw new Error('That host is not known here.')
  await linkDirection({ transport, from, to, onProgress, signal })
  if (!alsoBack) return
  try {
    if (!to.computer) throw about(to.name, new Error('That host is offline.'))
    await linkDirection({
      transport,
      from: { id: to.computer.id, name: to.name },
      to: { name: from.name, computer: from },
      onProgress,
      signal,
    })
  } catch (error) {
    if (!signal?.aborted) onBackFailed(error, to.name)
  }
}

/**
 * Turns one direction off and leaves the other alone. The host the person is looking at must end its side, which alone
 * stops the agents; the other host is told when it can be reached, so neither goes on showing a link that is gone.
 */
export async function unlinkDirection({
  transport: { call },
  viewed,
  from,
  to,
  link,
  devices = [],
}: {
  transport: LinkTransport
  /** Which end the person is looking at. */
  viewed: 'from' | 'to'
  /** Each host's id, absent while it cannot be reached. */
  from?: string
  to?: string
  link?: AgentHostSummary
  /** The pairings `from`'s agents use on `to`, when `to` is the host being viewed. */
  devices?: readonly NetworkDevice[]
}): Promise<void> {
  if (viewed === 'from') {
    if (!from || !link) return
    await call(from, 'network.forgetAgentHost', link.id)
    if (to) await call(to, 'network.revoke', link.deviceId).catch(() => {})
    return
  }
  if (!to) return
  for (const device of devices)
    if (device.kind === 'host' || device.agentHost || device.permissions?.agents)
      await call(to, 'network.revokeAgentHost', device.id)
  if (from && link) await call(from, 'network.forgetAgentHost', link.id).catch(() => {})
}
