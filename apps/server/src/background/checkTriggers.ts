// Routines started by a failed CI run ("Check failed"). Instead of a webhook, which needs an address the Git host can
// reach, the host reads the CI runs on each routine's branches through the same adapters pull request checks are read with, and
// hands each run that failed on its own work to the routine service. A run no runner took is the CI host's outage, not
// a failure, and starts nothing. Reads slow down while nothing changes, after errors and when the Git host asks for
// it, stop for an hour after a refused permission, and wait while this computer is under pressure.
import { ciOutage, stallOf, type CiJob } from '@ramu/shared/ciOutage'
import { scopeFor } from '@ramu/shared/forgeScopes'
import { MAX_CHECK_TARGETS } from '@ramu/shared/checkTriggers'
import type { CheckTriggerStatus, ForgeProblem, ForgeService, Routine } from '@ramu/shared/types'
import type { CiRun } from '../workspace/forge/adapter'
import { forgeProblem } from '../workspace/forge/problems'
import { forgeRemoteOf } from '../workspace/forge/github'
import { kindOfOrigin } from '../workspace/forge/route'
import type { Workspace } from '../workspace/workspace'
import type { RoutineService } from './routines'

/** A repository of a routine's project on a Git host whose CI Ramu reads. */
export interface CheckRepository {
  root: string
  /** The remote's `owner/repo`, which a rule's targets name. */
  repo: string
  host: ForgeService
}

export interface CheckTriggerHost {
  /** The project's repositories on a supported Git host. */
  repositories(projectId: string): Promise<CheckRepository[]>
  /** The remote's default branch, as the checkout knows it; null when it does not. */
  defaultBranch(repo: CheckRepository): Promise<string | null>
  /** The head branches of the person's own open pull requests in the repository, forks left out. */
  myBranches(repo: CheckRepository): Promise<string[]>
  /** The newest CI runs on a branch (see `ForgeAdapter.branchCiRuns`); null where the host's CI is not read. */
  runs(repo: CheckRepository, branch: string): Promise<CiRun[] | null>
  /** The end of each failed job's log in one run. */
  logs(repo: CheckRepository, run: CiRun): Promise<string[]>
  /** Whether this computer is under memory or processor pressure, when optional work waits. */
  busy(): boolean
}

/** How often a branch is read while its runs change: soon enough to feel prompt, rare enough for rate limits. */
export const CHECK_POLL_MS = 2 * 60_000
/** The longest wait between reads of a branch whose runs stopped changing. */
export const CHECK_IDLE_MS = 15 * 60_000
/** The longest wait after reads that failed. */
const CHECK_ERROR_MS = 30 * 60_000
/** The first wait after the Git host asked Ramu to slow down; it doubles while it keeps asking. */
export const CHECK_RATE_LIMIT_MS = 15 * 60_000
const CHECK_RATE_LIMIT_MAX = 60 * 60_000
/** A refused permission is asked about again after this long, or when the routine is saved. */
export const CHECK_PERMISSION_MS = 60 * 60_000
/** Which branches a routine watches (the default branch, the person's pull requests) is worked out again after this. */
const TARGETS_TTL = 10 * 60_000
/** Most branches of the person's pull requests read besides the ones a rule names. */
const MAX_PULL_REQUEST_BRANCHES = 20
/** Outages already logged in this run of the host, so a run that stays an outage is logged once. */
const MAX_OUTAGES_LOGGED = 500

/** A conclusion that is not a failure: it passed, was left out, or someone stopped it. */
const NOT_FAILED = new Set(['success', 'skipped', 'neutral', 'cancelled'])

/**
 * What a finished run that did not pass means: the CI host's outage (no runner took a job, or it never started), or a
 * failure with the jobs that failed on their own work. A run with no jobs listed that the host could not start is an
 * outage too.
 */
export function runVerdict(
  run: Pick<CiRun, 'conclusion' | 'jobs'>,
  now: number,
): { kind: 'outage'; jobs: string[] } | { kind: 'failed'; jobs: string[] } {
  if (!run.jobs.length && run.conclusion === 'startup_failure') return { kind: 'outage', jobs: [] }
  const outage = ciOutage(run.jobs, now)
  if (outage) return { kind: 'outage', jobs: outage.jobs }
  const failed = (job: CiJob) =>
    job.status === 'completed' && job.conclusion !== null && !NOT_FAILED.has(job.conclusion) && !stallOf(job, now)
  return { kind: 'failed', jobs: run.jobs.filter(failed).map((job) => job.name) }
}

