/** How often the clock is read. */
const INTERVAL_MS = 30_000
/** A read this much later than due means the host was asleep, not merely busy. */
const SLEPT_AFTER_MS = 2 * 60_000

/**
 * Notices that the host slept. The service hears nothing from the system when the Mac sleeps; its timers simply stop
 * and fire late once it wakes. A read of the clock that comes far later than its timer was due is that gap, which is
 * then recorded on the work it interrupted and its timers re-armed, so nothing waits on a timer that slept through.
 */
export class SleepWatch {
  private last: number | null = null
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly woke: (from: number, to: number) => void,
    private readonly now: () => number = Date.now,
  ) {}

  start(): void {
    this.last = this.now()
    this.timer ??= setInterval(() => this.tick(), INTERVAL_MS)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** One read of the clock; exposed so tests can move time themselves. */
  tick(): void {
    const now = this.now()
    const last = this.last
    this.last = now
    if (last !== null && now - last > INTERVAL_MS + SLEPT_AFTER_MS) this.woke(last, now)
  }
}
