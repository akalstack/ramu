// A thread's card in the chat that started it: what the host observed, never what the thread's agent wrote. Every fact
// here is read from host state (the thread's Changes, its tool calls' exit codes, its pull request) with no model call,
// and a claim in the thread's report that the host did not observe is marked beside it.
import type { AgentStep } from './chat/agentActivity'
import { toolKind } from './chat/agentTools'
import type { Ordinal } from './i18n'
import { holdStatus, roomAction } from './chat/threadStatus'
import type { QuickOutcome } from './chat/goalHistory'
import type {
  AgentEvent,
  AgentSettings,
  ChangeReview,
  ChatGoal,
  GoalEvidence,
  Task,
  TaskPullRequest,
  TaskStatus,
  ThreadHold,
  ThreadInputSummary,
} from './types'
import type { ThreadStarter } from './workThreads'
import type { StatusKind } from './tokens'

/**
 * How one check came out, as the host saw it: `passed` only when it exited 0 after the thread's last file edit, its
 * exit status was its own and it ran at least one test.
 */
export type WorkCheckVerdict =
  /** Exited 0 after the last edit, with its own exit status. */
  | 'passed'
  /** Exited non-zero. */
  | 'failed'
  | 'running'
  /** Exited 0, but files changed after it ran, so it says nothing about the code as it is. */
  | 'stale'
  /** Its exit status was hidden: `|| true`, a pipe without `pipefail`, or a later command decides the status. */
  | 'masked'
  /** Exited 0 having collected no tests. */
  | 'no-tests'

export interface WorkCheck {
  /** The command as it ran, one line. */
  command: string
  verdict: WorkCheckVerdict
  /** A short English name for it ("typecheck", "web tests", "desktop smoke"); absent from older hosts. */
  label?: string
  /** The exit code the host saw of the check's own, when it saw one. */
  exitCode?: number
  /** How long the run took, in milliseconds, when its start and end were both timed. */
  durationMs?: number
}

export interface WorkCardFile {
  repoName: string
  path: string
  status: 'added' | 'modified' | 'deleted'
}

/** Something the thread's report says that the host did not observe. */
export interface WorkCardClaim {
  kind: 'file' | 'check'
  /** The file or check as the report names it. */
  text: string
}

/** Who a card's thread works for, with a routine named, as the card says it. */
export type WorkCardOwner =
  | { kind: 'you' }
  | { kind: 'ramu' }
  | { kind: 'routine'; name: string }
  /** A channel's Can ask sender, by the channel's name. */
  | { kind: 'channel'; name: string }

/** A thread's card, built on the thread's own host. */
export interface WorkCard {
  taskId: string
  /** The thread's latest main session, which Reply, Stop and Change act on; null before its agent started. */
  sessionId: string | null
  job: string
  owner: WorkCardOwner
  project: { id: string; name: string }
  identity: { id: string; name: string; color: string } | null
  /** The host the thread runs on, by its own name. */
  host: string
  /** The model, effort and access the thread runs with, or starts with while it waits; null when neither is known. */
  settings: AgentSettings | null
  state: TaskStatus
  /** The main agent is working now, so Stop applies. */
  working: boolean
  /** What the main agent is doing now, as one line ("Running" + "pnpm test"); null when it is not working. */
  step?: AgentStep | null
  files: WorkCardFile[]
  checks: WorkCheck[]
  pullRequest: TaskPullRequest | null
  /** The thread's latest production deploy request: still asked, allowed or declined. */
  deploy: 'asked' | 'allowed' | 'declined' | null
  /** Claims in the thread's report the host did not observe. */
  unobserved: WorkCardClaim[]
  /** Approvals and questions the thread waits on. */
  waiting: ThreadInputSummary | null
  /** Project, model and access can still change: the thread has not changed files and is not archived. */
  changeable: boolean
  /**
   * The finish line the thread works toward on its own: how it stands, and the project's check of it once that ran
   * (null before then or without one).
   */
  goal: {
    objective: string
    status: ChatGoal['status']
    checked: boolean | null
    /** The latest quick check after a turn, shown as one quiet line; null before the first or when it is off. */
    quick?: { outcome: QuickOutcome; at: number } | null
    /** Automatic turns taken so far, and the most it may take (null is no limit); absent from older hosts. */
    turns?: number
    limit?: number | null
  } | null
  /** What the thread waits for on its host: its turn on the screen or an app, or room to start (with Start now). */
  hold?: ThreadHold | null
  /** The thread its start waits for, until that one is delivered or stopped; absent from older hosts. */
  startsAfter?: { taskId: string; title: string } | null
  /**
   * Its model is at a usage limit while it waits to start, or every model it may use is while it waits to go on: when the
   * limit lifts or Ramu next tries, null when that is not known. Absent when nothing limits it, and from older hosts.
   */
  limit?: { until: number | null } | null
  /** When the thread last did something, for the strip's time; absent from older hosts. */
  lastActiveAt?: number
}

/**
 * What a thread card offers, from the thread's live state: `start` while its start or next turn waits for room (Start
 * now or Continue now),
 * `waiting` for its turn on the screen or an app, `answer` while it waits on the person, `running` while it works,
 * `review` once it finished with a result, and `open` otherwise.
 */
export type ThreadCardAction = 'start' | 'waiting' | 'answer' | 'running' | 'review' | 'open'

/** The parts of a thread a card's action follows: the sidebar's list entry and the card read both carry them. */
export type ThreadCardLive = Pick<Task, 'status' | 'hold' | 'inputSummary' | 'executionState' | 'helperSummary'>

/**
 * The card's action: input the person owes first, then its turn on the screen or an app, then live work, then room to
 * start. A running thread never offers Start now, whatever is still in line for it, so once it runs (by itself, from
 * the thread list or because the person opened it) the card follows.
 */
