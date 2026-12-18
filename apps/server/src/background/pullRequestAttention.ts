import { EMPTY_PULL_REQUEST_ATTENTION, type PullRequestAttention } from '@ramu/shared/pullRequestAttention'

const KEY = 'pull-request-attention'
/** Pull requests remembered as opened; the oldest go first. */
const REMEMBERED = 2000

export interface PullRequestAttentionHost {
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
}

/** The small host store behind the Pull requests count: what was opened, and which repositories are muted. */
export class PullRequestAttentionStore {
  constructor(
    private readonly host: PullRequestAttentionHost,
    private readonly now: () => number = Date.now,
  ) {}

  read(): PullRequestAttention {
    const saved = this.host.getState<Partial<PullRequestAttention>>(KEY, {})
    return { ...EMPTY_PULL_REQUEST_ATTENTION, seen: saved.seen ?? {}, muted: saved.muted ?? {} }
  }

  markSeen(url: string, signature: string): void {
    const state = this.read()
    const seen = { ...state.seen, [url]: { at: this.now(), signature } }
    const urls = Object.keys(seen)
    for (const old of urls.slice(0, Math.max(0, urls.length - REMEMBERED))) delete seen[old]
    this.host.setState(KEY, { ...state, seen })
  }

  setMuted(repoKey: string, repoIds: string[], muted: boolean): void {
    const state = this.read()
    const next = { ...state.muted }
    if (muted) next[repoKey] = repoIds
    else delete next[repoKey]
    this.host.setState(KEY, { ...state, muted: next })
  }

  /** Whether the host's own repository id belongs to a muted repository. */
  isMuted(repoId: string): boolean {
    return Object.values(this.read().muted).some((ids) => ids.includes(repoId))
  }
}
