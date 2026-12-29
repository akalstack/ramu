import { existsSync } from 'node:fs'
import { setImmediate as nextTurn } from 'node:timers/promises'
import type { LifecycleFacts } from '@ramu/shared/chat/threadLifecycle'
import type { AgentEvent, AgentSessionInfo, ForgeStatus, Task } from '@ramu/shared/types'
import { observedChecks } from '@ramu/shared/workCards'
import type { AgentService } from '../agent'
import { git } from '../workspace/git'
import type { Workspace } from '../workspace/workspace'

/** Sessions in these states may still change what the thread did, so their facts wait until they rest. */
const WORKING = new Set(['starting', 'running', 'needs-input'])
/** Work can reach the remote from outside the thread (a merge, a push by hand); a resting thread is looked at again after this. */
const RECHECK_MS = 10 * 60_000
/** A merged head the remote did not give is asked for again after this: it may have been offline. */
const REFETCH_MS = 60 * 60_000

export interface LifecycleFactsHost {
  workspace: Pick<Workspace, 'listBindings'>
  agents: Pick<AgentService, 'list' | 'checkTrail' | 'lastSeq'>
  /** The pull request of a checkout's branch, as its hosting service says. */
  pullRequest: (cwd: string) => Promise<ForgeStatus>
  /** The merged pull requests a thread links in a repository, as already known here: no request is made. */
  mergedPullRequests: (taskId: string, repoId: string) => MergedPullRequest[]
  /** Told once facts changed after a list was answered, so clients read the list again. */
  changed: () => void
}

/** A merged pull request and the commit its branch was at, as far as the hosting service says. */
export interface MergedPullRequest {
  url: string
  number: number
  headCommit?: string
}

/**
 * What only the host can observe about a thread's work, for its lifecycle state: the checks it saw pass after the last
 * change (`verified`), new commits on its own branch that the remote copy of its base branch has (`delivered`), and
 * ones it lacks that no pull request holds, open or merged (`ahead`). A list reads the last facts
 * at once and they are refreshed after it, for threads that changed or were not looked at for a while, so listing
 * threads never waits on Git.
 */
export class LifecycleFactsService {
  /** `key` is what Git was last read for, `checked` what the checks verdict was. */
  private readonly facts = new Map<string, { key: string; checked: string; at: number; facts: LifecycleFacts }>()
  private refreshing: Promise<void> | null = null
  /** When each merged head was last asked of the remote, so one it cannot give is not asked for on every look. */
  private readonly asked = new Map<string, number>()

  constructor(private readonly host: LifecycleFactsHost) {}

  read(taskId: string): LifecycleFacts | undefined {
    return this.facts.get(taskId)?.facts
  }

  /**
   * Looks again at the threads whose facts may be out of date. What Git says is read after the list that asked has been
   * answered; whether checks passed is read before it, so a thread that just came to rest is never listed with the last
   * turn's verdict and then corrected.
   */
  refresh(tasks: readonly Task[], sessionsOf?: (taskId: string) => (AgentSessionInfo & { lastSeq?: number })[]): void {
    const due = tasks.flatMap((task) => {
      if (task.status === 'archived') return []
      // A list that already read every thread's sessions hands them over, instead of one read per thread here.
      const mains = (sessionsOf?.(task.id) ?? this.host.agents.list(task.id)).filter((session) => !session.parentId)
      if (!mains.length || mains.some((session) => WORKING.has(session.state))) return []
      const key = this.keyOf(mains)
      const known = this.facts.get(task.id)
      return known && known.key === key && Date.now() - known.at < RECHECK_MS ? [] : [{ task, mains, key, known }]
    })
    const read = due.map((item) => {
      const { task, mains, key, known } = item
      // A thread never looked at has no earlier verdict to correct.
      if (!known) return { ...item, verdict: undefined }
      // Nothing was written since its checks were read, so only Git is asked again.
      if (known.checked === key) return { ...item, verdict: { verified: known.facts.verified } }
      const { verified: _last, ...rest } = known.facts
      const verified = this.verified(mains)
      this.facts.set(task.id, { ...known, checked: key, facts: { ...rest, ...(verified ? { verified } : {}) } })
      return { ...item, verdict: { verified } }
    })
    if (this.refreshing || !due.length) return
    this.refreshing = (async () => {
      let changed = false
      for (const { task, mains, key, verdict } of read) {
        // A thread's checks are read from its whole transcript the first time: calls are answered between threads.
        await nextTurn()
        const facts = await this.observe(task, mains, verdict).catch((): LifecycleFacts => ({}))
        if (JSON.stringify(this.facts.get(task.id)?.facts ?? {}) !== JSON.stringify(facts)) changed = true
        this.facts.set(task.id, { key, checked: key, at: Date.now(), facts })
      }
      if (changed) this.host.changed()
    })().finally(() => {
      this.refreshing = null
    })
  }

