import { randomUUID } from 'node:crypto'
import { MERGE_WAIT, mergeNoteText, plainMergeRefusal } from '@ramu/shared/mergeWait'
import type {
  ForgeCheck,
  ForgeService,
  MergeMethod,
  MergeWait,
  MergeWaitNote,
  PullRequestAction,
  PullRequestInfo,
} from '@ramu/shared/types'
import type { Workspace } from '../workspace/workspace'
import * as forge from '../workspace/forge'
import { PullRequestWaits, WAIT_EXPIRY, type PullRequestWaitPlace } from './pullRequestWaits'

/** A push takes a moment to register its checks; a head with none is not merged before this has passed. */
const CHECKS_GRACE = 2 * 60_000
const MAX_MERGE_FAILURES = 3
/** How long a check without a verdict waits for a new result before the wait says that none has come. */
const NO_RESULT_AFTER = 30 * 60_000
const SERVICE_NAMES: Partial<Record<ForgeService, string>> = { github: 'GitHub', bitbucket: 'Bitbucket' }

interface Kept extends MergeWait, PullRequestWaitPlace {
  account: string | null
  /** The person's own pull request. Someone else's is never merged with commits they have not seen. */
  mine: boolean
  head: string | null
  armedAt: number
  headAt: number
  failures: number
  /** Checks that never gave a verdict and have not passed since: none of them may be missing at the merge. */
  owed?: string[]
  /** Since when a check has been without a verdict. */
  noVerdictSince?: number
}

type Verdict =
  | { state: 'waiting'; note: MergeWaitNote; noVerdict?: string[] }
  | { state: 'failed'; note: MergeWaitNote; retry: boolean }
  | { state: 'merged' }
  | { state: 'ready'; method: MergeMethod; head: string | undefined }

/** A merge that could not be made or held, in plain words. */
export class MergeRefused extends Error {
  constructor(
    note: MergeWaitNote,
    readonly retry: boolean,
  ) {
    super(mergeNoteText(note))
  }
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const refusedBy = (error: unknown) => {
  const { note, retry } = plainMergeRefusal(errorText(error))
  return new MergeRefused(note, retry)
}

/** Whether the service declines to hold this merge itself, so Ramu does. */
const needsRamu = (service: ForgeService, error: unknown) =>
  service === 'bitbucket' ||
  (service === 'github' &&
    /auto[- ]?merge is not allowed|(clean|unstable|has_hooks) status|protected branch rules not configured/i.test(
      errorText(error),
    ))

const waiting = (text: string): Verdict => ({ state: 'waiting', note: { text } })
const failed = (text: string, retry = true, values?: Record<string, string>): Verdict => ({
  state: 'failed',
  note: { text, ...(values ? { values } : {}) },
  retry,
})

/** The first of these checks by name; empty when there is none. */
const checkNames = (checks: ForgeCheck[]) =>
  checks
    .slice(0, 3)
    .map((check) => check.name)
    .join(', ')

const publicWait = ({ id, url, state, method, deleteBranch, note, retry }: Kept): MergeWait => ({
  id,
  url,
  state,
  method,
  deleteBranch,
  note,
  ...(retry === undefined ? {} : { retry }),
})

/**
 * Merge when checks pass, for every surface and agent. The hosting service does it where it can; where it will not
 * (GitHub with auto merge off, Bitbucket), Ramu reads the pull request until its checks pass and then merges it.
 * It never merges with a check failing or unfinished, nor past what the service's branch rules still ask for.
 */
export class MergeWaits extends PullRequestWaits<Kept> {
  constructor(
    workspace: Pick<Workspace, 'getAppState' | 'setAppState' | 'getRepository'>,
    changed: () => void,
    /** The identity check before Ramu acts as an account. */
    private readonly guard: (taskId: string, cwd: string, action: string) => Promise<void>,
    now: () => number = Date.now,
  ) {
    super('merge-waits', 'Merge when checks pass', workspace, changed, now)
  }

