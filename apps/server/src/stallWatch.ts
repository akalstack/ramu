import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { NOTICEABLE_PAUSE_MS as PAUSE_MS, type ServiceResponsiveness } from '@ramu/shared/resources'

/** From this long a window may show "Reconnecting…", so the pause is logged in seconds as such. */
const LONG_PAUSE_MS = 5000
/** How often the loop's delay is read, and how many readings (about a minute) the summary covers. */
const EVERY_MS = 3000
const WINDOW = 20
/** How finely the loop's delay is measured: finer wakes the process more often for little more to see. */
const RESOLUTION_MS = 20

/** A pause this long, in this many of the last minute's intervals, counts as the service being held up for good. */
export const SUSTAINED_PAUSE_MS = 1000
export const SUSTAINED_PAUSES = 3

/** One interval of the main loop: how late it ran, in milliseconds, and the share of the time it was busy. */
export type LoopSample = ServiceResponsiveness

/** Reads the loop over the interval since the last reading; null when it saw nothing. */
export type LoopMonitor = { read(): LoopSample | null; stop(): void }

/** The loop's delay from `perf_hooks`, read and reset each interval, beside its utilization over the same interval. */
function nodeMonitor(resolutionMs: number): LoopMonitor {
  const delay = monitorEventLoopDelay({ resolution: resolutionMs })
  delay.enable()
  let last = performance.eventLoopUtilization()
  return {
    read() {
      const busy = performance.eventLoopUtilization(last)
      last = performance.eventLoopUtilization()
      if (!delay.count) return null
      const sample = {
        p50Ms: delay.percentile(50) / 1e6,
        p99Ms: delay.percentile(99) / 1e6,
        maxMs: delay.max / 1e6,
        utilization: busy.utilization,
      }
      delay.reset()
      return sample
    },
    stop: () => delay.disable(),
  }
}

/**
 * The last readings of the loop, summed up for Resources. Intervals' histograms cannot be merged once read, so the
 * p50 is the median of the intervals' medians and the p99 the worst interval's, which can overstate but never hides a
 * slow minute.
 */
export class LoopWindow {
  private samples: LoopSample[] = []

  constructor(private readonly size = WINDOW) {}

  add(sample: LoopSample): void {
    this.samples.push(sample)
    if (this.samples.length > this.size) this.samples.shift()
  }

  /**
   * Whether the service kept pausing: at least `SUSTAINED_PAUSES` of the last minute's intervals each held a pause
   * of a second or more. One long pause is an accident; several in a minute is a host with more work than it takes.
   */
  sustained(): boolean {
    return this.samples.filter((sample) => sample.maxMs >= SUSTAINED_PAUSE_MS).length >= SUSTAINED_PAUSES
  }

  summary(): ServiceResponsiveness | null {
    if (!this.samples.length) return null
    const medians = this.samples.map((sample) => sample.p50Ms).sort((a, b) => a - b)
    const round = (ms: number) => Math.round(ms * 10) / 10
    return {
      p50Ms: round(medians[Math.floor((medians.length - 1) / 2)]!),
      p99Ms: round(Math.max(...this.samples.map((sample) => sample.p99Ms))),
      maxMs: round(Math.max(...this.samples.map((sample) => sample.maxMs))),
      utilization:
        Math.round((this.samples.reduce((sum, sample) => sum + sample.utilization, 0) / this.samples.length) * 100) /
        100,
    }
  }
}

/**
 * Measures how promptly the service answers: reads the main loop's delay every few seconds, keeps about a minute of
 * readings for Resources, and logs each pause long enough for a window to notice with the calls that were running and
 * the slow ones that had just ended, so a window that waited can be traced to what held the service.
 */
export function watchResponsiveness(
  calls: Pick<RunningCalls, 'list' | 'endedSince'> & Partial<Pick<RunningCalls, 'heldSince'>>,
  log: (message: string) => void,
  {
    now = Date.now,
    everyMs = EVERY_MS,
    monitor = nodeMonitor(RESOLUTION_MS),
  }: { now?: () => number; everyMs?: number; monitor?: LoopMonitor } = {},
): { summary(): ServiceResponsiveness | null; sustained(): boolean; stop(): void } {
  const window = new LoopWindow()
  let last = now()
  const timer = setInterval(() => {
    const since = last
    last = now()
    const sample = monitor.read()
    if (!sample) return
    window.add(sample)
    if (sample.maxMs < PAUSE_MS) return
    const running = calls.list()
    const ended = calls.endedSince(since)
    const holding = calls.heldSince?.(since) ?? []
    const pause =
      sample.maxMs >= LONG_PAUSE_MS ? `${(sample.maxMs / 1000).toFixed(1)} s` : `${Math.round(sample.maxMs)} ms`
    log(
      `The service paused for ${pause}. Calls running: ${running.length ? running.join(', ') : 'none'}.` +
        (ended.length ? ` Slow calls that ended: ${ended.join(', ')}.` : '') +
        (holding.length ? ` Held the service: ${holding.join(', ')}.` : ''),
    )
  }, everyMs)
  timer.unref()
  return {
    summary: () => window.summary(),
    sustained: () => window.sustained(),
    stop: () => {
      clearInterval(timer)
      monitor.stop()
    },
  }
}

/** Calls in progress, oldest first, by method and how long each has run, and the slow ones that ended lately. */
export class RunningCalls {
  private readonly calls = new Map<number, { method: string; at: number }>()
  private ended: { method: string; ms: number; at: number }[] = []
  private holds: { what: string; ms: number; at: number }[] = []
  private next = 0

  constructor(private readonly now: () => number = Date.now) {}

  start(method: string): () => void {
    const id = this.next++
    const call = { method: method.slice(0, 100), at: this.now() }
    this.calls.set(id, call)
    return () => {
      if (!this.calls.delete(id)) return
      const at = this.now()
      if (at - call.at < PAUSE_MS) return
      this.ended.push({ method: call.method, ms: at - call.at, at })
      if (this.ended.length > 10) this.ended.shift()
    }
  }

  list(limit = 10): string[] {
    const at = this.now()
    return [...this.calls.values()]
      .slice(0, limit)
      .map((call) => `${call.method} (${((at - call.at) / 1000).toFixed(1)} s)`)
  }

  /**
   * A call kept the service busy this long without letting anything else run. Unlike a call that only waited on a
   * command, this is the pause itself, so it is what the log names as the cause.
   */
  held(what: string, ms: number): void {
    if (ms < PAUSE_MS / 2) return
    this.holds.push({ what: what.slice(0, 100), ms, at: this.now() })
    if (this.holds.length > 20) this.holds.shift()
  }

  /** What kept the service busy since `at`, the longest first. */
  heldSince(at: number): string[] {
    return this.holds
      .filter((hold) => hold.at >= at)
      .sort((a, b) => b.ms - a.ms)
      .map((hold) => `${hold.what} (${Math.round(hold.ms)} ms)`)
  }

  /** Calls that took long enough to be a pause and ended after `at`. */
  endedSince(at: number): string[] {
    return this.ended.filter((call) => call.at >= at).map((call) => `${call.method} (${(call.ms / 1000).toFixed(1)} s)`)
  }
}
