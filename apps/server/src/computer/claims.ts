import type { ComputerTarget } from '@ramu/shared/computerBridge'

/** How long a thread's last action keeps the target its own before the next one in line takes it. */
export const CLAIM_IDLE_MS = 45_000
/** How long a tool call waits in line for a busy target before it gives up and says so. */
export const CLAIM_WAIT_MS = 10 * 60_000

/** Why a wait in line ended without the target: the call was cancelled, the run ended, or the wait ran out. */
export class ClaimWaitEnded extends Error {
  constructor(
    readonly reason: 'aborted' | 'released' | 'timeout',
    message: string,
  ) {
    super(message)
  }
}

interface Waiter {
  owner: object
  resolve: () => void
  reject: (error: ClaimWaitEnded) => void
}

/**
 * Which thread is acting on each target right now, and who waits next. The main display has one pointer and one
 * keyboard, so two threads acting on it at once would click into each other's work; one app is the same. Different apps
 * run in the background side by side. A thread that finds its target busy waits in line, first come first served, until
 * the holder lets go or leaves it idle, so its model never polls.
 */
export class TargetClaims {
  private held = new Map<string, { owner: object; at: number }>()
  private lines = new Map<string, Waiter[]>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  constructor(
    private readonly now: () => number = Date.now,
    /** Told whenever someone joins, leaves or moves up a line, so threads can show their place. */
    private readonly changed: () => void = () => {},
  ) {}

  /**
   * Takes or refreshes the target for `owner` when nobody else holds it and nobody waits ahead. A holder that left it
   * idle past the window gives way to the line rather than keeping it by acting again.
   */
  claim(key: string, owner: object): boolean {
    const held = this.held.get(key)
    const idle = !held || this.now() - held.at >= CLAIM_IDLE_MS
    if (this.lines.get(key)?.length && (held?.owner !== owner || idle)) {
      this.pump(key)
      return false
    }
    if (held && held.owner !== owner && !idle) return false
    this.held.set(key, { owner, at: this.now() })
    return true
  }

  /**
   * Waits in line for the target, then holds it. Resolves `true` when another owner had it first, so the caller knows
   * what it saw before may be out of date. Rejects when the signal aborts, the owner is released or `timeoutMs` passes.
   */
  async acquire(key: string, owner: object, signal?: AbortSignal, timeoutMs = CLAIM_WAIT_MS): Promise<boolean> {
    if (this.claim(key, owner)) return false
    if (signal?.aborted) throw new ClaimWaitEnded('aborted', 'The call was cancelled while it waited.')
    await new Promise<void>((resolve, reject) => {
      const line = this.lines.get(key) ?? []
      const done = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
      }
      const waiter: Waiter = {
        owner,
        resolve: () => {
          done()
          resolve()
        },
        reject: (error) => {
          done()
          reject(error)
        },
      }
      const leave = (error: ClaimWaitEnded) => {
        const current = this.lines.get(key) ?? []
        const index = current.indexOf(waiter)
        if (index < 0) return
        current.splice(index, 1)
        if (!current.length) this.lines.delete(key)
        waiter.reject(error)
        this.changed()
        this.pump(key)
      }
      const abort = () => leave(new ClaimWaitEnded('aborted', 'The call was cancelled while it waited.'))
      const timer = setTimeout(() => leave(new ClaimWaitEnded('timeout', 'The wait ran out.')), Math.max(0, timeoutMs))
      signal?.addEventListener('abort', abort, { once: true })
      line.push(waiter)
      this.lines.set(key, line)
      this.changed()
      this.pump(key)
    })
    return true
  }

  /** Hands the target to the first in line once it is free, or checks again when the holder's idle window ends. */
  private pump(key: string) {
    clearTimeout(this.timers.get(key))
    this.timers.delete(key)
    const line = this.lines.get(key)
    if (!line?.length) return
    const held = this.held.get(key)
    const first = line[0]!
    if (held && held.owner !== first.owner && this.now() - held.at < CLAIM_IDLE_MS) {
      const timer = setTimeout(() => this.pump(key), CLAIM_IDLE_MS - (this.now() - held.at) + 5)
      timer.unref?.()
      this.timers.set(key, timer)
      return
    }
    line.shift()
    if (!line.length) this.lines.delete(key)
    this.held.set(key, { owner: first.owner, at: this.now() })
    first.resolve()
    this.changed()
  }

  /** A person's own input outranks any thread's agent: it takes the target at once, and the line keeps waiting. */
  take(key: string, owner: object) {
    this.held.set(key, { owner, at: this.now() })
    this.pump(key)
  }

  /** Gives back whatever `owner` holds or waits for, when its run ends or its grant goes, and wakes the next in line. */
  release(owner: object) {
    const keys = new Set<string>()
    for (const [key, held] of this.held)
      if (held.owner === owner) {
        this.held.delete(key)
        keys.add(key)
      }
    for (const [key, line] of this.lines) {
      const leaving = line.filter((waiter) => waiter.owner === owner)
      if (!leaving.length) continue
      this.lines.set(
        key,
        line.filter((waiter) => waiter.owner !== owner),
      )
      if (!this.lines.get(key)!.length) this.lines.delete(key)
      for (const waiter of leaving) waiter.reject(new ClaimWaitEnded('released', 'The run ended while it waited.'))
      keys.add(key)
    }
    for (const key of keys) this.pump(key)
    if (keys.size) this.changed()
  }

  /** Who waits where: the holder is first, so the first waiting is number 2 in line. */
  waiting(): { owner: object; key: string; position: number }[] {
    return [...this.lines].flatMap(([key, line]) =>
      line.map((waiter, index) => ({ owner: waiter.owner, key, position: index + 2 })),
    )
  }
}

/** One key per physical thing to act on: the runtime's display, or one app on that runtime. */
export const claimKey = (runtimeId: string, target: ComputerTarget) =>
  target.kind === 'display' ? `${runtimeId}:display` : `${runtimeId}:app:${target.id || target.name}`

/** What a thread is told when its wait ran out: what happened and what to do next, never who has the target. */
export const claimTimedOut = (target: ComputerTarget, waitedMs: number) => {
  const minutes = Math.round(waitedMs / 60_000)
  const what = target.kind === 'display' ? 'the main display' : target.name
  return `Another thread kept ${what} busy for ${minutes} minute${minutes === 1 ? '' : 's'}, so this call stopped waiting. Do other parts of the task first and use computer tools again later (they wait in line again), or tell the person what is blocked${target.kind === 'display' ? ', or ask for one app instead of the whole display' : ''}.`
}
