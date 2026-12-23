import { randomUUID } from 'node:crypto'
import { appLaunch, type HeavyKind } from '@ramu/shared/heavyCommands'
import type { QueuedCommand, ThreadHold } from '@ramu/shared/types'

/**
 * How long a thread may sit idle, stopped or waiting on a usage limit before its held heavy-command or app slots are
 * released, so abandoned background terminals never block other threads forever.
 */
export const IDLE_HOLD_GRACE_MS = 30_000

/** Policy for releasing slots held by threads that are idle, stopped or waiting on a usage limit. */
export interface IdleHoldPolicy {
  /** Timestamp when `taskId` became idle, stopped or limit-reached, or null while it is actively working. */
  idleSince(taskId: string): number | null
  /** Grace period before releasing a held slot; defaults to `IDLE_HOLD_GRACE_MS`. */
  graceMs?: number
  /** Called after an idle slot is released so the host can also stop abandoned app/Electron terminals. */
  onIdleRelease?(slot: { taskId: string; command: string; app: boolean; terminalId?: string }): void
}

/** The line a command of this kind waits in. */
export const laneOf = (kind: HeavyKind): 'app' | 'heavy' => (kind === 'app' ? 'app' : 'heavy')

/** Who runs a heavy command: the thread, the agent session and, when the provider names it, the call. */
export interface CommandOwner {
  taskId: string
  sessionId: string
  command: string
  toolUseId?: string
  /** What it does, in the agent's words. */
  description?: string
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
  /** A chat's command, which goes before threads'. */
  chat: boolean
  since: number
  aheadAtStart: number
  admit: (how: 'room' | 'start-now', waitedMs: number) => void
  /** It no longer waits: its call is told so. */
  drop: () => void
}

interface Running extends CommandOwner {
  id: string
  app: boolean
  since: number
  /** What the slot is waiting on to end: the call itself, or a background command it became. */
  until:
    | { kind: 'call' }
    | { kind: 'task'; agentId?: string }
    | { kind: 'terminal'; terminalId: string }
    /** It was found to be heavy while it ran, and is followed by what measured it. */
    | { kind: 'measured' }
  /** It stands still, such as while it waits for a lock of the project's own, so its place serves another meanwhile. */
  resting?: boolean
}

/**
 * A host's line for heavy commands (installs, test suites, builds) that agents start. Several threads each running a
 * full build or `pnpm install` at once keep the processor and disk saturated, and every one of them, and the person's
 * own apps, slow down. Only `limit()` run at once; the rest wait, first come, first served, and each runs by itself
 * when one ends. Commands that launch a desktop app or a browser wait in a line of their own, `appLimit()` at a time:
 * each is most of a gigabyte, and a full line of builds must not keep a quick screenshot waiting, nor the other way
 * round. A chat is the person waiting for a reply, so its commands go before every thread's, and one of them may run
 * past `limit()` rather than wait for a thread's long command to end, unless memory is short. **Start now** lets a thread's commands through at once. Nothing is stored: after a restart the commands' processes are gone too.
 */
export class CommandQueue {
  private line: Waiting[] = []
  private readonly running = new Map<string, Running>()
  private idlePolicy?: IdleHoldPolicy
  private onSlotFreed?: () => void
  private reclaiming = false
  private readonly isChat: (taskId: string) => boolean
  private readonly lowMemory: () => boolean

  constructor(
    private readonly limit: () => number,
    /** Told when a command joins or leaves the line, so the thread's state and its command's row follow. */
    private readonly changed: () => void = () => {},
    private readonly now: () => number = Date.now,
    private readonly appLimit: () => number = () => 1,
    options?: {
      idlePolicy?: IdleHoldPolicy
      onSlotFreed?: () => void
      /** Whether the thread is one of the person's chats. */
      isChat?: (taskId: string) => boolean
      /** Whether memory is too short for a chat's command to run past the limit. */
      lowMemory?: () => boolean
    },
  ) {
    this.isChat = options?.isChat ?? (() => false)
    this.lowMemory = options?.lowMemory ?? (() => false)
    this.idlePolicy = options?.idlePolicy
    this.onSlotFreed = options?.onSlotFreed
  }

