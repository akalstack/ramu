import type { AgentToolKind } from '../types'

/** One call the main agent made in a turn, as the turn's headline needs it; each app fills this from its own rows. */
export interface TurnCall {
  kind: AgentToolKind
  /** The command it ran or the file it touched, when known: two calls on one file count as one file. */
  subject?: string
  running: boolean
}

type Say = (text: string, values?: Record<string, string>) => string

const FILE_CHANGES = new Set<AgentToolKind>(['edit', 'delete', 'move'])
const READS = new Set<AgentToolKind>(['read'])
const TEST_RUNNERS = /^(vitest|jest|pytest|mocha|rspec|phpunit|playwright)$/
const TEST_WORDS = /^(test|tests|test:\S+|--test)$/
// A `test` argument only means a suite when a package manager or language tool runs it; `cat test` reads a file.
const TOOL_RUNNERS = /^(pnpm|npm|yarn|bun|npx|bunx|go|cargo|node|deno|dotnet|mix|swift|make|uv|poetry|python3?)$/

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

/** How many files (or calls, where the file is unknown) the calls of these kinds touched. */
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

function count(n: number, one: string, many: string, say: Say): string {
  return n === 1 ? say(one) : say(many, { 0: String(n) })
}

/** What the newest call still running does; null while none runs, as when the agent thinks or writes its reply. */
function doing(calls: readonly TurnCall[], say: Say): string | null {
  const current = calls.findLast((call) => call.running)
  if (!current) return null
  if (FILE_CHANGES.has(current.kind))
    return count(distinct(calls, FILE_CHANGES), 'Editing a file', 'Editing {0} files', say)
  if (current.kind === 'execute')
    return say(current.subject && runsTests(current.subject) ? 'Running tests' : 'Running a command')
  if (current.kind === 'read') return say('Reading')
  if (current.kind === 'search') return say('Searching')
  if (current.kind === 'fetch') return say('Reading the web')
  if (current.kind === 'think') return say('Thinking')
  return say('Using a tool')
}

/**
 * A running turn's line: what it is doing and, given `elapsed`, for how long ("Editing 3 files · 12s", "Running tests ·
 * 40s"). With no call running it says the agent is on it, or on the goal when the time is the goal's.
 */
export function workingHeadline(
  calls: readonly TurnCall[],
  say: Say,
  { elapsed, goal = false }: { elapsed?: string; goal?: boolean } = {},
): string {
  const phrase = doing(calls, say) ?? say(goal ? 'On the goal' : 'On it')
  return elapsed === undefined ? phrase : `${phrase} · ${elapsed}`
}

/**
 * A finished turn named by what it came to, and how long it took given `elapsed`: files it changed first, then commands
 * it ran, files it read, what it looked up, other tools; a turn with no calls answered ("Changed 4 files · 22s",
 * "Ran 3 commands · 1m 4s", "Answered · 9s").
 */
export function outcomeHeadline(calls: readonly TurnCall[], say: Say, elapsed?: string): string {
  const changed = distinct(calls, FILE_CHANGES)
  const commands = calls.filter((call) => call.kind === 'execute')
  const read = distinct(calls, READS)
  const used = calls.filter((call) => call.kind === 'other' || call.kind === 'switch_mode').length
  const phrase = changed
    ? count(changed, 'Changed a file', 'Changed {0} files', say)
    : commands.length
      ? commands.some((call) => call.subject && runsTests(call.subject))
        ? say('Ran tests')
        : count(commands.length, 'Ran a command', 'Ran {0} commands', say)
      : read
        ? count(read, 'Read a file', 'Read {0} files', say)
        : calls.some((call) => call.kind === 'search' || call.kind === 'fetch')
          ? say('Looked things up')
          : used
            ? count(used, 'Used a tool', 'Used {0} tools', say)
            : say('Answered')
  return elapsed === undefined ? phrase : `${phrase} · ${elapsed}`
}
