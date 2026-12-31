import { KIND_VERB, toolKind } from '@ramu/shared/chat/agentTools'
import { cleanTitle } from '@ramu/shared/chat/toolSummary'
import { describeRamuTool, normalizeToolUse, ramuTool } from '@ramu/shared/chat/ramuTools'
import { toolVerb } from '@ramu/shared/chat/toolStatus'
import { isMovableCall, workRowIcon, type WorkRowIcon } from '@ramu/shared/chat/workRow'
import { remoteWait, type RemoteKind } from '@ramu/shared/heavyCommands'
import type { AgentEvent, AgentSessionState, AgentToolKind } from '../types'
import { automaticMessage, resumedTurns, TURN_OUTPUT_KINDS } from '@ramu/shared/chat/turnResult'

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

type ToolUse = Extract<AgentEvent, { kind: 'tool-use' }>

const COMMAND_KEYS = [
  'command',
  'cmd',
  'CommandLine',
  'command_line',
  'commandLine',
  'query',
  'Query',
  'pattern',
  'Pattern',
  'url',
  'Url',
  'URL',
  'uri',
  'description',
]
const PATH_KEYS = [
  'file_path',
  'filePath',
  'absolute_path',
  'path',
  'Path',
  'notebook_path',
  'TargetPath',
  'DestinationPath',
  'dir_path',
  'SearchPath',
  'search_path',
  'DirectoryPath',
]

