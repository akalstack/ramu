import { existsSync } from 'node:fs'
import type { LifecycleFacts } from '@ramu/shared/chat/threadLifecycle'
import type { AgentEvent, AgentSessionInfo, Task } from '@ramu/shared/types'
import { checkCallCommand, observedChecks } from '@ramu/shared/workCards'
import type { AgentService } from '../agent'
import { git } from '../workspace/git'
import type { Workspace } from '../workspace/workspace'

/** Sessions in these states may still change what the thread did, so their facts wait until they rest. */
const WORKING = new Set(['starting', 'running', 'needs-input'])
/** Work can reach the remote from outside the thread (a merge, a push by hand); a resting thread is looked at again after this. */
const RECHECK_MS = 10 * 60_000

export interface LifecycleFactsHost {
  workspace: Pick<Workspace, 'listBindings'>
  agents: Pick<AgentService, 'list' | 'checkTrail' | 'eventCount' | 'goalOf'>
  /** Told once facts changed after a list was answered, so clients read the list again. */
  changed: () => void
  /** Where Ramu itself landed a thread's work on the default branch, if it did. */
  landed?: (taskId: string) => { branch: string; commit: string } | null
  /** Whether the thread's project delivers by landing work on main, where an open pull request is not delivery. */
  landsOnMain?: (taskId: string) => Promise<boolean>
}

/** Work Ramu landed on the default branch, as the lifecycle names it. */
export function landedDelivery(
  landed: { branch: string; commit: string } | null | undefined,
): LifecycleFacts['delivered'] {
  return landed ? { via: 'merged', commit: landed.commit.slice(0, 12), branch: landed.branch } : undefined
}

/**
 * What only the host can observe about a thread's work, for its lifecycle state: the checks it saw pass after the last
 * change (`verified`), and new commits on its own branch that the remote copy of its base branch has (`delivered`). A list reads the last facts
 * at once and they are refreshed after it, for threads that changed or were not looked at for a while, so listing
 * threads never waits on Git.
 */
export class LifecycleFactsService {
  /** `key` is what Git was last read for, `checked` what the checks verdict was. */
  private readonly facts = new Map<string, { key: string; checked: string; at: number; facts: LifecycleFacts }>()
  private refreshing: Promise<void> | null = null

  constructor(private readonly host: LifecycleFactsHost) {}

  read(taskId: string): LifecycleFacts | undefined {
    return this.facts.get(taskId)?.facts
  }