  /** Set by the server: a wait changed, so the card that asked for it says so. */
  updated: (wait: MergeWait) => void = () => {}
  /** Set by the server: Ramu merged, so the lists are read again and the merge commit's CI is followed. */
  merged: (place: PullRequestWaitPlace, url: string, baseBranch: string) => void = () => {}
  /** Set by the server: a held merge stopped for a reason other than failing checks, so the thread is told why. */
  gaveUp: (place: PullRequestWaitPlace, url: string, note: MergeWaitNote) => void = () => {}

  /** Set by the server: whether the pull request's failed checks are about to run again. */
  rerunning: (url: string) => boolean = () => false

  /** The merge Ramu holds for a pull request, or why it stopped holding it; null when it holds none. */
  current(url: string): MergeWait | null {
    const found = this.find(url)
    return found ? publicWait(found) : null
  }

  /** Stops holding a pull request's merge, or clears why it stopped. */
  cancel(url: string): void {
    const found = this.find(url)
    if (!found) return
    this.keep(url, null)
    if (found.state === 'waiting')
      this.updated({ ...publicWait(found), state: 'cancelled', note: { text: MERGE_WAIT.cancelled } })
  }

  /**
   * One action on a pull request. Returns the wait where Ramu holds the merge (or made it at once), null where the
   * service took the action itself. Merge refusals are thrown in plain words.
   */
  async act(place: PullRequestWaitPlace, url: string, action: PullRequestAction): Promise<MergeWait | null> {
    const merging = action.kind === 'merge' || action.kind === 'auto-merge'
    if (action.kind === 'auto-merge') await this.refuseFailedPipeline(place.cwd, url)
    try {
      await forge.pullRequestAction(place.cwd, url, action)
    } catch (error) {
      if (action.kind === 'auto-merge' && needsRamu(await forge.serviceOf(place.cwd), error))
        return this.hold(place, url, action)
      throw merging ? refusedBy(error) : error
    }
    // Merged, closed or turned back into a draft by hand, or left to the service: Ramu has nothing to hold.
    if (merging || action.kind === 'close' || action.kind === 'draft') this.cancel(url)
    return null
  }

  /**
   * GitLab merges at once when a pipeline has already failed and the project does not require one, so asking it to
   * merge when checks pass would merge a failing change.
   */
  private async refuseFailedPipeline(cwd: string, url: string): Promise<void> {
    if ((await forge.serviceOf(cwd)) !== 'gitlab') return
    const checks = (await forge.pullRequestStatus(cwd, url, true)).pullRequest?.checks ?? []
    const failing = checkNames(checks.filter((check) => check.state === 'failure'))
    if (failing) throw new MergeRefused({ text: MERGE_WAIT.failing, values: { '0': failing } }, true)
  }

  private async hold(
    place: PullRequestWaitPlace,
    url: string,
    action: { method: MergeMethod; deleteBranch: boolean },
  ): Promise<MergeWait> {
    const [{ pullRequest: pr }, account] = await Promise.all([
      forge.pullRequestStatus(place.cwd, url, true),
      forge.repositoryAccount(place.cwd).catch(() => null),
    ])
    if (!pr) throw new MergeRefused({ text: MERGE_WAIT.unreachable }, true)
    const login = account?.login ?? null
    const kept: Kept = {
      id: randomUUID(),
      url,
      state: 'waiting',
      method: action.method,
      note: { text: MERGE_WAIT.checks },
      ...place,
      deleteBranch: action.deleteBranch,
      account: login,
      mine: !!login && pr.author?.toLowerCase() === login.toLowerCase(),
      head: pr.headCommit ?? null,
      armedAt: this.now(),
      headAt: this.now(),
      failures: 0,
    }
    // Asked again for the same pull request: the newer ask replaces the older one.
    this.cancel(url)
    this.keep(url, kept)
    const after = await this.check(kept)
    if (after.state === 'failed') {
      this.keep(url, null)
      throw new MergeRefused(after.note, after.retry !== false)
    }
    return after
  }

