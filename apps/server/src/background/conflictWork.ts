import type { ConflictWorker } from '@ramu/shared/pullRequestConflicts'
import type { PullRequestSummary } from '@ramu/shared/types'
import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'

const STORE = 'pull-request-conflict-work'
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
  /** The pull request's head commit then: another one means the conflicts it was asked about are over. */
  head?: string
  at: number
}

/** What a waiting message about a branch's conflicts is about, so a newer one replaces it. */
export const conflictsAbout = (branch: string) => `conflicts:${branch}`

/** Which thread is resolving a pull request's conflicts, so nobody starts another on the same ones. */
export class ConflictWork {
  constructor(
    private readonly workspace: Pick<Workspace, 'findTask' | 'getAppState' | 'setAppState'>,
    private readonly agents: Pick<AgentService, 'list' | 'queued'>,
    private readonly now: () => number = Date.now,
  ) {}

  private all(): Record<string, Work> {
    return this.workspace.getAppState<Record<string, Work>>(STORE, {})
  }

  began(taskId: string, pr: Pick<PullRequestSummary, 'url' | 'headBranch' | 'headCommit'>): void {
    const { url, headBranch: branch, headCommit: head } = pr
    const { [url]: _, ...others } = this.all()
    const kept = Object.entries(others).slice(-(KEPT - 1))
    this.workspace.setAppState(STORE, {
      ...Object.fromEntries(kept),
      [url]: { taskId, branch, ...(head ? { head } : {}), at: this.now() },
    })
  }

  /** The thread still at work on them; null once it finished, was archived or the branch got new commits. */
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
            this.agents.queued(session.id).some((message) => message.about === conflictsAbout(work.branch)),
        )
      : age < STARTING_MS
    return busy ? { taskId: task.id, title: task.title } : null
  }
}
