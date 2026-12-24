const MINUTE = 60_000
const YEAR = 365 * 24 * 60 * MINUTE

/**
 * The account service's rules for one sign-in's token, in memory: a new token becomes the current one when it is first
 * used, the old one goes on for ten minutes, and a replaced one that turns up later ends the sign-in for both.
 */
export function fakeSessionService(first: string) {
  let session: { current: string; madeAt: number; next: string | null } | null = {
    current: first,
    madeAt: Date.now(),
    next: null,
  }
  const replaced = new Map<string, number>()
  const seen: { path: string; token: string }[] = []

  const accepts = (token: string): boolean => {
    if (!session) return false
    if (token === session.next) {
      replaced.set(session.current, Date.now() + 10 * MINUTE)
      session = { current: token, madeAt: Date.now(), next: null }
    }
    const until = replaced.get(token)
    if (until !== undefined && Date.now() >= until) session = null
    if (!session) return false
    return until !== undefined || (token === session.current && Date.now() < session.madeAt + YEAR)
  }

  return {
    seen,
    current: () => session?.current ?? null,
    next: () => session?.next ?? null,
    end: () => {
      session = null
    },
    /** What the account answers this request with, as a status. */
    answer(path: string, token: string, body?: unknown): number {
      seen.push({ path, token })
      if (!accepts(token)) return 401
      if (path === '/api/auth/sign-out') {
        session = null
        return 200
      }
      if (path !== '/api/session/renew') return 200
      const { token: next } = body as { token: string }
      if (!/^[0-9a-f]{64}$/.test(next)) return 400
      if (token === next) return 200
      if (token !== session!.current || replaced.has(next)) return 409
      session!.next = next
      return 200
    },
  }
}
