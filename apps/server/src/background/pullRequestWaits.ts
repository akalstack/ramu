import { existsSync } from 'node:fs'
import type { Workspace } from '../workspace/workspace'

const MAX_KEPT = 100
const INTERVAL = 30_000
/** How long Ramu waits on a pull request before it stops and says so. */
export const WAIT_EXPIRY = 7 * 24 * 60 * 60_000

/** Who asked, and the checkout whose account acts. */
export interface PullRequestWaitPlace {
  taskId: string
  repoId: string
  cwd: string
}

/**
 * Something Ramu does to a pull request once its checks get there, one per pull request: kept in the app state, so it
 * survives a restart, and looked at on the server's clock.
 */
export abstract class PullRequestWaits<Kept extends PullRequestWaitPlace & { id: string; url: string; state: string }> {
  private running: Promise<void> | null = null
  private nextPoll = 0

  protected constructor(
    private readonly key: string,
    /** Names the wait in the log. */
    private readonly what: string,
    protected readonly workspace: Pick<Workspace, 'getAppState' | 'setAppState' | 'getRepository'>,
    private readonly changed: () => void,
    protected readonly now: () => number,
  ) {}

  /** Reads the pull request once for a kept entry and acts on it. */
  protected abstract look(kept: Kept): Promise<unknown>

  /** Whether an entry is looked at on this round. */
  protected due(kept: Kept): boolean {
    return kept.state === 'waiting'
  }

  protected list(): Kept[] {
    return this.workspace.getAppState<Kept[]>(this.key, [])
  }

  protected find(url: string): Kept | undefined {
    return this.list().find((entry) => entry.url === url)
  }

  protected keep(url: string, next: Kept | null): void {
    const others = this.list().filter((entry) => entry.url !== url)
    this.workspace.setAppState(this.key, [...others, ...(next ? [next] : [])].slice(-MAX_KEPT))
    this.changed()
  }

  /** Whether something this thread asked for is still waiting on a pull request's checks. */
  holdsFor(taskId: string): boolean {
    return this.list().some((entry) => entry.taskId === taskId && entry.state === 'waiting')
  }

  /** Looks at each entry that is due, a little less often than the clock that calls it. */
  tick(): Promise<void> {
    if (this.running || this.now() < this.nextPoll) return this.running ?? Promise.resolve()
    this.nextPoll = this.now() + INTERVAL
    this.running = (async () => {
      for (const kept of this.list().filter((entry) => this.due(entry)))
        await this.look(kept).catch((error: unknown) => console.error(`${this.what}:`, kept.url, error))
    })().finally(() => {
      this.running = null
    })
    return this.running
  }

  /** The checkout to act from: the thread's, or the project's own once that is gone. */
  protected checkout(kept: Kept): string | null {
    if (existsSync(kept.cwd)) return kept.cwd
    try {
      const root = this.workspace.getRepository(kept.repoId).root
      return existsSync(root) ? root : null
    } catch {
      return null
    }
  }
}