  protected look(kept: Kept): Promise<MergeWait> {
    return this.check(kept, true)
  }

  /** Reads the pull request once and merges, keeps waiting or stops. */
  private async check(kept: Kept, wake = false): Promise<MergeWait> {
    const cwd = this.checkout(kept)
    // A read that fails says nothing about the pull request: keep waiting.
    const read = cwd ? await forge.pullRequestStatus(cwd, kept.url, true).catch(() => null) : null
    const pr = read?.pullRequest ?? null
    const head = pr?.headCommit ?? kept.head
    const headAt = head === kept.head ? kept.headAt : this.now()
    let verdict = cwd
      ? await this.judge(kept, cwd, pr, headAt).catch(() => waiting(MERGE_WAIT.unreadable))
      : failed(MERGE_WAIT.checkout, false)
    let failures = kept.failures
    const noVerdict = verdict.state === 'waiting' ? verdict.noVerdict : undefined
    // What the last commit owed says nothing about a new one.
    const before = head === kept.head ? (kept.owed ?? []) : []
    const passed = new Set(
      pr?.checks.filter((c) => c.state !== 'failure' && c.state !== 'pending' && !c.cancelled).map((c) => c.name),
    )
    const owed = [...new Set([...before.filter((name) => !passed.has(name)), ...(noVerdict ?? [])])]
    // An unreadable round says nothing about when the check gets its result.
    const unread = verdict.state === 'waiting' && verdict.note.text === MERGE_WAIT.unreadable
    // Cancelled or replaced while the service was being read.
    if (this.find(kept.url)?.id !== kept.id) return publicWait(kept)
    if (verdict.state === 'ready' && cwd && pr) {
      try {
        await this.guard(kept.taskId, cwd, 'Merging this pull request')
        await forge.pullRequestAction(cwd, kept.url, {
          kind: 'merge',
          method: verdict.method,
          deleteBranch: kept.deleteBranch,
          ...(verdict.head ? { head: verdict.head } : {}),
        })
        verdict = { state: 'merged' }
        this.merged(kept, kept.url, pr.baseBranch)
      } catch (error) {
        failures += 1
        const refusal = plainMergeRefusal(errorText(error))
        const moved = /(head|base) branch was modified/i.test(errorText(error))
        verdict =
          moved || (refusal.retry && failures < MAX_MERGE_FAILURES)
            ? waiting(MERGE_WAIT.service)
            : { state: 'failed', note: refusal.note, retry: refusal.retry }
      }
    }
    const next: Kept = {
      ...kept,
      head,
      headAt,
      failures,
      owed,
      noVerdictSince: noVerdict ? (kept.noVerdictSince ?? this.now()) : unread ? kept.noVerdictSince : undefined,
      state: verdict.state === 'ready' ? 'waiting' : verdict.state,
      note:
        verdict.state === 'merged' ? { text: MERGE_WAIT.merged } : verdict.state === 'ready' ? kept.note : verdict.note,
      ...(verdict.state === 'failed' ? { retry: verdict.retry } : {}),
    }
    if (this.find(kept.url)?.id === kept.id) {
      this.keep(kept.url, next.state === 'merged' ? null : next)
      this.updated(publicWait(next))
      // Failing checks reach the thread through the watch; a wait that gave up when asked is told to its caller.
      if (wake && next.state === 'failed' && next.note.text !== MERGE_WAIT.failing)
        this.gaveUp(kept, kept.url, next.note)
    }
    return publicWait(next)
  }

  private noVerdict(
    kept: Kept,
    service: ForgeService,
    unjudged: Awaited<ReturnType<typeof forge.noVerdictChecks>>,
  ): Verdict {
    const names = unjudged.map(({ check }) => check.name)
    // A re-run already on its way reads like any other wait for checks.
    if (this.rerunning(kept.url)) return { state: 'waiting', note: { text: MERGE_WAIT.checks }, noVerdict: names }
    const text =
      kept.noVerdictSince !== undefined && this.now() - kept.noVerdictSince >= NO_RESULT_AFTER
        ? MERGE_WAIT.noResult
        : unjudged.every(({ why }) => why === 'no-runner')
          ? MERGE_WAIT.noRunner
          : MERGE_WAIT.cancelledCheck
    const values = { '0': SERVICE_NAMES[service] ?? service, '1': checkNames(unjudged.map(({ check }) => check)) }
    return { state: 'waiting', note: { text, values }, noVerdict: names }
  }