  /** Configures grace-period reclamation of slots held by idle, stopped or usage-limit threads. */
  setIdlePolicy(policy: IdleHoldPolicy): void {
    this.idlePolicy = policy
  }

  /** Called whenever a running slot frees, so the agent admission queue can wake waiters immediately. */
  setSlotFreed(callback: () => void): void {
    this.onSlotFreed = callback
  }

  private limitOf(app: boolean): number {
    return app ? this.appLimit() : this.limit()
  }

  /** How many run and may run, as those waiting were last told. */
  private announced = ''
  private figures(): string {
    return [false, true].map((app) => `${this.runningOf(app)}/${this.limitOf(app)}`).join(' ')
  }
  private announce(): void {
    this.announced = this.figures()
    this.changed()
  }

  private runningOf(app: boolean): number {
    let count = 0
    for (const slot of this.running.values()) if (slot.app === app && !slot.resting) count += 1
    return count
  }

  private canAdmit(app: boolean, chat: boolean): boolean {
    const running = this.runningOf(app)
    const limit = this.limitOf(app)
    // One past the limit for a chat; never for app launches, which each hold most of a gigabyte.
    return running < limit || (chat && !app && running === limit && !this.lowMemory())
  }

  private laneWaiters(app: boolean): Waiting[] {
    return this.line.filter((entry) => entry.app === app)
  }

  /**
   * Releases slots held by threads that have been idle, stopped or waiting on a usage limit past the grace period.
   * Returns how many slots were reclaimed.
   */
  reclaimIdle(): number {
    if (this.reclaiming || !this.idlePolicy || !this.running.size) return 0
    this.reclaiming = true
    const released: Running[] = []
    try {
      const now = this.now()
      const graceMs = this.idlePolicy.graceMs ?? IDLE_HOLD_GRACE_MS
      for (const slot of [...this.running.values()]) {
        const idleAt = this.idlePolicy.idleSince(slot.taskId)
        if (idleAt === null || now - idleAt < graceMs) continue
        this.running.delete(slot.id)
        released.push(slot)
      }
      if (!released.length) return 0
      this.pump()
    } finally {
      this.reclaiming = false
    }
    this.onSlotFreed?.()
    for (const slot of released)
      this.idlePolicy?.onIdleRelease?.({
        taskId: slot.taskId,
        command: slot.command,
        app: slot.app,
        ...(slot.until.kind === 'terminal' ? { terminalId: slot.until.terminalId } : {}),
      })
    return released.length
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
    this.reclaimIdle()
    // The lane is the command's own unless the caller holds a place in the other line on purpose.
    const app = lane ? lane === 'app' : appLaunch(owner.command)
    const chat = this.isChat(owner.taskId)
    // A chat's command waits only behind other chats'.
    const ahead = this.line.filter((entry) => entry.app === app && (entry.chat || !chat)).length
    if (ahead === 0 && this.canAdmit(app, chat)) {
      this.running.set(id, { ...owner, id, app, since, until: { kind: 'call' } })
      return Promise.resolve({ id, how: 'free', waitedMs: 0, aheadAtStart: 0 })
    }
    return new Promise((resolve, reject) => {
      const aheadAtStart = ahead
      const abort = () => {
        if (!this.line.some((entry) => entry.id === id)) return
        this.line = this.line.filter((entry) => entry.id !== id)
        this.announce()
        reject(new Error('Stopped waiting for room.'))
      }
      const thread = chat ? this.line.findIndex((entry) => !entry.chat) : -1
      this.line.splice(thread < 0 ? this.line.length : thread, 0, {
        ...owner,
        id,
        app,
        chat,
        since,
        aheadAtStart,
        admit: (how, waitedMs) => {
          signal?.removeEventListener('abort', abort)
          resolve({ id, how, waitedMs, aheadAtStart })
        },
        drop: () => {
          signal?.removeEventListener('abort', abort)
          reject(new Error('Stopped waiting for room.'))
        },
      })
      signal?.addEventListener('abort', abort, { once: true })
      this.announce()
    })
  }

