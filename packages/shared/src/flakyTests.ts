// How Deliver tells a flaky test from a broken one: a check that failed only in its tests reruns just the failing test
// files once, and a pass on that rerun lands the work and counts the files as flaky for the repository.

export type TestRunner = 'vitest' | 'jest' | 'node'

/** Failing test files of one runner, under the workspace package the output's prefix names (null for none). */
export interface FailingTests {
  runner: TestRunner
  /** The prefix a workspace runner put before each line, such as pnpm's `apps/server` or turbo's `@acme/server`. */
  scope: string | null
  files: string[]
}

/**
 * What to do with a failed check before handing it back: rerun only the failing files, rerun the whole command when
 * its tests failed but no file could be named, or nothing when the failure is not a test failure (a type error, lint,
 * a build, a timeout) or so wide that a rerun would only repeat it.
 */
export type RetryPlan = { kind: 'files'; groups: FailingTests[] } | { kind: 'whole' } | { kind: 'none' }

/** More failing files than this is a real break, not a flake; rerunning them is the full suite again. */
export const RETRY_FILES_MAX = 10

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g
/** Summary lines that say tests (not a type check or a build) failed. */
const TEST_FAILED = [
  /\bTest Files\s+\d+ failed\b/, // vitest
  /\bTests\s+\d+ failed\b/, // vitest
  /^Tests:\s+\d+ failed\b/, // jest
  /^Test Suites:\s+\d+ failed\b/, // jest
  /^[#ℹ] fail [1-9]\d*\b/, // node --test
  /^✖ failing tests:/, // node --test spec reporter
]

/** Whether a path names a test file rather than a source file a stack trace passes through. */
const isTestFile = (path: string) =>
  /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path) || /(?:^|\/)(?:test|tests|__tests__)\//.test(path)

/** A workspace runner's line prefix and the line after it: pnpm's `apps/server test: …`, turbo's `@a/b:test: …`. */
function unprefix(line: string): { scope: string | null; text: string } {
  const pnpm = /^((?:@[\w.-]+\/)?[\w.-]+(?:\/[\w.-]+)+) [\w:.-]+: ?(.*)$/.exec(line)
  if (pnpm) return { scope: pnpm[1]!, text: pnpm[2]! }
  const turbo = /^(@[\w.-]+\/[\w.-]+):[\w:.-]+: ?(.*)$/.exec(line)
  if (turbo) return { scope: turbo[1]!, text: turbo[2]! }
  return { scope: null, text: line }
}

const fileUrl = (path: string) => (path.startsWith('file://') ? decodeURIComponent(path.slice('file://'.length)) : path)

/** The test file a line reports as failing, and by which runner; null for any other line. */
function failingFileOf(text: string): { runner: TestRunner; file: string } | null {
  const line = text.trim()
  // vitest: ` FAIL  test/a.test.ts > suite > name`, ` ❯ test/a.test.ts (3 tests | 1 failed)`, ` × test/a.test.ts`
  const vitest = /^(?:FAIL\s{2,}|❯\s+|×\s+)(\S+)/.exec(line)
  if (vitest && isTestFile(vitest[1]!) && (!line.startsWith('❯') || /\bfailed\b/.test(line)))
    return { runner: 'vitest', file: vitest[1]! }
  // jest: `FAIL src/a.test.ts` (one space)
  const jest = /^FAIL (\S+)/.exec(line)
  if (jest && isTestFile(jest[1]!)) return { runner: 'jest', file: jest[1]! }
  // node --test, TAP: `not ok 2 - test/a.test.mjs`; spec reporter: `test at test/a.test.mjs:10:3`, `✖ test/a.test.mjs`
  const tap = /^not ok \d+ - (\S+)$/.exec(line)
  if (tap && isTestFile(fileUrl(tap[1]!))) return { runner: 'node', file: fileUrl(tap[1]!) }
  const at = /^test at ((?:file:\/\/)?\S+?):\d+:\d+$/.exec(line)
  if (at && isTestFile(fileUrl(at[1]!))) return { runner: 'node', file: fileUrl(at[1]!) }
  const spec = /^✖ (\S+\.[cm]?[jt]sx?)(?: \([\d.]+m?s\))?$/.exec(line)
  if (spec && isTestFile(fileUrl(spec[1]!))) return { runner: 'node', file: fileUrl(spec[1]!) }
  return null
}

/**
 * The failing test files a check's output names, by runner and workspace package, and whether its tests failed at
 * all. vitest, jest and `node --test` are read; output of other runners still counts as failed tests by its summary.
 */
