type Timer = ReturnType<typeof setTimeout>

export interface ServiceWatchOptions {
  /** Starts the bundled service, or finds the one already running; throws when it could not. */
  start: () => Promise<unknown>
  /** The person stopped the service (Settings, `ramu stop`), so it stays stopped until they start it. */
  stoppedOnPurpose: () => boolean
  onError?: (error: unknown) => void
  baseDelayMs?: number
  maxDelayMs?: number
  /** How long a connection must hold before earlier failed starts stop lengthening the wait. */
  stableMs?: number
  setTimer?: (run: () => void, ms: number) => Timer
  clearTimer?: (timer: Timer) => void
}

/**
 * Brings this computer's service back while the app is open. When its connection drops for any reason other than the
 * person stopping it, the bundled service is started again, waiting longer after each start that does not hold. The
 * app holds the watch while it stops or restarts the service itself, and as it quits.
 */
export class ServiceWatch {
  private down = false
  private holds = 0
  private closed = false
  private starting = false
  private failures = 0
  private timer: Timer | null = null
  private stable: Timer | null = null
  private readonly base: number
  private readonly max: number
  private readonly setTimer: (run: () => void, ms: number) => Timer
  private readonly clearTimer: (timer: Timer) => void

  constructor(private readonly options: ServiceWatchOptions) {
    this.base = options.baseDelayMs ?? 1000
    this.max = options.maxDelayMs ?? 60_000
    this.setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms))
    this.clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer))
  }

  /** The service's connection, as its own event stream reports it. */
  observe(connected: boolean) {
    if (connected) {
      this.down = false
      this.cancel()
      if (!this.stable)
        this.stable = this.setTimer(() => {
          this.stable = null
          this.failures = 0
        }, this.options.stableMs ?? 60_000)
      return
    }
    this.down = true
    if (this.stable) this.clearTimer(this.stable)
    this.stable = null
    this.schedule()
  }

  /** Keeps the watch from starting the service until the returned function is called. */
  hold(): () => void {
    this.holds++
    this.cancel()
    let released = false
    return () => {
      if (released) return
      released = true
      this.holds--
      if (this.down) this.schedule()
    }
  }

  close() {
    this.closed = true
    this.cancel()
    if (this.stable) this.clearTimer(this.stable)
    this.stable = null
  }

  private schedule() {
    if (this.timer || this.starting || this.holds || this.closed) return
    const delay = Math.min(this.max, this.base * 2 ** this.failures)
    this.timer = this.setTimer(() => {
      this.timer = null
      void this.attempt()
    }, delay)
  }

  private cancel() {
    if (this.timer) this.clearTimer(this.timer)
    this.timer = null
  }

  private async attempt() {
    if (!this.down || this.holds || this.closed) return
    // Started again by the person, its next connection arms the watch again.
    if (this.options.stoppedOnPurpose()) return
    this.starting = true
    try {
      await this.options.start()
    } catch (error) {
      this.options.onError?.(error)
    } finally {
      this.starting = false
    }
    this.failures++
    if (this.down) this.schedule()
  }
}