export function threadCardAction(live: ThreadCardLive): ThreadCardAction {
  if (live.inputSummary?.count || live.status === 'needs-input' || live.executionState === 'needs-input')
    return 'answer'
  if (live.hold && live.hold.kind !== 'room') return 'waiting'
  if (
    live.status === 'running' ||
    live.executionState === 'starting' ||
    live.executionState === 'running' ||
    live.helperSummary?.active
  )
    return 'running'
  if (live.hold) return 'start'
  if (live.status === 'ready-for-review') return 'review'
  return 'open'
}

/** The card's state words for each action, as English translation keys; `start` and `waiting` say what they wait for. */
export const THREAD_CARD_LABELS: Record<Exclude<ThreadCardAction, 'start' | 'waiting' | 'open'>, string> = {
  answer: 'Needs input',
  running: 'Running',
  review: 'Ready for review',
}

/** Each check verdict's words, as English translation keys, the same on the desktop and the phone. */
export const WORK_CHECK_LABELS: Record<WorkCheckVerdict, string> = {
  passed: 'Passed',
  failed: 'Failed',
  running: 'Running',
  stale: 'Ran before the last edit',
  masked: 'Status unknown',
  'no-tests': 'No tests ran',
}

/** How many checks came out each way, as English translation keys with the count as `{0}`. */
const CHECK_COUNT_LABELS: Record<WorkCheckVerdict, string> = {
  failed: '{0} failed',
  running: '{0} running',
  passed: '{0} passed',
  stale: '{0} before the last edit',
  'no-tests': '{0} ran no tests',
  masked: '{0} status unknown',
}

/**
 * The card's one line about checks: each verdict with its count, failures first. A check whose status was hidden is
 * counted last and quietly, since it says nothing either way.
 */
export function checkSummary(
  checks: readonly WorkCheck[],
): { verdict: WorkCheckVerdict; label: string; count: number }[] {
  return (Object.keys(CHECK_COUNT_LABELS) as WorkCheckVerdict[])
    .map((verdict) => ({
      verdict,
      label: CHECK_COUNT_LABELS[verdict],
      count: checks.filter((check) => check.verdict === verdict).length,
    }))
    .filter((part) => part.count > 0)
}

/** The most checks a card lists when opened; the thread's own view has them all. */
export const CHECKS_SHOWN = 4
/** Default visible check rows in the thread inspector before expanding. */
export const INSPECTOR_CHECKS_SHOWN = 5

/** A goal's state on the card, as English translation keys, the same on the desktop and the phone. */
export const WORK_GOAL_LABELS: Record<ChatGoal['status'], string> = {
  active: 'Working toward it',
  completed: 'Reached',
  blocked: 'Blocked',
  paused: 'Paused',
  'turn-limit': 'Stopped at the turn limit',
}

/** A production deploy's state on the card, as an English translation key. */
export const WORK_DEPLOY_LABELS: Record<NonNullable<WorkCard['deploy']>, string> = {
  asked: 'Production deploy waits for you',
  allowed: 'Production deploy allowed',
  declined: 'Production deploy declined',
}

/** The line marking a claim the host did not see, as an English translation key with the claim as `{0}`. */
export const claimLine = (claim: WorkCardClaim) =>
  claim.kind === 'file'
    ? 'Reported {0} changed; Ramu did not see it change'
    : 'Reported {0} passed; Ramu did not see it pass'

/** What `threads.card` answers: the card, or where a thread started on another host lives. */
export type WorkCardAnswer =
  | { card: WorkCard }
  /** A thread on another paired host: its host's name and its id there, null while it waits to start. */
  | { elsewhere: { host: string; taskId: string | null; state: string } }

/** One word of a shell command: its source text, and whether any of it was quoted or substituted. */
interface Word {
  text: string
  source: string
  quoted: boolean
}

/** One simple command of a shell command line, and the operator after it (`''` at the end). */
interface Segment {
  words: Word[]
  next: string
}

/**
 * Parses a shell command line into simple commands, the way a shell would split it: quotes, `$(…)` and backticks stay
 * inside their word, a heredoc's body and a comment are skipped, and `2>&1`-style redirects join nothing.
 */
