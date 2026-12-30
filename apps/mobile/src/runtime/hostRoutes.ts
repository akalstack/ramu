import { verifyHost, learnedRoutes } from '@ramu/shared/hostProof'
import { findHostRoute, routeRefused, ROUTE_HEAD_START_MS } from '@ramu/shared/hostRoutes'
import type { ReviewAddressResult } from '@ramu/shared/api'
import { fallbackRoutes, routeSpeed } from '@ramu/shared/networkLabel'

/** Expo keeps the same Wi-Fi state when moving between access points; include the assigned IP in the change key. */
export function networkIdentityKey(
  state: { type?: string; isConnected?: boolean | null; isInternetReachable?: boolean | null },
  ip: string,
): string {
  return `${state.type}:${state.isConnected}:${state.isInternetReachable}:${ip}`
}

/** Keep the previous working route as well: a VPN may disappear while the phone returns to Wi-Fi. */
export function rememberRoutes(current: string, incoming: string[], previous: string[] = []): string[] {
  return learnedRoutes([current, ...incoming, ...previous])
}

/** Development only: Metro may already be reachable over the same computer's VPN before its API routes were learned.
 * This is an untrusted hint; findHostRoute must still prove the paired host before opening an authenticated connection.
 */
export function developmentHostRoute(address: string, bundleUrl?: string): string | null {
  if (!bundleUrl) return null
  try {
    const bundle = new URL(bundleUrl)
    const hostname = bundle.hostname.replace(/^\[|\]$/g, '')
    const privateAddress =
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(hostname) ||
      /^f[cd][0-9a-f]{2}:/i.test(hostname)
    if (!['http:', 'https:'].includes(bundle.protocol) || bundle.username || bundle.password || !privateAddress)
      return null
    const candidate = new URL(address)
    if (!['http:', 'https:'].includes(candidate.protocol)) return null
    candidate.hostname = bundle.hostname
    return candidate.origin === address ? null : candidate.origin
  } catch {
    return null
  }
}

/** What reviewing a new address for a saved host found; `refused` is an address `routeRefused` rules out. */
export type ReviewRouteResult = ReviewAddressResult | 'refused'

export { findHostRoute, routeRefused, verifyHost }

/**
 * Keep a working saved/manual choice. When it fails, or has not answered within the head start, try the others by the
 * Automatic order: the fastest route that answers, the local network, then a VPN, then Ramu Link, never plain HTTP over
 * the internet. `forgotten` means no route proved itself and the saved address, the last one that did, says it no
 * longer has this device paired.
 */
export async function chooseHostRoute({
  keep = false,
  ...input
}: Parameters<typeof findHostRoute>[0] & {
  /** The person chose the saved address: the others wait until it has failed. */
  keep?: boolean
}): Promise<Awaited<ReturnType<typeof findHostRoute>> | 'forgotten'> {
  let learned: string[] = []
  let expectedHost: string | undefined
  let forgotten = false
  const verify: typeof input.verify = async (address, signal) => {
    const result = await input.verify(address, signal)
    if (signal.aborted) return { state: 'unreachable' }
    if (result.state === 'forgotten' && address === input.address) forgotten = true
    if (result.state === 'verified') {
      if (expectedHost && result.hostId !== expectedHost) return { state: 'mismatch' }
      expectedHost = result.hostId
      learned = learnedRoutes([...learned, ...result.routes])
    }
    return result
  }
  const probes = new AbortController()
  const stop = () => probes.abort()
  if (input.signal.aborted) return null
  input.signal.addEventListener('abort', stop, { once: true })
  const signal = probes.signal
  const known = () => fallbackRoutes(learnedRoutes([...input.routes, ...learned]))
  const others = (routes: string[]) =>
    findHostRoute({ ...input, routes, includeCurrent: false, rank: routeSpeed, signal, verify })
  try {
    const current = findHostRoute({ ...input, routes: [input.address], includeCurrent: true, signal, verify })
    let headStart: ReturnType<typeof setTimeout> | undefined
    const failed = current.then((found) => !found)
    const waited = new Promise<boolean>((resolve) => {
      if (!keep) headStart = setTimeout(() => resolve(true), ROUTE_HEAD_START_MS)
    })
    const more = await Promise.race([failed, waited])
    clearTimeout(headStart)
    if (!more) return await current
    if (signal.aborted) return null
    const tried = known()
    const beside = others(tried)
    const first = await Promise.race([
      current.then((found) => found ?? beside),
      beside.then((found) => found ?? current),
    ])
    if (first || signal.aborted) return first
    // The saved address proved the host and named routes this phone did not know, but cannot carry the app.
    const taught = known().filter((route) => !tried.includes(route))
    return (taught.length ? await others(taught) : null) ?? (forgotten && !signal.aborted ? 'forgotten' : null)
  } finally {
    input.signal.removeEventListener('abort', stop)
    stop()
  }
}
