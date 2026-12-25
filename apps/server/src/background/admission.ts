import type { AgentSessionInfo } from '@ramu/shared/types'
import type { RoomShort, RoomWatch } from './roomWatch'

/** What the line reads about the host. */
export interface AdmissionSources {
  room: Pick<RoomWatch, 'short' | 'spaced' | 'take' | 'spare' | 'loaded'>
  /** The folder a thread works in or will, so a start is held while that folder's disk is nearly full. */
  folderOf?(taskId: string): string | null
  /** A start has to wait for memory: idle work gives back what it holds before the start waits long. */
  makeRoom?(): void
  /** The threads whose own agent starts or works on a turn now, so the line knows which of its starts are over. */
  working?(): readonly string[]
}

/**
 * The threads whose own agent starts or works on a turn, not its helpers, and never a chat app conversation's thread:
 * that is the person talking with Ramu from a chat app. An agent resting between turns, or waiting on the person, is
 * not at work.
 */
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
 * `delegated`: an agent starts a thread for the person, in a turn answering their latest message. It goes ahead of
 * unattended work, and a busy processor holds it for less long.
 * `unattended`: nobody asked just now (a routine, a goal continuation, a watcher's follow-up).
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
  /** What it waited for when it was last looked at. */
  short: RoomShort
}

const wanted = (entry: Entry) => [...entry.callers.values()].some((valid) => valid())

/** Why a start waits, and its place in line, for the card and notice that say so. */
export interface AdmissionWait {
  /** First in line is 1. */
  position: number
  /** The host is low on memory, its processor is saturated, or a disk the work writes to is nearly full. */
  why: RoomShort['why']
  /** That disk's name, when it is not the one the system is on. */
  disk?: string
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
/** A start let through may take this long until its agent shows as working. */
const STARTING_MS = 20_000
/** How often the line is checked again while something waits, besides each resource check and turn ending. */
const PUMP_MS = 5000
/**
 * A start held only by a busy processor goes ahead after this long: much of that load is the running agents' own builds
 * and tests, which can keep the processor saturated for as long as they work. Low memory and a full disk still hold it.
 */
export const PROCESSOR_WAIT_MS: Record<AdmissionClass, number> = { delegated: 5 * 60_000, unattended: 20 * 60_000 }
/**
 * Admission for turns nobody started in that moment (routine runs, threads a watcher or an agent starts on its own,
 * parts of a split that follow the ones they need, goal continuations), and for threads an agent starts because the
 * person just asked. They start at once while the host has room, however many run. While it is short of memory,
 * processor or disk (`RoomWatch`) they wait here, and each starts by itself once there is room again, one at a time
 * while the host is still loaded. Delegated starts go first; within each class, first come, first served, so the
 * threads of one request start in the order they were asked for. Work handed to a resting thread by another agent's
 * message, and turns resumed after a restart or a usage limit, wait here too.
 *
 * Turns a person starts themselves never come through here, nor does a thread picking up its own results (a started
 * thread's report, a finished command, what Ramu noticed for it): that closes work already under way, and one that
 * needs the person must not sit in a line. Nothing running is stopped. **Start now** lets one through at once.
 */
export class AdmissionQueue {
  private line: Entry[] = []
  /** Starts given room whose caller has not taken it yet, by thread, with when. */
  private granted = new Map<string, number>()
  private timer?: ReturnType<typeof setInterval>
  /** Threads whose work running now the line let through; one the person started or pushed through is not here. */
  private viaLine = new Map<string, { kind: AdmissionClass; at: number }>()

