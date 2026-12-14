// A project's live address: where shipping to Live in production deployed it. The ship tool records it after a
// production deploy and Ramu asks it once, so the finish line is reached only when the app answers. Nothing checks it
// again afterwards. The record keeps the key and fields addresses were saved under before, so those still count.

const TIMEOUT = 10_000
const MAX_REDIRECTS = 5

/** What one request to the address returned: its status, or why there was none. */
export interface ProbeAnswer {
  status: number | null
  ms: number
  failure: 'timeout' | 'unreachable' | 'redirects' | null
}

export type LiveProbe = (url: string) => Promise<ProbeAnswer>

/**
 * One GET with a bounded total time. Redirects are followed only on the same host name; a redirect elsewhere (a
 * sign-in provider, another domain) is the app answering, so it counts as an answer and is not followed.
 */
export const liveProbe: LiveProbe = async (url) => {
  const started = Date.now()
  const signal = AbortSignal.timeout(TIMEOUT)
  let current = new URL(url)
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(current, {
        redirect: 'manual',
        signal,
        headers: { 'User-Agent': 'Ramu-deploy-check' },
      })
      await response.body?.cancel().catch(() => {})
      const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
      const next = location ? new URL(location, current) : null
      if (!next || next.hostname !== current.hostname || !['http:', 'https:'].includes(next.protocol))
        return { status: response.status, ms: Date.now() - started, failure: null }
      current = next
    }
    return { status: null, ms: Date.now() - started, failure: 'redirects' }
  } catch {
    return { status: null, ms: Date.now() - started, failure: signal.aborted ? 'timeout' : 'unreachable' }
  }
}

/** An answer the app gave: success, a redirect, or a sign-in or rate limit in front of it. */
const answered = (status: number) => status < 400 || status === 401 || status === 403 || status === 429

/** The address checked: the health path on the production address, never another origin. */
export function checkedUrl(production: string, path: string | null): string {
  const base = new URL(production)
  const target = new URL(path ?? '/', base)
  return target.origin === base.origin ? target.toString() : base.toString()
}

interface SavedAddress {
  url?: string | null
  /** An address Ramu once found on the Git host's production deployment. */
  found?: { url: string } | null
}

export interface LiveAddressHost {
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** The health path from the project's `ramu.json`, if it names one. */
  healthPath(projectId: string): string | null
}

const key = (projectId: string) => `uptime:${projectId}`

export class LiveAddresses {
  constructor(
    private readonly host: LiveAddressHost,
    private readonly probe: LiveProbe = liveProbe,
  ) {}

  /** The project's live address, if one was recorded. */
  address(projectId: string): string | null {
    const saved = this.host.getState<SavedAddress>(key(projectId), {})
    return saved.url ?? saved.found?.url ?? null
  }

  /** A production deploy went out to `url`: it becomes the project's live address and is asked once. */
  async deployed(
    projectId: string,
    url: string,
  ): Promise<{ address: string; answers: boolean; status: number | null }> {
    this.host.setState(key(projectId), { ...this.host.getState<SavedAddress>(key(projectId), {}), url })
    const answer = await this.probe(checkedUrl(url, this.host.healthPath(projectId)))
    return {
      address: url,
      answers: answer.status !== null && answer.failure === null && answered(answer.status),
      status: answer.status,
    }
  }
}
