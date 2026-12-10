import type { HostPressure } from '@ramu/shared/resources'
import type { AgentSessionInfo } from '@ramu/shared/types'

/** What admission reads about the host: its pressure, the work running now and how much may run at once. */
export interface AdmissionSources {
  /**
   * Memory low or the processor saturated, each over two checks in a row, or the disk nearly full; null while the host
   * has room.
   */
  pressure(): HostPressure | null
  /** `agentsAtWork` plus booted test devices, which hold as much memory as an agent or more. */
  running(): number
  /** "Agents running at once": the number the person chose, or this host's automatic one. */
  limit(): number
  /**
   * The last minute's load average per core while the CPU is busy too, or null: a load from processes waiting on disk
   * does not space out starts.
   */
  loadPerCore?(): number | null
  /** A start has to wait for memory: idle work gives back what it holds before the start waits long. */
  makeRoom?(): void
}

/**
 * The agents that count against **Agents running at once**: each thread's own agent while it starts or works on a turn,
 * not its helpers, and never a chat app conversation's thread. An agent resting between turns, or waiting on the person,
 * holds no slot. A conversation's thread is the person talking with Ramu from a chat app: its turns read, plan and
 * start threads, and the threads it starts count for themselves, so counting it too would let it hold back the very
 * work it hands out. Memory pressure still holds unattended work if it ever grows heavy.
 */
export function agentsAtWork(
  sessions: readonly Pick<AgentSessionInfo, 'parentId' | 'state' | 'taskId'>[],
  inConversation: (taskId: string) => boolean,
): number {
  return sessions.filter(
    (session) =>
      !session.parentId && ['starting', 'running'].includes(session.state) && !inConversation(session.taskId),
  ).length
}

/**
 * How a start was let through: the line gave it room, or the person chose **Start now**. A start that went ahead by
 * itself tells whoever launched it; one the person pushed through needs no note.
 */
export type Admitted = 'room' | 'start-now'

/**
 * `requested`: a turn answering the person's latest message asked for it, so it goes ahead of unattended work and only
 * low memory holds it. `unattended`: nobody asked just now (a routine, a goal continuation, a watcher's follow-up), so
 * the agent limit and a saturated processor hold it too.
 */
export type AdmissionClass = 'requested' | 'unattended'

/** A start that waits for room, and the callers to tell when its turn comes. */
interface Entry {
  taskId: string
  wakes: ((how: Admitted) => void)[]
  /** False once the start is no longer wanted (its goal paused, its thread gone); the entry then leaves the line. */
  valid: () => boolean
  kind: AdmissionClass
  /** When it joined the line. */
  since: number
  /**
   * Its place within its class, lowest first: when it first joined, unless the person moved it. Kept with a parked start
   * so it comes back to the same place after a restart or an Undo.
   */
  order: number
}

/** Why a start waits, and its place in line, for the card and notice that say so. */
export interface AdmissionWait {
  /** First in line is 1. */
  position: number
  /**
   * As many agents run as may (`running` of `limit`), the host is low on memory, its processor is saturated, or its
   * disk is nearly full.
   */
  why: 'agents' | 'memory' | 'processor' | 'disk'
  running: number
  limit: number
}

let lastOrder = 0
/**
 * A new place at the end of the line: the time it joined, made unique so two starts in the same millisecond still have
 * a place between them to move to. Parked starts keep theirs across restarts.
 */
export function lineOrder(now = Date.now()): number {
  return (lastOrder = Math.max(lastOrder + 1, now))
}

/** Requested starts first, then unattended ones, each in its kept order. */
const rank = (a: Entry, b: Entry) => (a.kind === b.kind ? a.order - b.order : a.kind === 'requested' ? -1 : 1)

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
 * A start held only by a busy processor goes ahead after this long: much of that load is the running agents' own builds
 * and tests, which can keep the processor saturated for as long as they work. Low memory and a full count still hold it.
 */
export const PROCESSOR_WAIT_MS = 20 * 60_000
/**
 * While the load is above the host's cores, starts leave the line one at a time, this far apart, whatever their class:
 * a whole line let in at once (several parts the person asked for, or every start held by a busy processor reaching
 * its wait together) is what saturates a host for good.
 */
export const LOADED_SPACING_MS = 60_000
/**
 * Admission for turns nobody started in that moment (routine runs, threads a watcher or an agent starts on its own,
 * parts of a split that follow the ones they need, goal continuations), and for threads an agent starts because the
 * person just asked: while the host is under pressure or already runs as much as it may, they wait here instead of
 * starting, and each starts by itself once there is room. Requested starts go first and only low memory holds them;
 * within each class, first come, first served. While the load is above the cores, every start, requested or not, leaves
 * the line one at a time, `LOADED_SPACING_MS` apart. Turns a person starts themselves never come through here. **Start now**
 * lets one through at once.
 */
export class AdmissionQueue {
  private line: Entry[] = []
  /** Starts given room, by thread: when, and whether the caller took it. Each counts as running for a while. */
  private granted = new Map<string, { at: number; used: boolean }>()
  private timer?: ReturnType<typeof setInterval>
  /** When the last start was let through while the host was loaded beyond its cores. */
  private lastLoaded = -Infinity

