import { randomUUID } from 'node:crypto'
import { CHECKS_RERUN } from '@ramu/shared/checksRerun'
import { mergeNoteText } from '@ramu/shared/mergeWait'
import type { ChecksRerun, ForgeCheck, PullRequestInfo } from '@ramu/shared/types'
import type { Workspace } from '../workspace/workspace'
import * as forge from '../workspace/forge'
import { PullRequestWaits, WAIT_EXPIRY, type PullRequestWaitPlace } from './pullRequestWaits'

/** A restarted run takes a moment to show as running; until then its old failure is not news. */
const RESTART_GRACE = 2 * 60_000
const MAX_FAILURES = 3
/** A failed re-run is looked at again this soon at first, then less and less often. */
const FAILED_FIRST = 60_000
const FAILED_SLOWEST = 10 * 60_000

/** Runs the service would not restart. `final`: asking again cannot change that for any of them. */
interface Refused {
  count: number
  reason: string
  final: boolean
}

interface Kept extends ChecksRerun, PullRequestWaitPlace {
  account: string | null
  head: string | null
  armedAt: number
  /** The runs asked for, as the service's adapter names them. A run restarted since is no longer one of them. */
  runs: string[]
  /** Runs already restarted for this ask. */
  restarted: number
  /** Runs the service refused when asked, and why. */
  refused: Refused | null
  failures: number
}

type Outcome = Pick<ChecksRerun, 'state' | 'note' | 'retry' | 'checks'>

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

const outcome = (state: ChecksRerun['state'], text: string, values?: Record<string, string>): Outcome => ({
  state,
  note: { text, ...(values ? { values } : {}) },
})

/** Asking GitHub again cannot help once a run is too old or its workflow file is broken. */
const isFinal = (error: unknown) =>
  /over a month ago|workflow file may be broken|cannot be retried/i.test(errorText(error))

/** The refusal worth showing: one that another try may get past, if there is one. */
const mainRefusal = (refused: unknown[]) => refused.find((error) => !isFinal(error)) ?? refused[0]

const refusedBy = (error: unknown): Outcome => {
  return { ...outcome('failed', errorText(error)), ...(isFinal(error) ? { retry: false } : {}) }
}

const partly = (restarted: number, refused: Refused): Outcome => ({
  ...outcome(
    'failed',
    restarted ? CHECKS_RERUN.partial : refused.reason,
    restarted ? { '0': String(restarted), '1': String(restarted + refused.count), '2': refused.reason } : undefined,
  ),
  ...(refused.final ? { retry: false } : {}),
})

/** Checks of the hosting service's own CI, by the page each links to. */
const OWN_CI = /\/actions\/runs\/|\/-\/(jobs|pipelines)\/|\/pipelines\/results\/|\/_build\//

const failing = (pr: PullRequestInfo) => pr.checks.filter((check) => check.state === 'failure')
const unreadable = (pr: PullRequestInfo) => !!pr.problems?.some((problem) => problem.what === 'checks')

const notFromHere = (checks: ForgeCheck[], text: string): Outcome => ({
  ...outcome('failed', text, { '0': checks.map((check) => check.name).join(', ') }),
  retry: false,
  checks: checks.map(({ name, url }) => ({ name, url })),
})

/** Why nothing was re-run, from the checks as they are now. `running`: runs going with nothing failed in them. */
function nothingToRerun(pr: PullRequestInfo | null, running: number): Outcome {
  if (!pr || unreadable(pr)) return outcome('failed', CHECKS_RERUN.unreadable)
  const failed = failing(pr)
  const others = failed.filter((check) => !OWN_CI.test(check.url ?? ''))
  if (others.length) return notFromHere(others, CHECKS_RERUN.elsewhere)
  if (running || pr.checks.some((check) => check.state === 'pending')) return outcome('done', CHECKS_RERUN.running)
  if (failed.length) return notFromHere(failed, CHECKS_RERUN.servicePage)
  return outcome('done', pr.checks.length ? CHECKS_RERUN.passed : CHECKS_RERUN.none)
}

const publicRerun = ({ id, url, state, note, retry, checks }: Kept): ChecksRerun => ({
  id,
  url,
  state,
  note,
  ...(retry === undefined ? {} : { retry }),
  ...(checks ? { checks } : {}),
})

/** What a re-run came to, with where to re-run the checks Ramu cannot, for hosts' errors and agents. */
export const rerunText = (rerun: ChecksRerun): string =>
  [
    mergeNoteText(rerun.note),
    ...(rerun.checks ?? []).flatMap((check) => (check.url ? [`${check.name}: ${check.url}`] : [])),
  ].join('\n')

/**
 * Re-run failed checks, for every surface and agent. A run that failed starts again at once. One with a failed job that
 * is still going cannot, so the ask is kept and the run restarted once it ends, unless new commits arrive, the pull
 * request closes or the person cancels. Only the runs asked for are restarted, and only once.
 */
