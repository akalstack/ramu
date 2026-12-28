import type { ForgeStatus } from '@ramu/shared/types'
import * as forge from '../workspace/forge'
import type { PullRequestTarget } from '../workspace/forge/adapter'

/** Callers that come up on the same turn of the clock are asked about together. */
const GATHER = 25
/** A mark this new still says how a pull request stands, for the next caller and for a long round. */
const MARK_NEW = 10_000
const MARK_USABLE = 60_000
/** Read in full this often whatever the marks say, in case one missed something. */
const FULL_READ = 10 * 60_000
/** Where a mark says nothing about checks, finished ones are read again this often: a build can be run again. */
const CHECKS_READ = 2.5 * 60_000

interface Kept {
  mark: string
  at: number
  status: ForgeStatus
}

const keyOf = ({ cwd, url }: PullRequestTarget) => `${cwd}\0${url}`

/**
 * The pull requests the service follows by itself (watches, held merges, kept re-runs), read together. One grouped
 * read per service and account says which changed, and only those are read in full. Never for acting on one: a merge or
 * a re-run reads that pull request by itself first.
 */
export class PullRequestReader {
  private readonly marks = new Map<string, { mark: string; checks: boolean; at: number }>()
  private readonly kept = new Map<string, Kept>()
  private waiting = new Map<string, PullRequestTarget>()
  private gathering: Promise<void> | null = null

  constructor(private readonly now: () => number = Date.now) {}

  /** Finds out which of these changed. A pull request that could not be asked about is read in full by `status`. */
  look(targets: PullRequestTarget[]): Promise<void> {
    for (const target of targets) {
      if (this.now() - (this.marks.get(keyOf(target))?.at ?? -Infinity) >= MARK_NEW)
        this.waiting.set(keyOf(target), target)
    }
    if (!this.waiting.size) return this.gathering ?? Promise.resolve()
    return (this.gathering ??= new Promise<void>((done) => setTimeout(done, GATHER)).then(() => this.ask()))
  }

  private async ask(): Promise<void> {
    const asked = this.waiting
    this.waiting = new Map()
    this.gathering = null
    const at = this.now()
    for (const key of asked.keys()) this.marks.delete(key)
    const found = await forge.pullRequestMarks([...asked.values()]).catch(() => new Map<PullRequestTarget, never>())
    for (const [target, mark] of found) this.marks.set(keyOf(target), { ...mark, at })
    // What nobody asks about any more is forgotten.
    for (const [key, entry] of this.kept) if (at - entry.at > 2 * FULL_READ) this.kept.delete(key)
    for (const [key, entry] of this.marks) if (at - entry.at > MARK_USABLE) this.marks.delete(key)
  }

  /** How a pull request stands: as last read while its mark is the same, else read now. */
  async status(cwd: string, url: string, fresh = false): Promise<ForgeStatus> {
    const key = keyOf({ cwd, url })
    const mark = this.marks.get(key)
    if (!mark || this.now() - mark.at > MARK_USABLE) return forge.pullRequestStatus(cwd, url, fresh)
    const kept = this.kept.get(key)
    if (kept?.mark === mark.mark && this.now() - kept.at < this.keepFor(kept, mark.checks)) return kept.status
    // The mark was taken before this read, so a change in between shows as a new mark next time.
    const at = this.now()
    const status = await forge.pullRequestStatus(cwd, url, true)
    const whole = status.availability === 'ready' && status.pullRequest && !status.pullRequest.problems?.length
    if (whole) this.kept.set(key, { mark: mark.mark, at, status })
    else this.kept.delete(key)
    return status
  }

  private keepFor({ status }: Kept, checks: boolean): number {
    if (checks) return FULL_READ
    return status.pullRequest?.checks.some((check) => check.state === 'pending') ? 0 : CHECKS_READ
  }
}