function parseShell(command: string): Segment[] {
  const out: Segment[] = []
  let words: Word[] = []
  let word: Word | null = null
  let heredocs: { delimiter: string }[] = []
  let pendingHeredoc = false
  const finishWord = () => {
    if (!word) return
    if (pendingHeredoc) {
      heredocs.push({ delimiter: word.text })
      pendingHeredoc = false
    } else words.push(word)
    word = null
  }
  const finishSegment = (next: string) => {
    finishWord()
    if (words.length || out.length) out.push({ words, next })
    words = []
  }
  const append = (text: string, source: string, quoted: boolean) => {
    word ??= { text: '', source: '', quoted: false }
    word.text += text
    word.source += source
    word.quoted ||= quoted
  }
  /** The index just after the `)` closing the `(` at `index`, counting nesting and quotes. */
  const closeParen = (index: number) => {
    let depth = 0
    let quote: string | null = null
    for (let at = index; at < command.length; at++) {
      const char = command[at]!
      if (quote) {
        if (char === '\\' && quote === '"') at++
        else if (char === quote) quote = null
      } else if (char === '"' || char === "'") quote = char
      else if (char === '(') depth++
      else if (char === ')' && --depth === 0) return at + 1
    }
    return command.length
  }
  let index = 0
  while (index < command.length) {
    const char = command[index]!
    if (char === "'") {
      const end = command.indexOf("'", index + 1)
      const stop = end < 0 ? command.length : end
      append(command.slice(index + 1, stop), command.slice(index, stop + 1), true)
      index = stop + 1
      continue
    }
    if (char === '"') {
      let at = index + 1
      let text = ''
      while (at < command.length && command[at] !== '"') {
        if (command[at] === '\\' && at + 1 < command.length) at++
        text += command[at]
        at++
      }
      append(text, command.slice(index, at + 1), true)
      index = at + 1
      continue
    }
    if (char === '\\' && index + 1 < command.length) {
      // A backslash before a line break continues the line.
      if (command[index + 1] !== '\n') append(command[index + 1]!, command.slice(index, index + 2), false)
      index += 2
      continue
    }
    if (char === '$' && command[index + 1] === '(') {
      const end = closeParen(index + 1)
      append('', command.slice(index, end), true)
      index = end
      continue
    }
    if (char === '`') {
      const end = command.indexOf('`', index + 1)
      const stop = end < 0 ? command.length : end + 1
      append('', command.slice(index, stop), true)
      index = stop
      continue
    }
    if (char === '#' && !word) {
      while (index < command.length && command[index] !== '\n') index++
      continue
    }
    if (char === '\n') {
      const operator = /(&&|\|\||\|)\s*$/.test(command.slice(0, index)) ? null : ';'
      if (operator && (word || words.length)) finishSegment(operator)
      else finishWord()
      index++
      // A heredoc's body follows the line that opened it, up to its delimiter on a line of its own.
      for (const { delimiter } of heredocs) {
        while (index < command.length) {
          const lineEnd = command.indexOf('\n', index)
          const stop = lineEnd < 0 ? command.length : lineEnd
          const line = command.slice(index, stop)
          index = stop + 1
          if (line.trim() === delimiter) break
        }
      }
      heredocs = []
      continue
    }
    if (char === ' ' || char === '\t') {
      finishWord()
      index++
      continue
    }
    if (command.startsWith('<<<', index)) {
      // A here-string's word is data.
      finishWord()
      index += 3
      while (command[index] === ' ') index++
      pendingHeredoc = false
      const start = index
      word = { text: '', source: '', quoted: true }
      while (index < command.length && !/[\s;&|]/.test(command[index]!)) index++
      word.source = command.slice(start, index)
      word.text = '<<<'
      continue
    }
    if (command.startsWith('<<', index)) {
      finishWord()
      index += command[index + 2] === '-' ? 3 : 2
      while (command[index] === ' ') index++
      pendingHeredoc = true
      continue
    }
    // `2>&1`, `&>` and `>&2` redirect output; they join nothing.
    const redirect =
      char === '&' && (command[index + 1] === '>' || (index > 0 && /[<>]/.test(command[index - 1]!) && !!word))
    const two = command.slice(index, index + 2)
    const operator = redirect
      ? null
      : two === '&&' || two === '||'
        ? two
        : two === '|&'
          ? '|'
          : char === '|' || char === ';' || char === '&'
            ? char
            : char === '(' || char === ')'
              ? ';'
              : null
    if (operator) {
      finishSegment(operator)
      index += two === '&&' || two === '||' || two === '|&' ? 2 : 1
      continue
    }
    append(char, char, false)
    index++
  }
  finishWord()
  out.push({ words, next: '' })
  return out.filter((segment, at, all) => segment.words.length || at < all.length - 1)
}

const RUNNERS = new Set([
  'pnpm',
  'npm',
  'yarn',
  'bun',
  'npx',
  'bunx',
  'deno',
  'make',
  'cargo',
  'go',
  'uv',
  'poetry',
  'swift',
  'gradle',
  'gradlew',
  'mvn',
  'dotnet',
  'mix',
  'bundle',
  'rake',
  'turbo',
  'nx',
])
const TOOLS = new Set([
  'vitest',
  'jest',
  'pytest',
  'tsc',
  'eslint',
  'ruff',
  'mypy',
  'pyright',
  'rspec',
  'phpunit',
  'playwright',
  'ctest',
  'knip',
  'mocha',
  'xcodebuild',
])
const CHECK_WORD =
  /^(test|tests|typecheck|type-check|lint|check|build|vet|vitest|jest|pytest|tsc|eslint|clippy|e2e|spec|knip|ruff|mypy|pyright|rspec|verify)(:\S*)?$/i
/** Words that only run what follows them. */
const WRAPPERS = new Set(['env', 'time', 'command', 'nice', 'nohup', 'exec'])
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
const REDIRECT = /^\d*(>>?|<|&>)/

/** A segment's words from the program on: without assignments before it, wrappers and redirects. */
function commandWords(segment: Segment): Word[] {
  const words: Word[] = []
  let skipTarget = false
  for (const word of segment.words) {
    if (skipTarget) {
      skipTarget = false
      continue
    }
    if (!word.quoted && REDIRECT.test(word.source)) {
      // `> file` names its target in the next word; `>file` and `2>&1` carry it.
      skipTarget = /^\d*(>>?|<|&>)$/.test(word.source)
      continue
    }
    if (!words.length && !word.quoted && (ASSIGNMENT.test(word.source) || WRAPPERS.has(word.text))) continue
    words.push(word)
  }
  return words
}

/** Flags that only query a tool's version, help or SDK list rather than running a check. */
const PROBE_FLAG = /^(--version|-version|--help|-help|-h|-showsdks|-list)$/
const SHORT_VERSION_TOOLS = new Set([
  'tsc',
  'eslint',
  'knip',
  'ruff',
  'mypy',
  'pyright',
  'playwright',
  'vitest',
  'jest',
])

