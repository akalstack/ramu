import { verifyHost, learnedRoutes, type HostVerification } from '@ramu/shared/hostProof'
import { routeEncrypted, routeSpeed, upgradeRoutes } from '@ramu/shared/networkLabel'

/** The routes Automatic may use: all of them, but the unencrypted local network only once it is allowed. */
export function automaticRoutes(routes: string[], allowPlain: boolean): string[] {
  return routes.filter((route) => allowPlain || routeEncrypted(route))
}

/**
 * Whether Automatic may use the unencrypted local network for a host: the person allowed it, or already reached the
 * host that way, so leaving the network for Ramu Link brings it back on the local network when home again.
 */
export function plainAllowed(host: { address: string; plainLan?: boolean }): boolean {
  return !!host.plainLan || !routeEncrypted(host.address)
}

/**
 * The unencrypted local routes to offer for a host on an encrypted route (Ramu Link) whose local network the person has
 * not decided on yet, fastest first. Without that answer Automatic leaves them out, so the phone stays on Ramu Link at
 * home; probing them asks only for the host's identity, which sends no credential, so the question comes when it helps.
 */
export function plainRoutesToOffer(host: { address: string; routes?: string[]; plainLan?: boolean }): string[] {
  if (host.plainLan !== undefined || !routeEncrypted(host.address)) return []
  return upgradeRoutes(host.address, host.routes ?? [], true).filter((route) => !routeEncrypted(route))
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

/** No credential goes to a candidate until its challenge response proves the paired host's identity. */
export async function findHostRoute(input: {
  address: string
  routes: string[]
  /** Direct discovery also checks the saved address itself. */
  includeCurrent?: boolean
  /** Candidates were already filtered for consent (`upgradeRoutes`), so an http route may follow an https one. */
  allowDowngrade?: boolean
  /** Wait briefly for a preferred route instead of letting a faster LAN reply hide it. */
  prefer?: (address: string) => boolean
  /**
   * Lower is better: a route answering is taken once no better-ranked one is still being tried, up to the time limit.
   * Takes the place of `prefer`.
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
        (input.allowDowngrade || !(input.address.startsWith('https:') && url.protocol === 'http:'))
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
    const trying = new Set(candidates)
    let best: { found: { address: string; hostId: string; routes: string[] }; rank: number } | null = null
    const finish = (result: { address: string; hostId: string; routes: string[] } | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      input.signal.removeEventListener('abort', abort)
      controller.abort()
      resolve(result)
    }
    // Done once nothing still being tried could beat the best route that answered.
    const settle = () => {
      if (best && ![...trying].some((address) => rank(address) < best!.rank)) finish(best.found)
      else if (!trying.size) finish(best?.found ?? null)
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

export { verifyHost }

/**
 * Keep a working saved/manual choice. When it fails, try the others by the Automatic order: the fastest route that
 * answers, the local network, then a VPN, then Ramu Link, with the unencrypted local network only where it is allowed
 * (`allowPlain`). `forgotten` means no route proved itself and the saved address, the last one that did, says it no
 * longer has this device paired.
 */
export async function chooseHostRoute(
  input: Parameters<typeof findHostRoute>[0] & { allowPlain?: boolean },
): Promise<Awaited<ReturnType<typeof findHostRoute>> | 'forgotten'> {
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
  const current = await findHostRoute({ ...input, routes: [input.address], includeCurrent: true, verify })
  if (current || input.signal.aborted) return current
  const other = await findHostRoute({
    ...input,
    routes: automaticRoutes(learnedRoutes([...input.routes, ...learned]), !!input.allowPlain),
    includeCurrent: false,
    allowDowngrade: true,
    rank: routeSpeed,
    verify,
  })
  return other ?? (forgotten && !input.signal.aborted ? 'forgotten' : null)
}
