/**
 * Runs background work soon after something it cares about happens (a wake, coalesced over `settleMs`) and at least
 * every `sweepMs` as a safety net, instead of on the host's frequent timer. A wake while the work runs runs it once more
 * after, so nothing a wake reported is missed.
 */
export class WakeSweep {
  private readonly sweep: ReturnType<typeof setInterval>
  private timer: ReturnType<typeof setTimeout> | undefined
  private running: Promise<void> | null = null
  private again = false
  private stopped = false

  constructor(
    private readonly work: () => Promise<void>,
    private readonly settleMs = 1_000,
    sweepMs = 60_000,
  ) {
    this.sweep = setInterval(() => this.run(), sweepMs)
    this.sweep.unref?.()
  }

  wake(): void {
    if (this.stopped || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.run()
    }, this.settleMs)
    this.timer.unref?.()
  }

  private run(): void {
    if (this.stopped) return
    if (this.running) {
      this.again = true
      return
    }
    this.running = this.work()
      .catch((error: unknown) => console.error('Background work:', error))
      .finally(() => {
        this.running = null
        if (this.again) {
          this.again = false
          this.run()
        }
      })
  }

  stop(): void {
    this.stopped = true
    clearInterval(this.sweep)
    clearTimeout(this.timer)
  }
}