export function failingTests(output: string): { failed: boolean; groups: FailingTests[] } {
  const groups = new Map<string, FailingTests>()
  let failed = false
  for (const raw of output.replace(ANSI, '').split('\n')) {
    const { scope, text } = unprefix(raw.replace(/\r$/, ''))
    const trimmed = text.trim()
    if (TEST_FAILED.some((pattern) => pattern.test(trimmed))) failed = true
    const found = failingFileOf(text)
    if (!found) continue
    failed = true
    const key = `${found.runner}\0${scope ?? ''}`
    const group = groups.get(key) ?? { runner: found.runner, scope, files: [] }
    if (!group.files.includes(found.file)) group.files.push(found.file)
    groups.set(key, group)
  }
  return { failed, groups: [...groups.values()] }
}

/** Whether to retry a failed check, and how. */
export function retryPlan(output: string): RetryPlan {
  const { failed, groups } = failingTests(output)
  if (!failed) return { kind: 'none' }
  const count = groups.reduce((sum, group) => sum + group.files.length, 0)
  if (count > RETRY_FILES_MAX) return { kind: 'none' }
  return count ? { kind: 'files', groups } : { kind: 'whole' }
}

/** Which runner a package's `test` script uses, so a rerun calls the same one. */
export function runnerOf(testScript: string | null | undefined): TestRunner | null {
  if (!testScript) return null
  if (/\bvitest\b/.test(testScript)) return 'vitest'
  if (/\bjest\b/.test(testScript)) return 'jest'
  if (/\bnode\b[^&|;]*\s--test\b/.test(testScript)) return 'node'
  return null
}

export type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun'

/** One argument as a POSIX shell reads it literally. */
export const shellArg = (value: string) =>
  /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`

const EXEC: Record<PackageManager, string> = { pnpm: 'pnpm exec', npm: 'npx --no-install', yarn: 'yarn', bun: 'bunx' }

/**
 * The flags a package's `node --test` script passes node, such as `--import tsx` or `--test-timeout=60000`, so a rerun
 * of single files runs them the same way. Globs and file names are left out.
 */
export function nodeTestFlags(testScript: string | null | undefined): string[] {
  const match = /\bnode\s+([^&|;]*)/.exec(testScript ?? '')
  if (!match) return []
  const tokens = match[1]!.trim().split(/\s+/).filter(Boolean)
  const flags: string[] = []
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!
    if (!token.startsWith('-') || token === '--test') continue
    flags.push(token)
    if (/^(?:--import|--loader|--experimental-loader|--require|-r)$/.test(token) && tokens[index + 1])
      flags.push(tokens[++index]!)
  }
  return flags
}

/** The command that reruns just `files` with `runner`, run in the files' package. */
export function rerunCommand(
  runner: TestRunner,
  files: readonly string[],
  context: { packageManager: PackageManager; nodeFlags?: readonly string[] },
): string {
  const args = files.map(shellArg).join(' ')
  if (runner === 'node') return ['node', ...(context.nodeFlags ?? []).map(shellArg), '--test', args].join(' ')
  const exec = EXEC[context.packageManager]
  return runner === 'vitest' ? `${exec} vitest run ${args}` : `${exec} jest ${args}`
}

/** A test a repository's deliveries found flaky: it failed, then passed on the rerun. */
export interface FlakyTest {
  /** The test file, or the check's command when its failing tests could not be named. */
  name: string
  /** `name` is a whole command that passed when run again. */
  whole?: boolean
  count: number
  lastSeen: number
}

/** Tests kept per repository; the ones seen least recently go first. */
export const FLAKY_KEPT = 50

/** The repository's flaky list with `names` seen once more at `now`, the most recent first. */
export function recordFlaky(
  list: readonly FlakyTest[],
  names: readonly string[],
  now: number,
  whole = false,
): FlakyTest[] {
  const next = [...list]
  for (const name of names) {
    const at = next.findIndex((test) => test.name === name)
    const before = at >= 0 ? next.splice(at, 1)[0]! : null
    next.unshift({ name, ...(whole ? { whole: true } : {}), count: (before?.count ?? 0) + 1, lastSeen: now })
  }
  return next.sort((a, b) => b.lastSeen - a.lastSeen).slice(0, FLAKY_KEPT)
}

/** Flaky tests a project's Deliver settings show; the rest stay counted on the host. */
export const FLAKY_SHOWN = 10

/**
 * One flaky test as a project's Deliver settings list it, the same on every device: what failed, and how often and
 * when it last passed only on a retry. `ago` words a time as the device does elsewhere.
 */
export function flakyTestRow(
  test: FlakyTest & { repo: string },
  t: (key: string, values?: Record<string, string | number>) => string,
  ago: (at: number) => string,
): { title: string; meta: string } {
  return {
    title: test.whole ? t('Whole check: {0}', { 0: test.name }) : test.name,
    meta:
      test.count === 1
        ? t('{0} · once · last {1}', { 0: test.repo, 1: ago(test.lastSeen) })
        : t('{0} · {2} times · last {1}', { 0: test.repo, 1: ago(test.lastSeen), 2: test.count }),
  }
}
