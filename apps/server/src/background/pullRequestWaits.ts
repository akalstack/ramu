import { existsSync } from 'node:fs'
import type { ForgeStatus } from '@ramu/shared/types'
import type { Workspace } from '../workspace/workspace'
import * as forge from '../workspace/forge'
import type { PullRequestReader } from './pullRequestReader'

const MAX_KEPT = 100
const INTERVAL = 30_000
/** How long Ramu waits on a pull request before it stops and says so. */
export const WAIT_EXPIRY = 7 * 24 * 60 * 60_000
/** One that stopped says why for a week after it could have waited, then goes. */
const GONE_AFTER = 2 * WAIT_EXPIRY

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
export abstract class PullRequestWaits<
  Kept extends PullRequestWaitPlace & { id: string; url: string; state: string; armedAt: number },
> {
  /** Set by the server: reads what every background caller follows together. */
  reader: Pick<PullRequestReader, 'look' | 'status'> | null = null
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
      for (const old of this.list())
        if (old.state !== 'waiting' && this.now() - old.armedAt > GONE_AFTER) this.keep(old.url, null)
      const due = this.list().filter((entry) => this.due(entry))
      if (this.reader && due.length)
        await this.reader.look(
          due.flatMap((kept) => {
            const cwd = this.checkout(kept)
            return cwd ? [{ cwd, url: kept.url }] : []
          }),
        )
      for (const kept of due)
        await this.look(kept).catch((error: unknown) => console.error(`${this.what}:`, kept.url, error))
    })().finally(() => {
      this.running = null
    })
    return this.running
  }

  /** How a pull request stands, for a look on the clock: unread where nothing about it changed. */
  protected followed(cwd: string, url: string): Promise<ForgeStatus> {
    return this.reader ? this.reader.status(cwd, url, true) : forge.pullRequestStatus(cwd, url, true)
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