/** A string (or Codex argv command) argument of a JSON tool input, read even when a long input arrived cut short. */
function argument(summary: string, keys: readonly string[]): string | undefined {
  let input: Record<string, unknown> | null = null
  try {
    const parsed = JSON.parse(summary) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) input = parsed as Record<string, unknown>
  } catch {}
  for (const key of keys) {
    const raw = input
      ? input[key]
      : /^"((?:[^"\\]|\\.)*)/.exec(summary.split(`"${key}"`)[1]?.replace(/^\s*:\s*/, '') ?? '')?.[1]
    if (Array.isArray(raw) && raw.every((part) => typeof part === 'string')) {
      const parts = raw as string[]
      const script = parts.length === 3 && /^-l?c$/.test(parts[1]!) ? parts[2]! : parts.join(' ')
      if (script.trim()) return script
    }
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
export function toolStepDetail(event: { summary: string; input?: string; locations?: { path: string }[] }): string {
  const summary = event.summary.trim()
  if (summary && !/^[{[]/.test(summary)) return summary.split('\n')[0]!.slice(0, 80)
  for (const raw of [event.input?.trim(), summary]) {
    if (!raw || !/^[{[]/.test(raw)) continue
    const path = argument(raw, PATH_KEYS) ?? event.locations?.[0]?.path
    const line = argument(raw, COMMAND_KEYS) ?? (path ? path.split(/[\\/]/).filter(Boolean).at(-1) : undefined)
    if (line?.trim()) return line.trim().split('\n')[0]!.slice(0, 80)
  }
  const path = event.locations?.[0]?.path
  return path ? (path.split(/[\\/]/).filter(Boolean).at(-1) ?? '').slice(0, 80) : ''
}

function stepLabel(stored: ToolUse, running: boolean): { label: string; detail: string } {
  // Asked before unwrapping, which forgets that a call came from Ramu's own catalog.
  const call = ramuTool(stored)
  const event = normalizeToolUse(stored)
  if (call) {
    const row = describeRamuTool(call)
    return { label: running ? row.running : row.done, detail: row.subject ?? '' }
  }
  const normalized = event.name.toLowerCase().replace(/[^a-z]/g, '')
  const baseVerb = /^(websearch|searchweb)$/.test(normalized)
    ? 'Searched the web'
    : /^(write|writefile|createfile|writetofile)$/.test(normalized)
      ? 'Wrote'
      : /^(glob|list|ls|listfiles|listdir|findbyname)$/.test(normalized)
        ? 'Listed'
        : KIND_VERB[toolKind(event)]
  const detail = toolKind(event) === 'other' ? (toolName(event) ?? '') : toolStepDetail(event)
  if (running && !detail) {
    // A step carries no placeholders, so a tool with no name to show is just "a tool".
    const { label, values } = undescribed(event)
    return { label: values ? 'Using a tool' : label, detail }
  }
  return { label: toolVerb(baseVerb, running), detail }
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
    if (event.kind === 'user' && !event.steered) break
    if (event.kind === 'tool-result' && !event.running) finished.add(event.toolUseId)
    else if (event.kind === 'tool-use') {
      const done = finished.has(event.toolUseId)
      const { label, detail } = stepLabel(event, !done)
      steps.push({ label, done, ...(detail ? { detail } : {}) })
    }
  }
  return steps.reverse()
}

/** "0s", "12s", "1m 05s", "1h 02m": live ticking elapsed time (zero-padded so digits don't jitter). */
export function elapsedText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** "<1s", "35s", "1m", "12m 48s", "1h", "1h 5m": human duration for finished turns, thoughts and tasks. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return '<1s'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) {
    const rem = seconds % 60
    return rem === 0 ? `${minutes}m` : `${minutes}m ${rem}s`
  }
  const hours = Math.floor(minutes / 60)
  const rem = minutes % 60
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`
}

/** What the agent is doing now, for the line above the composer: "Running" + "pnpm test", "Thinking", or "Working". */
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
  let sawTextOrTool = false
  let sawThinking = false
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'tool-result' && !event.running) {
      finished.add(event.toolUseId)
      sawTextOrTool = true
    } else if (event.kind === 'tool-use') {
      if (!finished.has(event.toolUseId)) {
        const { label, detail } = stepLabel(event, true)
        const remote = toolKind(event) === 'execute' && detail ? remoteWait(detail) : null
        return {
          label,
          ...(detail ? { detail } : {}),
          ...(remote ? { remote: { kind: remote, ...(event.at ? { since: event.at } : {}) } } : {}),
        }
      }
      sawTextOrTool = true
    } else if (event.kind === 'thinking') {
      if (!sawTextOrTool) sawThinking = true
    } else if (event.kind === 'text' || event.kind === 'content') {
      sawTextOrTool = true
    } else if ((event.kind === 'user' && !event.steered) || event.kind === 'result') break
  }
  if (sawThinking) return { label: 'Thinking' }
  return { label: agentActivityLabel(state) ?? 'Working' }
}

/**
 * Whether the main agent's latest turn is actively thinking (streaming a thinking block or before its first tool/reply).
 */
export function isTurnThinking(events: readonly AgentEvent[]): boolean {
  const finished = new Set<string>()
  let sawOutput = false
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'tool-result' && !event.running) {
      finished.add(event.toolUseId)
      sawOutput = true
    } else if (event.kind === 'tool-use') {
      if (!finished.has(event.toolUseId)) return false
      sawOutput = true
    } else if (event.kind === 'thinking') {
      return !sawOutput
    } else if (event.kind === 'text' || event.kind === 'content') {
      return false
    } else if (event.kind === 'result') {
      return false
    } else if (event.kind === 'user' && !event.steered) {
      return !sawOutput
    }
  }
  return !sawOutput
}

/** What the one live line says about a call while tool calls are hidden. */
export type LatestCall = CallWords & {
  id: string
  /** It is a command at work that can go to the background, where the agent allows that. */
  movable: boolean
  /** The mark the call's own row wears. */
  icon: WorkRowIcon
}

type CallWords =
  /** The agent's or provider's own words for the call, shown as they are. */
  | { words: string }
  /** Ramu's own label, to translate, with what fills its placeholders. */
  | { label: string; values?: Record<string, string> }

const UNDESCRIBED: Record<AgentToolKind, string> = {
  read: 'Reading a file',
  edit: 'Editing a file',
  delete: 'Deleting a file',
  move: 'Moving a file',
  search: 'Searching',
  execute: 'Running a command',
  fetch: 'Reading a web page',
  think: 'Thinking',
  switch_mode: 'Changing mode',
  other: 'Using a tool',
}

/** Providers' own tools whose name alone would not say what is happening, by name without case or punctuation. */
const BUILT_IN: Record<string, string> = {
  websearch: 'Searching the web',
  searchweb: 'Searching the web',
  todowrite: 'Updating the to-do list',
  updatetodos: 'Updating the to-do list',
  todoread: 'Reading the to-do list',
  toolsearch: 'Looking for a tool',
  task: 'Running a sub-agent',
  agent: 'Running a sub-agent',
  sendmessage: 'Messaging a sub-agent',
  skill: 'Reading a skill',
  question: 'Asking you a question',
  askuserquestion: 'Asking you a question',
  enterplanmode: 'Changing mode',
  exitplanmode: 'Changing mode',
  bashoutput: 'Reading command output',
  taskoutput: 'Reading command output',
  killshell: 'Stopping a command',
  taskstop: 'Stopping a command',
  schedulewakeup: 'Scheduling a check back',
  generateimage: 'Making an image',
  imagegeneration: 'Making an image',
  listmcpresourcestool: 'Reading connected app data',
  readmcpresourcetool: 'Reading connected app data',
}

/** Names that only say a tool was called. */
const NAMELESS =
  /^(?:tool|other|mcp|mcp_tool|use_mcp_tool|call_mcp_tool|mcp_call|invoke_mcp_tool|call_tool|tool_call)$/i

/** A tool's name as words ("jira: create issue"), or nothing when it names no tool. */
function toolName(event: ToolUse): string | undefined {
  const input = inputFields(event.input)
  let name = event.name.trim()
  if (NAMELESS.test(name)) {
    const inner = input.toolName ?? /^(?:Running|Run)\s+([\w.-]+)\??$/i.exec(event.title?.trim() ?? '')?.[1]
    if (typeof inner !== 'string' || NAMELESS.test(inner)) return undefined
    const server = input.providerIdentifier
    name = typeof server === 'string' ? `mcp__${server}__${inner}` : inner
  }
  if (!/^[\w.:/-]{2,80}$/.test(name)) return undefined
  return name
    .replace(/^(?:mcp__)?shared_mcp(?:__|\.|_)/, '')
    .replace(/^mcp__(?:ramu__)?/, '')
    .replace(/^(.+?)(?:-[0-9a-f]{6})?__/, '$1: ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_+/g, ' ')
    .toLowerCase()
}

/** A call nothing describes, by what its tool does or else by the tool's name. */
function undescribed(event: ToolUse): { label: string; values?: Record<string, string> } {
  const builtIn = BUILT_IN[event.name.toLowerCase().replace(/[^a-z]/g, '')]
  if (builtIn) return { label: builtIn }
  const kind = toolKind(event)
  const name = kind === 'other' ? toolName(event) : undefined
  return name ? { label: 'Using {name}', values: { name } } : { label: UNDESCRIBED[kind] }
}

/** The input values a title must not repeat: what the call was given is never shown on the line. */
const GIVEN_KEYS = ['command', 'file_path', 'path', 'query', 'pattern', 'url', 'prompt']

function inputFields(input: string | undefined): Record<string, unknown> {
  if (!input?.startsWith('{')) return {}
  try {
    return JSON.parse(input) as Record<string, unknown>
  } catch {
    return {}
  }
}

function callWords(stored: ToolUse): CallWords {
  // Asked before unwrapping, which forgets that a call came from Ramu's own catalog.
  const call = ramuTool(stored)
  const event = normalizeToolUse(stored)
  if (call) {
    const { running } = describeRamuTool(call)
    // A tool newer than this list reads as "Using" beside its name in a row; the one line has to carry the name itself.
    return running === 'Using'
      ? { label: 'Using {name}', values: { name: call.name.replace(/_/g, ' ') } }
      : { label: running }
  }
  const kind = toolKind(event)
  const input = inputFields(event.input)
  const described = typeof input.description === 'string' ? input.description.trim() : ''
  // Only a command's or a helper's `description` is about the call; elsewhere it is something the tool was given.
  if (kind === 'execute' || /^(?:agent|task)$/i.test(event.name)) {
    const words = cleanTitle(described, event.name)
    if (words) return { words }
  }
  const title = event.title?.trim() ?? ''
  const given = [
    event.summary,
    ...GIVEN_KEYS.map((key) => input[key]),
    ...(event.locations ?? []).map((location) => location.path.split(/[\\/]/).at(-1)),
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 2)
  // Some providers title a call with the command or the path itself.
  const raw =
    title === described || /^[`$]/.test(title) || given.some((value) => title.includes(value) || value.includes(title))
  const words = raw ? undefined : cleanTitle(title, event.name)
  return words ? { words } : undescribed(event)
}

