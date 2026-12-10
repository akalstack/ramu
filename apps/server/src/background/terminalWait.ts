// Lets `ramu thread status --wait` hear a thread settle as it happens, instead of asking every few seconds.

/** Whether a terminal waiting on a thread is done waiting: the thread finished, failed or stopped. */
export const settledForTerminal = (state: string) =>
  !['running', 'starting', 'needs-input', 'not started'].includes(state)

/** Callers waiting for the next agent state change on this host; each reads the thread it waits on again. */
export class StateWaits {
  private readonly waiters = new Set<() => void>()

  /** Resolves at the next state change, or after `ms`, whichever comes first. */
  next(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const wake = () => {
        clearTimeout(timer)
        this.waiters.delete(wake)
        resolve()
      }
      const timer = setTimeout(wake, ms)
      timer.unref?.()
      this.waiters.add(wake)
    })
  }

  changed(): void {
    for (const wake of [...this.waiters]) wake()
  }
}