  /** Heavy commands running now, which weigh on the room agents start in. */
  runningCount(): number {
    this.reclaimIdle()
    return this.runningOf(false) + this.runningOf(true)
  }

  /**
   * Counts a command that already runs and turned out to be heavy, so what starts after it sees the room it takes. It
   * waits for nothing, also past the limit, and gives the place back with `release`.
   */
  countRunning(owner: CommandOwner): string {
    const id = randomUUID()
    this.running.set(id, { ...owner, id, app: false, since: this.now(), until: { kind: 'measured' } })
    this.announce()
    return id
  }

  /** The command stands still, so its place goes to the next until it works again; it never waits to go on. */
  rest(id: string, resting: boolean): void {
    const slot = this.running.get(id)
    if (!slot || !!slot.resting === resting) return
    slot.resting = resting
    if (!resting) return this.announce()
    this.pump()
    this.onSlotFreed?.()
  }

  /** The place a running command holds, by its call or background command, or by its text when it named neither. */
  placeOf(
    command: { command: string } & ({ sessionId: string; toolUseId: string } | { terminalId: string }),
  ): string | null {
    for (const slot of this.running.values()) {
      if ('terminalId' in command) {
        if (slot.until.kind === 'terminal' && slot.until.terminalId === command.terminalId) return slot.id
      } else if (
        slot.sessionId === command.sessionId &&
        (slot.toolUseId ? slot.toolUseId === command.toolUseId : slot.command === command.command)
      )
        return slot.id
    }
    return null
  }

  /** Each command running now with its thread and lane, for measuring and explaining what holds room. */
  runningCommands(): { id: string; taskId: string; command: string; app: boolean; description?: string }[] {
    this.reclaimIdle()
    return [...this.running.values()].map(({ id, taskId, command, app, description }) => ({
      id,
      taskId,
      command,
      app,
      ...(description ? { description } : {}),
    }))
  }

  /** The commands waiting for room, first in line first, for a problem report. */
  waiting(): { taskId: string; command: string; app: boolean; since: number }[] {
    return this.line.map(({ taskId, command, app, since }) => ({ taskId, command, app, since }))
  }

  /** The threads with a heavy command or an app launch running now. */
  runningTasks(): Set<string> {
    this.reclaimIdle()
    return new Set([...this.running.values()].map((slot) => slot.taskId))
  }

  /** App and browser launches running now, of how many may. */
  apps(): { running: number; limit: number; waiting: number } {
    this.reclaimIdle()
    return {
      running: this.runningOf(true),
      limit: this.appLimit(),
      waiting: this.line.filter((entry) => entry.app).length,
    }
  }

  /** The command ended (or never ran): its room goes to the next in line. */
  release(id: string): void {
    if (!this.running.delete(id)) return
    this.pump()
    this.onSlotFreed?.()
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
      if (slot.sessionId === sessionId && slot.toolUseId === toolUseId && slot.until.kind !== 'measured') return slot.id
    return null
  }

  /** A provider's background command ended: the room it held, found by its task or the call that started it, frees. */
  taskEnded(sessionId: string, agentId: string, toolUseId?: string): void {
    for (const slot of [...this.running.values()])
      if (
        slot.sessionId === sessionId &&
        slot.until.kind === 'task' &&
        (slot.until.agentId === agentId || (!!toolUseId && slot.toolUseId === toolUseId))
      )
        this.release(slot.id)
  }

  terminalExited(terminalId: string): void {
    for (const slot of [...this.running.values()])
      if (slot.until.kind === 'terminal' && slot.until.terminalId === terminalId) this.release(slot.id)
  }

