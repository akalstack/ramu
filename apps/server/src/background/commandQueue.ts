import { randomUUID } from 'node:crypto'
import { appLaunch } from '@ramu/shared/heavyCommands'
import type { QueuedCommand, ThreadHold } from '@ramu/shared/types'

/** Who runs a heavy command: the thread, the agent session and, when the provider names it, the call. */
export interface CommandOwner {
  taskId: string
  sessionId: string
  command: string
  toolUseId?: string
}

/** How a heavy command got its room: there was some, it waited its turn, or the person chose **Start now**. */
export interface CommandRoom {
  id: string
  how: 'free' | 'room' | 'start-now'
  waitedMs: number
  /** Heavy commands ahead of it when it joined the line. */
  aheadAtStart: number
}

interface Waiting extends CommandOwner {
  id: string
  /** It launches an app or a browser, so it waits in that line. */
  app: boolean
  since: number
  aheadAtStart: number
  admit: (how: 'room' | 'start-now') => void
  /** It no longer waits: its call is told so. */
  drop: () => void
}

interface Running extends CommandOwner {
  id: string
  app: boolean
  /** What the slot is waiting on to end: the call itself, or a background command it became. */
  until: { kind: 'call' } | { kind: 'task'; agentId?: string } | { kind: 'terminal'; terminalId: string }
}

/**
 * A host's line for heavy commands (installs, test suites, builds) that agents start. Several threads each running a
 * full build or `pnpm install` at once keep the processor and disk saturated, and every one of them, and the person's
 * own apps, slow down. Only `limit()` run at once; the rest wait, first come, first served, and each runs by itself
 * when one ends. Commands that launch a desktop app or a browser wait in a line of their own, `appLimit()` at a time:
 * each is most of a gigabyte, and a full line of builds must not keep a quick screenshot waiting, nor the other way
 * round. **Start now** lets a thread's commands through at once. Nothing is stored: after a restart the commands'
 * processes are gone too.
 */
export class CommandQueue {
  private line: Waiting[] = []
  private readonly running = new Map<string, Running>()

  constructor(
    private readonly limit: () => number,
    /** Told when a command joins or leaves the line, so the thread's state and its command's row follow. */
    private readonly changed: () => void = () => {},
    private readonly now: () => number = Date.now,
    private readonly appLimit: () => number = () => 1,
  ) {}

  private limitOf(app: boolean): number {
    return app ? this.appLimit() : this.limit()
  }

  private runningOf(app: boolean): number {
    let count = 0
    for (const slot of this.running.values()) if (slot.app === app) count += 1
    return count
  }

  /**
   * Room for one heavy command: at once while fewer than the limit run and nobody waits, otherwise once its turn comes.
   * Rejects when `signal` aborts (the turn was stopped), and the command leaves the line. The caller gives the room back
   * with `release`, `runsAsTask` or `runsAsTerminal`. `lane` puts it in the app or heavy line whatever it runs.
   */
  acquire(owner: CommandOwner, signal?: AbortSignal, lane?: 'app' | 'heavy'): Promise<CommandRoom> {
    const id = randomUUID()
    const since = this.now()
    if (signal?.aborted) return Promise.reject(new Error('Stopped waiting for room.'))
    // The lane is the command's own unless the caller holds a place in the other line on purpose.
    const app = lane ? lane === 'app' : appLaunch(owner.command)
    if (!this.line.some((entry) => entry.app === app) && this.runningOf(app) < this.limitOf(app)) {
      this.running.set(id, { ...owner, id, app, until: { kind: 'call' } })
      return Promise.resolve({ id, how: 'free', waitedMs: 0, aheadAtStart: 0 })
    }
    return new Promise((resolve, reject) => {
      const aheadAtStart = this.line.filter((entry) => entry.app === app).length
      const abort = () => {
        if (!this.line.some((entry) => entry.id === id)) return
        this.line = this.line.filter((entry) => entry.id !== id)
        this.changed()
        reject(new Error('Stopped waiting for room.'))
      }
      this.line.push({
        ...owner,
        id,
        app,
        since,
        aheadAtStart,
        admit: (how) => {
          signal?.removeEventListener('abort', abort)
          this.running.set(id, { ...owner, id, app, until: { kind: 'call' } })
          resolve({ id, how, waitedMs: this.now() - since, aheadAtStart })
        },
        drop: () => {
          signal?.removeEventListener('abort', abort)
          reject(new Error('Stopped waiting for room.'))
        },
      })
      signal?.addEventListener('abort', abort, { once: true })
      this.changed()
    })
  }

