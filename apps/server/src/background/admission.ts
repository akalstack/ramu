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
  /** The threads whose own agent starts or works on a turn now, so the line knows which of its starts are over. */
  working?(): readonly string[]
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
  return threadsAtWork(sessions, inConversation).length
}

/** The threads of the agents `agentsAtWork` counts, one entry for each agent. */
export function threadsAtWork(
  sessions: readonly Pick<AgentSessionInfo, 'parentId' | 'state' | 'taskId'>[],
  inConversation: (taskId: string) => boolean,
): string[] {
  return sessions
    .filter(
      (session) =>
        !session.parentId && ['starting', 'running'].includes(session.state) && !inConversation(session.taskId),
    )
    .map((session) => session.taskId)
}

/**
 * How a start was let through: the line gave it room, or the person chose **Start now**. A start that went ahead by
 * itself tells whoever launched it; one the person pushed through needs no note.
 */
export type Admitted = 'room' | 'start-now'

/**
 * `delegated`: an agent starts a thread for the person, in a turn answering their latest message. It counts against
 * the agent limit like any other start, so one message that leads to eight threads runs as many as the host allows and
 * the rest wait in line; it goes ahead of unattended work, and a busy processor or a nearly full disk does not hold it.
 * `unattended`: nobody asked just now (a routine, a goal continuation, a watcher's follow-up), so those hold it too.
 * A turn the person starts themselves (Send in a thread, New thread, Start on a card) never comes through the line.
 */
export type AdmissionClass = 'delegated' | 'unattended'

/** A start that waits for room, and the callers to tell when its turn comes. */
interface Entry {
  taskId: string
  /**
   * The callers to wake, each with whether it still wants the start: a thread may wait for several things at once (its
   * goal and a message), and leaves the line only once none of them does (goal paused, message taken back, thread gone).
   */
  callers: Map<(how: Admitted) => void, () => boolean>
  kind: AdmissionClass
  /** When it joined the line. */
  since: number
  /**
   * Its place within its class, lowest first: when it first joined, unless the person moved it. Kept with a parked start
   * so it comes back to the same place after a restart or an Undo.
   */
  order: number
}

const wanted = (entry: Entry) => [...entry.callers.values()].some((valid) => valid())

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
  /** When this thread joined the line, in epoch milliseconds. */
  since: number
}

let lastOrder = 0
/**
 * A new place at the end of the line: the time it joined, made unique so two starts in the same millisecond still have
 * a place between them to move to. Parked starts keep theirs across restarts.
 */
export function lineOrder(now = Date.now()): number {
  return (lastOrder = Math.max(lastOrder + 1, now))
}

/**
 * Unattended work that has waited this long takes its place among the delegated starts, by when it joined: a person
 * who keeps asking for threads would otherwise keep a routine or a goal waiting for as long as they work.
 */
