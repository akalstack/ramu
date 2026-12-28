interface Run {
  promise: Promise<unknown>
  /** What had changed on the host when this read left; null while it still waits. */
  sentAt: number | null
  callers: number
  stop: AbortController
  /** The one read that follows this one, for callers who asked after something changed. */
  next: Run | null
}
export interface LeaveSignals {
  signal?: AbortSignal
  /** Leaves only while the read still waits; one already sent is let finish, so its answer can be kept. */
  unsent?: AbortSignal
}
export interface ReadStart {
  signal: AbortSignal
  sent(): void
}

/**
 * One read for everyone asking a host the same thing. A read still waiting, or sent and nothing changed since, answers
 * every caller. When something changed after it left, its answer may be old, so those callers share a single read that
 * starts when it ends: however often a list is asked for, a host has at most one running and one after it.
 */
export class SharedReads {
  private readonly runs = new Map<string, Run>()
  private changes = 0

  /** Something on the host changed, so a read already sent may answer with what was there before. */
  changed() {
    this.changes++
  }

  read(key: string, start: (run: ReadStart) => Promise<unknown>, leave: LeaveSignals = {}): Promise<unknown> {
    const held = this.runs.get(key)
    if (!held) return this.join(key, this.begin(key, start), leave)
    if (held.sentAt === null || held.sentAt === this.changes) return this.join(key, held, leave)
    if (!held.next || held.next.stop.signal.aborted) held.next = this.begin(key, start, held)
    return this.join(key, held.next, leave)
  }

  private begin(key: string, start: (run: ReadStart) => Promise<unknown>, after?: Run): Run {
    const stop = new AbortController()
    const run: Run = { promise: Promise.resolve(), sentAt: null, callers: 0, stop, next: null }
    const go = () => {
      if (stop.signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
      this.runs.set(key, run)
      return start({ signal: stop.signal, sent: () => (run.sentAt = this.changes) })
    }
    if (after) run.promise = after.promise.then(go, go)
    else run.promise = go()
    const ended = () => {
      if (this.runs.get(key) === run) this.runs.delete(key)
    }
    run.promise.then(ended, ended)
    return run
  }

  /** Each caller may leave on its own; the read itself is given up only once nobody waits for it. */
  private join(key: string, run: Run, { signal, unsent }: LeaveSignals): Promise<unknown> {
    run.callers++
    if (!signal && !unsent) return run.promise
    return new Promise((resolve, reject) => {
      let left = false
      const leave = () => {
        if (left) return
        left = true
        if (--run.callers === 0) {
          // Given up: whoever asks next starts a new one instead of joining this.
          if (this.runs.get(key) === run) this.runs.delete(key)
          run.stop.abort()
        }
        reject(new DOMException('Aborted', 'AbortError'))
      }
      const leaveUnsent = () => {
        if (run.sentAt === null) leave()
      }
      if (signal?.aborted) return leave()
      if (unsent?.aborted) leaveUnsent()
      signal?.addEventListener('abort', leave, { once: true })
      unsent?.addEventListener('abort', leaveUnsent, { once: true })
      void run.promise.then(resolve, reject).finally(() => {
        signal?.removeEventListener('abort', leave)
        unsent?.removeEventListener('abort', leaveUnsent)
      })
    })
  }
}