  /** The command ended (or never ran): its room goes to the next in line. */
  /** Heavy commands running now, which weigh on the room agents start in. */
  runningCount(): number {
    return this.running.size
  }

  /** Each command running now with its thread, for measuring what it holds. */
  runningCommands(): { id: string; taskId: string; command: string }[] {
    return [...this.running.values()].map(({ id, taskId, command }) => ({ id, taskId, command }))
  }

  /** The commands waiting for room, first in line first, for a problem report. */
  waiting(): { taskId: string; command: string; app: boolean; since: number }[] {
    return this.line.map(({ taskId, command, app, since }) => ({ taskId, command, app, since }))
  }

  /** App and browser launches running now, of how many may. */
  /** The threads with a heavy command or an app launch running now. */
  runningTasks(): Set<string> {
    return new Set([...this.running.values()].map((slot) => slot.taskId))
  }

  apps(): { running: number; limit: number; waiting: number } {
    return {
      running: this.runningOf(true),
      limit: this.appLimit(),
      waiting: this.line.filter((entry) => entry.app).length,
    }
  }

  release(id: string): void {
    if (this.running.delete(id)) this.pump()
  }

  /** The call moved its command to the background: the room is held until that background command ends. */
  runsAsTask(id: string, agentId?: string): void {
    const slot = this.running.get(id)
    if (slot) slot.until = { kind: 'task', ...(agentId ? { agentId } : {}) }
  }

  /** The command runs as one of Ramu's background terminals: the room is held until the terminal exits. */
  runsAsTerminal(id: string, terminalId: string): void {
    const slot = this.running.get(id)
    if (slot) slot.until = { kind: 'terminal', terminalId }
  }

  /** The room a call holds, by the call's id. */
  roomOfCall(sessionId: string, toolUseId: string): string | null {
    for (const slot of this.running.values())
      if (slot.sessionId === sessionId && slot.toolUseId === toolUseId) return slot.id
    return null
  }

  /** A provider's background command ended: the room it held, found by its task or the call that started it, frees. */
  taskEnded(sessionId: string, agentId: string, toolUseId?: string): void {
    for (const slot of this.running.values())
      if (
        slot.sessionId === sessionId &&
        slot.until.kind === 'task' &&
        (slot.until.agentId === agentId || (!!toolUseId && slot.toolUseId === toolUseId))
      )
        this.release(slot.id)
  }

  terminalExited(terminalId: string): void {
    for (const slot of this.running.values())
      if (slot.until.kind === 'terminal' && slot.until.terminalId === terminalId) this.release(slot.id)
  }

  /**
   * The session's turn ended: rooms held by its calls are given back, since a call that never reported its end (an
   * interrupt, a denied approval) is over now. Rooms held by background commands that `stillRunning` says are still
   * at work stay until those end.
   */
  turnEnded(sessionId: string, stillRunning: (slot: { agentId?: string; toolUseId?: string }) => boolean): void {
    for (const slot of [...this.running.values()]) {
      if (slot.sessionId !== sessionId || slot.until.kind === 'terminal') continue
      if (
        slot.until.kind === 'task' &&
        stillRunning({
          ...(slot.until.agentId ? { agentId: slot.until.agentId } : {}),
          ...(slot.toolUseId ? { toolUseId: slot.toolUseId } : {}),
        })
      )
        continue
      this.release(slot.id)
    }
  }

  /** The session stopped: whatever it waited for leaves the line and whatever it held is given back. */
  leave(sessionId: string): void {
    const dropped = this.line.filter((entry) => entry.sessionId === sessionId)
    this.line = this.line.filter((entry) => entry.sessionId !== sessionId)
    for (const entry of dropped) entry.drop()
    let freed = false
    for (const slot of [...this.running.values()])
      if (slot.sessionId === sessionId && slot.until.kind !== 'terminal') freed = this.running.delete(slot.id) || freed
    if (freed) this.pump()
    else if (dropped.length) this.changed()
  }

