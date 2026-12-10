import type { GitStatePart } from '@ramu/shared/types'

/** What a change touched: the working tree and index, or HEAD and the refs, which every part depends on. */
export type GitChange = 'tree' | 'refs'

const PARTS: Record<GitChange, readonly GitStatePart[]> = {
  tree: ['status', 'lineStats'],
  refs: ['status', 'lineStats', 'branches', 'history', 'stashes'],
}

type Load = (cwd: string) => Promise<unknown>
/** `changed`: the value differs from the one this part had before, so clients holding that one are told. */
type Result = { value: unknown; changed: boolean } | { error: unknown }

interface Entry {
  load: Load
  /** The part's generation this value was built at, or -1 before its first build. */
  built: number
  value?: unknown
  /** The last time a client asked; parts nobody has asked for lately are not rebuilt ahead of time. */
  read: number
}

interface Build {
  gens: Map<GitStatePart, number>
  done: Promise<Map<GitStatePart, Result>>
}

interface Checkout {
  revision: number
  /** Bumped on every change a part depends on; an entry is fresh while its `built` matches. */
  gens: Record<GitStatePart, number>
  entries: Map<GitStatePart, Entry>
  /** Parts changed by the burst still settling. */
  pending: Set<GitStatePart>
  timer?: NodeJS.Timeout
  burstStart: number
  settled?: { promise: Promise<void>; resolve: () => void }
  running?: Build
  /** One follow-up build for parts asked while another ran, joined by every later ask until it starts. */
  queued?: Promise<Map<GitStatePart, Result>>
  next: Set<GitStatePart>
}

interface GitStateTiming {
  /** Quiet time that ends a burst of file changes. */
  settleMs: number
  /** A burst that never goes quiet still settles this long after it began. */
  maxWaitMs: number
  /** Parts nobody read for this long are dropped at the next change instead of rebuilt. */
  idleMs: number
}

const TIMING: GitStateTiming = { settleMs: 150, maxWaitMs: 1000, idleMs: 120_000 }

/**
 * Git state of each watched checkout, built once per settled burst of file changes however many clients read it.
 * Every client used to run its own status, branch and history reads on each file change; here one build serves them
 * all, and `announce` tells them only which parts actually changed. A build never overlaps another of the same
 * checkout, and concurrent reads of a part join the build already making it. Checkouts nobody watches are read through
 * uncached, since nothing would say when a value went stale.
 */
export class GitStateCache {
  private checkouts = new Map<string, Checkout>()
  private uncachedReads = new Map<string, Promise<unknown>>()
  private timing: GitStateTiming

  constructor(
    private announce: (cwd: string, revision: number, parts: GitStatePart[]) => void,
    timing: Partial<GitStateTiming> = {},
  ) {
    this.timing = { ...TIMING, ...timing }
  }

  /** Starts caching `cwd`; its watcher reports every change through `changed`. */
  watch(cwd: string) {
    if (this.checkouts.has(cwd)) return
    this.checkouts.set(cwd, {
      revision: 0,
      gens: { status: 0, lineStats: 0, branches: 0, history: 0, stashes: 0 },
      entries: new Map(),
      pending: new Set(),
      burstStart: 0,
      next: new Set(),
    })
  }

  unwatch(cwd: string) {
    const checkout = this.checkouts.get(cwd)
    if (!checkout) return
    this.checkouts.delete(cwd)
    clearTimeout(checkout.timer)
    checkout.settled?.resolve()
  }

  close() {
    for (const cwd of [...this.checkouts.keys()]) this.unwatch(cwd)
  }

  /** A file or ref changed; the parts it touches are rebuilt once the burst settles. */
  changed(cwd: string, change: GitChange) {
    const checkout = this.checkouts.get(cwd)
    if (!checkout) return
    for (const part of PARTS[change]) {
      checkout.gens[part]++
      checkout.pending.add(part)
    }
    const now = Date.now()
    if (!checkout.timer) checkout.burstStart = now
    clearTimeout(checkout.timer)
    const wait = Math.min(this.timing.settleMs, Math.max(0, checkout.burstStart + this.timing.maxWaitMs - now))
    checkout.timer = setTimeout(() => void this.settle(cwd, checkout), wait)
    checkout.settled ??= deferred()
  }

  /**
   * Ramu itself changed the checkout (a commit, checkout, stash or explicit refresh): everything is stale now, without
   * waiting for the watcher. Resolves once the rebuild is announced.
   */
  async invalidate(cwd: string): Promise<void> {
    const checkout = this.checkouts.get(cwd)
    if (!checkout) return
    for (const part of PARTS.refs) {
      checkout.gens[part]++
      checkout.pending.add(part)
    }
    clearTimeout(checkout.timer)
    checkout.settled ??= deferred()
    await this.settle(cwd, checkout)
  }

