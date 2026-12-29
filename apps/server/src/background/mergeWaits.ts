import { randomUUID } from 'node:crypto'
import { MERGE_WAIT, mergeHoldNote, mergeNoteText, missingReviewNote, plainMergeRefusal } from '@ramu/shared/mergeWait'
import type { ConflictWorker } from '@ramu/shared/pullRequestConflicts'
import type {
  ForgeCheck,
  ForgeService,
  MergeHold,
  MergeHoldReason,
  MergeMethod,
  MergeWait,
  MergeWaitNote,
  MissingReview,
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
const SERVICE_INTERVAL = 2 * 60_000
const OLD_SERVICE_INTERVAL = 30 * 60_000
/** The most checks a merge on hold names. */
const MAX_NAMED = 20
/** What a thread can put right, so one that follows the pull request is told. The rest is the person's. */
const THREAD_FIXES = new Set<MergeHoldReason>(['conflicts', 'behind', 'draft'])
const SERVICE_NAMES: Partial<Record<ForgeService, string>> = { github: 'GitHub', bitbucket: 'Bitbucket' }

interface Kept extends Omit<MergeWait, 'taskId'>, PullRequestWaitPlace {
  account: string | null
  /** The person's own pull request. Someone else's is never merged with commits they have not seen. */
  mine: boolean
  head: string | null
  armedAt: number
  headAt: number
  failures: number
  /** Checks that never gave a verdict and have not passed since: none of them may be missing at the merge. */
  owed?: string[]
  /** Checks that failed on this commit and have not passed since: one that is gone from the list is being run again. */
  failed?: string[]
  /** Since when a check has been without a verdict. */
  noVerdictSince?: number
  /** Since when it has been on hold for the same reason. */
  holdSince?: number
  /** The service let go of a merge it held for what stands in its way, so it is asked again once that is over. */
  dropped?: boolean
  /** Waits for reviewers nothing requires, because they were known to be missing when it was asked for. */
  review?: boolean
}

interface Waiting {
  state: 'waiting'
  note: MergeWaitNote
  hold?: MergeHold
  missingReview?: MissingReview
  noVerdict?: string[]
}

type Verdict =
  | Waiting
  | { state: 'failed'; note: MergeWaitNote; retry: boolean }
  | { state: 'merged' }
  | { state: 'cancelled'; note: MergeWaitNote }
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

/** How long what was read beside an unchanged pull request is used again. */
const KNOWN_FOR = 5 * 60_000
interface Known {
  at: number
  unjudged?: Awaited<ReturnType<typeof forge.noVerdictChecks>>
  options?: Awaited<ReturnType<typeof forge.mergeOptions>>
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

const waiting = (text: string): Waiting => ({ state: 'waiting', note: { text } })
/** Everything else is in place: the merge waits for a review, or for the person to do without it. */
const forReview = (missingReview: MissingReview): Waiting => ({
  state: 'waiting',
  note: missingReviewNote(missingReview),
  missingReview,
})
/** What is in the way can be put right, so the merge stays and goes ahead once it is. */
const onHold = (reason: MergeHoldReason, checks?: ForgeCheck[]): Waiting => {
  const hold: MergeHold = {
    reason,
    ...(checks ? { checks: checks.slice(0, MAX_NAMED).map(({ name, url }) => ({ name, url: url ?? null })) } : {}),
  }
  return { state: 'waiting', note: mergeHoldNote(hold), hold }
}
/** Refusals of the merge itself that only mean something came in its way since the last read. */
const REFUSED_ON_HOLD = new Map<string, Waiting>([
  [MERGE_WAIT.conflicts, onHold('conflicts')],
  [MERGE_WAIT.draft, onHold('draft')],
  [MERGE_WAIT.permission, onHold('permission')],
])
const failed = (text: string, retry = true): Verdict => ({
  state: 'failed',
  note: { text },
  retry,
})

/** The first of these checks by name; empty when there is none. */
const checkNames = (checks: ForgeCheck[]) =>
  checks
    .slice(0, 3)
    .map((check) => check.name)
    .join(', ')

/**
 * Merge when checks pass, for every surface and agent. The hosting service does it where it can; where it will not
 * (GitHub with auto merge off, Bitbucket), Ramu reads the pull request until its checks pass and then merges it.
 * It never merges with a check failing or unfinished, nor past what the service's branch rules still ask for. What can
 * be put right (a failing check, conflicts, a branch behind its base) puts the merge on hold instead of ending it.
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
  /**
   * Set by the server: a held merge stopped, or is on hold for something other than failing checks that a thread can
   * put right, so the thread is told why.
   */
  gaveUp: (place: PullRequestWaitPlace, url: string, note: MergeWaitNote, hold?: MergeHoldReason) => void = () => {}
  /** Set by the server: checks failed, so whoever follows the pull request looks at it now. */
  checksFailed: (url: string) => void = () => {}
  /** Set by the server: the thread at work on what keeps a merge on hold. */
  worker: (url: string, hold: MergeHold, head: string | null, since: number) => ConflictWorker | null = () => null

  /** Set by the server: whether the pull request's failed checks are about to run again. */
  rerunning: (url: string) => boolean = () => false

  /** The merge Ramu holds for a pull request, or why it stopped holding it; null when it holds none. */
  current(url: string): MergeWait | null {
    const found = this.find(url)
    return found ? this.shown(found) : null
  }

  private readonly further = new WeakMap<PullRequestInfo, Known>()

  /** When each merge was last looked at. */
  private readonly looked = new Map<string, number>()

  private shown(kept: Kept): MergeWait {
    const {
      id,
      url,
      state,
      method,
      deleteBranch,
      note,
      retry,
      by,
      taskId,
      hold,
      mine,
      head,
      holdSince,
      missingReview,
    } = kept
    const worker = hold && this.worker(url, hold, head, holdSince ?? 0)
    return {
      id,
      url,
      state,
      method,
      deleteBranch,
      note,
      taskId,
      ...(by ? { by } : {}),
      ...(retry === undefined ? {} : { retry }),
      ...(missingReview ? { missingReview } : {}),
      ...(hold
        ? { hold: { ...hold, ...(worker ? { worker } : {}), ...(mine === false ? { others: true } : {}) } }
        : {}),
    }
  }

  /** A merge on hold waits for someone, not for its checks, so its thread does not count as waiting on them. */
  override holdsFor(taskId: string): boolean {
    return this.list().some((entry) => entry.taskId === taskId && entry.state === 'waiting' && !entry.hold)
  }

  /** Following a merge the service makes only keeps its state fresh, so it is read less often, and rarely once old. */
  protected override due(kept: Kept): boolean {
    if (!super.due(kept)) return false
    if (kept.by !== 'service' || kept.dropped) return true
    const every = this.now() - kept.armedAt > WAIT_EXPIRY ? OLD_SERVICE_INTERVAL : SERVICE_INTERVAL
    return this.now() - (this.looked.get(kept.id) ?? -Infinity) >= every
  }

  /** Something was done about a pull request: looks at its merge now rather than on the next round. */
  async recheck(url: string): Promise<void> {
    const found = this.find(url)
    if (found?.state === 'waiting') await this.check(found, true)
  }

  /** Stops holding a pull request's merge, or clears why it stopped. A merge the service holds is called off there. */
  async stop(url: string): Promise<void> {
    const found = this.find(url)
    const cwd = found && this.checkout(found)
    if (found?.by === 'service' && found.state === 'waiting' && !found.dropped && cwd) {
      await this.guard(found.taskId, cwd, 'Cancelling this merge')
      await forge.cancelAutoMerge(cwd, url)
    }
    this.cancel(url)
  }

  private cancel(url: string): void {
    const found = this.find(url)
    if (!found) return
    this.keep(url, null)
    this.looked.delete(found.id)
    if (found.state === 'waiting')
      this.updated({ ...this.shown(found), state: 'cancelled', note: { text: MERGE_WAIT.cancelled } })
  }

  /**
   * One action on a pull request. Returns the wait where Ramu holds the merge (or made it at once), null where the
   * service took the action itself. Merge refusals are thrown in plain words. `agent`: asked by an agent, which skips a
   * missing review only by saying so.
   */
  async act(
    place: PullRequestWaitPlace,
    url: string,
    action: PullRequestAction,
    { agent = false }: { agent?: boolean } = {},
  ): Promise<MergeWait | null> {
    if (action.kind === 'merge' && action.withoutReview) return this.withoutReview(place, url, action)
    const merging = action.kind === 'merge' || action.kind === 'auto-merge'
    if (agent && action.kind === 'merge') await this.reviewGiven(place.cwd, url)
    if (action.kind === 'auto-merge' && (await this.pipelineFailed(place.cwd, url)))
      return this.hold(place, url, action, { by: 'service', dropped: true })
    // The service would merge without a review nothing requires, so Ramu waits for it.
    if (action.kind === 'auto-merge' && (await this.reviewAsked(place.cwd, url, agent)))
      return this.hold(place, url, action, { review: true })
    try {
      await forge.pullRequestAction(place.cwd, url, action)
    } catch (error) {
      if (action.kind === 'auto-merge' && needsRamu(await forge.serviceOf(place.cwd), error))
        return this.hold(place, url, action)
      throw merging ? refusedBy(error) : error
    }
    // The service holds this one. Ramu follows it, so what stands in its way shows and can be put right here too.
    if (action.kind === 'auto-merge') return this.hold(place, url, action, { by: 'service' }).catch(() => null)
    // Merged, closed or turned back into a draft by hand: there is nothing left to hold.
    if (merging) this.mergedByHand(url)
    else if (action.kind === 'close' || action.kind === 'draft') this.cancel(url)
    return null
  }

  /**
   * Whether a merge asked for later has to wait for reviewers nothing requires. The person was shown who is missing once
   * the checks had passed; an agent never merges past them by itself, so for it they count from the start.
   */
  private async reviewAsked(cwd: string, url: string, agent: boolean): Promise<boolean> {
    const options = await forge.mergeOptions(cwd, url).catch(() => null)
    if (agent) return !!options?.asked?.length
    return !!options?.missingReview && !options.missingReview.required
  }

  /**
   * A service merges without a review nothing requires, and GitHub also without the rules' one for an account that may
   * bypass them, neither saying so. An agent is told instead, so skipping a review stays the person's choice.
   */
  private async reviewGiven(cwd: string, url: string): Promise<void> {
    const [{ pullRequest: pr }, options, service] = await Promise.all([
      forge.pullRequestStatus(cwd, url, true),
      forge.mergeOptions(cwd, url),
      forge.serviceOf(cwd),
    ])
    const missing = options.missingReview
    const asked = options.asked ?? []
    if (
      missing ||
      asked.length ||
      (pr?.reviewDecision === 'review-required' && (service === 'bitbucket' || options.blockers.length > 0))
    )
      throw new Error(
        `${missing || asked.length ? mergeNoteText(missingReviewNote(missing ?? { from: asked })) : 'A review is still missing.'} Nothing was merged. Merge with whenChecksPass to wait for it. Pass withoutReview only when the person asked for this pull request to merge without a review.`,
      )
  }

  /**
   * The person merges `head` although a review is missing. Everything is read again first: only the review may be
   * missing, and only for the commit they were looking at. A merge that waits goes on waiting when this is refused.
   */
  private async withoutReview(
    place: PullRequestWaitPlace,
    url: string,
    action: Extract<PullRequestAction, { kind: 'merge' }>,
  ): Promise<null> {
    const refuse = (text: string, retry = false) => {
      // What the card shows is out of date, so it is read again.
      void this.recheck(url).catch(() => {})
      return new MergeRefused({ text }, retry)
    }
    const [{ pullRequest: pr }, options] = await Promise.all([
      forge.pullRequestStatus(place.cwd, url, true),
      forge.mergeOptions(place.cwd, url),
    ])
    if (!pr) throw refuse(MERGE_WAIT.unreachable, true)
    if (pr.state === 'closed') throw refuse(MERGE_WAIT.closed)
    if (!action.head || pr.headCommit !== action.head) throw refuse(MERGE_WAIT.moved)
    if (pr.problems?.length || options.problems?.length || options.undecided) throw refuse(MERGE_WAIT.unreadable, true)
    const missing = options.missingReview
    const unfinished = pr.checks.some(
      (check) => check.state === 'failure' || check.state === 'pending' || check.cancelled,
    )
    if (!missing || missing.head !== action.head || unfinished) throw refuse(MERGE_WAIT.notOnlyReview)
    if (missing.refused) throw refuse(missing.refused)
    if (!options.methods.includes(action.method)) throw refuse(MERGE_WAIT.method)
    try {
      await forge.pullRequestAction(place.cwd, url, action)
    } catch (error) {
      // The service's own reason says more than Ramu's general words for a refusal.
      const text = errorText(error)
      throw new MergeRefused({ text }, plainMergeRefusal(text).retry)
    }
    this.mergedByHand(url)
    return null
  }

  /** Merged by a press instead of by the wait, whose card then says so. */
  private mergedByHand(url: string): void {
    const found = this.find(url)
    if (!found) return
    this.keep(url, null)
    this.looked.delete(found.id)
    if (found.state === 'waiting')
      this.updated({
        ...this.shown({ ...found, hold: undefined, missingReview: undefined }),
        state: 'merged',
        note: { text: MERGE_WAIT.mergedNow },
      })
  }

  /**
   * GitLab merges at once when a pipeline has already failed and the project does not require one, so it is asked to
   * merge when checks pass only once none fails.
   */
  private async pipelineFailed(cwd: string, url: string): Promise<boolean> {
    if ((await forge.serviceOf(cwd)) !== 'gitlab') return false
    const checks = (await forge.pullRequestStatus(cwd, url, true)).pullRequest?.checks ?? []
    return checks.some((check) => check.state === 'failure')
  }

  private async hold(
    place: PullRequestWaitPlace,
    url: string,
    action: { method: MergeMethod; deleteBranch: boolean },
    held: Pick<Kept, 'by' | 'dropped' | 'review'> = {},
  ): Promise<MergeWait> {
    const [{ pullRequest: pr }, account] = await Promise.all([
      forge.pullRequestStatus(place.cwd, url, true),
      forge.repositoryAccount(place.cwd).catch(() => null),
    ])
    if (!pr) throw new MergeRefused({ text: MERGE_WAIT.unreachable }, true)
    const login = account?.login ?? null
    // The new yes that someone else's new commits needed goes on with the same wait, so its card does too.
    const before = this.find(url)
    const again = before?.state === 'waiting' && before.hold?.reason === 'moved'
    const kept: Kept = {
      id: again ? before.id : randomUUID(),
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
      ...held,
    }
    // Asked again for the same pull request: the newer ask replaces the older one.
    if (!again) this.cancel(url)
    this.keep(url, kept)
    const after = await this.check(kept)
    const refused = after.state === 'failed' || after.hold?.reason === 'permission'
    if (refused) {
      this.keep(url, null)
      throw new MergeRefused(after.note, after.state === 'failed' && after.retry !== false)
    }
    return after
  }

  protected look(kept: Kept): Promise<MergeWait> {
    return this.check(kept, true, true)
  }

  /** Reads the pull request once and merges, keeps waiting or stops. */
  private async check(kept: Kept, wake = false, onClock = false): Promise<MergeWait> {
    this.looked.set(kept.id, this.now())
    const cwd = this.checkout(kept)
    // A read that fails says nothing about the pull request: keep waiting.
    const read = cwd
      ? await (onClock ? this.followed(cwd, kept.url) : forge.pullRequestStatus(cwd, kept.url, true)).catch(() => null)
      : null
    const pr = read?.pullRequest ?? null
    // Commits the person has not seen never become the ones they said yes to.
    // Where the service holds the merge, its own rules say what new commits do to it.
    const seen = kept.mine || (kept.by === 'service' && !kept.dropped && pr?.autoMerge !== false)
    const moved = !seen && !!kept.head && !!pr?.headCommit && pr.headCommit !== kept.head
    const head = moved ? kept.head : (pr?.headCommit ?? kept.head)
    const headAt = head === kept.head ? kept.headAt : this.now()
    let verdict = cwd
      ? await this.judge({ ...kept, mine: seen }, cwd, pr, headAt).catch(() => waiting(MERGE_WAIT.unreadable))
      : failed(MERGE_WAIT.checkout, false)
    // What the clock went by may be as it was last read: nothing is merged on that, so it is read again first.
    if (
      onClock &&
      this.reader &&
      verdict.state === 'ready' &&
      (kept.by !== 'service' || kept.dropped) &&
      this.find(kept.url)?.id === kept.id
    )
      return this.check(kept, wake)
    let failures = kept.failures
    const noVerdict = verdict.state === 'waiting' ? verdict.noVerdict : undefined
    // What the last commit owed says nothing about a new one.
    const before = head === kept.head ? (kept.owed ?? []) : []
    const passed = new Set(
      pr?.checks.filter((c) => c.state !== 'failure' && c.state !== 'pending' && !c.cancelled).map((c) => c.name),
    )
    const owed = [...new Set([...before.filter((name) => !passed.has(name)), ...(noVerdict ?? [])])]
    const failedBefore = head === kept.head ? (kept.failed ?? []) : []
    const failedNow = pr?.checks.filter((c) => c.state === 'failure').map((c) => c.name) ?? []
    const failedChecks = [...new Set([...failedBefore.filter((name) => !passed.has(name)), ...failedNow])]
    // An unreadable round says nothing about when the check gets its result.
    const unread = verdict.state === 'waiting' && verdict.note.text === MERGE_WAIT.unreadable
    // Cancelled or replaced while the service was being read.
    if (this.find(kept.url)?.id !== kept.id) return this.shown(kept)
    let { dropped } = kept
    if (kept.by === 'service' && pr && cwd) {
      const followed = await this.followService(kept, cwd, pr, verdict)
      verdict = followed.verdict
      dropped = followed.dropped
      if (this.find(kept.url)?.id !== kept.id) return this.shown(kept)
    } else if (verdict.state === 'ready' && cwd && pr) {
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
        const changed = /(head|base) branch was modified/i.test(errorText(error))
        verdict =
          changed || (refusal.retry && failures < MAX_MERGE_FAILURES)
            ? waiting(MERGE_WAIT.service)
            : (REFUSED_ON_HOLD.get(refusal.note.text) ?? { state: 'failed', note: refusal.note, retry: refusal.retry })
      }
    }
    const hold = verdict.state === 'waiting' ? verdict.hold : undefined
    const sameHold = hold?.reason === kept.hold?.reason
    const next: Kept = {
      ...kept,
      head,
      dropped,
      hold,
      missingReview: verdict.state === 'waiting' ? verdict.missingReview : undefined,
      holdSince: hold ? (sameHold ? kept.holdSince : this.now()) : undefined,
      headAt,
      failures,
      owed,
      failed: failedChecks,
      noVerdictSince: noVerdict ? (kept.noVerdictSince ?? this.now()) : unread ? kept.noVerdictSince : undefined,
      state: verdict.state === 'ready' ? 'waiting' : verdict.state,
      note:
        verdict.state === 'merged' ? { text: MERGE_WAIT.merged } : verdict.state === 'ready' ? kept.note : verdict.note,
      ...(verdict.state === 'failed' ? { retry: verdict.retry } : {}),
    }
    if (this.find(kept.url)?.id === kept.id) {
      this.keep(kept.url, next.state === 'merged' || next.state === 'cancelled' ? null : next)
      this.updated(this.shown(next))
      // Failing checks reach the thread through the watch; a wait that gave up when asked is told to its caller.
      if (hold?.reason === 'checks' && !sameHold) this.checksFailed(kept.url)
      if (wake && next.state === 'failed') this.gaveUp(kept, kept.url, next.note)
      if (wake && hold && !sameHold && kept.mine && THREAD_FIXES.has(hold.reason))
        this.gaveUp(kept, kept.url, next.note, hold.reason)
    }
    return this.shown(next)
  }

  /**
   * A merge the service holds: Ramu never makes it, only says how it stands. GitLab lets go of one when its pipeline
   * fails or new commits arrive, so the person's yes is given to it again once nothing is in the way. Turned off on the
   * service's own page, it is over.
   */
  private async followService(
    kept: Kept,
    cwd: string,
    pr: PullRequestInfo,
    verdict: Verdict,
  ): Promise<{ verdict: Verdict; dropped: boolean | undefined }> {
    if (pr.state !== 'open' || (verdict.state !== 'waiting' && verdict.state !== 'ready'))
      return { verdict, dropped: kept.dropped }
    // Once nothing is in the way the service merges it when it gets to it.
    const settled = verdict.state === 'ready' ? waiting(MERGE_WAIT.service) : verdict
    // Right after asking, a read can still show it as it was.
    const asking = !kept.dropped && this.now() - kept.armedAt < CHECKS_GRACE
    if (pr.autoMerge || asking || (pr.autoMerge === undefined && !kept.dropped))
      return { verdict: settled, dropped: undefined }
    const letGo =
      kept.dropped ||
      ((await forge.serviceOf(cwd)) === 'gitlab' && (settled.hold?.reason === 'checks' || pr.headCommit !== kept.head))
    if (!letGo) return { verdict: { state: 'cancelled', note: { text: MERGE_WAIT.turnedOff } }, dropped: undefined }
    if (settled.hold) return { verdict: settled, dropped: true }
    try {
      await this.guard(kept.taskId, cwd, 'Merging this pull request')
      await forge.pullRequestAction(cwd, kept.url, {
        kind: 'auto-merge',
        method: kept.method,
        deleteBranch: kept.deleteBranch,
      })
      return { verdict: settled, dropped: undefined }
    } catch {
      // Refused for now, such as while the new pipeline is being made: asked again on the next round.
      return { verdict: settled, dropped: true }
    }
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
    const checks = unjudged.map(({ check }) => check)
    const values = { '0': SERVICE_NAMES[service] ?? service, '1': checkNames(checks) }
    return { ...onHold('no-result', checks), note: { text, values }, noVerdict: names }
  }

  /**
   * What else was read about a pull request that has not changed since, for a few minutes: the branch's rules can change
   * without it. A fresh read of the pull request is a new object, so nothing is merged on what is kept here.
   */
  private known(pr: PullRequestInfo): Known {
    const kept = this.reader && this.further.get(pr)
    if (kept && this.now() - kept.at < KNOWN_FOR) return kept
    const known: Known = { at: this.now() }
    this.further.set(pr, known)
    return known
  }

  private async judge(kept: Kept, cwd: string, pr: PullRequestInfo | null, headAt: number): Promise<Verdict> {
    if (pr?.state === 'merged') return { state: 'merged' }
    if (pr?.state === 'closed') return failed(MERGE_WAIT.closed, false)
    // A merge waiting on a check nothing has judged stays until the person cancels it.
    if (kept.by !== 'service' && !kept.owed?.length && this.now() - kept.armedAt > WAIT_EXPIRY)
      return failed(MERGE_WAIT.expired)
    if (!pr) return waiting(MERGE_WAIT.unreadable)
    if (!kept.mine && kept.head && pr.headCommit !== kept.head) return onHold('moved')
    if (pr.draft) return onHold('draft')
    if (pr.mergeable === 'conflicts') return onHold('conflicts')
    const known = this.known(pr)
    const bitbucket = (await forge.serviceOf(cwd)) === 'bitbucket'
    // Reviewers nothing requires hold it only on Bitbucket, or where it was asked to wait for them.
    const reviewIn = (read: Known['options']): Waiting | null => {
      const missing = read?.missingReview
      if (missing && (missing.required || bitbucket || kept.review)) return forReview(missing)
      return kept.review && read?.asked?.length
        ? { state: 'waiting', note: missingReviewNote({ from: read.asked }) }
        : null
    }
    const unjudged = pr.checks.some((check) => check.state === 'failure' || check.cancelled)
      ? (known.unjudged ??= await forge.noVerdictChecks(cwd, pr.checks))
      : []
    const without = new Set(unjudged.map(({ check }) => check))
    const failing = pr.checks.filter((check) => check.state === 'failure' && !without.has(check))
    if (failing.length) return this.rerunning(kept.url) ? waiting(MERGE_WAIT.checks) : onHold('checks', failing)
    if (pr.problems?.some((problem) => problem.what === 'checks')) return waiting(MERGE_WAIT.unreadable)
    if (unjudged.length) return this.noVerdict(kept, await forge.serviceOf(cwd), unjudged)
    if (pr.checks.some((check) => check.state === 'pending')) return waiting(MERGE_WAIT.checks)
    // A check being run again can be off the list for a moment: that is missing, not passed.
    const listed = new Set(pr.checks.map((check) => check.name))
    if (pr.headCommit === kept.head && [...(kept.owed ?? []), ...(kept.failed ?? [])].some((name) => !listed.has(name)))
      return waiting(MERGE_WAIT.checks)
    if (!pr.checks.length && this.now() - headAt < CHECKS_GRACE) return waiting(MERGE_WAIT.starting)
    if (pr.mergeable === 'behind') return onHold('behind')
    if (pr.reviewDecision === 'changes-requested') return waiting(MERGE_WAIT.changes)
    if (pr.mergeable === 'blocked' || pr.reviewDecision === 'review-required') {
      const read = known.options ?? (await forge.mergeOptions(cwd, kept.url).catch(() => null))
      if (read && !read.problems?.length && !read.undecided) known.options = read
      const review = reviewIn(read ?? undefined)
      if (review) return review
      // Bitbucket takes a merge its reviewers have not answered, so the review is held here.
      if (pr.mergeable === 'blocked' || bitbucket) return waiting(MERGE_WAIT.review)
    }
    if (kept.by === 'service') return { state: 'ready', method: kept.method, head: pr.headCommit }
    const account = await forge.repositoryAccount(cwd)
    if (kept.account && account.login !== kept.account) return onHold('account')
    const options = known.options ?? (await forge.mergeOptions(cwd, kept.url))
    if (options.problems?.length || options.undecided) return waiting(MERGE_WAIT.service)
    known.options = options
    const review = reviewIn(options)
    if (review) return review
    if (options.blockers.length) {
      const text = options.blockers.join(' ')
      if (/cannot merge into this/.test(text)) return onHold('permission')
      if (/allows no merge method/.test(text)) return failed(MERGE_WAIT.method, false)
      if (/conflicts/.test(text)) return onHold('conflicts')
      if (/is behind|must be rebased/.test(text)) return onHold('behind')
      return waiting(MERGE_WAIT.review)
    }
    // A queue picks the method itself.
    if (!options.queue && !options.methods.includes(kept.method)) return failed(MERGE_WAIT.method, false)
    return { state: 'ready', method: kept.method, head: pr.headCommit }
  }
}