/** Whether one simple command runs a check: a real test, typecheck, lint or build runner, never data passed to one. */
function isCheck(segment: Segment): boolean {
  const words = commandWords(segment)
  const program = words[0]
  if (!program || program.quoted) return false
  const name = program.text.replace(/^.*\//, '')
  const rest = words.slice(1)
  if (TOOLS.has(name)) {
    if (rest.some((word) => !word.quoted && PROBE_FLAG.test(word.text))) return false
    if (SHORT_VERSION_TOOLS.has(name) && rest.length === 1 && !rest[0]!.quoted && rest[0]!.text === '-v') return false
    return true
  }
  if (name === 'python' || name === 'python3') {
    const module = rest.findIndex((word) => word.text === '-m')
    return module >= 0 && /^(pytest|unittest|mypy|ruff|pyright)$/.test(rest[module + 1]?.text ?? '')
  }
  if (name === 'node') return rest.some((word) => word.text === '--test')
  if (!RUNNERS.has(name)) return false
  return rest.some((word) => !word.quoted && !word.text.startsWith('-') && CHECK_WORD.test(word.text))
}

/** A check as the card names it: the command from its program on, one line, without redirects. */
const checkLabel = (segment: Segment) =>
  commandWords(segment)
    .map((word) => word.source)
    .join(' ')

/** The command a shell tool call ran, from its input as each provider writes it. */
export function toolCommand(input: string | undefined): string | null {
  if (!input?.trim()) return null
  if (!input.trim().startsWith('{')) return input.trim()
  try {
    const parsed = JSON.parse(input) as Record<string, unknown>
    for (const key of ['command', 'cmd', 'CommandLine', 'command_line', 'commandLine']) {
      const value = parsed[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
      if (Array.isArray(value) && value.every((part) => typeof part === 'string')) {
        // Codex runs `["bash", "-lc", "<script>"]`; the script is the command.
        const parts = value as string[]
        const script = parts.length === 3 && /^-l?c$/.test(parts[1]!) ? parts[2]! : parts.join(' ')
        if (script.trim()) return script.trim()
      }
    }
  } catch {
    return null
  }
  return null
}

/** Whether a command runs a check at all, so its exit code counts as one. */
export function runsCheck(command: string): boolean {
  return parseShell(command).some(isCheck)
}

/** The checks a command runs, each named by itself rather than by the whole command line. */
export function checkName(command: string): string {
  return parseShell(command).filter(isCheck).map(checkLabel).join(' && ')
}

/**
 * Whether a check in the command has its exit status hidden: by `||` (`|| true`, `|| echo`), by a pipe without
 * `pipefail` (`pnpm test | tail`), or by a later command after `;` or `&` deciding the status.
 */
export function masksStatus(command: string): boolean {
  const parts = parseShell(command)
  let pipefail = false
  return parts.some((segment, index) => {
    if (segment.words.some((word) => !word.quoted && word.text === 'pipefail')) pipefail = true
    if (!isCheck(segment)) return false
    for (let at = index; at < parts.length; at++) {
      const later = parts[at]!
      if (later.next === '') return false
      if (later.next === '&&') continue
      if (later.next === '|') {
        if (!pipefail) return true
        continue
      }
      // `|| exit 1` and `|| false` pass the failure on.
      if (later.next === '||') {
        const after = commandWords(parts[at + 1] ?? { words: [], next: '' }).map((word) => word.text)
        if ((after[0] === 'exit' && after[1] !== '0') || after[0] === 'false') return false
      }
      return true
    }
    return false
  })
}

const NO_TESTS = [
  /\bcollected 0 items\b/i,
  /\bno tests ran\b/i,
  /\bno tests found\b/i,
  /\bno test files found\b/i,
  /\[no test files\]/i,
  /\bno tests to run\b/i,
  /\bTests:\s+0 total\b/i,
  /\bRan 0 tests\b/i,
  /\b0 passing\b/i,
  /\bExecuted 0 tests\b/i,
]

/** Whether a test run's output says it collected no tests. */
export function ranNoTests(output: string): boolean {
  if (NO_TESTS.some((pattern) => pattern.test(output))) return true
  // Cargo prints a "running N tests" line per target; none with tests means none ran.
  const runs = [...output.matchAll(/\brunning (\d+) tests?\b/gi)].map((match) => Number(match[1]))
  return runs.length > 0 && runs.every((count) => count === 0)
}

function resultText(event: Extract<AgentEvent, { kind: 'tool-result' }>): string {
  const parts = [event.summary]
  for (const item of event.content ?? []) {
    if (item.type === 'text') parts.push(item.text)
    else if (item.type === 'terminal' && item.output) parts.push(item.output)
  }
  return parts.join('\n')
}

const oneLine = (command: string) => command.replace(/\s+/g, ' ').trim()

/** The check a tool call ran, as `observedChecks` reads it, or null when it ran none. */
export function checkCallCommand(event: Extract<AgentEvent, { kind: 'tool-use' }>): string | null {
  if (toolKind(event) !== 'execute') return null
  const command = toolCommand(event.input)
  return command && runsCheck(command) ? command : null
}

/**
 * The checks a thread ran, from its tool calls' exit codes, newest run of each command, oldest first. `events` are the
 * thread's sessions' events in order; edits by its helpers count, since they change the same files.
 */
export function observedChecks(events: readonly AgentEvent[]): WorkCheck[] {
  const calls = new Map<string, { command: string; at: number; startedAt?: number }>()
  const results = new Map<string, { index: number; event: Extract<AgentEvent, { kind: 'tool-result' }> }>()
  let lastEdit = -1
  events.forEach((event, index) => {
    if (event.kind === 'tool-use') {
      const kind = toolKind(event)
      if (kind === 'edit' || kind === 'delete' || kind === 'move') lastEdit = index
      else {
        const command = checkCallCommand(event)
        if (command) calls.set(event.toolUseId, { command, at: index, ...(event.at ? { startedAt: event.at } : {}) })
      }
    } else if (event.kind === 'tool-result') {
      if (calls.has(event.toolUseId)) results.set(event.toolUseId, { index, event })
      if (event.content?.some((item) => item.type === 'diff')) lastEdit = index
    }
  })
  const latest = new Map<string, WorkCheck & { at: number }>()
  for (const [toolUseId, call] of calls) {
    const result = results.get(toolUseId)
    const output = result ? resultText(result.event) : ''
    const masked = !!result && !result.event.running && !result.event.isError && masksStatus(call.command)
    // A hidden exit status is read from what the run printed, where its tool says so plainly; otherwise it stays unknown.
    const printed = masked ? printedOutcome(output) : null
    const verdict: WorkCheckVerdict =
      !result || result.event.running
        ? 'running'
        : result.event.isError || printed === 'failed'
          ? 'failed'
          : masked && !printed
            ? 'masked'
            : ranNoTests(output)
              ? 'no-tests'
              : call.at < lastEdit
                ? 'stale'
                : 'passed'
    const exitCode =
      verdict === 'failed' && result?.event.isError
        ? exitCodeOf(output)
        : verdict === 'passed' && !masked
          ? 0
          : undefined
    const endedAt = result && !result.event.running ? result.event.at : undefined
    const durationMs = call.startedAt && endedAt && endedAt >= call.startedAt ? endedAt - call.startedAt : undefined
    // A run is named by its checks, so the same check run again in another command line replaces it.
    const command = oneLine(checkName(call.command))
    latest.delete(command)
    latest.set(command, {
      command,
      verdict,
      label: checkShortLabel(command),
      ...(exitCode !== undefined ? { exitCode } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      at: call.at,
    })
  }
  // A run whose status was hidden, that collected no tests or ran before the last edit says nothing once the same check
  // later passed on its own: `pnpm test | tail` followed by a plain `pnpm test` that passed is one passing check.
  const runs = [...latest.values()]
  return runs
    .filter(
      (run) =>
        !DOUBTFUL.has(run.verdict) ||
        !runs.some((later) => later.at > run.at && later.verdict === 'passed' && later.command === run.command),
    )
    .map(({ at: _at, ...check }) => check)
}

/** The exit code a failed shell call's result names on its first lines ("Exit code 1"), when it names one. */
function exitCodeOf(output: string): number | undefined {
  const match = /\b(?:exit code|exited with code|exit status)[:\s]+(\d{1,3})\b/i.exec(output.slice(0, 400))
  return match ? Number(match[1]) : undefined
}

/** Lines a test runner, compiler or package manager prints only when a check failed. */
const PRINTED_FAILURE = [
  /\bTests?:?\s+[1-9]\d* failed\b/i,
  /\bTest Files\s+[1-9]\d* failed\b/i,
  /^\s*FAIL\s/m,
  /\b[1-9]\d* failing\b/,
  /\berror TS\d+:/,
  /\bFound [1-9]\d* errors?\b/,
  /\bERR_PNPM_[A-Z_]+/,
  /\bELIFECYCLE\b/,
  /\bnpm ERR!/,
  /\bCommand failed with exit code [1-9]/,
  /\b[1-9]\d* problems? \([1-9]\d* errors?/,
  /^error(?:\[E\d+\])?:/m,
  /^=+ .*\b[1-9]\d* failed\b/m,
  /\btest result: FAILED\b/,
  /^--- FAIL:/m,
  /\bBuild failed\b/i,
]
/** Lines a test runner, compiler or package manager prints when every check it ran passed. */
const PRINTED_SUCCESS = [
  /\bTests?\s+\d+ passed\b/,
  /\bTest Files\s+\d+ passed\b/,
  /\bTests:\s+\d+ passed, \d+ total\b/,
  /\b\d+ passing\b/,
  /^=+ \d+ passed\b/m,
  /\btest result: ok\./,
  /^ok\s+\S+\s+[\d.]+s$/m,
  /\bAll checks passed\b/i,
  /\bbuilt in [\d.]+m?s\b/,
  /^\S+ [\w:-]+: Done$/m,
]

/**
 * What a run with a hidden exit status printed about itself: `failed` when its output carries a failure line its tool
 * prints, `passed` when it carries the tool's success summary and no failure, null when it says neither.
 */
export function printedOutcome(output: string): 'passed' | 'failed' | null {
  if (PRINTED_FAILURE.some((pattern) => pattern.test(output))) return 'failed'
  return PRINTED_SUCCESS.some((pattern) => pattern.test(output)) ? 'passed' : null
}

/** What kind of check a word runs, as the English name a short label uses. */
function checkKind(word: string): string | null {
  const base = word.toLowerCase().split(':')[0]!
  if (/^(test|tests|vitest|jest|pytest|spec|rspec|mocha|phpunit|ctest)$/.test(base)) return 'tests'
  if (base === 'e2e' || base === 'playwright') return 'e2e tests'
  if (/^(typecheck|type-check|tsc|mypy|pyright)$/.test(base)) return 'typecheck'
  if (/^(lint|eslint|ruff|clippy|vet|knip)$/.test(base)) return 'lint'
  if (base === 'build' || base === 'xcodebuild') return 'build'
  if (base === 'check' || base === 'verify') return base
  return null
}

/** Flags that name the package a check runs in. */
const PACKAGE_FLAGS = new Set(['--filter', '-F', '--workspace', '-w', '-p', '--package'])

/**
 * A check's short name, from its command: what it runs and, for one package of a workspace, which ("web tests",
 * "server typecheck"), or a script's own name after its colon ("desktop smoke" for `test:desktop-smoke`). The full
 * command stays beside it; null when nothing in it names a check.
 */
export function checkLabelParts(command: string): { kind: string; scope?: string; script?: string }[] {
  return parseShell(command)
    .filter(isCheck)
    .flatMap((segment) => {
      const words = commandWords(segment)
      const name = words[0]!.text.replace(/^.*\//, '')
      let scope: string | undefined
      let found: string | null = null
      let script: string | undefined
      words.slice(1).forEach((word, at, rest) => {
        const text = word.text
        const flag = /^(--filter|--workspace|--package)=(.+)$/.exec(text)
        const value = flag ? flag[2] : PACKAGE_FLAGS.has(text) ? rest[at + 1]?.text : undefined
        // A filter naming one package names it; a glob or a changed-since filter names a set, which the label leaves out.
        if (value && /^@?[\w.-]+(?:\/[\w.-]+)?$/.test(value)) scope = value.replace(/^@[\w.-]+\//, '').replace(/^@/, '')
        if (found || word.quoted || text.startsWith('-')) return
        const kind = checkKind(text)
        if (!kind) return
        found = kind
        const suffix = text.split(':').slice(1).join(':')
        if (suffix) script = suffix.replace(/[-_:]+/g, ' ').trim()
      })
      const kind = found ?? checkKind(name)
      if (!kind) return []
      return [{ kind, ...(scope ? { scope } : {}), ...(script ? { script } : {}) }]
    })
}

/** A check's short name in English, as `WorkCheck.label` keeps it; the full command when nothing shorter names it. */
export function checkShortLabel(command: string): string {
  const parts = checkLabelParts(command)
  if (!parts.length) return command
  return parts.map((part) => [part.scope, part.script ?? part.kind].filter(Boolean).join(' ')).join(' + ')
}

const DOUBTFUL = new Set<WorkCheckVerdict>(['masked', 'no-tests', 'stale'])

/** The files a thread's Changes hold now: each file's latest change, leaving out turns that were undone or failed. */
export function changedFiles(reviews: readonly Pick<ChangeReview, 'state' | 'undoneAt' | 'files'>[]): WorkCardFile[] {
  const files = new Map<string, WorkCardFile>()
  for (const review of reviews) {
    if (review.undoneAt || review.state === 'failed') continue
    for (const file of review.files) {
      const key = `${file.repoName}\0${file.path}`
      const before = files.get(key)
      // A file the thread added and then deleted is no change at all.
      if (before?.status === 'added' && file.status === 'deleted') files.delete(key)
      else
        files.set(key, {
          repoName: file.repoName,
          path: file.path,
          status: before?.status === 'added' ? 'added' : file.status,
        })
    }
  }
  return [...files.values()].sort((a, b) => a.repoName.localeCompare(b.repoName) || a.path.localeCompare(b.path))
}

const normalize = (text: string) => oneLine(text).toLowerCase()

/** Whether a path the report names is one of the files the host saw change, in any form the agent may write it. */
function sawFile(claimed: string, files: readonly WorkCardFile[]): boolean {
  const bare = claimed.trim().replace(/^\.\//, '').replace(/\/+$/, '')
  return files.some(
    (file) =>
      bare === file.path ||
      bare === `${file.repoName}/${file.path}` ||
      bare.endsWith(`/${file.path}`) ||
      file.path.startsWith(`${bare}/`),
  )
}

/**
 * Claims in the thread's report that the host did not observe: a file it says it changed that is neither in Changes nor
 * among the files `seen` changed in its checkout (a script or a command edits files outside Changes), and a check it
 * says passed with no passing run of that command on the card.
 */
export function unobservedClaims(
  report: Pick<GoalEvidence, 'checks' | 'changedFiles'> | null | undefined,
  changes: readonly WorkCardFile[],
  checks: readonly WorkCheck[],
  seen: readonly string[] = [],
): WorkCardClaim[] {
  if (!report) return []
  const files = [...changes, ...seen.map((path): WorkCardFile => ({ repoName: '', path, status: 'modified' }))]
  const passing = checks.filter((check) => check.verdict === 'passed').map((check) => normalize(check.command))
  return [
    ...report.changedFiles
      .filter((path) => path.trim() && !sawFile(path, files))
      .map((path): WorkCardClaim => ({ kind: 'file', text: path })),
    ...report.checks
      .filter((check) => check.passed)
      .filter((check) => {
        const name = normalize(check.name)
        return !passing.some((command) => command.includes(name) || name.includes(command))
      })
      .map((check): WorkCardClaim => ({ kind: 'check', text: check.name })),
  ]
}

/** The thread's latest production deploy request and how it was answered. */
export function deployState(events: readonly AgentEvent[]): WorkCard['deploy'] {
  let asked: string | null = null
  let outcome: WorkCard['deploy'] = null
  for (const event of events) {
    if (event.kind === 'permission-request' && event.productionDeploy) {
      asked = event.requestId
      outcome = 'asked'
    } else if (event.kind === 'request-resolved' && event.requestId === asked)
      outcome = /^(allow|approved|accept)/i.test(event.outcome) ? 'allowed' : 'declined'
  }
  return outcome
}

/** The card's owner, with a routine or channel named. */
export function cardOwner(starter: ThreadStarter, routineName: (id: string) => string): WorkCardOwner {
  if (starter.kind === 'routine') return { kind: 'routine', name: routineName(starter.routineId) }
  return starter.kind === 'channel' ? { kind: 'channel', name: starter.name } : starter
}

/** Project, model and access can change until the thread changes files; an archived thread stays as it is. */
export const cardChangeable = (task: Pick<Task, 'status'>, files: readonly WorkCardFile[]) =>
  task.status !== 'archived' && files.length === 0

/**
 * Where one part of a request across projects stands. `checkpoint`: its branch is pushed, with nothing left unpushed,
 * and its checks pass (from the forge, or by exit code when the forge reports none), so parts that need it can start.
 */
export type WorkSplitPartState =
  /** Listed on the card; nothing runs until Start all. */
  | 'proposed'
  /** Started all, and waits for the parts it needs to reach their checkpoint. */
  | 'waiting'
  | 'running'
  | 'checkpoint'
  /** Its thread finished without a pushed branch with passing checks. */
  | 'finished'
  | 'failed'
  | 'stopped'
  /** Sent to the running thread it matched instead of starting. */
  | 'replied'

/** A part's chip on the card: its words (a translation key with values), a longer title and its tone. */
export interface WorkSplitPartChip {
  label: string
  values?: Record<string, string | number | Ordinal>
  /** The longer reason, for a hover and a screen reader. */
  title?: { text: string; values?: Record<string, string | number | Ordinal> }
  tone: 'neutral' | 'accent' | 'ok' | 'warn' | 'bad'
  /** Start now while its thread waits for room, the same control its sidebar row and card offer. */
  startNow?: 'start' | 'continue'
}

/**
 * What a part's chip says, with the same words its thread's sidebar row uses: Held only when a running thread may
 * already do it and the person decides, Waiting for room with its place in line and Start now, Starting, Running, Done
 * once pushed with passing checks, and Failed. `live` is the part's thread as this device's store has it, which hears
 * of a start or a wait before the card's own read does.
 */
export function splitPartChip(
  part: Pick<WorkSplitPart, 'state' | 'match' | 'taskId'>,
  live?: Pick<Task, 'status' | 'hold' | 'executionState'>,
): WorkSplitPartChip {
  if (part.state === 'proposed')
    return part.match
      ? {
          label: 'Held',
          title: part.match.files.length
            ? {
                text: 'Changes the same files as "{0}": {1}',
                values: { 0: part.match.job, 1: part.match.files.join(', ') },
              }
            : { text: 'A running thread may already do this: {0}', values: { 0: part.match.job } },
          tone: 'warn',
        }
      : { label: 'Not started', tone: 'neutral' }
  const working = part.state === 'running' || (part.state === 'finished' && live?.status === 'running')
  if (working && live?.hold) {
    const startNow = roomAction(live)
    if (live.hold.kind !== 'room' || startNow) {
      const status = holdStatus(live.hold)
      return {
        label: status.short,
        values: status.values,
        title: { text: status.full, values: status.values },
        tone: 'neutral',
        ...(startNow ? { startNow } : {}),
      }
    }
  }
  if (working)
    return !part.taskId || live?.executionState === 'starting'
      ? { label: 'Starting', tone: 'neutral' }
      : { label: 'Running', tone: 'accent' }
  switch (part.state) {
    case 'waiting':
      return {
        label: 'Waiting',
        title: { text: 'Starts once the parts it needs are pushed with passing checks' },
        tone: 'neutral',
      }
    case 'checkpoint':
      return { label: 'Done', title: { text: 'Pushed, checks passed' }, tone: 'ok' }
    case 'finished':
      return { label: 'Not pushed', title: { text: 'Finished, not pushed with passing checks' }, tone: 'warn' }
    case 'failed':
      return { label: 'Failed', tone: 'bad' }
    case 'stopped':
      return { label: 'Stopped', tone: 'neutral' }
    default:
      return { label: 'Sent to the running thread', tone: 'neutral' }
  }
}

/** One part of a request across projects: a thread in one project, and the parts whose result it builds on. */
export interface WorkSplitPart {
  /** A short name for the part, unique in its split, such as "api". */
  id: string
  job: string
  /** The brief its thread starts with. */
  prompt: string
  project: { id: string; name: string }
  /** The linked host the part runs on, by name; null on the host that holds the card. */
  host: string | null
  /** The ids of parts this one builds on; it starts once each reaches its checkpoint. */
  needs: string[]
  state: WorkSplitPartState
  /** Its thread, once started. */
  taskId: string | null
  sessionId: string | null
  /** The branch its thread works on, once it has one. */
  branch: string | null
  pullRequest: TaskPullRequest | null
  /**
   * A running thread in the same project whose scope or changed files overlap this part's scope, with the files both
   * may change, offered for Reply (Open), Start anyway or Wait for it instead of starting.
   */
  match: { taskId: string; job: string; files: string[] } | null
  error: string | null
  /** The finish line its thread keeps working toward until it is reached and checked; null without one. */
  goal: string | null
  /** Its own access, model handle and effort where they differ from the starting thread's; null where it uses that thread's. */
  access: AgentSettings['access'] | null
  model: string | null
  effort: string | null
}

/** Two parallel parts in one project whose branches Git could not merge. */
export interface WorkSplitConflict {
  /** The two parts' ids. */
  parts: [string, string]
  project: string
  /** The files Git could not merge. */
  files: string[]
  /** What the person chose: the later part rebases on the other, or both stay separate pull requests. */
  choice: 'rebase' | 'keep-both' | null
}

/** The split card: one request across projects, with its parts, conflicts and, at the end, the merge order. */
export interface WorkSplit {
  id: string
  /** The person's request in one line. */
  request: string
  state: 'proposed' | 'running' | 'done' | 'stopped'
  parts: WorkSplitPart[]
  conflicts: WorkSplitConflict[]
  /** Projects whose parallel parts' branches were compared and merge cleanly. */
  clean: string[]
  /** Part ids in the order their pull requests merge, from the parts' needs, once every part has one; null before. */
  mergeOrder: string[] | null
  /** Why the agent that put the card up withdrew it before the person acted; null otherwise. */
  withdrawn: string | null
}

/** A split card's actions, each applied on the host that holds the split. */
export type WorkSplitAction =
  /** Start all: every part that needs nothing starts now, the rest as their needs reach their checkpoint. */
  | { kind: 'start' }
  /** Edit, before the part started: another project or job (its title and brief). */
  | { kind: 'edit'; partId: string; projectId?: string; job?: string; prompt?: string }
  | { kind: 'remove'; partId: string }
  /** Sends the part's brief to the running thread it matched, instead of starting it. */
  | { kind: 'reply'; partId: string }
  /** Keeps the part despite the running thread it matched; after Start all, it starts at once. */
  | { kind: 'start-anyway'; partId: string }
  /** Starts the part after the running thread it overlaps, on that thread's branch, once that thread has stopped. */
  | { kind: 'wait-for'; partId: string }
  /** Stops one part, or every part when none is named. */
  | { kind: 'stop'; partId?: string }
  /** For a conflict between two parts: the later one rebases its branch on the other's, in its own thread. */
  | { kind: 'rebase'; parts: [string, string] }
  /** For a conflict between two parts: both stay as they are, as separate pull requests. */
  | { kind: 'keep-both'; parts: [string, string] }

/** What makes a split's parts unusable, as a sentence for the agent, or null: unknown or repeated ids, a cycle. */
export function splitProblem(parts: readonly { id: string; needs: readonly string[] }[]): string | null {
  const ids = new Set<string>()
  for (const part of parts) {
    if (ids.has(part.id)) return `Two parts are named "${part.id}"; give each part its own id.`
    ids.add(part.id)
  }
  for (const part of parts)
    for (const need of part.needs) {
      if (need === part.id) return `The part "${part.id}" cannot need itself.`
      if (!ids.has(need)) return `The part "${part.id}" needs "${need}", which is not one of the parts.`
    }
  if (mergeOrder(parts).length < parts.length) return 'The parts need each other in a circle; one has to go first.'
  return null
}

/**
 * The order the parts' pull requests merge in: each after every part it needs, otherwise in the card's order. Parts that
 * need each other in a circle are left out.
 */
export function mergeOrder(parts: readonly { id: string; needs: readonly string[] }[]): string[] {
  const order: string[] = []
  const placed = new Set<string>()
  const known = new Set(parts.map((part) => part.id))
  for (;;) {
    const next = parts.find(
      (part) => !placed.has(part.id) && part.needs.every((need) => placed.has(need) || !known.has(need)),
    )
    if (!next) return order
    order.push(next.id)
    placed.add(next.id)
  }
}

const SHARED_FILE =
  /(^|\/)(openapi|swagger|schema|schemas|types?|contracts?|api)(\.[\w-]+)*\.(ya?ml|json|ts|graphql|gql|prisma|proto)$|\.(proto|graphql|gql|prisma|d\.ts)$|(^|\/)(types|schema|schemas|contracts?|proto)\//i

/**
 * The files a dependent part's brief gets the diff of: the ones the part it needs named as shared, otherwise the
 * contract files among those it changed (API descriptions, schemas, types).
 */
export function sharedFiles(changed: readonly string[], named: readonly string[]): string[] {
  if (named.length) {
    const wanted = named.map((path) => path.replace(/^\.\//, '').replace(/\/+$/, ''))
    return changed.filter((path) => wanted.some((name) => path === name || path.startsWith(`${name}/`)))
  }
  return changed.filter((path) => SHARED_FILE.test(path))
}

/**
 * The live strip's status glyph: needs you while the thread waits on the person, failed,
 * running while it works, done once it finished with a result or reached its goal, and idle otherwise.
 */
export function cardGlyph(
  card: Pick<WorkCard, 'state' | 'working' | 'waiting'> & {
    goal?: Pick<NonNullable<WorkCard['goal']>, 'status'> | null
  },
): StatusKind {
  if (card.waiting?.count || card.state === 'needs-input') return 'needs-you'
  if (card.state === 'failed') return 'failed'
  if (card.working || card.state === 'running') return 'running'
  if (card.state === 'ready-for-review' || card.goal?.status === 'completed') return 'done'
  return 'idle'
}

const INSPECTOR_VERDICT_ORDER: Record<WorkCheckVerdict, number> = {
  failed: 0,
  running: 1,
  'no-tests': 2,
  passed: 3,
  stale: 4,
  masked: 5,
}

/**
 * Checks for the thread inspector: drops non-checks and normalizes raw command lines (for older hosts that did not
 * parse shells), deduplicates keeping the latest run, and orders failures and active runs ahead of stale or masked runs.
 */
export function inspectorChecks(checks: readonly WorkCheck[]): WorkCheck[] {
  const latest = new Map<string, WorkCheck & { order: number }>()
  checks.forEach((check, order) => {
    if (!runsCheck(check.command)) return
    const command = oneLine(checkName(check.command))
    if (!command) return
    latest.delete(command)
    latest.set(command, { command, verdict: check.verdict, order })
  })
  return [...latest.values()]
    .sort((a, b) => INSPECTOR_VERDICT_ORDER[a.verdict] - INSPECTOR_VERDICT_ORDER[b.verdict] || b.order - a.order)
    .map(({ command, verdict }) => ({ command, verdict }))
}

/**
 * How far the strip's hairline reaches, 0 to 1: a reached goal or a finished thread is full, a goal with a turn limit
 * shows its turns against it, and otherwise the checks that passed out of those it ran. Null when nothing measures it,
 * so the hairline stays empty rather than pretending.
 */
export function cardProgress(card: Pick<WorkCard, 'state' | 'checks' | 'goal'>): number | null {
  if (card.goal?.status === 'completed' || card.state === 'ready-for-review') return 1
  if (card.goal?.limit && card.goal.turns !== undefined) return Math.min(1, card.goal.turns / card.goal.limit)
  const counted = card.checks.filter((check) => check.verdict !== 'masked')
  if (!counted.length) return null
  return counted.filter((check) => check.verdict === 'passed').length / counted.length
}
