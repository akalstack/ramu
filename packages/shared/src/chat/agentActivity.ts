import { KIND_VERB, toolKind } from './agentTools'
import { toolVerb } from './toolStatus'
import { remoteWait, type RemoteKind } from '../heavyCommands'
import type { AgentEvent, AgentSessionState } from '../types'
import type { TurnCall } from './turnHeadline'
import { automaticMessage, resumedTurns, TURN_OUTPUT_KINDS } from './turnResult'

export { TURN_OUTPUT_KINDS }

/**
 * The thread's one live status: starting, or working. What the agent is doing within the turn is the transcript's own
 * business (a thinking row, a tool group), so the line never flips between "Thinking" and "Writing" as output streams
 * in; with the turn's time it names the call running instead (`workingHeadline`).
 */
export function agentActivityLabel(state: AgentSessionState | undefined): 'Starting…' | 'Working' | null {
  if (state === 'starting') return 'Starting…'
  return state === 'running' ? 'Working' : null
}

/**
 * When the stretch of work now running began, so its timer agrees with the turn the transcript draws. A message
 * steered in continues its turn. One steered in too late for the answer heads the work done for it, so that work starts
 * with it. Work the agent picks up by itself after a result, such as a sub-agent reporting back, starts where it
 * resumed, unless it carries on the turn before (`resumedTurns`: a goal still active, the commands the turn waited on
 * ending, a helper reporting back, a message from Ramu or another thread soon after): then the clock runs on from the
 * turn before, back to the message that started it, but never from before an active goal began: the work before it
 * was set was not the goal's. A result with nothing after it leaves the
 * clock on the turn it closed, which sub-agents may still be working under.
 */
export function turnStartedAt(events: readonly AgentEvent[]): number | null {
  const start = workStartedAt(events)
  const goal = activeGoalStartedAt(events)
  return start !== null && goal !== null && goal > start ? goal : start
}

/**
 * When the goal now active began: its first save, made with no turn counted yet, or the time that save carries when the
 * event has none. Null while no goal is active, or when that save is not among the events read (a thread opens on its
 * latest events), since a later save says only that the goal began earlier.
 */
function activeGoalStartedAt(events: readonly AgentEvent[]): number | null {
  const latest = events.findLast((event) => !event.agentId && event.kind === 'goal')
  const id = latest?.kind === 'goal' && latest.goal?.status === 'active' ? latest.goal.id : undefined
  if (!id) return null
  const first = events.find((event) => !event.agentId && event.kind === 'goal' && event.goal?.id === id)
  return first?.kind === 'goal' && first.goal?.turns === 0 ? (first.at ?? first.goal.updatedAt ?? null) : null
}

function workStartedAt(events: readonly AgentEvent[]): number | null {
  // Work picked up by itself that carries on the turn before (see `resumedTurns`): the clock runs on from that turn.
  const carriedOn = resumedTurns(events)
  let resumed: number | null = null
  // Where the turns crossed so far began, for when no message heads them.
  let earliest: number | null = null
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'user' && !event.steered) {
      // A message Ramu or another thread sent is work picked up by itself; the result before it decides.
      if (automaticMessage(event) && event.at !== undefined) {
        resumed = event.at
        continue
      }
      return event.at ?? resumed ?? earliest
    }
    if (event.kind === 'result' && resumed !== null) {
      if (!carriedOn.has(event)) return lateSteerAt(events, index) ?? resumed
      // The turn before belongs to the same run: look for where it began in turn.
      earliest = resumed
      resumed = null
      continue
    }
    if ((TURN_OUTPUT_KINDS.includes(event.kind) || event.kind === 'earlier-work') && event.at !== undefined)
      resumed = event.at
  }
  return resumed ?? earliest
}

/** The steered message a result's answer was written without: nothing the agent ran came between it and the result. */
function lateSteerAt(events: readonly AgentEvent[], result: number): number | null {
  for (let index = result - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'user' && event.joined) continue
    if (event.kind === 'user') return event.steered ? (event.at ?? null) : null
    if (event.kind === 'tool-use' || event.kind === 'result' || (event.kind === 'earlier-work' && event.steps))
      return null
  }
  return null
}

const COMMAND_KEYS = ['command', 'query', 'pattern', 'url', 'description']
const PATH_KEYS = ['file_path', 'absolute_path', 'path', 'dir_path']

/** A string argument of a JSON tool input, read even when a long input arrived cut short. */
function argument(summary: string, keys: string[]): string | undefined {
  let input: Record<string, unknown> | null = null
  try {
    input = JSON.parse(summary) as Record<string, unknown>
  } catch {}
  for (const key of keys) {
    const raw = input
      ? input[key]
      : /^"((?:[^"\\]|\\.)*)/.exec(summary.split(`"${key}"`)[1]?.replace(/^\s*:\s*/, '') ?? '')?.[1]
    let value = raw
    if (!input && typeof raw === 'string')
      try {
        value = JSON.parse(`"${raw}"`) as string
      } catch {}
    if (typeof value === 'string' && value.trim()) return value
  }
  return undefined
}