  /**
   * Looks again at the threads whose facts may be out of date. What Git says is read after the list that asked has been
   * answered; whether checks passed is read before it, so a thread that just came to rest is never listed with the last
   * turn's verdict and then corrected.
   */
  refresh(tasks: readonly Task[], sessionsOf?: (taskId: string) => AgentSessionInfo[]): void {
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
      if (!known || known.checked === key) return { ...item, verdict: undefined }
      const { verified: _last, ...rest } = known.facts
      const verified = this.verified(mains)
      this.facts.set(task.id, { ...known, checked: key, facts: { ...rest, ...(verified ? { verified } : {}) } })
      return { ...item, verdict: { verified } }
    })
    if (this.refreshing || !due.length) return
    this.refreshing = (async () => {
      let changed = false
      for (const { task, mains, key, verdict } of read) {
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

  private keyOf(mains: readonly AgentSessionInfo[]): string {
    return mains.map((session) => `${session.id}:${session.state}:${this.host.agents.eventCount(session.id)}`).join(',')
  }

  /** Reads the facts now, for one thread. */
  async observe(
    task: Pick<Task, 'id'>,
    mains: readonly AgentSessionInfo[],
    verdict = { verified: this.verified(mains) },
  ): Promise<LifecycleFacts> {
    const { verified } = verdict
    const delivered = landedDelivery(this.host.landed?.(task.id)) ?? (await this.pushed(task.id))
    const undelivered = delivered?.via === 'merged' ? undefined : await this.undelivered(task.id)
    const landsOnMain = (await this.host.landsOnMain?.(task.id).catch(() => false)) === true
    return {
      ...(verified ? { verified } : {}),
      ...(delivered ? { delivered } : {}),
      ...(undelivered ? { undelivered } : {}),
      ...(landsOnMain ? { landsOnMain: true as const } : {}),
    }
  }

  /**
   * Whether Ramu saw the thread's checks pass after the last change: every check's newest run passed (none failed, ran
   * before the last edit or still runs), or the goal's own check passed. Hidden exit statuses and empty test runs prove
   * nothing either way. Only that they passed is kept, never which ran: `checks` stays empty.
   */
  private verified(mains: readonly AgentSessionInfo[]): LifecycleFacts['verified'] {
    const goal = mains.length ? this.host.agents.goalOf(mains.at(-1)!.id) : null
    if (goal?.check) return goal.check.ok ? { checks: [] } : undefined
    const events: AgentEvent[] = mains.flatMap((session) =>
      this.host.agents.checkTrail(session.id, (call) => checkCallCommand(call) !== null),
    )
    const checks = observedChecks(events)
    const blocking = checks.some((check) => ['failed', 'stale', 'running'].includes(check.verdict))
    return !blocking && checks.some((check) => check.verdict === 'passed') ? { checks: [] } : undefined
  }

  /**
   * Commits on the thread's own branch that the remote branch its base tracks does not hold (the local base when there
   * is no remote), read with no fetch: what Deliver would take. None while the branch has no commits of its own, or once its head is on the base.
   */
  private async undelivered(taskId: string): Promise<LifecycleFacts['undelivered']> {
    for (const binding of this.host.workspace.listBindings(taskId)) {
      if (!binding.taskBranch || !binding.baseRef || !existsSync(binding.cwd)) continue
      try {
        const start = (await git(binding.cwd, ['reflog', 'show', '--format=%H', binding.taskBranch]))
          .trim()
          .split('\n')
          .at(-1)
        const head = (await git(binding.cwd, ['rev-parse', 'HEAD'])).trim()
        if (!start || !head || start === head) continue
        const upstream = await baseUpstream(binding.cwd, binding.baseRef)
        // A repository with no remote delivers by merging into its local base, so that is what the work waits for.
        const base = await git(binding.cwd, ['rev-parse', '--verify', '--quiet', upstream]).then(
          () => upstream,
          () => binding.baseRef!,
        )
        const commits = Number((await git(binding.cwd, ['rev-list', '--count', `${base}..HEAD`])).trim())
        if (commits > 0) return { commits }
      } catch {
        // Not readable now: Deliver is not offered until it is.
      }
    }
    return undefined
  }

  /**
   * New commits on the thread's own branch that the remote copy of its base branch holds: pushed to main, by hand or
   * from Source Control. A push of the thread's own branch is not delivered; Deliver still has it to take.
   */
  private async pushed(taskId: string): Promise<LifecycleFacts['delivered']> {
    for (const binding of this.host.workspace.listBindings(taskId)) {
      if (!binding.taskBranch || !binding.baseRef || !existsSync(binding.cwd)) continue
      try {
        // The branch's reflog starts where the worktree was made, so its first entry is where the thread began.
        const start = (await git(binding.cwd, ['reflog', 'show', '--format=%H', binding.taskBranch]))
          .trim()
          .split('\n')
          .at(-1)
        const head = (await git(binding.cwd, ['rev-parse', 'HEAD'])).trim()
        if (!start || !head || start === head) continue
        const upstream = await baseUpstream(binding.cwd, binding.baseRef)
        const onBase = await git(binding.cwd, ['merge-base', '--is-ancestor', head, upstream]).then(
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
        // Not readable now: not counted as delivered.
      }
    }
    return undefined
  }
}

/** The remote branch a thread's base tracks: itself when it is one, else its upstream, else `origin/<base>`. */
async function baseUpstream(cwd: string, base: string): Promise<string> {
  if (base.startsWith('refs/remotes/')) return base
  const short = base.replace(/^refs\/heads\//, '')
  const tracked = await git(cwd, ['rev-parse', '--abbrev-ref', `${short}@{upstream}`]).catch(() => `origin/${short}`)
  return `refs/remotes/${tracked.trim()}`
}
