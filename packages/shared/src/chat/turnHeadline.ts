import type { AgentSessionState, AgentToolKind } from '../types'
import { mcpToolWords } from '@ramu/shared/chat/mcpToolWords'

/** One call the main agent made in a turn, as the turn's live headline needs it; each app fills this from its own rows. */
export interface TurnCall {
  kind: AgentToolKind
  /** Provider tool name (`WebSearch`, `Write`, `Bash`, `mcp__...`) when known, for more specific live labels. */
  name?: string
  /** The command it ran, file it touched, query it searched, or URL it fetched, when known. */
  subject?: string
  /** Present-tense catalog label already phrased for a Ramu-owned tool (e.g. "Searching memory"). */
  label?: string
  running: boolean
}

/** A sub-agent or awaited background command holding the turn after the main reply. */
export interface WorkingWait {
  name: string
  /** Whether this wait is a background command rather than a sub-agent. */
  isCommand?: boolean
}

export interface WorkingHeadlineOptions {
  elapsed?: string
  goal?: boolean
  /** The thread's agent session is still starting. */
  starting?: boolean
  /** The agent is actively reasoning (or starting its turn before any tool call or reply). */
  thinking?: boolean
  /** Sub-agents or awaited background commands holding the turn. */
  waitingOn?: readonly WorkingWait[]
}

export type TurnOutcome = 'worked' | 'stopped' | 'failed'

export interface TurnOutcomeEvidence {
  /** Provider result explicitly reported a failure. */
  resultFailed?: boolean
  /** Provider result explicitly reported a stop/interruption. */
  resultInterrupted?: boolean
  /** A terminal state marker or error item recorded a failure (when no result settled the turn). */
  endedFailed?: boolean
  /** A terminal state marker recorded a stop (when no result settled the turn). */
  endedStopped?: boolean
  /** Whether this is the thread's latest turn, so live thread state applies to it. */
  isLast?: boolean
  /** The thread's current state (e.g. `'stopped'` by the person, or `'failed'`). */
  threadState?: AgentSessionState
  /** Explicit thread-level stop (e.g. Stop pressed in this client before the state event arrives). */
  threadStopped?: boolean
  /** Explicit thread-level failure. */
  threadFailed?: boolean
}

type Say = (text: string, values?: Record<string, string>) => string

const FILE_CHANGES = new Set<AgentToolKind>(['edit', 'delete', 'move'])
const READS = new Set<AgentToolKind>(['read'])
const TEST_RUNNERS = /^(vitest|jest|pytest|mocha|rspec|phpunit|playwright)$/
const TEST_WORDS = /^(test|tests|test:\S+|--test)$/
// A `test` argument only means a suite when a package manager or language tool runs it; `cat test` reads a file.
const TOOL_RUNNERS = /^(pnpm|npm|yarn|bun|npx|bunx|go|cargo|node|deno|dotnet|mix|swift|make|uv|poetry|python3?)$/
const MAX_COMMAND_LEN = 36
const MAX_SUBJECT_LEN = 32