  /** The part's value: cached when fresh, else from the build that settles the current burst, or a new one. */
  async read<T>(cwd: string, part: GitStatePart, load: (cwd: string) => Promise<T>): Promise<T> {
    const checkout = this.checkouts.get(cwd)
    if (!checkout) return this.uncached(cwd, part, load)
    let entry = checkout.entries.get(part)
    if (!entry) {
      entry = { load, built: -1, read: 0 }
      checkout.entries.set(part, entry)
    }
    entry.load = load
    entry.read = Date.now()
    if (entry.built === checkout.gens[part]) return entry.value as T
    // Mid-burst, wait for it to settle rather than read a checkout that is still changing. Under writes that never
    // stop, the value that settle built is returned even if newer changes are pending, so no read waits for ever.
    if (checkout.settled) {
      await checkout.settled.promise
      const settled = checkout.entries.get(part)
      if (settled && settled.built >= 0) return settled.value as T
    }
    const result = (await this.build(cwd, checkout, [part])).get(part)
    if (!result) return this.uncached(cwd, part, load)
    if ('error' in result) throw result.error
    return result.value as T
  }

  private async settle(cwd: string, checkout: Checkout) {
    checkout.timer = undefined
    const settled = checkout.settled
    checkout.settled = undefined
    const pending = [...checkout.pending]
    checkout.pending.clear()
    // Parts nobody has a value of, or has asked for lately, are only announced: whoever shows them reads them again.
    const unknown: GitStatePart[] = []
    const rebuild: GitStatePart[] = []
    const idleBefore = Date.now() - this.timing.idleMs
    for (const part of pending) {
      const entry = checkout.entries.get(part)
      if (entry && entry.built >= 0 && entry.read >= idleBefore) rebuild.push(part)
      else {
        if (entry && entry.read < idleBefore) checkout.entries.delete(part)
        unknown.push(part)
      }
    }
    const results = rebuild.length ? await this.build(cwd, checkout, rebuild) : new Map<GitStatePart, Result>()
    const changed = rebuild.filter((part) => {
      const result = results.get(part)
      return !result || !('value' in result) || result.changed
    })
    const parts = [...unknown, ...changed]
    if (parts.length && this.checkouts.get(cwd) === checkout) this.announce(cwd, ++checkout.revision, sortParts(parts))
    settled?.resolve()
  }

  /**
   * Builds `parts`, joining the running build when it already makes them at their current generation, else queuing
   * one follow-up, so two builds of a checkout never overlap.
   */
  private build(cwd: string, checkout: Checkout, parts: GitStatePart[]): Promise<Map<GitStatePart, Result>> {
    const { running } = checkout
    if (running && parts.every((part) => running.gens.get(part) === checkout.gens[part])) return running.done
    if (!running) return this.start(cwd, checkout, parts)
    for (const part of parts) checkout.next.add(part)
    checkout.queued ??= running.done.then(() => {
      checkout.queued = undefined
      const next = [...checkout.next]
      checkout.next.clear()
      return this.start(cwd, checkout, next)
    })
    return checkout.queued
  }

  private start(cwd: string, checkout: Checkout, parts: GitStatePart[]): Promise<Map<GitStatePart, Result>> {
    const gens = new Map(parts.map((part) => [part, checkout.gens[part]]))
    const done = (async () => {
      const results = new Map<GitStatePart, Result>()
      await Promise.all(
        parts.map(async (part) => {
          const entry = checkout.entries.get(part)
          if (!entry) return
          try {
            const value = await entry.load(cwd)
            const changed = entry.built < 0 || JSON.stringify(value) !== JSON.stringify(entry.value)
            entry.value = value
            entry.built = gens.get(part)!
            results.set(part, { value, changed })
          } catch (error) {
            // A failed read is not kept: the next ask tries again.
            entry.built = -1
            entry.value = undefined
            results.set(part, { error })
          }
        }),
      )
      return results
    })()
    const build: Build = { gens, done }
    checkout.running = build
    void done.finally(() => {
      if (checkout.running === build) checkout.running = undefined
    })
    return done
  }

  private uncached<T>(cwd: string, part: GitStatePart, load: (cwd: string) => Promise<T>): Promise<T> {
    const key = `${part}\0${cwd}`
    const inFlight = this.uncachedReads.get(key)
    if (inFlight) return inFlight as Promise<T>
    const read = load(cwd).finally(() => this.uncachedReads.delete(key))
    this.uncachedReads.set(key, read)
    return read
  }
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => (resolve = done))
  return { promise, resolve }
}

const ORDER: readonly GitStatePart[] = PARTS.refs
const sortParts = (parts: GitStatePart[]) => ORDER.filter((part) => parts.includes(part))
