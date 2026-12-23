import type { ArchivedDeletion, ArchivedKeptReason, ArchivedRef } from '@ramu/shared/archivedDeletion'

/** What the job needs of the host; deleting is the same work, under the same checks, as deleting one thread. */
export interface ArchivedDeletionHost {
  /** The thread as it stands now, or null once it is gone. */
  thread(taskId: string): { status: string; archivedAt: number | null } | null
  /** Chosen with **Keep**. */
  kept(taskId: string): boolean
  working(taskId: string): boolean
  unsaved(taskId: string): Promise<'uncommitted' | 'unpushed' | null>
  /** Deletes without force; `check` runs under the thread's lock, and throwing from it leaves the thread. */
  remove(taskId: string, check: () => Promise<void>): Promise<void>
  changed(): void
}

/** Thrown to leave a thread where it is; a null reason means it is no longer what the person confirmed. */
class Stays extends Error {
  constructor(readonly reason: ArchivedKeptReason | null) {
    super('Thread kept')
  }
}

/** How often lists are told that threads went, so a long job neither floods clients nor looks stuck. */
const ANNOUNCE_MS = 1000

const refusal = (error: unknown): ArchivedKeptReason => {
  const message = error instanceof Error ? error.message : String(error)
  if (/uncommitted changes/i.test(message)) return 'uncommitted'
  if (/background command|need review|unknown status|still stopping/i.test(message)) return 'command'
  return 'refused'
}

/** One job at a time on a host; a second request adds its threads to the one under way. */
export class ArchivedDeletionJob {
  private queue: ArchivedRef[] = []
  private queued = new Set<string>()
  private state: ArchivedDeletion | null = null

  constructor(
    private host: ArchivedDeletionHost,
    /** Wraps the job, so the host shows it as background work. */
    private track: (work: () => Promise<void>) => Promise<void> = (work) => work(),
  ) {}

  status(): ArchivedDeletion | null {
    return this.state && { ...this.state, kept: { ...this.state.kept } }
  }

  start(refs: readonly ArchivedRef[]): ArchivedDeletion {
    const running = !!this.state?.running
    if (!running) {
      this.queued.clear()
      this.state = { running: false, total: 0, handled: 0, deleted: 0, kept: {}, left: 0 }
    }
    const state = this.state!
    for (const ref of refs) {
      if (this.queued.has(ref.id)) continue
      this.queued.add(ref.id)
      this.queue.push(ref)
      state.total++
    }
    if (!running && this.queue.length) {
      state.running = true
      void this.track(() => this.run(state))
        .catch((error: unknown) => console.error('Deleting archived threads:', error))
        .finally(() => {
          this.queue = []
          state.running = false
          this.host.changed()
        })
    }
    return this.status()!
  }

  private async run(state: ArchivedDeletion) {
    let announced = Date.now()
    for (let ref = this.queue.shift(); ref; ref = this.queue.shift()) {
      // Lets requests and other work run between threads that delete without touching the disk.
      await new Promise((resolve) => setImmediate(resolve))
      await this.one(ref, state)
      state.handled++
      if (Date.now() - announced >= ANNOUNCE_MS) {
        announced = Date.now()
        this.host.changed()
      }
    }
  }

  private async one(ref: ArchivedRef, state: ArchivedDeletion) {
    const check = async () => {
      const thread = this.host.thread(ref.id)
      if (thread?.status !== 'archived' || thread.archivedAt !== ref.archivedAt) throw new Stays(null)
      if (this.host.kept(ref.id)) throw new Stays('keep')
      if (this.host.working(ref.id)) throw new Stays('working')
      const unsaved = await this.host.unsaved(ref.id)
      if (unsaved) throw new Stays(unsaved)
    }
    try {
      // Deleted meanwhile, on this or another device: nothing to do or to report.
      if (!this.host.thread(ref.id)) return
      await check()
      await this.host.remove(ref.id, check)
      state.deleted++
    } catch (error) {
      const reason = error instanceof Stays ? error.reason : refusal(error)
      if (!(error instanceof Stays)) console.warn(`Deleting archived thread ${ref.id}:`, error)
      if (reason) state.kept[reason] = (state.kept[reason] ?? 0) + 1
      else state.left++
    }
  }
}
