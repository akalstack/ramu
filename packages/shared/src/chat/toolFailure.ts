const ANSI = new RegExp(String.raw`\u001b\[[0-9;?]*[A-Za-z]`, 'g')
const EXIT_LINE = /^\s*(?:Exit code|exit status|exited with code)[:\s]+(-?\d+)\s*$/i
const MAX_LINES = 3
const MAX_LINE = 240

export interface ToolFailure {
  /** The exit code the output names, when it names one. */
  exit?: string
  /** The last lines of the output, where a command almost always says what went wrong. */
  lines: string[]
}

/**
 * What a failed tool call said, short enough to show under its row without opening it: the exit code, then the last few
 * non-empty lines of its output with terminal colours removed. Empty output gives no lines.
 */
export function toolFailure(output: string | undefined): ToolFailure {
  let exit: string | undefined
  const lines: string[] = []
  for (const raw of (output ?? '').replace(ANSI, '').split(/\r?\n/)) {
    const line = raw.trimEnd()
    if (!line.trim()) continue
    const code = EXIT_LINE.exec(line)
    if (code) {
      exit ??= code[1]
      continue
    }
    lines.push(line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line)
  }
  return { ...(exit === undefined ? {} : { exit }), lines: lines.slice(-MAX_LINES) }
}

/** A line that says what went wrong, in the words compilers, test runners, shells and package managers use. */
const ERROR_LINE =
  /\b(?:error|errors|failed|failure|fail|fatal|cannot|can't|could not|couldn't|not found|no such|denied|refused|exception|panic|traceback|timed? ?out|ERR!?|E[A-Z]{3,})\b/i

/** A line that opens with the error itself ("Error: …", "FAIL src/a.test.ts", "npm ERR! …"), the best of all. */
const ERROR_HEAD = /^(?:[\w.]*(?:error|exception)|fatal|fail(?:ed)?|npm err!?|err!?|panic)\b/i

/**
 * The one line a failed call's row shows: its exit code and the first line of its output that names an error (the
 * last line when none does), so the row says what failed instead of whatever the command printed last. Null when the
 * output says nothing at all.
 */
export function toolFailureLine(
  output: string | undefined,
  say: (text: string, values?: Record<string, string | number>) => string,
): string | null {
  let exit: string | undefined
  let head: string | undefined
  let first: string | undefined
  let last: string | undefined
  for (const raw of (output ?? '').replace(ANSI, '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const code = EXIT_LINE.exec(line)
    if (code) {
      exit ??= code[1]
      continue
    }
    last = line
    if (!head && ERROR_HEAD.test(line)) head = line
    if (!first && ERROR_LINE.test(line)) first = line
  }
  const text = head ?? first ?? last
  const parts = [
    exit !== undefined ? say('Exit code {0}', { 0: exit }) : '',
    text ? (text.length > MAX_LINE ? `${text.slice(0, MAX_LINE - 1)}…` : text) : '',
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}