/**
 * The call the turn is at, in plain words: the newest command still at work, else the newest call still running, else the
 * newest one, which stays until the next starts. `queued` tells a command that waits for room, which cannot be moved. Null before the turn's first call, and once the turn has a result.
 */
export function latestCall(
  events: readonly AgentEvent[],
  queued: (toolUseId: string) => boolean = () => false,
): LatestCall | null {
  const ended = new Set<string>()
  let newest: ToolUse | undefined
  let running: ToolUse | undefined
  let command: ToolUse | undefined
  for (let index = events.length - 1; index >= 0 && !command; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'tool-result' && !event.running) ended.add(event.toolUseId)
    if (event.kind === 'tool-use') {
      newest ??= event
      if (ended.has(event.toolUseId)) continue
      running ??= event
      if (isMovableCall(event.name, queued(event.toolUseId))) command = event
    }
    if (event.kind === 'result' || (event.kind === 'user' && !event.steered)) break
  }
  const call = command ?? running ?? newest
  if (!call) return null
  const tool = normalizeToolUse(call)
  return {
    ...callWords(call),
    id: call.toolUseId,
    movable: !!command,
    icon: workRowIcon({ name: tool.name, kind: toolKind(tool), ramu: !!ramuTool(tool) }),
  }
}

/** Whether a message sent into the turn at work is still the last thing in it: no call, thought or reply came after. */
export function messageLast(events: readonly AgentEvent[]): boolean {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'user' && event.steered && automaticMessage(event)) continue
    if (event.kind === 'user') return !!event.steered
    if (['tool-use', 'thinking', 'text', 'result'].includes(event.kind)) return false
  }
  return false
}
