import { monitorEventLoopDelay, performance, PerformanceObserver } from 'node:perf_hooks'
import { NOTICEABLE_PAUSE_MS as PAUSE_MS, type ServiceResponsiveness } from '@ramu/shared/resources'

/** From this long a window may show "Reconnecting…", so the pause is logged in seconds as such. */
const LONG_PAUSE_MS = 5000
/** How often the loop's delay is read, and how many readings (about a minute) the summary covers. */
const EVERY_MS = 3000
const WINDOW = 20
/** How finely the loop's delay is measured: finer wakes the process more often for little more to see. */
const RESOLUTION_MS = 20
/** How often the main thread's processor time is noted, so a pause can be compared with what was used during it. */
const BEAT_MS = 100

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

/** The longest gap between two beats since the last reading, and the main thread's processor time within it. */
export type PauseCost = { gapMs: number; usedMs: number }
export type BeatMonitor = { read(): PauseCost | null; stop(): void }

/**
 * Notes the main thread's processor time ten times a second. A pause in which the thread hardly ran is the computer's:
 * other programs had the processors, or the disk was awaited. Null where Node cannot read one thread's time.
 */
function nodeBeats(everyMs: number): BeatMonitor {
  if (typeof process.threadCpuUsage !== 'function') return { read: () => null, stop: () => {} }
  const used = () => {
    const { user, system } = process.threadCpuUsage()
    return (user + system) / 1000
  }
  let at = performance.now()
  let cpu = used()
  let worst: PauseCost | null = null
  const beat = () => {
    const now = performance.now()
    const spent = used()
    if (!worst || now - at > worst.gapMs) worst = { gapMs: now - at, usedMs: spent - cpu }
    at = now
    cpu = spent
  }
  const timer = setInterval(beat, everyMs)
  timer.unref()
  return {
    read() {
      beat()
      const read = worst
      worst = null
      return read
    },
    stop: () => clearInterval(timer),
  }
}

/** Tells `held` about each garbage collection, which stops the service without any call being the cause. */
export function watchCollections(held: (what: string, ms: number) => void): () => void {
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) held('garbage collection', entry.duration)
  })
  observer.observe({ entryTypes: ['gc'] })
  return () => observer.disconnect()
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
    beats = nodeBeats(BEAT_MS),
  }: { now?: () => number; everyMs?: number; monitor?: LoopMonitor; beats?: BeatMonitor } = {},
): { summary(): ServiceResponsiveness | null; stop(): void } {
  const window = new LoopWindow()
  let last = now()
  const timer = setInterval(() => {
    const since = last
    last = now()
    const sample = monitor.read()
    const cost = beats.read()
    if (!sample) return
    window.add(sample)
    if (sample.maxMs < PAUSE_MS) return
    const running = calls.list()
    const ended = calls.endedSince(since)
    const holding = calls.heldSince?.(since) ?? []
    const pause =
      sample.maxMs >= LONG_PAUSE_MS ? `${(sample.maxMs / 1000).toFixed(1)} s` : `${Math.round(sample.maxMs)} ms`
    // The beat that saw this pause, not a shorter gap from another moment.
    const used = cost && cost.gapMs >= sample.maxMs / 2 ? Math.round(cost.usedMs) : null
    const computers = used !== null && used < sample.maxMs / 2
    log(
      (computers ? `The computer kept the service waiting for ${pause}.` : `The service paused for ${pause}.`) +
        (used === null ? '' : ` Processor time used: ${used} ms.`) +
        ` Calls running: ${running.length ? running.join(', ') : 'none'}.` +
        (ended.length ? ` Slow calls that ended: ${ended.join(', ')}.` : '') +
        (holding.length ? ` Held the service: ${holding.join(', ')}.` : ''),
    )
  }, everyMs)
  timer.unref()
  return {
    summary: () => window.summary(),
    stop: () => {
      clearInterval(timer)
      monitor.stop()
      beats.stop()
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