type ReadProblem =
  | { kind: 'rate-limited' }
  | { kind: 'missing-permission'; problem: ForgeProblem }
  | { kind: 'unavailable'; problem: ForgeProblem }

const RATE_LIMITED = /rate limit exceeded|secondary rate limit|too many requests|\bHTTP 429\b/i

function statusOf(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === 'number' ? status : null
}

/**
 * What a failed read means here. A 429 or the host's words for a rate limit slow down; a refusal (the adapters' typed
 * missing permission, or a 401 or 403 that is not a rate limit) stops asking for a while; anything else may pass.
 */
export function readProblem(host: ForgeService, error: unknown): ReadProblem {
  const message = error instanceof Error ? error.message : String(error)
  const status = statusOf(error)
  if (status === 429 || RATE_LIMITED.test(message)) return { kind: 'rate-limited' }
  const problem = forgeProblem(host, 'checks', error)
  if (problem.kind === 'missing-permission') return { kind: 'missing-permission', problem }
  if (status === 401 || status === 403)
    return {
      kind: 'missing-permission',
      problem: { kind: 'missing-permission', host, scope: scopeFor(host, 'checks'), what: 'checks' },
    }
  return { kind: 'unavailable', problem }
}

interface Target {
  repo: CheckRepository
  branch: string
}

/** One branch's reads: when it is read next, how long it waits after a quiet read, and what it last found. */
interface BranchReads {
  nextAt: number
  wait: number
  /** The runs as last read, to tell a quiet read from one that found something new. */
  seen: string | null
  outcome: 'ok' | ReadProblem['kind']
  problem?: ForgeProblem
}

interface RoutineReads {
  /** The rule and project these reads were for; an edit starts them again. */
  key: string
  targets: Target[]
  /** How many of the project's repositories are on a supported Git host. */
  repos: number
  targetsAt: number
  /** A refused permission: nothing is read until then. */
  refusedUntil: number
  problem?: ForgeProblem
}

const RANK: Record<CheckTriggerStatus['state'], number> = {
  watching: 0,
  'host-busy': 1,
  unavailable: 2,
  'rate-limited': 3,
  'no-repository': 4,
  'missing-permission': 5,
}

export class CheckTriggers {
  private polling: Promise<void> | null = null
  private stopping = false
  private readonly routinesRead = new Map<string, RoutineReads>()
  private readonly branches = new Map<string, BranchReads>()
  /** Each Git host's slow-down: nothing is read from it until then, and how long the next one lasts. */
  private readonly slowDown = new Map<ForgeService, { until: number; wait: number }>()
  private readonly outagesLogged = new Set<string>()

  constructor(
    private readonly routines: RoutineService,
    private readonly host: CheckTriggerHost,
  ) {}

  /** Called on the host's frequent timer; each branch is read only once its own wait has passed. */
  tick(now = Date.now()): Promise<void> {
    if (this.polling) return this.polling
    if (this.stopping) return Promise.resolve()
    this.polling = this.poll(now).finally(() => {
      this.polling = null
    })
    return this.polling
  }

  async stop(): Promise<void> {
    this.stopping = true
    await this.polling
  }

  /** One look at every active "Check failed" routine's branches that are due. */
  async poll(now = Date.now()): Promise<void> {
    const watched = this.routines.list().filter((routine) => routine.rule.kind === 'checks')
    // Routines that were deleted, changed to another rule or paused let go of their reads.
    const live = new Set(watched.filter((routine) => routine.state === 'active').map((routine) => routine.id))
    for (const id of this.routinesRead.keys()) if (!live.has(id)) this.forget(id)
    for (const routine of watched) {
      if (this.stopping) return
      if (routine.state !== 'active') continue
      // CI reads are optional work: while the host is under pressure they wait, and the routine says so.
      if (this.host.busy()) {
        this.report(routine, { state: 'host-busy', at: now, watching: this.watching(routine.id) })
        continue
      }
      try {
        await this.pollRoutine(routine, now)
      } catch (error) {
        console.error('"Check failed" routines:', error instanceof Error ? error.message : error)
      }
    }
  }

  private forget(routineId: string): void {
    this.routinesRead.delete(routineId)
    for (const key of this.branches.keys()) if (key.startsWith(`${routineId}\n`)) this.branches.delete(key)
  }

  private watching(routineId: string): CheckTriggerStatus['watching'] {
    return (this.routinesRead.get(routineId)?.targets ?? []).map((target) => ({
      repo: target.repo.repo,
      branch: target.branch,
      host: target.repo.host,
    }))
  }