export class ChecksReruns extends PullRequestWaits<Kept> {
  /** When checks were last restarted, or found running again, by pull request. */
  private readonly restartedAt = new Map<string, number>()
  private readonly nextLook = new Map<string, number>()

  constructor(
    workspace: Pick<Workspace, 'getAppState' | 'setAppState' | 'getRepository'>,
    changed: () => void,
    /** The identity check before Ramu acts as an account. */
    private readonly guard: (taskId: string, cwd: string, action: string) => Promise<void>,
    now: () => number = Date.now,
  ) {
    super('checks-reruns', 'Re-run failed checks', workspace, changed, now)
  }

  /** Set by the server: a re-run changed, so the card items that asked for it say so. */
  updated: (rerun: ChecksRerun) => void = () => {}
  /** Set by the server: a kept re-run started, so the lists are read again. */
  restarted: (place: PullRequestWaitPlace) => void = () => {}

  /** Set by the server: failed checks run again now or soon, so a merge they hold is looked at again. */
  asked: (url: string) => void = () => {}

  /** The re-run waiting for its run to end, or why it stopped; null when there is none. */
  current(url: string): ChecksRerun | null {
    const found = this.find(url)
    return found ? publicRerun(found) : null
  }

  /** Whether failed checks are about to run again, so their failure is not the last word. */
  expected(url: string): boolean {
    return (
      this.find(url)?.state === 'waiting' ||
      this.now() - (this.restartedAt.get(url) ?? Number.NEGATIVE_INFINITY) < RESTART_GRACE
    )
  }

  /** Stops waiting to re-run, or clears why it stopped. */
  cancel(url: string): void {
    const found = this.find(url)
    if (found) this.settle(found, outcome('cancelled', CHECKS_RERUN.cancelled))
  }

  /**
   * Runs the failed checks again, or keeps the ask until their run ends. Never throws for what the service answered:
   * the returned state is `failed` then. An ask already kept for the pull request is carried on by this one.
   */
  async act(place: PullRequestWaitPlace, url: string): Promise<ChecksRerun> {
    let next: Kept
    try {
      next = await this.ask(place, url)
    } catch (error) {
      return publicRerun(this.entry(place, url, refusedBy(error)))
    }
    const known = this.find(url)
    if (next.state === 'waiting' || known) this.record(next)
    if (next.state !== 'failed') this.asked(url)
    return publicRerun(next)
  }

  /** Keeps following a re-run that failed, so the row showing it clears once the checks run again or pass. */
  follow(place: PullRequestWaitPlace, url: string, error: string, rerun?: ChecksRerun): ChecksRerun {
    const next = this.entry(place, url, rerun ?? outcome('failed', error))
    if (this.find(url)?.state !== 'waiting') this.keep(url, next)
    return publicRerun(next)
  }

  private entry(place: PullRequestWaitPlace, url: string, result: Outcome): Kept {
    const { state, note, retry, checks } = result
    return {
      id: this.find(url)?.id ?? randomUUID(),
      url,
      state,
      note,
      ...(retry === undefined ? {} : { retry }),
      ...(checks ? { checks } : {}),
      taskId: place.taskId,
      repoId: place.repoId,
      cwd: place.cwd,
      account: null,
      head: null,
      armedAt: this.now(),
      runs: [],
      restarted: 0,
      refused: null,
      failures: 0,
    }
  }

  private async ask(place: PullRequestWaitPlace, url: string): Promise<Kept> {
    const before = this.restartedAt.get(url)
    // Marked first: a held merge must not read the old failure while the restart is on its way.
    this.restartedAt.set(url, this.now())
    let report: Awaited<ReturnType<typeof forge.rerunChecks>> | null = null
    try {
      report = await forge.rerunChecks(place.cwd, url)
    } finally {
      if (!report?.restarted && !report?.running) {
        if (before === undefined) this.restartedAt.delete(url)
        else this.restartedAt.set(url, before)
      }
    }
    const { restarted, later, refused, running } = report
    if (refused.length && !restarted && !later.length) throw mainRefusal(refused)
    const main = mainRefusal(refused)
    const turnedDown = refused.length ? { count: refused.length, reason: errorText(main), final: isFinal(main) } : null
    if (later.length) {
      const [status, account] = await Promise.all([
        forge.pullRequestStatus(place.cwd, url, true).catch(() => null),
        forge.repositoryAccount(place.cwd).catch(() => null),
      ])
      return {
        ...this.entry(place, url, outcome('waiting', CHECKS_RERUN.waiting)),
        account: account?.login ?? null,
        head: status?.pullRequest?.headCommit ?? null,
        runs: later,
        restarted,
        refused: turnedDown,
      }
    }
    if (turnedDown) return this.entry(place, url, partly(restarted, turnedDown))
    if (restarted) return this.entry(place, url, outcome('done', CHECKS_RERUN.restarted))
    const { pullRequest } = await forge.pullRequestStatus(place.cwd, url, true)
    return this.entry(place, url, nothingToRerun(pullRequest, running))
  }

