import type { ConflictWorker } from '@ramu/shared/pullRequestConflicts'
import type { PullRequestSummary } from '@ramu/shared/types'
import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'

/** Handed over longer ago than this, a pull request is not looked up any more. */
const KEPT = 100
/** How long a thread may take to start on it, from a new worktree's setup to its first turn. */
const STARTING_MS = 10 * 60_000
/** Between a message leaving the queue and its turn showing as running. */
const HANDOVER_MS = 30_000
const WORKING = new Set(['starting', 'running', 'needs-input'])

interface Work {
  taskId: string
  branch: string
  /** The pull request's head commit then: another one means what it was asked about is over. */
  head?: string
  /** What the message that handed it over is about, while it waits in the thread's queue. */
  about?: string
  at: number
}

/** What a waiting message about a branch's conflicts is about, so a newer one replaces it. */
export const conflictsAbout = (branch: string) => `conflicts:${branch}`

/** What a waiting message about a branch's failing checks is about, so newer ones replace it. */
export const checksAbout = (branch: string) => `checks:${branch}`

/** Which thread is at work on what stops a pull request, so nobody starts another on the same thing. */
export class PullRequestWork {
  constructor(
    private readonly workspace: Pick<Workspace, 'findTask' | 'getAppState' | 'setAppState'>,
    private readonly agents: Pick<AgentService, 'list' | 'queued'>,
    private readonly now: () => number = Date.now,
    /** Where it is kept: one place for conflicts, another for everything else. */
    private readonly store = 'pull-request-conflict-work',
  ) {}

  /** Set by the server: told when a thread is handed something. */
  changed: (taskId: string) => void = () => {}

  private all(): Record<string, Work> {
    return this.workspace.getAppState<Record<string, Work>>(this.store, {})
  }

  began(
    taskId: string,
    pr: Pick<PullRequestSummary, 'url' | 'headBranch' | 'headCommit'>,
    about = conflictsAbout(pr.headBranch),
  ): void {
    const { url, headBranch: branch, headCommit: head } = pr
    const { [url]: _, ...others } = this.all()
    const kept = Object.entries(others).slice(-(KEPT - 1))
    this.workspace.setAppState(this.store, {
      ...Object.fromEntries(kept),
      [url]: { taskId, branch, about, ...(head ? { head } : {}), at: this.now() },
    })
    this.changed(taskId)
  }

  /** The pull requests this thread gets on with now. */
  handledBy(taskId: string): string[] {
    return Object.entries(this.all()).flatMap(([url, work]) =>
      work.taskId === taskId && this.handles(url, {}) ? [url] : [],
    )
  }

  /** Whether a thread gets on with it, or has it queued, without asking the person anything. */
  handles(url: string, pr: { headCommit?: string }): boolean {
    const worker = this.of(url, pr)
    return (
      !!worker &&
      !this.agents.list(worker.taskId).some((session) => !session.parentId && session.state === 'needs-input')
    )
  }

  /** The thread still at work on it; null once it finished, was archived or the branch got new commits. */
  of(url: string, pr: { headCommit?: string }): ConflictWorker | null {
    const work = this.all()[url]
    if (!work || (work.head && pr.headCommit && work.head !== pr.headCommit)) return null
    const task = this.workspace.findTask(work.taskId)
    if (!task || task.status === 'archived') return null
    const sessions = this.agents.list(work.taskId).filter((session) => !session.parentId)
    const age = this.now() - work.at
    const busy = sessions.length
      ? age < HANDOVER_MS ||
        sessions.some(
          (session) =>
            WORKING.has(session.state) ||
            this.agents
              .queued(session.id)
              .some((message) => message.about === (work.about ?? conflictsAbout(work.branch))),
        )
      : age < STARTING_MS
    return busy ? { taskId: task.id, title: task.title } : null
  }
}
