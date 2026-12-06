import type { HostPressure } from '@ramu/shared/resources'

/** What admission reads about the host: its pressure, the work running now and how much may run at once. */
export interface AdmissionSources {
  /** Memory low or the processor saturated, each over two checks in a row; null while the host has room. */
  pressure(): HostPressure | null
  /** Agent turns in progress plus booted test devices, which hold as much memory as an agent or more. */
  running(): number
  /** "Agents running at once": the number the person chose, or this host's automatic one. */
  limit(): number
}

/** A start that waits for room, and the callers to tell when its turn comes. */
interface Entry {
  taskId: string
  wakes: (() => void)[]
  /** False once the start is no longer wanted (its goal paused, its thread gone); the entry then leaves the line. */
  valid: () => boolean
}

/** A turn given room is held for its caller this long, then given to the next in line if nobody took it. */
const GRANT_MS = 2 * 60_000
/**
 * A start that took its room counts as running this long, until its agent shows in the running count: without it the
 * next in line would be let through before the first one's agent had begun.
 */
const STARTING_MS = 20_000
/** How often the line is checked again while something waits, besides each resource check and turn ending. */
const PUMP_MS = 5000

/**
 * Admission for turns nobody started in that moment (routine runs, threads Ramu starts, parts of a split that follow
 * the ones they need, goal continuations): while the host is under pressure or already runs as much as it may, they
 * wait here in order instead of starting, and each starts by itself once there is room. Turns a person starts never
 * come through here. **Start now** lets one through at once.
 */
export class AdmissionQueue {
  private line: Entry[] = []
  /** Starts given room, by thread: when, and whether the caller took it. Each counts as running for a while. */
  private granted = new Map<string, { at: number; used: boolean }>()
  private timer?: ReturnType<typeof setInterval>

  constructor(
    private readonly sources: AdmissionSources,
    /** Told when a thread joins or leaves the line, so its card can say it is waiting for room. */
    private readonly changed: () => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  private hasRoom(): boolean {
    return !this.sources.pressure() && this.sources.running() + this.granted.size < this.sources.limit()
  }

  /**
   * Lets the thread's start through now, or puts it in line and returns false; `wake` is called when its turn comes,
   * and the caller then asks again. A thread asks once per start: asking again while in line only adds a wake.
   */
  enter(taskId: string, wake: () => void, valid: () => boolean = () => true): boolean {
    const grant = this.granted.get(taskId)
    if (grant && !grant.used) {
      grant.used = true
      grant.at = this.now()
      return true
    }
    const waiting = this.line.find((entry) => entry.taskId === taskId)
    if (waiting) {
      waiting.wakes.push(wake)
      waiting.valid = valid
      return false
    }
    this.prune()
    if (!this.line.length && this.hasRoom()) return true
    this.line.push({ taskId, wakes: [wake], valid })
    this.changed()
    this.schedule()
    return false
  }

  /** The same as `enter`, for a caller that can wait: resolves once the thread may start, or rejects on `signal`. */
  wait(taskId: string, signal?: AbortSignal, valid?: () => boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false
      const attempt = () => {
        if (settled) return
        if (signal?.aborted) {
          settled = true
          this.leave(taskId)
          reject(new Error('Stopped waiting for room.'))
        } else if (this.enter(taskId, attempt, valid)) {
          settled = true
          signal?.removeEventListener('abort', attempt)
          resolve()
        }
      }
      signal?.addEventListener('abort', attempt, { once: true })
      attempt()
    })
  }

  /** **Start now**: the person lets this start through ahead of the line and past the host's pressure. */
  startNow(taskId: string): boolean {
    // A start no longer wanted (its thread already running, finished or gone) leaves instead: pressing it again, or on
    // a card read before the thread started, never starts a second agent.
    this.prune()
    const index = this.line.findIndex((entry) => entry.taskId === taskId)
    if (index < 0) return false
    const [entry] = this.line.splice(index, 1)
    this.granted.set(taskId, { at: this.now(), used: false })
    this.changed()
    for (const wake of entry!.wakes) wake()
    return true
  }

  /** The start is no longer wanted (the thread was stopped, finished or deleted). */
  leave(taskId: string) {
    const before = this.line.length
    this.line = this.line.filter((entry) => entry.taskId !== taskId)
    this.granted.delete(taskId)
    if (this.line.length !== before) this.changed()
  }

  /** Whether this thread's start waits for room; one no longer wanted is not, even before the line is next pruned. */
  waiting(taskId: string): boolean {
    return this.line.some((entry) => entry.taskId === taskId && entry.valid())
  }

  /** Threads waiting for room, first in line first. */
  queued(): string[] {
    return this.line.map((entry) => entry.taskId)
  }

  private prune() {
    const kept = this.line.filter((entry) => entry.valid())
    if (kept.length === this.line.length) return
    this.line = kept
    this.changed()
  }

  /** Gives room to the first in line while there is some; called on each resource check and when a turn ends. */
  pump() {
    const now = this.now()
    for (const [taskId, grant] of this.granted)
      if (now - grant.at >= (grant.used ? STARTING_MS : GRANT_MS)) this.granted.delete(taskId)
    this.prune()
    const admitted: Entry[] = []
    while (this.line.length && this.hasRoom()) {
      const entry = this.line.shift()!
      this.granted.set(entry.taskId, { at: now, used: false })
      admitted.push(entry)
    }
    this.schedule()
    if (!admitted.length) return
    this.changed()
    // Woken callers ask again, which may pump again: only once the line is settled.
    for (const entry of admitted) for (const wake of entry.wakes) wake()
  }

  private schedule() {
    if (this.line.length && !this.timer) {
      this.timer = setInterval(() => this.pump(), PUMP_MS)
      this.timer.unref?.()
    } else if (!this.line.length && this.timer) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  stop() {
    clearInterval(this.timer)
    this.timer = undefined
  }
}