  /**
   * The session's turn ended: rooms held by its calls are given back, since a call that never reported its end (an
   * interrupt, a denied approval) is over now. Rooms held by background commands that `stillRunning` says are still
   * at work stay until those end (or until the idle grace period expires).
   */
  turnEnded(sessionId: string, stillRunning: (slot: { agentId?: string; toolUseId?: string }) => boolean): void {
    for (const slot of [...this.running.values()]) {
      if (slot.sessionId !== sessionId || slot.until.kind === 'terminal' || slot.until.kind === 'measured') continue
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
      if (slot.sessionId === sessionId && slot.until.kind !== 'terminal' && slot.until.kind !== 'measured')
        freed = this.running.delete(slot.id) || freed
    if (freed) {
      this.pump()
      this.onSlotFreed?.()
    } else if (dropped.length) this.announce()
  }

  /** **Start now**: every heavy command of the thread waiting for room runs at once. */
  startNow(taskId: string): boolean {
    const chosen = this.line.filter((entry) => entry.taskId === taskId)
    if (!chosen.length) return false
    const now = this.now()
    for (const entry of chosen)
      this.running.set(entry.id, {
        taskId: entry.taskId,
        sessionId: entry.sessionId,
        command: entry.command,
        ...(entry.toolUseId ? { toolUseId: entry.toolUseId } : {}),
        ...(entry.description ? { description: entry.description } : {}),
        id: entry.id,
        app: entry.app,
        since: now,
        until: { kind: 'call' },
      })
    const chosenIds = new Set(chosen.map((entry) => entry.id))
    this.line = this.line.filter((entry) => !chosenIds.has(entry.id))
    this.announce()
    for (const entry of chosen) entry.admit('start-now', now - entry.since)
    return true
  }

  /** Gives room to the first in line while slots allow, first come, first served. */
  pump(): void {
    const admitted: { entry: Waiting; waitedMs: number }[] = []
    const now = this.now()
    for (const app of [false, true]) {
      for (const entry of this.laneWaiters(app)) {
        if (!this.canAdmit(app, entry.chat)) break
        // Claim the running slot before firing callbacks so simultaneous releases or re-entrant callers never skip
        // a waiter or double-admit.
        this.running.set(entry.id, {
          taskId: entry.taskId,
          sessionId: entry.sessionId,
          command: entry.command,
          ...(entry.toolUseId ? { toolUseId: entry.toolUseId } : {}),
          ...(entry.description ? { description: entry.description } : {}),
          id: entry.id,
          app: entry.app,
          since: now,
          until: { kind: 'call' },
        })
        admitted.push({ entry, waitedMs: now - entry.since })
      }
    }
    const admittedIds = new Set(admitted.map((item) => item.entry.id))
    this.line = this.line.filter((entry) => !admittedIds.has(entry.id))
    // Those still waiting show how many run now, so they hear of each change too, but not of a check that moved nothing.
    if (admitted.length || (this.line.length && this.figures() !== this.announced)) this.announce()
    for (const { entry, waitedMs } of admitted) entry.admit('room', waitedMs)
  }

  /** The thread's heavy commands waiting for room, with how many wait ahead of each, or null when none waits. */
  holdOf(taskId: string): Extract<ThreadHold, { kind: 'command' }> | null {
    this.reclaimIdle()
    const commands: QueuedCommand[] = []
    let app = false
    let since = Infinity
    for (const laneApp of [false, true]) {
      const ordered = this.laneWaiters(laneApp)
      for (let index = 0; index < ordered.length; index += 1) {
        const entry = ordered[index]!
        if (entry.taskId !== taskId) continue
        if (!commands.length) app = entry.app
        since = Math.min(since, entry.since)
        commands.push({
          id: entry.id,
          command: entry.command,
          ahead: index,
          ...(entry.toolUseId ? { toolUseId: entry.toolUseId } : {}),
          ...(entry.description ? { description: entry.description } : {}),
        })
      }
    }
    // The figures are those of the line its first waiting command is in.
    return commands.length
      ? {
          kind: 'command',
          commands,
          running: this.runningOf(app),
          limit: this.limitOf(app),
          ...(app ? { app } : {}),
          ...(Number.isFinite(since) ? { since } : {}),
        }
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
  heavy: HeavyKind | null,
  signal: AbortSignal | undefined,
  launch: () => T,
): Promise<{ info: T; note: string | null }> {
  if (!queue || !heavy) return { info: launch(), note: null }
  let room: CommandRoom | null = null
  try {
    const timeout = AbortSignal.timeout(LONGEST_LAUNCH_WAIT_MS)
    room = await queue.acquire(owner, signal ? AbortSignal.any([signal, timeout]) : timeout, laneOf(heavy))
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