  protected override due(kept: Kept): boolean {
    if (kept.state === 'waiting') return true
    if (this.now() - kept.armedAt > WAIT_EXPIRY || this.now() < (this.nextLook.get(kept.id) ?? 0)) return false
    const pause = Math.min(FAILED_SLOWEST, Math.max(FAILED_FIRST, this.now() - kept.armedAt))
    this.nextLook.set(kept.id, this.now() + pause)
    return true
  }

  protected async look(kept: Kept): Promise<void> {
    const cwd = this.checkout(kept)
    if (!cwd) {
      if (kept.state === 'waiting') this.settle(kept, { ...outcome('failed', CHECKS_RERUN.checkout), retry: false })
      return
    }
    // What is about to be restarted is read by itself; a row that only says it failed goes by the shared read.
    const read = kept.state === 'waiting' ? forge.pullRequestStatus(cwd, kept.url, true) : this.followed(cwd, kept.url)
    // A read that fails says nothing about the pull request: look again later.
    const pr = (await read.catch(() => null))?.pullRequest ?? null
    if (!this.still(kept)) return
    if (pr && pr.state !== 'open') return this.settle(kept, outcome('cancelled', CHECKS_RERUN.closed))
    if (pr?.headCommit && kept.head && pr.headCommit !== kept.head)
      return this.settle(kept, outcome('cancelled', CHECKS_RERUN.moved))
    if (kept.state === 'waiting') return this.finish(kept, cwd, pr)
    if (!pr) return
    // A row that failed: once the checks run again or pass, by any route, it has nothing left to say.
    if (!kept.head && pr.headCommit) this.keep(kept.url, { ...kept, head: pr.headCommit })
    if (!unreadable(pr) && pr.checks.length && !failing(pr).length) this.settle(kept, nothingToRerun(pr, 0))
  }

  /** Restarts the runs a kept ask waits for, once they ended. */
  private async finish(kept: Kept, cwd: string, pr: PullRequestInfo | null): Promise<void> {
    if (this.now() - kept.armedAt > WAIT_EXPIRY) return this.settle(kept, outcome('failed', CHECKS_RERUN.expired))
    if (!pr) return
    const account = await forge.repositoryAccount(cwd).catch(() => null)
    if (kept.account && account && account.login !== kept.account)
      return this.settle(kept, outcome('failed', CHECKS_RERUN.account))
    try {
      await this.guard(kept.taskId, cwd, 'Re-running checks on this pull request')
    } catch (error) {
      return this.settle(kept, refusedBy(error))
    }
    // Cancelled while the service was being read.
    if (!this.still(kept)) return
    let problem: unknown
    let restarted = kept.restarted
    try {
      const report = await forge.rerunChecks(cwd, kept.url, kept.runs)
      restarted += report.restarted
      if (report.restarted) {
        this.restartedAt.set(kept.url, this.now())
        this.restarted(kept)
      }
      if (!report.refused.length) {
        if (!this.still(kept)) return
        if (report.later.length) {
          if (report.later.length !== kept.runs.length)
            this.keep(kept.url, { ...kept, runs: report.later, restarted, failures: 0 })
          return
        }
        if (kept.refused) return this.settle(kept, partly(restarted, kept.refused))
        if (restarted) return this.settle(kept, outcome('done', CHECKS_RERUN.restarted))
        // Restarted by another route, passed after all, or replaced by a newer run.
        const now = failing(pr).length ? null : nothingToRerun(pr, 0)
        return this.settle(kept, now?.state === 'done' ? now : outcome('done', CHECKS_RERUN.nothing))
      }
      problem = mainRefusal(report.refused)
    } catch (error) {
      problem = error
    }
    if (!this.still(kept)) return
    // Asked again a few times first: a restarted run is no longer one of `runs`, so it is never started twice.
    if (kept.failures + 1 < MAX_FAILURES)
      return this.keep(kept.url, { ...kept, restarted, failures: kept.failures + 1 })
    const refused = {
      count: kept.runs.length + (kept.refused?.count ?? 0),
      reason: errorText(problem),
      final: isFinal(problem),
    }
    this.settle(kept, restarted ? partly(restarted, refused) : refusedBy(problem))
  }

  /** Whether the entry is still the one kept: not cancelled, settled or asked again meanwhile. */
  private still(kept: Kept): boolean {
    const found = this.find(kept.url)
    return found?.id === kept.id && found.armedAt === kept.armedAt
  }

  private settle(kept: Kept, result: Outcome): void {
    const { retry: _retry, checks: _checks, ...rest } = kept
    this.record({ ...rest, ...result })
  }

  /** Waiting and failed asks are kept, the first to finish them and the second to clear their row. */
  private record(next: Kept): void {
    const open = next.state === 'waiting' || next.state === 'failed'
    if (!open) this.nextLook.delete(next.id)
    this.keep(next.url, open ? next : null)
    this.updated(publicRerun(next))
  }
}
