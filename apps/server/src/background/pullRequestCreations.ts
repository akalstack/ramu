// Create pull request answers at once: the push and the opening go on here, on the host, so closing the dialog, the
// window or a phone's connection loses nothing. What the person typed is kept with each one until it opens, so a
// failure can be put back in the dialog, and a restart is settled by asking the service what exists.
import { randomUUID } from 'node:crypto'
import type { PullRequestCreation, PullRequestInput } from '@ramu/shared/types'
import type { OpenedPullRequest } from '../workspace/forge/adapter'

const KEY = 'pull-request-creations'
/** How long an opened one stays, so the thread that asked can show where it went. */
const DONE_FOR = 24 * 60 * 60_000
/** Failed ones kept per host, oldest first to go. */
const KEPT = 50

type Stored = PullRequestCreation & { cwd: string }

export interface CreationProgress {
  step(step: PullRequestCreation['step']): void
  /** The pull request exists: said before anything that follows it, so the person never waits for that. */
  opened(pr: OpenedPullRequest, existed: boolean): void
}

export interface CreationSteps {
  /** Publishes and opens it; returns what the service refused after it was open. */
  run(creation: PullRequestCreation, progress: CreationProgress): Promise<string | undefined>
  /** The open pull request an interrupted one was after, or null when the service has none. */
  find(creation: PullRequestCreation): Promise<OpenedPullRequest | null>
  /** A failure in words safe to keep and show. */
  describe(error: unknown): string
}

interface Store {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

const sameRequest = (a: PullRequestInput, b: PullRequestInput) =>
  a.title === b.title && a.body === b.body && a.base === b.base && a.draft === b.draft && a.branch === b.branch

export class PullRequestCreations {
  constructor(
    private readonly store: Store,
    private readonly steps: CreationSteps,
    private readonly changed: () => void,
  ) {}

  private all(): Stored[] {
    const now = Date.now()
    return this.store
      .getAppState<Stored[]>(KEY, [])
      .filter((entry) => entry.state !== 'done' || now - entry.startedAt < DONE_FOR)
  }

  private save(entries: Stored[]): void {
    const settled = entries.filter((entry) => entry.state !== 'running')
    const dropped = new Set(settled.slice(0, Math.max(0, settled.length - KEPT)).map((entry) => entry.id))
    this.store.setAppState(
      KEY,
      entries.filter((entry) => !dropped.has(entry.id)),
    )
    this.changed()
  }

  private update(id: string, patch: Partial<PullRequestCreation>): void {
    this.save(this.all().map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)))
  }

  list(): PullRequestCreation[] {
    return this.all().map(({ cwd: _cwd, ...creation }) => creation)
  }

  /**
   * Starts one for a checkout. A second press, from this device or another, answers with the one already running
   * rather than starting another.
   */
  start(taskId: string, repoId: string, cwd: string, input: PullRequestInput): PullRequestCreation {
    const entries = this.all()
    const running = entries.find((entry) => entry.cwd === cwd && entry.state === 'running')
    if (running) {
      if (!sameRequest(running.input, input))
        throw new Error('A pull request is already being created from this checkout. Wait for it to finish.')
      const { cwd: _cwd, ...creation } = running
      return creation
    }
    const creation: PullRequestCreation = {
      id: randomUUID(),
      taskId,
      repoId,
      input,
      state: 'running',
      step: 'publishing',
      startedAt: Date.now(),
    }
    // It replaces what an earlier try from here left behind.
    this.save([
      ...entries.filter((entry) => entry.cwd !== cwd && !(entry.taskId === taskId && entry.repoId === repoId)),
      { ...creation, cwd },
    ])
    void this.run(creation)
    return creation
  }

  private async run(creation: PullRequestCreation): Promise<void> {
    const { id } = creation
    let opened = false
    try {
      const setupError = await this.steps.run(creation, {
        step: (step) => this.update(id, { step }),
        opened: (pr, existed) => {
          opened = true
          this.update(id, { state: 'done', url: pr.url, number: pr.number, ...(existed ? { existed } : {}) })
        },
      })
      if (setupError) this.update(id, { setupError })
    } catch (error) {
      // The pull request stands once it exists, whatever failed after it.
      if (opened) console.error('After opening a pull request:', error)
      else this.update(id, { state: 'failed', error: this.steps.describe(error) })
    }
  }

  dismiss(id: string): void {
    this.save(this.all().filter((entry) => entry.id !== id || entry.state === 'running'))
  }

  /** On start: what was running when the host stopped is settled from what the service has. */
  async recover(): Promise<void> {
    const interrupted = this.all().filter((entry) => entry.state === 'running')
    await Promise.all(
      interrupted.map(async (entry) => {
        // The host is still starting: the accounts the service is asked with are set up in the same turn.
        await new Promise(setImmediate)
        try {
          const found = await this.steps.find(entry)
          if (found) return this.update(entry.id, { state: 'done', url: found.url, number: found.number })
          this.update(entry.id, {
            state: 'failed',
            error: 'Ramu restarted before the pull request was opened. Try again.',
          })
        } catch (error) {
          this.update(entry.id, {
            state: 'failed',
            error: `Ramu restarted while opening the pull request and could not check whether it exists: ${this.steps.describe(error)}. Trying again looks first, so it will not open a second one.`,
          })
        }
      }),
    )
  }
}