  private report(routine: Routine, status: CheckTriggerStatus): void {
    this.routines.setCheckStatus(routine.id, status)
  }

  private async pollRoutine(routine: Routine, now: number): Promise<void> {
    const rule = routine.rule
    if (rule.kind !== 'checks') return
    const key = `${routine.projectId}\n${JSON.stringify(rule)}`
    let reads = this.routinesRead.get(routine.id)
    // Saving clears the status, so a save after a refusal asks again at once.
    const saved = reads && reads.refusedUntil > now && !routine.checkStatus
    if (!reads || reads.key !== key || saved) {
      this.forget(routine.id)
      reads = { key, targets: [], repos: 0, targetsAt: -Infinity, refusedUntil: 0 }
      this.routinesRead.set(routine.id, reads)
    }
    if (reads.refusedUntil > now) return
    if (now - reads.targetsAt >= TARGETS_TTL) {
      // Set first, so a project whose repositories cannot be listed is not asked again on every tick.
      reads.targetsAt = now
      Object.assign(reads, await this.targets(routine))
    }
    if (!reads.targets.length) {
      this.report(routine, { state: reads.repos ? 'watching' : 'no-repository', at: now, watching: [] })
      return
    }
    for (const target of reads.targets) {
      if (this.stopping) return
      const branchKey = `${routine.id}\n${target.repo.repo}\n${target.branch}`
      // Never read yet: the first read counts as a change, so the branch starts at the quick pace.
      const branch = this.branches.get(branchKey) ?? { nextAt: 0, wait: CHECK_POLL_MS, seen: null, outcome: 'ok' }
      this.branches.set(branchKey, branch)
      const slow = this.slowDown.get(target.repo.host)
      if (branch.nextAt > now || (slow && slow.until > now)) continue
      await this.read(routine, target, branch, now)
      if (branch.outcome === 'missing-permission') {
        // One refusal says the token cannot read this host's CI; asking for each branch would only repeat it.
        reads.refusedUntil = now + CHECK_PERMISSION_MS
        reads.problem = branch.problem
        break
      }
    }
    this.report(routine, this.status(routine.id, reads, now))
  }

  /** The routine's status: the worst of its branches' last reads. */
  private status(routineId: string, reads: RoutineReads, now: number): CheckTriggerStatus {
    const watching = this.watching(routineId)
    if (reads.refusedUntil > now)
      return { state: 'missing-permission', at: now, watching, ...(reads.problem ? { problem: reads.problem } : {}) }
    let worst: CheckTriggerStatus = { state: 'watching', at: now, watching }
    for (const target of reads.targets) {
      const branch = this.branches.get(`${routineId}\n${target.repo.repo}\n${target.branch}`)
      if (!branch || branch.outcome === 'ok') continue
      const state = branch.outcome
      if (RANK[state] > RANK[worst.state])
        worst = { state, at: now, watching, ...(branch.problem ? { problem: branch.problem } : {}) }
    }
    return worst
  }

  /** The branches the rule names, each repository's default branch for an empty rule, and the person's pull requests. */
  private async targets(routine: Routine): Promise<{ targets: Target[]; repos: number }> {
    const rule = routine.rule
    if (rule.kind !== 'checks') return { targets: [], repos: 0 }
    const repos = await this.host.repositories(routine.projectId)
    const found: Target[] = []
    const add = (repo: CheckRepository, branch: string | null) => {
      if (branch && !found.some((entry) => entry.repo.repo === repo.repo && entry.branch === branch))
        found.push({ repo, branch })
    }
    for (const repo of repos) {
      const named = rule.targets.filter((target) => target.repo === repo.repo)
      if (!rule.targets.length || named.some((target) => target.branch === null))
        add(repo, await this.host.defaultBranch(repo).catch(() => null))
      for (const target of named) add(repo, target.branch)
      const included = !rule.targets.length || named.length > 0
      if (rule.myPullRequests && included)
        for (const branch of await this.host.myBranches(repo).catch(() => [])) add(repo, branch)
    }
    return { targets: found.slice(0, MAX_CHECK_TARGETS + MAX_PULL_REQUEST_BRANCHES), repos: repos.length }
  }

