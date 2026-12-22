/**
 * Detects shell commands that block an agent turn waiting on CI or pull request checks (watch flags, sleep-and-poll, or
 * while/until loops around CI queries). One-shot reads (`gh pr checks`, `gh pr view`, `gh run view`) are left alone.
 */
export const CI_WAIT_REFUSAL =
  'Ramu follows this pull request and will send its check results and review comments as a message. Do not wait with shell commands, sleep or --watch: end your turn now, or call pull_request_merge with whenChecksPass to merge once checks pass.'

const WRAPPERS = new Set([
  'env',
  'time',
  'nice',
  'nohup',
  'caffeinate',
  'command',
  'exec',
  'sudo',
  'npx',
  'pnpx',
  'bunx',
])
const WRAPPER_VALUE_FLAGS = new Set(['-u', '--unset', '-C', '--chdir', '-S', '-n', '-s', '--signal', '-k', '-a'])
const SHELL_LINE = /(?:^|[\s;&|(])(?:ba|z|da)?sh\s+-[a-z]*c\s+(?:"((?:\\.|[^"\\])*)"|'([^']*)')/g

/**
 * Splits a shell command into top-level segments at `;`, `&&`, `||`, `|`, and newlines, ignoring separators that sit
 * inside single or double quotes.
 */
function splitSegments(command: string): string[] {
  const segments: string[] = []
  let current = ''
  let quote: "'" | '"' | null = null
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]!
    if (quote) {
      current += ch
      if (ch === '\\' && quote === '"' && i + 1 < command.length) {
        current += command[i + 1]!
        i += 1
      } else if (ch === quote) quote = null
      continue
    }
    if (ch === '\\' && i + 1 < command.length) {
      current += ch + command[i + 1]!
      i += 1
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      current += ch
      continue
    }
    if (ch === '\n' || ch === ';' || ch === '|') {
      if (current.trim()) segments.push(current.trim())
      current = ''
      if (ch === '|' && command[i + 1] === '|') i += 1
      continue
    }
    if (ch === '&' && command[i + 1] === '&') {
      if (current.trim()) segments.push(current.trim())
      current = ''
      i += 1
      continue
    }
    current += ch
  }
  if (current.trim()) segments.push(current.trim())
  return segments
}

/** Replaces quoted strings with empty quotes so keyword checks do not match literal text in commit messages or echo. */
function stripQuotes(command: string): string {
  return command.replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, '""')
}

/** Tokenizes one segment into words, preserving quoted arguments as single tokens without stripping inner text. */
function tokenize(segment: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: "'" | '"' | null = null
  let inToken = false
  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment[i]!
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < segment.length) {
        current += segment[i + 1]!
        i += 1
      } else if (ch === quote) quote = null
      else current += ch
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      inToken = true
      continue
    }
    if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current)
        current = ''
        inToken = false
      }
      continue
    }
    if (ch === '\\' && i + 1 < segment.length) {
      current += segment[i + 1]!
      inToken = true
      i += 1
      continue
    }
    current += ch
    inToken = true
  }
  if (inToken) tokens.push(current)
  return tokens
}

/** Removes leading env assignments, wrapper commands, and shell loop openers (`do`, `then`, `else`). */
function unwrapWords(segment: string): string[] {
  const raw = tokenize(segment).map((word) => word.replace(/^[({]+|[)}]+$/g, ''))
  let start = 0
  while (start < raw.length) {
    const word = raw[start]!
    if (!word) {
      start += 1
      continue
    }
    if (/^(do|then|else|elif|if|while|until|!)$/.test(word)) {
      start += 1
      continue
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) {
      start += 1
      continue
    }
    if (WRAPPERS.has(word) || word === 'timeout' || word === 'gtimeout') {
      start += 1
      while (raw[start]?.startsWith('-')) start += WRAPPER_VALUE_FLAGS.has(raw[start]!) ? 2 : 1
      if (word === 'timeout' || word === 'gtimeout') start += 1
      continue
    }
    break
  }
  return raw.slice(start).filter(Boolean)
}

function binaryName(word: string | undefined): string {
  return word ? (word.split('/').at(-1) ?? word) : ''
}

function plainArgs(args: string[]): string[] {
  return args.filter((arg) => !arg.startsWith('-'))
}