/** Whether a shell command runs a test suite: `pnpm test`, `go test ./...`, `npx vitest`, `node --test`. */
function runsTests(command: string): boolean {
  return command.split(/&&|\|\||[;|\n]/).some((part) => {
    const words = part
      .trim()
      .split(/\s+/)
      .filter((word) => word && !/^\w+=/.test(word))
      .map((word) => word.split('/').at(-1) ?? word)
    const [first, ...rest] = words
    if (!first) return false
    return (
      words.some((word) => TEST_RUNNERS.test(word)) ||
      (TOOL_RUNNERS.test(first) && rest.some((word) => TEST_WORDS.test(word)))
    )
  })
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${space >= Math.floor(max * 0.55) ? cut.slice(0, space) : cut}…`
}

function shortFileName(subject: string | undefined): string | undefined {
  const trimmed = subject?.trim()
  if (!trimmed || /^[{[]/.test(trimmed)) return undefined
  const base = trimmed
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop()
    ?.trim()
  return base ? truncate(base, MAX_SUBJECT_LEN) : undefined
}

function shortCommand(subject: string | undefined): string | undefined {
  const raw = subject?.trim()
  if (!raw || /^[{[]/.test(raw)) return undefined
  const firstLine = raw
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)
  if (!firstLine) return undefined
  const stripped = firstLine.replace(/^cd\s+(?:"[^"]+"|'[^']+'|\S+)\s*&&\s*/, '').trim()
  const clean = (stripped || firstLine).replace(/\s+/g, ' ').trim()
  return clean || undefined
}

function shortHost(subject: string | undefined): string | undefined {
  const trimmed = subject?.trim()
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return undefined
  try {
    const host = new URL(trimmed).hostname.replace(/^www\./i, '')
    return host ? truncate(host, MAX_SUBJECT_LEN) : undefined
  } catch {
    return undefined
  }
}

const normalizeName = (name: string | undefined) => (name ?? '').toLowerCase().replace(/[^a-z]/g, '')
const isWriteTool = (name: string | undefined) => /^(write|writefile|createfile|writetofile)$/.test(normalizeName(name))
const isWebSearchTool = (name: string | undefined) => /^(websearch|searchweb)$/.test(normalizeName(name))

function cleanOtherTool(name: string | undefined): string | undefined {
  const trimmed = name?.trim()
  if (!trimmed || /^(other|tool)$/i.test(trimmed)) return undefined
  const label = mcpToolWords(trimmed, '').verb.trim()
  return label ? truncate(label, MAX_SUBJECT_LEN) : undefined
}

/** How many distinct files (or calls, where the file is unknown) the active calls touched. */
function distinct(calls: readonly TurnCall[], kinds: ReadonlySet<AgentToolKind>): number {
  const subjects = new Set<string>()
  let unnamed = 0
  for (const call of calls)
    if (kinds.has(call.kind)) {
      if (call.subject) subjects.add(call.subject)
      else unnamed++
    }
  return subjects.size + unnamed
}

function singleCallLabel(call: TurnCall, say: Say): string {
  if (call.label) return say(call.label)
  if (call.kind === 'execute') {
    const command = shortCommand(call.subject)
    if (!command) return say('Running command')
    if (command.length <= MAX_COMMAND_LEN) return say('Running {0}', { 0: command })
    if (runsTests(command)) return say('Running tests')
    return say('Running {0}', { 0: truncate(command, MAX_COMMAND_LEN) })
  }
  if (call.kind === 'edit') {
    const file = shortFileName(call.subject)
    if (isWriteTool(call.name)) return file ? say('Writing {0}', { 0: file }) : say('Writing file')
    return file ? say('Editing {0}', { 0: file }) : say('Editing file')
  }
  if (call.kind === 'delete') {
    const file = shortFileName(call.subject)
    return file ? say('Deleting {0}', { 0: file }) : say('Deleting file')
  }
  if (call.kind === 'move') {
    const file = shortFileName(call.subject)
    return file ? say('Moving {0}', { 0: file }) : say('Moving file')
  }
  if (call.kind === 'read') {
    const file = shortFileName(call.subject)
    return file ? say('Reading {0}', { 0: file }) : say('Reading')
  }
  if (call.kind === 'search') return say(isWebSearchTool(call.name) ? 'Searching the web' : 'Searching files')
  if (call.kind === 'fetch') {
    const host = shortHost(call.subject)
    return host ? say('Reading {0}', { 0: host }) : say('Reading the web')
  }
  if (call.kind === 'think') return say('Thinking')
  if (call.kind === 'switch_mode') return say('Changing mode')
  const tool = cleanOtherTool(call.name)
  return tool ? say('Using {0}', { 0: tool }) : say('Using tool')
}

function parallelLabel(active: readonly TurnCall[], say: Say): string {
  if (active.every((call) => FILE_CHANGES.has(call.kind))) {
    const files = distinct(active, FILE_CHANGES)
    return files <= 1 ? singleCallLabel(active.at(-1)!, say) : say('Editing {0} files', { 0: String(files) })
  }
  if (active.every((call) => READS.has(call.kind))) {
    const files = distinct(active, READS)
    return files <= 1 ? singleCallLabel(active.at(-1)!, say) : say('Reading {0} files', { 0: String(files) })
  }
  if (active.every((call) => call.kind === 'execute')) {
    if (active.every((call) => call.subject && runsTests(call.subject))) return say('Running tests')
    return say('Running {0} commands', { 0: String(active.length) })
  }
  if (active.every((call) => call.kind === 'search' && isWebSearchTool(call.name))) return say('Searching the web')
  if (active.every((call) => call.kind === 'search')) return say('Searching files')
  if (active.every((call) => call.kind === 'fetch')) return say('Reading the web')
  if (active.every((call) => call.kind === 'think')) return say('Thinking')
  return `${singleCallLabel(active.at(-1)!, say)} (+${active.length - 1})`
}

function waitingLabel(waitingOn: readonly WorkingWait[], say: Say): string {
  if (waitingOn.length === 1) return say('Waiting on {0}', { 0: truncate(waitingOn[0]!.name, MAX_SUBJECT_LEN) })
  if (waitingOn.every((entry) => entry.isCommand)) return say('Running {0} commands', { 0: String(waitingOn.length) })
  if (waitingOn.every((entry) => !entry.isCommand)) return say('Waiting on {0} agents', { 0: String(waitingOn.length) })
  return say('Waiting on {0} tasks', { 0: String(waitingOn.length) })
}

/** What the currently running calls or turn phase are doing; null when falling back to Working / Working on goal. */
function doing(calls: readonly TurnCall[], say: Say): string | null {
  const active = calls.filter((call) => call.running)
  if (!active.length) return null
  return active.length === 1 ? singleCallLabel(active[0]!, say) : parallelLabel(active, say)
}

/**
 * A running turn's line: what it is doing right now and, given `elapsed`, for how long ("Editing file.ts · 12s",
 * "Running pnpm test · 40s", "Thinking · 3s"). When no call is running it falls back to waiting helpers, Thinking,
 * Working on goal, or Working.
 */
export function workingHeadline(
  calls: readonly TurnCall[],
  say: Say,
  { elapsed, goal = false, starting = false, thinking = false, waitingOn }: WorkingHeadlineOptions = {},
): string {
  const phrase = starting
    ? say('Starting…')
    : (doing(calls, say) ??
      (waitingOn?.length
        ? waitingLabel(waitingOn, say)
        : thinking
          ? say('Thinking')
          : say(goal ? 'Working on goal' : 'Working')))
  return elapsed === undefined ? phrase : `${phrase} · ${elapsed}`
}

/**
 * Decides a finished turn's outcome from explicit evidence only. A missing provider result (catching up, history cut,
 * a provider that omits result events, or going idle while waiting on a background command) never implies a stop:
 * without explicit failure or stop evidence the outcome is the neutral `'worked'`.
 */
export function turnOutcome({
  resultFailed = false,
  resultInterrupted = false,
  endedFailed = false,
  endedStopped = false,
  isLast = false,
  threadState,
  threadStopped = false,
  threadFailed = false,
}: TurnOutcomeEvidence = {}): TurnOutcome {
  if (resultFailed || endedFailed || (isLast && (threadFailed || threadState === 'failed'))) return 'failed'
  if (resultInterrupted || endedStopped || (isLast && (threadStopped || threadState === 'stopped'))) return 'stopped'
  return 'worked'
}

/**
 * A finished turn's summary line, with how long it took when known: "Worked for 1m 23s" (or "Worked"),
 * "Stopped after 12s" (or "Stopped"), or "Failed after 8s" (or "Failed").
 */
export function outcomeHeadline(outcome: TurnOutcome, say: Say, elapsed?: string): string {
  if (outcome === 'failed') return elapsed === undefined ? say('Failed') : say('Failed after {0}', { 0: elapsed })
  if (outcome === 'stopped') return elapsed === undefined ? say('Stopped') : say('Stopped after {0}', { 0: elapsed })
  return elapsed === undefined ? say('Worked') : say('Worked for {0}', { 0: elapsed })
}