  constructor(
    private readonly sources: AdmissionSources,
    /** Told when a thread joins or leaves the line, so its card can say it is waiting for room. */
    private readonly changed: () => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  private running(): number {
    return this.sources.running() + this.granted.size
  }

  private loaded(): boolean {
    return (this.sources.loadPerCore?.() ?? 0) > 1
  }

  /**
   * Whether the host is under heavy load: memory or processor pressure, or more runnable work than cores. Optional work,
   * such as a goal's quick check, is left out then rather than piled on.
   */
  heavyLoad(): boolean {
    return !!this.sources.pressure() || this.loaded()
  }

  /** Whether a start of this class, waiting since `since`, may go now. */
  private fits(kind: AdmissionClass, since: number): boolean {
    const pressure = this.sources.pressure()
    if (pressure?.memory) return false
    if (this.loaded() && this.now() - this.lastLoaded < LOADED_SPACING_MS) return false
    if (kind === 'requested') return true
    // A nearly full disk holds work nobody asked for just now: one more install or build could fill it.
    if (pressure?.disk) return false
    if (this.running() >= this.sources.limit()) return false
    return !pressure?.cpu || this.now() - since >= PROCESSOR_WAIT_MS
  }

  /** A start goes ahead; on a loaded host the next one waits its spacing. */
  private admit(taskId: string, used: boolean, now: number) {
    this.granted.set(taskId, { at: now, used })
    if (this.loaded()) this.lastLoaded = now
  }

  /**
   * Lets the thread's start through now, or puts it in line and returns false; `wake` is called when its turn comes,
   * and the caller then asks again. A thread asks once per start: asking again while in line only adds a wake.
   */
  enter(
    taskId: string,
    wake: (how: Admitted) => void,
    valid: () => boolean = () => true,
    kind: AdmissionClass = 'unattended',
    order?: number,
  ): boolean {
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
    const now = this.now()
    // Nothing of its class or above waits ahead of it: a requested start passes unattended ones already in line.
    const ahead = this.line.some((entry) => kind === 'unattended' || entry.kind === 'requested')
    if (!ahead && this.fits(kind, now)) {
      this.admit(taskId, true, now)
      return true
    }
    const entry: Entry = { taskId, wakes: [wake], valid, kind, since: now, order: order ?? lineOrder(now) }
    const at = this.line.findIndex((other) => rank(entry, other) < 0)
    if (at < 0) this.line.push(entry)
    else this.line.splice(at, 0, entry)
    if (this.sources.pressure()?.memory) this.sources.makeRoom?.()
    this.changed()
    this.schedule()
    return false
  }

  /** The same as `enter`, for a caller that can wait: resolves once the thread may start, or rejects on `signal`. */
  wait(taskId: string, signal?: AbortSignal, valid?: () => boolean, kind?: AdmissionClass): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false
      const attempt = () => {
        if (settled) return
        if (signal?.aborted) {
          settled = true
          this.leave(taskId)
          reject(new Error('Stopped waiting for room.'))
        } else if (this.enter(taskId, attempt, valid, kind)) {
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
    for (const wake of entry!.wakes) wake('start-now')
    return true
  }

  /**
   * The person moves a waiting start one place up, or to the front of the starts of its class (a start the person asked
   * for always stays ahead of unattended work). Returns its new order for the caller to keep, or null when it does not
   * wait or is already first.
   */
  move(taskId: string, to: 'up' | 'front'): number | null {
    this.prune()
    const entry = this.line.find((other) => other.taskId === taskId)
    if (!entry) return null
    const peers = this.line.filter((other) => other.kind === entry.kind)
    const at = peers.indexOf(entry)
    if (at === 0) return null
    // Up goes between the two ahead of it, so nothing else changes place.
    entry.order = to === 'front' || at === 1 ? peers[0]!.order - 1 : (peers[at - 2]!.order + peers[at - 1]!.order) / 2
    this.line.sort(rank)
    this.changed()
    return entry.order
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

  /** Why this thread's start waits and where it is in line, or null when it does not wait. */
  waitOf(taskId: string): AdmissionWait | null {
    const index = this.line.findIndex((entry) => entry.taskId === taskId && entry.valid())
    if (index < 0) return null
    const entry = this.line[index]!
    const pressure = this.sources.pressure()
    const running = this.running()
    const limit = this.sources.limit()
    // A full host says so first, for unattended work: it is the reason the person can change, in Settings.
    const spaced = this.loaded() && this.now() - this.lastLoaded < LOADED_SPACING_MS
    const why =
      entry.kind === 'requested'
        ? pressure?.memory || !spaced
          ? 'memory'
          : 'processor'
        : running >= limit || (!pressure && !spaced)
          ? 'agents'
          : pressure?.memory
            ? 'memory'
            : pressure?.disk
              ? 'disk'
              : 'processor'
    const ahead = this.line.slice(0, index).filter((other) => other.valid()).length
    // Heavy commands and dev servers weigh half an agent each; the card counts whole agents.
    return { position: ahead + 1, why, running: Math.floor(running), limit }
  }

  /**
   * How many more agents could start here right now, after the threads already waiting: none under pressure. A paired
   * host reads it to see whether work waiting there could run here instead.
   */
  spare(): number {
    if (this.sources.pressure()) return 0
    const waiting = this.line.filter((entry) => entry.valid()).length
    return Math.max(0, Math.floor(this.sources.limit() - this.running()) - waiting)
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
    // In order: requested starts first, then unattended ones, each class first come, first served.
    while (this.line.length && this.fits(this.line[0]!.kind, this.line[0]!.since)) {
      const entry = this.line.shift()!
      this.admit(entry.taskId, false, now)
      admitted.push(entry)
    }
    this.schedule()
    if (!admitted.length) return
    this.changed()
    // Woken callers ask again, which may pump again: only once the line is settled.
    for (const entry of admitted) for (const wake of entry.wakes) wake('room')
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