  /** Reads one branch's runs and hands each new failure over, then sets when it is read next. */
  private async read(routine: Routine, target: Target, branch: BranchReads, now: number): Promise<void> {
    let runs: CiRun[] | null
    try {
      runs = await this.host.runs(target.repo, target.branch)
    } catch (error) {
      const problem = readProblem(target.repo.host, error)
      branch.outcome = problem.kind
      if (problem.kind === 'rate-limited') {
        const wait = Math.min(
          CHECK_RATE_LIMIT_MAX,
          Math.max(CHECK_RATE_LIMIT_MS, (this.slowDown.get(target.repo.host)?.wait ?? 0) * 2),
        )
        this.slowDown.set(target.repo.host, { until: now + wait, wait })
        delete branch.problem
        branch.nextAt = now + wait
        return
      }
      branch.problem = problem.problem
      branch.wait = Math.min(CHECK_ERROR_MS, branch.wait * 2)
      branch.nextAt = now + branch.wait
      return
    }
    // A host that answers again has its slow-down forgotten.
    this.slowDown.delete(target.repo.host)
    branch.outcome = 'ok'
    delete branch.problem
    if (!runs) {
      branch.wait = CHECK_IDLE_MS
      branch.nextAt = now + branch.wait
      return
    }
    const seen = runs.map((run) => `${run.id}:${run.status}:${run.conclusion}`).join(',')
    branch.wait = seen === branch.seen ? Math.min(CHECK_IDLE_MS, branch.wait * 2) : CHECK_POLL_MS
    branch.seen = seen
    branch.nextAt = now + branch.wait
    await this.absorb(routine, target, runs, now)
  }

  private async absorb(routine: Routine, target: Target, runs: CiRun[], now: number): Promise<void> {
    const oldestFirst = [...runs].sort((a, b) => a.at - b.at)
    for (const run of oldestFirst) {
      if (this.stopping) return
      if (run.status !== 'completed' || run.conclusion === null || NOT_FAILED.has(run.conclusion)) continue
      const seen = this.routines.checksSeen(routine.id)
      // Saving another rule drops the place; a read begun before that edit belongs to the old one.
      if (!seen) return
      const key = `${target.repo.repo}#${run.id}`
      if (seen.runs.includes(key)) continue
      if (run.at < seen.since) {
        this.routines.markChecksSeen(routine.id, key)
        continue
      }
      const verdict = runVerdict(run, now)
      if (verdict.kind === 'outage') {
        // Not kept as handled: when the run is retried and then fails on its own work, it still starts a run.
        if (this.outagesLogged.has(`${routine.id}\n${key}`)) continue
        if (this.outagesLogged.size >= MAX_OUTAGES_LOGGED) this.outagesLogged.clear()
        this.outagesLogged.add(`${routine.id}\n${key}`)
        this.routines.checkSkipped(
          routine,
          target.repo.repo,
          target.branch,
          run.name,
          verdict.jobs.length
            ? `The CI host never ran ${verdict.jobs.join(', ')} (no runner took it). That is not a failure, so nothing ran.`
            : 'The CI host could not start this run. That is not a failure, so nothing ran.',
          now,
        )
        continue
      }
      // The place moves first: a crash in between loses this run rather than starting it twice.
      this.routines.markChecksSeen(routine.id, key)
      const logs = await this.host.logs(target.repo, run).catch(() => [])
      this.routines.checkFailed(
        routine,
        {
          repo: target.repo.repo,
          host: target.repo.host,
          branch: target.branch,
          run: { id: run.id, name: run.name, sha: run.sha, url: run.url },
          failedJobs: verdict.jobs,
          logs,
        },
        now,
      )
    }
  }
}

/**
 * A project's repositories whose remote is on a Git host with an adapter, named by the remote's `owner/repo`. A remote
 * on a server Ramu does not recognise is read as GitHub Enterprise, as everywhere else.
 */
export async function projectCheckRepositories(
  workspace: Pick<Workspace, 'listRepositories'>,
  projectId: string,
): Promise<CheckRepository[]> {
  const found = await Promise.all(
    workspace.listRepositories(projectId).map(async (entry): Promise<CheckRepository | null> => {
      const remote = await forgeRemoteOf(entry.root).catch(() => null)
      if (!remote) return null
      return { root: entry.root, repo: `${remote.owner}/${remote.repo}`, host: await kindOfOrigin(remote.origin) }
    }),
  )
  // Two checkouts of one repository are one repository to watch.
  const unique = new Map<string, CheckRepository>()
  for (const repo of found) if (repo && !unique.has(repo.repo)) unique.set(repo.repo, repo)
  return [...unique.values()]
}
