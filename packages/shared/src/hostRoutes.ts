// Finding the address a paired host answers at now, the same on the desktop and the phone.
import { learnedRoutes, type HostVerification } from '@ramu/shared/hostProof'
import { plainOverInternet } from '@ramu/shared/networkLabel'

/**
 * How long the address a host was last reached at is tried alone before its other addresses are tried beside it. A
 * device away from the host's network would otherwise wait out an address that never answers.
 */
export const ROUTE_HEAD_START_MS = 1000

/**
 * A host saved at an https address is not moved to plain http over the internet, by hand or on its own: its token
 * would cross the internet in clear. Its plain local-network and VPN addresses are fine once the host proves itself.
 */
export function routeRefused(saved: string, candidate: string): boolean {
  return saved.startsWith('https:') && plainOverInternet(candidate)
}

/** How long a better-ranked route still has once another one answered. */
const BETTER_ROUTE_MS = 1000

/** No credential goes to a candidate until its challenge response proves the paired host's identity. */
export async function findHostRoute(input: {
  address: string
  routes: string[]
  /** Direct discovery also checks the saved address itself. */
  includeCurrent?: boolean
  /** Wait briefly for a preferred route instead of letting a faster LAN reply hide it. */
  prefer?: (address: string) => boolean
  /**
   * Lower is better: a route answering is taken once no better-ranked one is still being tried, or shortly after it
   * answered, so a local address that hangs does not hold up a VPN. Takes the place of `prefer`.
   */
  rank?: (address: string) => number
  signal: AbortSignal
  verify: (address: string, signal: AbortSignal) => Promise<HostVerification>
  /** After proof, confirm the route also carries the app's WebSocket, before changing the saved address. */
  usable?: (address: string, signal: AbortSignal) => Promise<boolean>
}): Promise<{ address: string; hostId: string; routes: string[] } | null> {
  const candidates = learnedRoutes(input.routes).filter((address) => {
    try {
      const url = new URL(address)
      return (
        url.origin === address &&
        !url.username &&
        !url.password &&
        (input.includeCurrent || address !== input.address) &&
        !routeRefused(input.address, address)
      )
    } catch {
      return false
    }
  })
  if (input.signal.aborted || !candidates.length) return null
  const controller = new AbortController()
  const rank = (address: string) => input.rank?.(address) ?? (input.prefer?.(address) ? 0 : 1)
  return new Promise((resolve) => {
    let settled = false
    let better: ReturnType<typeof setTimeout> | undefined
    const trying = new Set(candidates)
    let best: { found: { address: string; hostId: string; routes: string[] }; rank: number } | null = null
    const finish = (result: { address: string; hostId: string; routes: string[] } | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(better)
      input.signal.removeEventListener('abort', abort)
      controller.abort()
      resolve(result)
    }
    // Done once nothing still being tried could beat the best route that answered.
    const settle = () => {
      if (best && ![...trying].some((address) => rank(address) < best!.rank)) finish(best.found)
      else if (!trying.size) finish(best?.found ?? null)
      else if (best && input.rank) better ??= setTimeout(() => finish(best?.found ?? null), BETTER_ROUTE_MS)
    }
    const abort = () => finish(null)
    const timer = setTimeout(() => finish(best?.found ?? null), 4000)
    input.signal.addEventListener('abort', abort, { once: true })
    // At most eight origins; one unreachable LAN interface cannot delay a reachable VPN.
    for (const address of candidates) {
      void Promise.resolve()
        .then(() =>
          controller.signal.aborted ? { state: 'unreachable' as const } : input.verify(address, controller.signal),
        )
        .then(async (result) => {
          if (result.state !== 'verified' || controller.signal.aborted) return
          if (input.usable && !(await input.usable(address, controller.signal))) return
          if (controller.signal.aborted) return
          const found = { address, hostId: result.hostId, routes: result.routes }
          if (!best || rank(address) < best.rank) best = { found, rank: rank(address) }
        })
        .catch(() => {})
        .finally(() => {
          trying.delete(address)
          settle()
        })
    }
  })
}