  private async judge(kept: Kept, cwd: string, pr: PullRequestInfo | null, headAt: number): Promise<Verdict> {
    if (pr?.state === 'merged') return { state: 'merged' }
    if (pr?.state === 'closed') return failed(MERGE_WAIT.closed, false)
    // A merge waiting on a check nothing has judged stays until the person cancels it.
    if (!kept.owed?.length && this.now() - kept.armedAt > WAIT_EXPIRY) return failed(MERGE_WAIT.expired)
    if (!pr) return waiting(MERGE_WAIT.unreadable)
    if (pr.draft) return failed(MERGE_WAIT.draft)
    if (!kept.mine && kept.head && pr.headCommit !== kept.head) return failed(MERGE_WAIT.moved)
    if (pr.mergeable === 'conflicts') return failed(MERGE_WAIT.conflicts)
    const unjudged = pr.checks.some((check) => check.state === 'failure' || check.cancelled)
      ? await forge.noVerdictChecks(cwd, pr.checks)
      : []
    const without = new Set(unjudged.map(({ check }) => check))
    const failing = checkNames(pr.checks.filter((check) => check.state === 'failure' && !without.has(check)))
    if (failing)
      return this.rerunning(kept.url) ? waiting(MERGE_WAIT.checks) : failed(MERGE_WAIT.failing, true, { '0': failing })
    if (pr.problems?.some((problem) => problem.what === 'checks')) return waiting(MERGE_WAIT.unreadable)
    if (unjudged.length) return this.noVerdict(kept, await forge.serviceOf(cwd), unjudged)
    if (pr.checks.some((check) => check.state === 'pending')) return waiting(MERGE_WAIT.checks)
    // A check being run again can be off the list for a moment: that is missing, not passed.
    if (pr.headCommit === kept.head && kept.owed?.some((name) => !pr.checks.some((check) => check.name === name)))
      return waiting(MERGE_WAIT.checks)
    if (!pr.checks.length && this.now() - headAt < CHECKS_GRACE) return waiting(MERGE_WAIT.starting)
    if (pr.mergeable === 'behind') return failed(MERGE_WAIT.behind)
    // Bitbucket takes a merge its own review rules would hold, so the review is read here.
    const bitbucket = (await forge.serviceOf(cwd)) === 'bitbucket'
    if (
      pr.mergeable === 'blocked' ||
      pr.reviewDecision === 'changes-requested' ||
      (bitbucket && pr.reviewDecision === 'review-required')
    )
      return waiting(MERGE_WAIT.review)
    const account = await forge.repositoryAccount(cwd)
    if (kept.account && account.login !== kept.account) return failed(MERGE_WAIT.account)
    const options = await forge.mergeOptions(cwd, kept.url)
    if (options.problems?.length || options.undecided) return waiting(MERGE_WAIT.service)
    if (options.blockers.length) {
      const text = options.blockers.join(' ')
      if (/cannot merge into this/.test(text)) return failed(MERGE_WAIT.permission, false)
      if (/allows no merge method/.test(text)) return failed(MERGE_WAIT.method, false)
      if (/conflicts/.test(text)) return failed(MERGE_WAIT.conflicts)
      if (/is behind|must be rebased/.test(text)) return failed(MERGE_WAIT.behind)
      return waiting(MERGE_WAIT.review)
    }
    // A queue picks the method itself.
    if (!options.queue && !options.methods.includes(kept.method)) return failed(MERGE_WAIT.method, false)
    return { state: 'ready', method: kept.method, head: pr.headCommit }
  }
}