  /** **Start now**: every heavy command of the thread waiting for room runs at once. */
  startNow(taskId: string): boolean {
    const chosen = this.line.filter((entry) => entry.taskId === taskId)
    if (!chosen.length) return false
    this.line = this.line.filter((entry) => entry.taskId !== taskId)
    this.changed()
    for (const entry of chosen) entry.admit('start-now')
    return true
  }

  /** Gives room to the first in line while fewer than the limit run. */
  pump(): void {
    const admitted: Waiting[] = []
    // Each line by itself, first come, first served: a full line of builds does not hold an app launch, or the reverse.
    for (const app of [false, true]) {
      let room = this.limitOf(app) - this.runningOf(app)
      for (const entry of this.line.filter((waiting) => waiting.app === app)) {
        if (room <= 0) break
        admitted.push(entry)
        room -= 1
      }
    }
    this.line = this.line.filter((entry) => !admitted.includes(entry))
    // Those still waiting show how many run now, so they hear of each change too.
    if (admitted.length || this.line.length) this.changed()
    for (const entry of admitted) entry.admit('room')
  }

  /** The thread's heavy commands waiting for room, with how many wait ahead of each, or null when none waits. */
  holdOf(taskId: string): Extract<ThreadHold, { kind: 'command' }> | null {
    const commands: QueuedCommand[] = []
    const ahead = { app: 0, heavy: 0 }
    let app = false
    for (const entry of this.line) {
      const line = entry.app ? 'app' : 'heavy'
      if (entry.taskId === taskId) {
        if (!commands.length) app = entry.app
        commands.push({
          id: entry.id,
          command: entry.command,
          ahead: ahead[line],
          ...(entry.toolUseId ? { toolUseId: entry.toolUseId } : {}),
        })
      }
      ahead[line] += 1
    }
    // The figures are those of the line its first waiting command is in.
    return commands.length
      ? { kind: 'command', commands, running: this.runningOf(app), limit: this.limitOf(app), ...(app ? { app } : {}) }
      : null
  }
}

/** What an agent is told once its heavy command ran after waiting, so it knows why the call took longer. */
export function waitedNote(room: CommandRoom): string | null {
  if (room.how === 'free') return null
  const minutes = Math.round(room.waitedMs / 60_000)
  const waited = minutes >= 1 ? `${minutes} min` : `${Math.max(1, Math.round(room.waitedMs / 1000))} s`
  return room.how === 'start-now'
    ? `Ramu held this heavy command for ${waited} while other threads' heavy commands ran (${room.aheadAtStart} ahead when it joined the line); the person chose Start now.`
    : `Ramu held this heavy command for ${waited} until there was room on the host (${room.aheadAtStart} ahead when it joined the line).`
}

/** Under the hour providers give one of Ramu's tool calls, so a long wait still ends in a launch, not a timeout. */
const LONGEST_LAUNCH_WAIT_MS = 55 * 60_000

/**
 * Launches one of Ramu's background commands once the host has room for it, when it is heavy; the room is held until
 * the command exits. A command already running (the same one launched again) takes no room. Past the longest wait it
 * launches anyway rather than failing the agent's call. Rejects when `signal` aborts while it waits.
 */
export async function launchWhenRoom<T extends { id: string; startedAt: number; state: string }>(
  queue: CommandQueue | undefined,
  owner: CommandOwner,
  heavy: boolean,
  signal: AbortSignal | undefined,
  launch: () => T,
): Promise<{ info: T; note: string | null }> {
  if (!queue || !heavy) return { info: launch(), note: null }
  let room: CommandRoom | null = null
  try {
    const timeout = AbortSignal.timeout(LONGEST_LAUNCH_WAIT_MS)
    room = await queue.acquire(owner, signal ? AbortSignal.any([signal, timeout]) : timeout)
  } catch (error) {
    if (signal?.aborted) throw error
  }
  const asked = Date.now()
  let info: T
  try {
    info = launch()
  } catch (error) {
    if (room) queue.release(room.id)
    throw error
  }
  if (room) {
    if (info.state === 'running' && info.startedAt >= asked) queue.runsAsTerminal(room.id, info.id)
    else queue.release(room.id)
  }
  return {
    info,
    note: room
      ? waitedNote(room)
      : 'This heavy command waited the longest Ramu holds one and was launched without room on the host.',
  }
}
