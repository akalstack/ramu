import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import type { MessageOrigin, ThreadHelperSummary } from '@ramu/shared/types'

/** A command Ramu launched that a thread's ended turn said it waits on. */
interface Held {
  sessionId: string
  taskId: string
  name: string
  exitCode?: number | null
}

export interface CommandWakesHost {
  /** The thread's commands Ramu launched (`background_terminal_launch`), running or not. */
  commands(taskId: string): BackgroundTerminalInfo[]
  /** Queues a message into the session, from Ramu, that starts its next turn once it is free. */
  wake(sessionId: string, text: string, from: MessageOrigin): void
  /** Marks a command as waited on, or clears it, so every device says the agent waits for it. */
  mark(commandId: string, waiting: boolean): void
}

/**
 * Commands Ramu launched (tests, a build) that a turn ended saying it will continue after. Providers other than Claude
 * Code have no background shell of their own and run these through Ramu, and nothing would wake them when the command
 * ends; Claude Code does not wake for Ramu's commands either. While they run the thread counts them as its checks, and
 * when the last one ends the thread gets one message saying how each ended, which starts its next turn.
 */
export class CommandWakes {
  private readonly held = new Map<string, Held>()
  /** Commands an agent's wait call is reading now: it sees how they end, so no message need say so. */
  private readonly watched = new Map<string, number>()
  /** When each session's current turn began, so only commands from the turn that announced the wait are held. */
  private readonly turnStarts = new Map<string, number>()

  constructor(private readonly host: CommandWakesHost) {}

  /** A session's turn began; the first state of the turn counts, not every steer or tool. */
  turnStarted(sessionId: string, at = Date.now()): void {
    if (!this.turnStarts.has(sessionId)) this.turnStarts.set(sessionId, at)
  }

  /**
   * The turn ended saying it continues once its commands end: holds the running ones it launched in that turn (a dev
   * server from an earlier turn, or one a sub-agent started, never holds it). Returns the commands it holds.
   */
  turnEnded(sessionId: string, taskId: string, announcedWait: boolean): string[] {
    const since = this.turnStarts.get(sessionId)
    this.turnStarts.delete(sessionId)
    if (!announcedWait || since === undefined) return []
    const own = this.host.commands(taskId).filter((command) => !command.startedBy && command.startedAt >= since)
    return this.holdRunning(sessionId, taskId, own)
  }

  /**
   * background_wait on commands Ramu launched: holds the running ones among `ids`, or with `waiting` false lets them go.
   * Returns the ids it matched.
   */
  wait(sessionId: string, taskId: string, ids: readonly string[], waiting: boolean): string[] {
    const named = this.host.commands(taskId).filter((command) => ids.includes(command.id))
    if (waiting) {
      this.holdRunning(sessionId, taskId, named)
      return named.filter((command) => this.held.has(command.id)).map((command) => command.id)
    }
    for (const command of named) if (this.held.delete(command.id)) this.host.mark(command.id, false)
    return named.map((command) => command.id)
  }

  private holdRunning(sessionId: string, taskId: string, commands: BackgroundTerminalInfo[]): string[] {
    const held: string[] = []
    for (const command of commands) {
      if (command.state !== 'running' || this.held.has(command.id)) continue
      this.held.set(command.id, { sessionId, taskId, name: command.command })
      this.host.mark(command.id, true)
      held.push(command.id)
    }
    return held
  }

  /** An agent's wait call began on these commands; call the result once it has returned, with those it saw end. */
  watch(ids: readonly string[]): (ended: readonly string[]) => void {
    for (const id of ids) this.watched.set(id, (this.watched.get(id) ?? 0) + 1)
    return (ended) => {
      for (const id of ids) {
        const left = (this.watched.get(id) ?? 1) - 1
        if (left > 0) this.watched.set(id, left)
        else this.watched.delete(id)
      }
      const sessions = new Set<string>()
      for (const id of ids) {
        const entry = this.held.get(id)
        if (!entry) continue
        sessions.add(entry.sessionId)
        if (!ended.includes(id)) continue
        this.held.delete(id)
        if (entry.exitCode === undefined) this.host.mark(id, false)
      }
      // Only once every reported one is gone, so none of them is named again in a message.
      for (const sessionId of sessions) this.wakeWhenDone(sessionId)
    }
  }

  /** A command ended: once none of its session's held commands still runs, the session is woken with how each ended. */
  exited(commandId: string, exitCode: number | null): void {
    const entry = this.held.get(commandId)
    if (!entry) return
    entry.exitCode = exitCode
    this.host.mark(commandId, false)
    this.wakeWhenDone(entry.sessionId)
  }

  private wakeWhenDone(sessionId: string): void {
    const siblings = [...this.held].filter(([, other]) => other.sessionId === sessionId)
    // One still running, or one a wait call is about to report, decides later.
    if (!siblings.length || siblings.some(([id, other]) => other.exitCode === undefined || this.watched.has(id))) return
    for (const [id] of siblings) this.held.delete(id)
    const lines = siblings.map(
      ([, other]) =>
        `- ${other.name}: ${other.exitCode === 0 ? 'passed (exit code 0)' : `failed (exit code ${other.exitCode ?? 'unknown'})`}`,
    )
    const failed = siblings.filter(([, other]) => other.exitCode !== 0).length
    this.host.wake(
      sessionId,
      `The background commands you said you would wait for have ended:\n${lines.join('\n')}\nRead their output with background_terminal_inspect if you need it, then continue the work.`,
      {
        kind: 'ramu',
        title: failed ? 'Background commands ended: {0} failed' : 'Background commands ended',
        values: { 0: String(failed) },
        continues: true,
      },
    )
  }

  /** The person stopped the turn or the session ended: nothing wakes it, and its commands no longer hold it. */
  release(sessionId: string): void {
    this.turnStarts.delete(sessionId)
    for (const [id, entry] of this.held)
      if (entry.sessionId === sessionId) {
        this.held.delete(id)
        this.host.mark(id, false)
      }
  }

  /** The held commands still running, as helper counts to add to a session's or a thread's. */
  summary(scope: { sessionId?: string; taskId?: string }): ThreadHelperSummary | null {
    const names = [...this.held.values()]
      .filter(
        (entry) =>
          entry.exitCode === undefined &&
          (scope.sessionId === undefined || entry.sessionId === scope.sessionId) &&
          (scope.taskId === undefined || entry.taskId === scope.taskId),
      )
      .map((entry) => entry.name)
    return names.length ? { active: names.length, waiting: 0, commands: names.length, commandNames: names } : null
  }

  /** The sessions waiting on held commands, which a service restart would end without a word. */
  sessions(): string[] {
    return [...new Set([...this.held.values()].map((entry) => entry.sessionId))]
  }

  /** The tasks with held commands still running. */
  tasks(): string[] {
    return [...new Set([...this.held.values()].filter((entry) => entry.exitCode === undefined).map((e) => e.taskId))]
  }
}

const MAX_NAMES = 3

/** Adds held commands to a helper summary read from the transcript. */
export function withHeld(
  base: ThreadHelperSummary | null,
  held: ThreadHelperSummary | null,
): ThreadHelperSummary | null {
  if (!held) return base
  if (!base || !base.active) return { ...held, commandNames: held.commandNames?.slice(0, MAX_NAMES) }
  const names = [...new Set([...(base.commandNames ?? []), ...(held.commandNames ?? [])])].slice(0, MAX_NAMES)
  return {
    active: base.active + held.active,
    waiting: base.waiting,
    commands: (base.commands ?? 0) + (held.commands ?? 0),
    ...(names.length ? { commandNames: names } : {}),
  }
}
