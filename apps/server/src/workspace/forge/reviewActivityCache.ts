/**
 * Caches per-pull-request post-review activity reads across list refreshes, keyed by pull request URL and a
 * fingerprint (such as `updatedAt` and `headCommit`). Deduplicates concurrent in-flight reads and never caches
 * failures, matching `PullRequestStatusCache`.
 */
export class ReviewActivityCache<T> {
  private readonly entries = new Map<string, { at: number; fingerprint: string; value: Promise<T> }>()
  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 300,
    private readonly now: () => number = Date.now,
  ) {}

  read(key: string, fingerprint: string, load: () => Promise<T>): Promise<T> {
    const entry = this.entries.get(key)
    if (entry && entry.fingerprint === fingerprint && this.now() - entry.at < this.ttlMs) return entry.value
    const value = load()
    // While in flight, keep the entry current until it settles so concurrent callers share one read.
    const pending = { at: Number.POSITIVE_INFINITY, fingerprint, value }
    this.entries.set(key, pending)
    if (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value!)
    value.then(
      () => {
        if (this.entries.get(key) === pending) this.entries.set(key, { at: this.now(), fingerprint, value })
      },
      () => {
        if (this.entries.get(key) === pending) this.entries.delete(key)
      },
    )
    return value
  }

  /** Drops one cached pull request or the whole cache, so the next read asks the hosting service again. */
  forget(key?: string): void {
    if (key === undefined) this.entries.clear()
    else this.entries.delete(key)
  }
}