  /** The thread's checkout changed outside its agent (a commit or push from Source Control): the next list reads it again. */
  expire(taskId: string): void {
    const known = this.facts.get(taskId)
    if (known) known.key = ''
  }

  forget(taskId: string): void {
    this.facts.delete(taskId)
  }

  private keyOf(mains: readonly (AgentSessionInfo & { lastSeq?: number })[]): string {
    return mains
      .map((session) => `${session.id}:${session.state}:${session.lastSeq ?? this.host.agents.lastSeq(session.id)}`)
      .join(',')
  }

  /** Reads the facts now, for one thread. */
  async observe(
    task: Pick<Task, 'id'>,
    mains: readonly AgentSessionInfo[],
    verdict = { verified: this.verified(mains) },
  ): Promise<LifecycleFacts> {
    const { verified } = verdict
    const delivered = await this.pushed(task.id)
    return {
      ...(verified ? { verified } : {}),
      ...(delivered ? { delivered } : await this.unmerged(task.id)),
    }
  }

  /**
   * Whether Ramu saw the thread's checks pass after the last change: every check's newest run passed (none failed, ran
   * before the last edit or still runs). Hidden exit statuses and empty test runs prove
   * nothing either way. Only that they passed is kept, never which ran: `checks` stays empty.
   */
  private verified(mains: readonly AgentSessionInfo[]): LifecycleFacts['verified'] {
    const events: AgentEvent[] = mains.flatMap((session) => this.host.agents.checkTrail(session.id))
    const checks = observedChecks(events)
    const blocking = checks.some((check) => ['failed', 'stale', 'running'].includes(check.verdict))
    return !blocking && checks.some((check) => check.verdict === 'passed') ? { checks: [] } : undefined
  }

