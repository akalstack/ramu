// The server half of retrying a flaky test: it finds the failing test files a check named in the checkout, reruns
// only those in their packages, and falls back to the whole command once when the files cannot be named or rerun.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative } from 'node:path'
import {
  nodeTestFlags,
  rerunCommand,
  retryPlan,
  runnerOf,
  type PackageManager,
  type TestRunner,
} from '@ramu/shared/flakyTests'
import { git } from '../workspace/git'
import type { CheckRun } from './delivery'

/** The package manager a checkout uses, by its lockfile. */
export function packageManagerOf(cwd: string): PackageManager {
  if (existsSync(join(cwd, 'pnpm-lock.yaml'))) return 'pnpm'
  if (existsSync(join(cwd, 'yarn.lock'))) return 'yarn'
  if (existsSync(join(cwd, 'bun.lockb')) || existsSync(join(cwd, 'bun.lock'))) return 'bun'
  return 'npm'
}

/** The `test` script of the package in `dir`, or null. */
export function testScriptOf(dir: string): string | null {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> }
    return typeof pkg.scripts?.test === 'string' ? pkg.scripts.test : null
  } catch {
    return null
  }
}

/** The folder of the nearest `package.json` above `file`, no higher than `root`. */
export function packageDirOf(root: string, file: string): string {
  let dir = dirname(file)
  while (dir.startsWith(root) && dir !== root) {
    if (existsSync(join(dir, 'package.json'))) return dir
    dir = dirname(dir)
  }
  return root
}

/** Where a test file a check's output names lives in the checkout; null when it cannot be told. */
async function locate(cwd: string, scope: string | null, file: string): Promise<string | null> {
  if (isAbsolute(file)) return file.startsWith(`${cwd}/`) && existsSync(file) ? file : null
  for (const candidate of [scope ? join(cwd, scope, file) : null, join(cwd, file)])
    if (candidate && existsSync(candidate)) return candidate
  // A prefix that names a package rather than its folder (turbo's `@acme/server`): find the one file it can be.
  const listed = (await git(cwd, ['ls-files', '--', `*/${file}`]).catch(() => '')).split('\n').filter(Boolean)
  return listed.length === 1 ? join(cwd, listed[0]!) : null
}

/** A test file in a checkout, and the runner the output that named it came from. */
export interface TestFile {
  path: string
  runner: TestRunner
}

/**
 * The test files a failed check's output names, as paths in `cwd`; null when the failure is not in tests, names no
 * file, or names one that cannot be found.
 */
export async function failingTestFiles(cwd: string, output: string): Promise<TestFile[] | null> {
  const plan = retryPlan(output)
  if (plan.kind !== 'files') return null
  const files: TestFile[] = []
  for (const group of plan.groups)
    for (const file of group.files) {
      const path = await locate(cwd, group.scope, file)
      if (!path) return null
      const own = relative(cwd, path)
      if (!files.some((known) => known.path === own)) files.push({ path: own, runner: group.runner })
    }
  return files
}

/**
 * Runs only `files` in `cwd`, each package's with its own runner; the first package that fails ends it. A
 * file the checkout does not have is left out: an earlier commit of the batch cannot fail a test it does not hold yet.
 */
export async function runTestFiles(
  cwd: string,
  files: readonly TestFile[],
  run: (cwd: string, command: string) => Promise<CheckRun>,
): Promise<CheckRun & { command: string }> {
  const packages = new Map<string, { runner: TestRunner; files: string[] }>()
  for (const file of files) {
    const path = join(cwd, file.path)
    if (!existsSync(path)) continue
    const dir = packageDirOf(cwd, path)
    const entry = packages.get(dir) ?? { runner: runnerOf(testScriptOf(dir)) ?? file.runner, files: [] }
    entry.files.push(relative(dir, path))
    packages.set(dir, entry)
  }
  const packageManager = packageManagerOf(cwd)
  for (const [dir, { runner, files: own }] of packages) {
    const command = rerunCommand(runner, own, { packageManager, nodeFlags: nodeTestFlags(testScriptOf(dir)) })
    const result = await run(dir, command)
    if (!result.ok) return { ...result, command }
  }
  return { ok: true, output: '', command: '' }
}

/**
 * Retries a failed check whose failures are test failures, once: only the failing test files when the output names
 * them, else the whole command. Passed on retry, the files (or an empty list for the whole command) come back as
 * flaky; null when it failed again, or the failure was not in tests.
 */
export async function retryFlaky(input: {
  cwd: string
  command: string
  output: string
  run(cwd: string, command: string): Promise<CheckRun>
}): Promise<string[] | null> {
  const plan = retryPlan(input.output)
  if (plan.kind === 'none') return null
  const whole = async () => ((await input.run(input.cwd, input.command)).ok ? [] : null)
  const files = plan.kind === 'files' ? await failingTestFiles(input.cwd, input.output) : null
  if (!files) return whole()
  const rerun = await runTestFiles(input.cwd, files, input.run)
  if (rerun.ok) return files.map((file) => file.path)
  // Failing tests again is a real failure; anything else means the rerun itself could not run them.
  return retryPlan(rerun.output).kind === 'none' ? whole() : null
}