export const OVERTAKEN_MS = 15 * 60_000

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
 * starting, and each starts by itself once there is room. Delegated starts go first; within each class, first come,
 * first served, so the threads of one request start in the order they were asked for. While the load is above the
 * cores, every start leaves the line one at a time, `LOADED_SPACING_MS` apart. Work handed to a resting thread by
 * another agent's message, and turns resumed after a restart or a usage limit, wait here too.
 *
 * Turns a person starts themselves never come through here, nor does a thread picking up its own results (a started
 * thread's report, a finished command, what Ramu noticed for it): that closes work already under way, and one that
 * needs the person must not sit in a line. Nothing running is stopped when the limit drops. Both are how more can run
 * than the limit. **Start now** lets one through at once.
 */
export class AdmissionQueue {
  private line: Entry[] = []
  /** Starts given room, by thread: when, and whether the caller took it. Each counts as running for a while. */
  private granted = new Map<string, { at: number; used: boolean }>()
  private timer?: ReturnType<typeof setInterval>
  /** When the last start was let through while the host was loaded beyond its cores. */
  private lastLoaded = -Infinity
  /** Threads whose work running now the line let through; one the person started or pushed through is not here. */
  private viaLine = new Map<string, AdmissionClass>()
  /** When the person last pressed Start now on a waiting start, the latest few, for suggesting Automatic. */
  private pushedAt: number[] = []

  constructor(
    private readonly sources: AdmissionSources,
    /** Told when a thread joins or leaves the line, so its card can say it is waiting for room. */
    private readonly changed: () => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  private pruneGrants(now = this.now()) {
    const working = this.sources.working?.()
    for (const [taskId, grant] of this.granted) {
      if (now - grant.at >= (grant.used ? STARTING_MS : GRANT_MS)) {
        this.granted.delete(taskId)
      } else if (grant.used && working?.includes(taskId)) {
        // Once the thread appears in working(), sources.running() already counts it; keeping the grant would
        // double-count it for STARTING_MS and block waiting starts.
        this.granted.delete(taskId)
      }
    }
  }

  private running(): number {
    this.pruneGrants()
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

  /** Delegated starts go first, with unattended ones that have waited long among them; each in its kept order. */
  private first(entry: Entry, now = this.now()): boolean {
    return entry.kind === 'delegated' || now - entry.since >= OVERTAKEN_MS
  }

  private sort() {
    const now = this.now()
    this.line.sort((a, b) => {
      const [aFirst, bFirst] = [this.first(a, now), this.first(b, now)]
      return aFirst === bFirst ? a.order - b.order : aFirst ? -1 : 1
    })
  }

  /** Whether a start of this class, waiting since `since`, may go now. */
  private fits(kind: AdmissionClass, since: number): boolean {
    const pressure = this.sources.pressure()
    if (pressure?.memory) return false
    if (this.loaded() && this.now() - this.lastLoaded < LOADED_SPACING_MS) return false
    if (this.running() >= this.sources.limit()) return false
    if (kind === 'delegated') return true
    // A nearly full disk holds work nobody asked for just now: one more install or build could fill it.
    if (pressure?.disk) return false
    return !pressure?.cpu || this.now() - since >= PROCESSOR_WAIT_MS
  }

  /** A start goes ahead; on a loaded host the next one waits its spacing. */
  private admit(taskId: string, kind: AdmissionClass, used: boolean, now: number) {
    this.granted.set(taskId, { at: now, used })
    this.viaLine.set(taskId, kind)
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
      waiting.callers.set(wake, valid)
      if (kind === 'delegated' && waiting.kind !== kind) {
        waiting.kind = kind
        this.sort()
      }
      return false
    }
    this.prune()
    const now = this.now()
    // Nothing that goes before it waits: a delegated start passes the unattended ones that joined the line lately.
    const ahead = this.line.some((entry) => kind === 'unattended' || this.first(entry, now))
    if (!ahead && this.fits(kind, now)) {
      this.admit(taskId, kind, true, now)
      return true
    }
    this.line.push({ taskId, callers: new Map([[wake, valid]]), kind, since: now, order: order ?? lineOrder(now) })
    this.sort()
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
    this.pushedAt = [...this.pushedAt.slice(-9), this.now()]
    this.viaLine.delete(taskId)
    this.changed()
    for (const wake of entry!.callers.keys()) wake('start-now')
    return true
  }

  /**
   * The person moves a waiting start one place up, or to the front of the starts of its class (a thread an agent
   * started for the person stays ahead of unattended work). Returns its new order for the caller to keep, or null when
   * it does not wait or is already first.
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
    this.sort()
    this.changed()
    return entry.order
  }

  /** The start is no longer wanted (the thread was stopped, finished or deleted). */
  leave(taskId: string) {
    const before = this.line.length
    this.line = this.line.filter((entry) => entry.taskId !== taskId)
    const freed = this.granted.delete(taskId)
    this.viaLine.delete(taskId)
    this.schedule()
    if (freed && this.line.length) this.pump()
    else if (this.line.length !== before) this.changed()
  }

  /** Whether this thread's start waits for room; one no longer wanted is not, even before the line is next pruned. */
  waiting(taskId: string): boolean {
    return this.line.some((entry) => entry.taskId === taskId && wanted(entry))
  }

  /** Why this thread's start waits and where it is in line, or null when it does not wait. */
  waitOf(taskId: string): AdmissionWait | null {
    const index = this.line.findIndex((entry) => entry.taskId === taskId && wanted(entry))
    if (index < 0) return null
    const entry = this.line[index]!
    const pressure = this.sources.pressure()
    const running = this.running()
    const limit = this.sources.limit()
    // A full host says so first: it is the reason the person can change, in Settings.
    const spaced = this.loaded() && this.now() - this.lastLoaded < LOADED_SPACING_MS
    const why =
      running >= limit || (!pressure && !spaced)
        ? 'agents'
        : pressure?.memory
          ? 'memory'
          : pressure?.disk && entry.kind === 'unattended'
            ? 'disk'
            : 'processor'
    const ahead = this.line.slice(0, index).filter(wanted).length
    // Heavy commands and dev servers weigh half an agent each; the card counts whole agents.
    return { position: ahead + 1, why, running: Math.floor(running), limit, since: entry.since }
  }

  /**
   * How many more agents could start here right now, after the threads already waiting: none under pressure. A paired
   * host reads it to see whether work waiting there could run here instead.
   */
  spare(): number {
    if (this.sources.pressure()) return 0
    const waiting = this.line.filter(wanted).length
    return Math.max(0, Math.floor(this.sources.limit() - this.running()) - waiting)
  }

  /** When the person pressed Start now on a waiting start lately, oldest first. */
  startNowTimes(): readonly number[] {
    return this.pushedAt
  }

  /** Threads waiting for room, first in line first. */
  queued(): string[] {
    return this.line.map((entry) => entry.taskId)
  }

  /**
   * How many of the agents at work the line did not let through: turns the person started themselves or pushed through
   * with Start now, and threads picking up their own reports or finished commands. With a limit lowered while they ran,
   * they are why more can run than it allows.
   */
  startedByPerson(working: readonly string[]): number {
    return working.filter((taskId) => !this.viaLine.has(taskId)).length
  }

  /** How the line let a thread's turn through; null for a turn the person started or pushed through. */
  classOf(taskId: string): AdmissionClass | null {
    return this.viaLine.get(taskId) ?? null
  }

  private prune() {
    const kept = this.line.filter(wanted)
    if (kept.length === this.line.length) return
    this.line = kept
    this.changed()
  }

  /** Gives room to the first in line while there is some; called on each resource check and when a turn ends. */
  pump() {
    const now = this.now()
    this.pruneGrants(now)
    // A thread whose turn ended is no longer the line's: its next turn may be one the person starts.
    const working = this.sources.working?.()
    if (working)
      for (const taskId of this.viaLine.keys())
        if (!working.includes(taskId) && !this.granted.has(taskId)) this.viaLine.delete(taskId)
    this.prune()
    // Unattended work that has waited long moves up among the delegated starts.
    this.sort()
    const admitted: Entry[] = []
    // In order: delegated starts first, then unattended ones, each class first come, first served. Skip an overtaken
    // unattended entry blocked only by disk/CPU pressure so it cannot head-of-line block delegated starts behind it.
    for (let index = 0; index < this.line.length;) {
      const entry = this.line[index]!
      if (this.fits(entry.kind, entry.since)) {
        this.line.splice(index, 1)
        this.admit(entry.taskId, entry.kind, false, now)
        admitted.push(entry)
        continue
      }
      // Global blockers (memory, full count, loaded spacing) stop every entry behind this one too.
      const pressure = this.sources.pressure()
      if (
        pressure?.memory ||
        this.running() >= this.sources.limit() ||
        (this.loaded() && now - this.lastLoaded < LOADED_SPACING_MS)
      )
        break
      index += 1
    }
    this.schedule()
    if (!admitted.length) return
    this.changed()
    // Woken callers ask again, which may pump again: only once the line is settled.
    for (const entry of admitted) for (const wake of entry.callers.keys()) wake('room')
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