  /**
   * New commits on the thread's own branch that the remote copy of its base branch holds: pushed to main, by hand or
   * from Source Control. A push of the thread's own branch alone is not delivered.
   */
  private async pushed(taskId: string): Promise<LifecycleFacts['delivered']> {
    for (const { cwd, baseRef, taskBranch } of this.ownBranches(taskId)) {
      try {
        const head = await this.ownHead(cwd, taskBranch)
        if (!head) continue
        const upstream = await baseUpstream(cwd, baseRef)
        const onBase = await git(cwd, ['merge-base', '--is-ancestor', head, upstream]).then(
          () => true,
          () => false,
        )
        if (onBase)
          return {
            via: 'pushed',
            commit: head.slice(0, 12),
            branch: upstream.replace(/^refs\/remotes\/[^/]+\//, ''),
          }
      } catch {
        // No remote copy of the base, or one that cannot be read: nothing to report.
      }
    }
    return undefined
  }

  /**
   * Committed work the base on the remote lacks: the pull request it waits for, the open one the hosting service
   * already has for it, or what no merged one took. Nothing where the service cannot open one. A squash or rebase
   * leaves merged commits off the base, so they are told apart by the heads the merged pull requests had.
   */
  private async unmerged(taskId: string): Promise<Pick<LifecycleFacts, 'ahead' | 'delivered'>> {
    let landed: LifecycleFacts['delivered']
    for (const { cwd, baseRef, taskBranch, repoId } of this.ownBranches(taskId)) {
      try {
        const head = await this.ownHead(cwd, taskBranch)
        if (!head) continue
        const upstream = await baseUpstream(cwd, baseRef)
        const range = `${upstream}..HEAD`
        const commits = Number((await git(cwd, ['rev-list', '--count', range])).trim())
        if (!commits) continue
        const { availability, pullRequest } = await this.host.pullRequest(cwd)
        if (availability !== 'ready') continue
        if (pullRequest?.state === 'open')
          return { delivered: { via: 'pull-request', url: pullRequest.url, number: pullRequest.number } }
        const branchMerged = pullRequest?.state === 'merged' ? pullRequest : undefined
        const linked = this.host.mergedPullRequests(taskId, repoId)
        // The one the thread's row shows stays last: `afterMerged` must name it, or the row's merge would hide the rest.
        const merged: MergedPullRequest[] =
          branchMerged && !linked.some((one) => one.url === branchMerged.url) ? [branchMerged, ...linked] : linked
        const heads: string[] = []
        // The branch's own read is the newest, and a link's copy of its head may be an older one.
        for (const one of branchMerged ? [branchMerged, ...linked] : linked) {
          const commit = one.headCommit && (await this.commitHere(cwd, upstream, one.headCommit))
          if (commit) heads.push(commit)
        }
        const made = heads.length
          ? Number((await git(cwd, ['rev-list', '--count', '--no-merges', range, ...heads.map((c) => `^${c}`)])).trim())
          : commits
        if (!made || (await nothingToPropose(cwd, upstream))) {
          if (branchMerged) landed ??= { via: 'merged', url: branchMerged.url, number: branchMerged.number }
          continue
        }
        const last = merged.at(-1)
        return { ahead: { repoId, commits: made, ...(last ? { afterMerged: last.number } : {}) } }
      } catch {
        // Not readable now: no pull request is offered until it is.
      }
    }
    return landed ? { delivered: landed } : {}
  }

  /**
   * The full id of a merged pull request's head, fetched when this checkout never had it: the branch was updated
   * elsewhere before it merged. Null where the service does not give a commit by its id.
   */
  private async commitHere(cwd: string, upstream: string, id: string): Promise<string | null> {
    const read = () =>
      git(cwd, ['rev-parse', '--verify', '--quiet', `${id}^{commit}`]).then(
        (out) => out.trim(),
        () => null,
      )
    const here = await read()
    const key = `${cwd}\0${id}`
    if (here || Date.now() - (this.asked.get(key) ?? 0) < REFETCH_MS) return here
    this.asked.set(key, Date.now())
    const remote = upstream.split('/')[2]!
    await git(cwd, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', remote, id]).catch(() => {})
    return read()
  }

  /** The repositories where the thread works on a branch of its own. */
  private ownBranches(taskId: string): { cwd: string; baseRef: string; taskBranch: string; repoId: string }[] {
    return this.host.workspace
      .listBindings(taskId)
      .flatMap(({ cwd, taskBranch, baseRef, repoId }) =>
        taskBranch && baseRef && existsSync(cwd) ? [{ cwd, baseRef, taskBranch, repoId }] : [],
      )
  }

  /** The checkout's head once the thread committed to it; null while it is still where it started. */
  private async ownHead(cwd: string, taskBranch: string): Promise<string | null> {
    // The branch's reflog starts where the worktree was made, so its first entry is where the thread began.
    const start = (await git(cwd, ['reflog', 'show', '--format=%H', taskBranch])).trim().split('\n').at(-1)
    const head = (await git(cwd, ['rev-parse', 'HEAD'])).trim()
    return start && head && start !== head ? head : null
  }
}

/** The remote branch a thread's base tracks: itself when it is one, else its upstream, else `origin/<base>`. */
async function baseUpstream(cwd: string, base: string): Promise<string> {
  if (base.startsWith('refs/remotes/')) return base
  const short = base.replace(/^refs\/heads\//, '')
  const tracked = await git(cwd, ['rev-parse', '--abbrev-ref', `${short}@{upstream}`]).catch(() => `origin/${short}`)
  return `refs/remotes/${tracked.trim()}`
}

/**
 * Whether merging the checkout into the base would change nothing, so a pull request would be empty: its work is there
 * already, however it got there. False when it conflicts or Git is too old to say.
 */
async function nothingToPropose(cwd: string, upstream: string): Promise<boolean> {
  try {
    const merged = (await git(cwd, ['merge-tree', '--write-tree', upstream, 'HEAD'])).split('\n')[0]
    return merged === (await git(cwd, ['rev-parse', `${upstream}^{tree}`])).trim()
  } catch {
    return false
  }
}
