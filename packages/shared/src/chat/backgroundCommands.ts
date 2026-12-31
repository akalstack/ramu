// Commands that keep running while the agent does other things. Ramu runs some itself and the provider runs others;
// what that changes stays behind the scenes, and a person sees one list of one thing.
import { terminalPlainLines } from '@ramu/shared/workspace/terminalText'
import type { BackgroundTerminalInfo } from '../api'
import type { AgentTask } from '../types'
import type { StatusKind } from '../tokens'
import { scratchpadCommandName } from '@ramu/shared/workspace/scratchpad'

export type BackgroundCommand = (
  | { kind: 'terminal'; id: string; name: string; startedAt?: number; terminal: BackgroundTerminalInfo }
  | { kind: 'provider'; id: string; name: string; startedAt?: number; task: AgentTask }
) & {
  /** What it builds, such as `Android build`, for a row to say instead of its command line. English copy. */
  build?: string
}

/** A thread's running commands as one list, oldest first, so a row keeps its place as others come and go. */
export function backgroundCommands(
  terminals: readonly BackgroundTerminalInfo[],
  tasks: readonly AgentTask[],
): BackgroundCommand[] {
  return [
    ...terminals.map((terminal): BackgroundCommand => ({
      kind: 'terminal',
      id: terminal.id,
      name: scratchpadCommandName(terminal.command, terminal.scratchpad),
      startedAt: terminal.startedAt,
      terminal,
    })),
    ...tasks.map((task): BackgroundCommand => ({
      kind: 'provider',
      id: task.agentId,
      name: task.name,
      ...(task.startedAt === undefined ? {} : { startedAt: task.startedAt }),
      task,
    })),
  ].sort((a, b) => (a.startedAt ?? Infinity) - (b.startedAt ?? Infinity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** Whether the agent is waiting for it to end. */
export const commandAwaited = (command: BackgroundCommand): boolean =>
  command.kind === 'terminal' ? command.terminal.agentWaiting === true : command.task.awaited === true

/**
 * How a command stands, in the words that matter to a person: that the agent waits for it, that it goes on after the
 * agent's reply, or how it ended. English copy, the state first.
 */
export function commandState(command: BackgroundCommand): string[] {
  if (command.kind === 'provider')
    return [
      command.task.status === 'running'
        ? command.task.awaited
          ? 'Agent is waiting'
          : 'Running'
        : { completed: 'Completed', failed: 'Failed', stopped: 'Stopped' }[command.task.status],
    ]
  const { state, agentWaiting, startedBy, stoppedBy } = command.terminal
  return [
    state === 'running'
      ? agentWaiting
        ? 'Agent is waiting'
        : 'Keeps running'
      : { stopping: 'Stopping', exited: stoppedBy ? 'Stopped' : 'Completed', failed: 'Failed', unknown: 'Unknown' }[
          state
        ],
    ...(command.terminal.scratchpad ? ['Runs from the scratchpad'] : []),
    ...(startedBy ? ['Started by a sub-agent'] : []),
    ...(stoppedBy ? [stoppedBy === 'user' ? 'Stop requested by you' : 'Stop requested by agent'] : []),
  ]
}

/**
 * A command's state in the one status language, for the glyph that leads its row on desktop and phone: at work, how it
 * ended, or nothing alive while the host is away and its state is only last known.
 */
export function commandStatus(command: BackgroundCommand, stale: boolean): StatusKind {
  const state = command.kind === 'terminal' ? command.terminal.state : command.task.status
  if (state === 'running' || state === 'stopping') return stale ? 'idle' : 'running'
  if (state === 'failed') return 'failed'
  const stopped = command.kind === 'terminal' ? !!command.terminal.stoppedBy : state === 'stopped'
  return state === 'completed' || (state === 'exited' && !stopped) ? 'done' : 'idle'
}

/** A terminal's output as plain text, as the provider's own commands have it: what a person would have seen. */
export function terminalLog(raw: string): string {
  const lines = terminalPlainLines(raw)
  while (lines.length && !lines.at(-1)) lines.pop()
  return lines.join('\n')
}

/** The newest characters of a command's output kept to show, whatever the host still holds. */
const HELD_OUTPUT = 256_000

export interface HeldTerminal {
  output: string
  cursor: number
}

/** A terminal's output after reading on from what is held, or the new snapshot where it does not carry on from it. */
export function appendTerminal(held: HeldTerminal | undefined, next: HeldTerminal): HeldTerminal {
  const follows = held !== undefined && next.cursor - next.output.length === held.cursor
  return { output: ((follows ? held.output : '') + next.output).slice(-HELD_OUTPUT), cursor: next.cursor }
}