  constructor(
    private readonly sources: AdmissionSources,
    /** Told when a thread joins or leaves the line, so its card can say it is waiting for room. */
    private readonly changed: () => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Whether the host is under heavy load: short of something, or more runnable work than cores. Optional work, such as
   * a goal's quick check, is left out then rather than piled on.
   */
  heavyLoad(): boolean {
    return !!this.sources.room.short() || this.sources.room.loaded()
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

  /** What keeps this start waiting now, or null when it may go. */
  private short({ taskId, kind, since }: Pick<Entry, 'taskId' | 'kind' | 'since'>): RoomShort | null {
    const folder = this.sources.folderOf?.(taskId)
    const short = this.sources.room.short({ kind: 'agent', ...(folder ? { folder } : {}) })
    if (short && (short.why !== 'processor' || this.now() - since < PROCESSOR_WAIT_MS[kind])) return short
    const why = this.sources.room.spaced('agent')
    return why ? { why } : null
  }

  /** A start goes ahead. */
  private admit(taskId: string, kind: AdmissionClass) {
    this.viaLine.set(taskId, { kind, at: this.now() })
    this.sources.room.take('agent')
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
    // Its turn had come: it takes the room kept for it.
    if (this.granted.delete(taskId)) return true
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
    // It joins behind what goes before it and would start now, never one that alone waits for its own disk.
    const start = { taskId, kind, since: now }
    const ahead = this.line.some((entry) => (kind === 'unattended' || this.first(entry, now)) && !this.short(entry))
    const short = this.short(start)
    if (!ahead && !short) {
      this.admit(taskId, kind)
      return true
    }
    this.line.push({
      ...start,
      callers: new Map([[wake, valid]]),
      order: order ?? lineOrder(now),
      short: short ?? { why: 'processor' },
    })
    this.sort()
    if (short?.why === 'memory') this.sources.makeRoom?.()
    this.changed()
    this.schedule()
    // Only its place held it: the line moves as soon as its caller knows that it waits.
    if (!short) queueMicrotask(() => this.pump())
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
    this.granted.set(taskId, this.now())
    this.sources.room.take('agent')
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
    // About to start: what it waited for stands until it has.
    const short = (entry.short = this.short(entry) ?? entry.short)
    const ahead = this.line.slice(0, index).filter(wanted).length
    return { position: ahead + 1, ...short, since: entry.since }
  }

  /**
   * About how many more agents could start here right now: none while the host is short of something or threads already
   * wait. A paired host reads it to see whether work waiting there could run here instead.
   */
  spare(): number {
    return this.line.some(wanted) ? 0 : this.sources.room.spare()
  }

  /** Threads waiting for room, first in line first. */
  queued(): string[] {
    return this.line.map((entry) => entry.taskId)
  }

  /** How the line let a thread's turn through; null for a turn the person started or pushed through. */
  classOf(taskId: string): AdmissionClass | null {
    return this.viaLine.get(taskId)?.kind ?? null
  }

  private prune() {
    const kept = this.line.filter(wanted)
    if (kept.length === this.line.length) return
    this.line = kept
    this.changed()
  }

  /** Starts what is first in line while the host has room; called on each reading of the host and when a turn ends. */
  pump() {
    const now = this.now()
    for (const [taskId, at] of this.granted) if (now - at >= GRANT_MS) this.granted.delete(taskId)
    // A thread whose turn ended is no longer the line's: its next turn may be one the person starts.
    const working = this.sources.working?.()
    if (working)
      for (const [taskId, { at }] of this.viaLine)
        if (!working.includes(taskId) && !this.granted.has(taskId) && now - at >= STARTING_MS)
          this.viaLine.delete(taskId)
    this.prune()
    // Unattended work that has waited long moves up among the delegated starts.
    this.sort()
    const admitted: Entry[] = []
    // In order: delegated starts first, then unattended ones, each class first come, first served. One that alone waits,
    // for its own disk or a calmer processor, holds up nothing behind it.
    for (const entry of [...this.line]) {
      const short = this.short(entry)
      if (short) {
        entry.short = short
        continue
      }
      this.line = this.line.filter((other) => other !== entry)
      this.granted.set(entry.taskId, now)
      this.admit(entry.taskId, entry.kind)
      admitted.push(entry)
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