/**
 * The command, file or query a tool works on, in one short line. Some providers summarise a call as its JSON input, whose
 * first line is just "{", so the telling argument is read from it instead: a file by its name, a command as written.
 */
export function toolStepDetail(event: { summary: string; locations?: { path: string }[] }): string {
  const summary = event.summary.trim()
  if (!/^[{[]/.test(summary)) return summary.split('\n')[0]!.slice(0, 80)
  const path = argument(summary, PATH_KEYS) ?? event.locations?.[0]?.path
  const line = argument(summary, COMMAND_KEYS) ?? (path ? path.split(/[\\/]/).filter(Boolean).at(-1) : undefined)
  return (line ?? '').trim().split('\n')[0]!.slice(0, 80)
}

/** One action of the running turn, for the working sheet: what it did and whether it has finished. */
export interface TurnStep extends AgentStep {
  done: boolean
}

/** The main agent's latest actions since the person's last message, newest last; at most `limit`. */
export function turnSteps(events: readonly AgentEvent[], limit = 6): TurnStep[] {
  const finished = new Set<string>()
  const steps: TurnStep[] = []
  for (let index = events.length - 1; index >= 0 && steps.length < limit; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'user') break
    if (event.kind === 'tool-result' && !event.running) finished.add(event.toolUseId)
    else if (event.kind === 'tool-use') {
      const done = finished.has(event.toolUseId)
      const detail = toolStepDetail(event)
      steps.push({ label: toolVerb(KIND_VERB[toolKind(event)], !done), done, ...(detail ? { detail } : {}) })
    }
  }
  return steps.reverse()
}

/** "12s", "1m 05s", "1h 02m": how long the turn has been working. */
export function elapsedText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** What the agent is doing now, for the line above the composer: "Running" + "pnpm test", or "Working". */
export interface AgentStep {
  label: string
  /** The command, file or query of the running tool. */
  detail?: string
  /**
   * The running call only waits on work elsewhere (CI, an Expo build, a deploy, an upload), since `since`: the thread
   * reads as waiting for it and holds no agent slot on its host.
   */
  remote?: { kind: RemoteKind; since?: number }
}

export function currentStep(state: AgentSessionState | undefined, events: readonly AgentEvent[]): AgentStep | null {
  if (state === 'starting') return { label: 'Starting…' }
  if (state !== 'running') return null
  const finished = new Set<string>()
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'tool-result' && !event.running) finished.add(event.toolUseId)
    else if (event.kind === 'tool-use' && !finished.has(event.toolUseId)) {
      const detail = toolStepDetail(event)
      const kind = toolKind(event)
      const remote = kind === 'execute' && detail ? remoteWait(detail) : null
      return {
        label: toolVerb(KIND_VERB[kind], true),
        ...(detail ? { detail } : {}),
        ...(remote ? { remote: { kind: remote, ...(event.at ? { since: event.at } : {}) } } : {}),
      }
    } else if (event.kind === 'user' || event.kind === 'result') break
  }
  return { label: agentActivityLabel(state) ?? 'Working' }
}

/**
 * The line under a steer waiting for the running turn, in plain words, with how many messages wait as one. `detail`
 * names the call it waits on (the command or file) for a tooltip: beside the message it read as part of what was sent.
 */
export function steerWaitLine(
  step: AgentStep | null | undefined,
  count = 1,
): { text: string; values?: Record<string, string>; detail?: string } {
  return {
    ...(count > 1
      ? { text: '{0} messages · send after the current step', values: { 0: String(count) } }
      : { text: 'Sends after the current step' }),
    ...(step?.detail ? { detail: step.detail } : {}),
  }
}

/** A provider's tool call as a turn call: the file it touched, or the command or query it ran. */
export function turnCall(event: Extract<AgentEvent, { kind: 'tool-use' }>, running: boolean): TurnCall {
  const subject = event.locations?.[0]?.path ?? toolStepDetail(event)
  return { kind: toolKind(event), running, ...(subject ? { subject } : {}) }
}

/** The main agent's calls since the person's last message, oldest first, each marked running until its result. */
export function turnCalls(events: readonly AgentEvent[]): TurnCall[] {
  const finished = new Set<string>()
  const calls: TurnCall[] = []
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'user' && !event.steered) break
    if (event.kind === 'tool-result' && !event.running) finished.add(event.toolUseId)
    else if (event.kind === 'tool-use') calls.push(turnCall(event, !finished.has(event.toolUseId)))
  }
  return calls.reverse()
}
