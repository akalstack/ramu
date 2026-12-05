// A thread's card in the chat that started it: what the host observed, never what the thread's agent wrote. Every fact
// here is read from host state (the thread's Changes, its tool calls' exit codes, its pull request) with no model call,
// and a claim in the thread's report that the host did not observe is marked beside it.
import { toolKind } from './chat/agentTools'
import type {
  AgentEvent,
  AgentSettings,
  ChangeReview,
  GoalEvidence,
  Task,
  TaskPullRequest,
  TaskStatus,
  ThreadInputSummary,
} from './types'
import type { ThreadStarter } from './workThreads'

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
export type WorkCardOwner = { kind: 'you' } | { kind: 'ramu' } | { kind: 'routine'; name: string }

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
  /** The model, effort and access the thread runs with; null before its agent started. */
  settings: AgentSettings | null
  state: TaskStatus
  /** The main agent is working now, so Stop applies. */
  working: boolean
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
}

/** Each check verdict's words, as English translation keys, the same on the desktop and the phone. */
export const WORK_CHECK_LABELS: Record<WorkCheckVerdict, string> = {
  passed: 'Passed',
  failed: 'Failed',
  running: 'Running',
  stale: 'Ran before the last edit',
  masked: 'Exit status hidden',
  'no-tests': 'No tests ran',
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

/** Splits a shell command at its operators, outside quotes, keeping each operator after its segment. */
function segments(command: string): { text: string; next: string }[] {
  const out: { text: string; next: string }[] = []
  let current = ''
  let quote: string | null = null
  for (let index = 0; index < command.length; index++) {
    const char = command[index]!
    if (quote) {
      if (char === '\\' && quote === '"' && index + 1 < command.length) {
        current += char + command[++index]
        continue
      }
      if (char === quote) quote = null
      current += char
      continue
    }
    if (char === '\\' && index + 1 < command.length) {
      current += char + command[++index]
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      current += char
      continue
    }
    const two = command.slice(index, index + 2)
    // `2>&1`, `&>` and `>&2` redirect output; they join nothing.
    const redirect = char === '&' && (/[<>]$/.test(current) || command[index + 1] === '>')
    const operator = redirect
      ? null
      : two === '&&' || two === '||'
        ? two
        : two === '|&'
          ? '|'
          : char === '|' || char === ';' || char === '&'
            ? char
            : char === '\n'
              ? ';'
              : null
    if (!operator) {
      current += char
      continue
    }
    // A line break after `&&` or `|` continues the command; on an empty line it separates nothing.
    if (char === '\n' && !current.trim()) continue
    out.push({ text: current.trim(), next: operator })
    current = ''
    if (two === '&&' || two === '||' || two === '|&') index++
  }
  out.push({ text: current.trim(), next: '' })
  return out.filter((segment, index, all) => segment.text || index < all.length - 1)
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
  'python',
  'python3',
  'uv',
  'poetry',
  'swift',
  'gradle',
  './gradlew',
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
  /^(test|tests|typecheck|type-check|lint|check|build|vitest|jest|pytest|tsc|eslint|clippy|e2e|spec|knip|ruff|mypy|verify)(:\S*)?$/i

/** Whether one command segment runs a check: a test, typecheck, lint or build. */
function isCheck(segment: string): boolean {
  const words = segment
    .split(/\s+/)
    .filter(Boolean)
    .filter((word) => !/^[A-Z_][A-Z0-9_]*=/.test(word))
  const first = words[0]?.replace(/^.*\//, '') ?? ''
  if (TOOLS.has(first)) return true
  if (!RUNNERS.has(words[0] ?? '') && !RUNNERS.has(first)) return false
  return words.slice(1).some((word) => !word.startsWith('-') && CHECK_WORD.test(word))
}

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
  return segments(command).some((segment) => isCheck(segment.text))
}

/**
 * Whether a check in the command has its exit status hidden: by `||` (`|| true`, `|| echo`), by a pipe without
 * `pipefail` (`pnpm test | tail`), or by a later command after `;` or `&` deciding the status.
 */
export function masksStatus(command: string): boolean {
  const parts = segments(command)
  const pipefail = /\bpipefail\b/.test(command)
  return parts.some((segment, index) => {
    if (!isCheck(segment.text)) return false
    for (const later of parts.slice(index)) {
      if (later.next === '' || later.next === '&&') {
        if (later.next === '') return false
        continue
      }
      if (later.next === '|') {
        if (!pipefail) return true
        continue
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

/**
 * The checks a thread ran, from its tool calls' exit codes, newest run of each command, oldest first. `events` are the
 * thread's sessions' events in order; edits by its helpers count, since they change the same files.
 */
export function observedChecks(events: readonly AgentEvent[]): WorkCheck[] {
  const calls = new Map<string, { command: string; at: number }>()
  const results = new Map<string, { index: number; event: Extract<AgentEvent, { kind: 'tool-result' }> }>()
  let lastEdit = -1
  events.forEach((event, index) => {
    if (event.kind === 'tool-use') {
      const kind = toolKind(event)
      if (kind === 'edit' || kind === 'delete' || kind === 'move') lastEdit = index
      else if (kind === 'execute') {
        const command = toolCommand(event.input)
        if (command && runsCheck(command)) calls.set(event.toolUseId, { command, at: index })
      }
    } else if (event.kind === 'tool-result') {
      if (calls.has(event.toolUseId)) results.set(event.toolUseId, { index, event })
      if (event.content?.some((item) => item.type === 'diff')) lastEdit = index
    }
  })
  const latest = new Map<string, WorkCheck & { at: number }>()
  for (const [toolUseId, call] of calls) {
    const result = results.get(toolUseId)
    const verdict: WorkCheckVerdict =
      !result || result.event.running
        ? 'running'
        : result.event.isError
          ? 'failed'
          : masksStatus(call.command)
            ? 'masked'
            : ranNoTests(resultText(result.event))
              ? 'no-tests'
              : call.at < lastEdit
                ? 'stale'
                : 'passed'
    const command = oneLine(call.command)
    latest.delete(command)
    latest.set(command, { command, verdict, at: call.at })
  }
  return [...latest.values()].map(({ command, verdict }) => ({ command, verdict }))
}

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
 * Claims in the thread's report that the host did not observe: a file it says it changed that is not in Changes, and a
 * check it says passed with no passing run of that command on the card.
 */
export function unobservedClaims(
  report: Pick<GoalEvidence, 'checks' | 'changedFiles'> | null | undefined,
  files: readonly WorkCardFile[],
  checks: readonly WorkCheck[],
): WorkCardClaim[] {
  if (!report) return []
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

/** The card's owner, with a routine named. */
export function cardOwner(starter: ThreadStarter, routineName: (id: string) => string): WorkCardOwner {
  return starter.kind === 'routine' ? { kind: 'routine', name: routineName(starter.routineId) } : starter
}

/** Project, model and access can change until the thread changes files; an archived thread stays as it is. */
export const cardChangeable = (task: Pick<Task, 'status'>, files: readonly WorkCardFile[]) =>
  task.status !== 'archived' && files.length === 0