function hasWatchFlag(args: string[]): boolean {
  return args.some((arg) => arg === '--watch' || arg.startsWith('--watch=') || /^-[a-zA-Z]*w[a-zA-Z]*$/.test(arg))
}

function isGhWatch(words: string[]): boolean {
  if (binaryName(words[0]) !== 'gh') return false
  const args = words.slice(1)
  const [sub, next] = plainArgs(args)
  if (sub === 'pr' && next === 'checks' && hasWatchFlag(args)) return true
  if (sub === 'run' && next === 'watch') return true
  if (sub === 'event' && next === 'listen') return true
  return false
}

function isGhMergeAuto(words: string[]): boolean {
  if (binaryName(words[0]) !== 'gh') return false
  const args = words.slice(1)
  const [sub, next] = plainArgs(args)
  return sub === 'pr' && next === 'merge' && args.includes('--auto')
}

const GH_API_CI = /(check-runs|check-suites|\/statuses\b|actions\/runs|statusCheckRollup)/i

function isCiQuery(words: string[]): boolean {
  const bin = binaryName(words[0])
  const args = words.slice(1)
  const [sub, next] = plainArgs(args)
  if (bin === 'gh') {
    if (sub === 'pr' && (next === 'checks' || next === 'view' || next === 'status')) return true
    if (sub === 'run' && (next === 'view' || next === 'list' || next === 'watch')) return true
    if (sub === 'workflow' && (next === 'view' || next === 'list')) return true
    if (sub === 'api' && args.some((arg) => GH_API_CI.test(arg))) return true
    return false
  }
  if (bin === 'glab') {
    if (sub === 'ci' && (next === 'status' || next === 'view' || next === 'list' || next === 'trace' || next === 'get'))
      return true
    if (sub === 'mr' && (next === 'view' || next === 'status' || next === 'checks')) return true
    return false
  }
  return false
}

function sleepSeconds(words: string[]): number {
  if (binaryName(words[0]) !== 'sleep') return 0
  const raw = words[1]
  if (!raw) return 0
  const match = /^(\d+(?:\.\d+)?)([smhd]?)$/i.exec(raw)
  if (!match) return 0
  const value = Number(match[1])
  if (!Number.isFinite(value) || value <= 0) return 0
  const unit = match[2]!.toLowerCase()
  const multiplier = unit === 'm' ? 60 : unit === 'h' ? 3600 : unit === 'd' ? 86400 : 1
  return value * multiplier
}

function hasWhileOrUntilLoop(command: string): boolean {
  const unquoted = stripQuotes(command)
  return /\b(while|until)\b[\s\S]*\bdo\b/.test(unquoted)
}

function hasForLoop(command: string): boolean {
  const unquoted = stripQuotes(command)
  return /\bfor\b[\s\S]*\bdo\b/.test(unquoted)
}

function matchesCiWait(command: string): boolean {
  const segments = splitSegments(command)
  const parsed = segments.map(unwrapWords).filter((words) => words.length > 0)
  if (parsed.some(isGhWatch)) return true
  const queriesCi = parsed.some(isCiQuery)
  const mergesAuto = parsed.some(isGhMergeAuto)
  const longSleep = parsed.some((words) => sleepSeconds(words) >= 30)
  if (longSleep && (queriesCi || mergesAuto)) return true
  if (hasWhileOrUntilLoop(command) && (queriesCi || mergesAuto)) return true
  if (hasForLoop(command) && mergesAuto) return true
  return false
}

/**
 * Returns the refusal message when a shell command blocks waiting on CI or pull request checks, or null when it may
 * run (including one-shot reads like `gh pr checks`, `gh pr view`, `gh run view`, and unrelated commands).
 */
export function ciWaitRefusal(command: string | undefined | null): string | null {
  if (!command || typeof command !== 'string') return null
  if (matchesCiWait(command)) return CI_WAIT_REFUSAL
  // Inspect nested `sh -c "..."` / `bash -lc '...'` invocations.
  for (const match of command.matchAll(SHELL_LINE)) {
    const inner = match[1] ?? match[2]
    if (inner && matchesCiWait(inner)) return CI_WAIT_REFUSAL
  }
  return null
}
