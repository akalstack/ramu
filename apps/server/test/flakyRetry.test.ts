import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { failingTestFiles, packageManagerOf, retryFlaky, runTestFiles } from '../src/background/flakyRetry'

let root: string
let runs: { cwd: string; command: string }[]

const write = (file: string, text: string) => {
  mkdirSync(join(root, file, '..'), { recursive: true })
  writeFileSync(join(root, file), text)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-flaky-'))
  runs = []
  write('pnpm-lock.yaml', '')
  write('package.json', JSON.stringify({ scripts: { test: 'pnpm -r test' } }))
  write('apps/server/package.json', JSON.stringify({ scripts: { test: 'vitest run' } }))
  write('apps/server/test/sdkRunners.test.ts', '')
  write(
    'apps/mobile/package.json',
    JSON.stringify({ scripts: { test: 'node --test --test-timeout=60000 test/*.test.mjs' } }),
  )
  write('apps/mobile/test/browserDisplay.test.mjs', '')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

const retry = (output: string, outcome: (command: string) => { ok: boolean; output: string }) =>
  retryFlaky({
    cwd: root,
    command: 'pnpm check',
    output,
    run: async (cwd, command) => {
      runs.push({ cwd, command })
      return outcome(command)
    },
  })

const vitestFailure =
  'apps/server test:  FAIL  test/sdkRunners.test.ts > resumes\napps/server test:  Test Files  1 failed'

describe('retrying a flaky test', () => {
  it('reruns only the failing file in its package with the package’s runner, and names it flaky when it passes', async () => {
    expect(await retry(vitestFailure, () => ({ ok: true, output: '' }))).toEqual([
      'apps/server/test/sdkRunners.test.ts',
    ])
    expect(runs).toEqual([{ cwd: join(root, 'apps/server'), command: 'pnpm exec vitest run test/sdkRunners.test.ts' }])
  })

  it('reruns node --test files with the flags their package passes', async () => {
    const output = 'apps/mobile test: not ok 1 - test/browserDisplay.test.mjs\napps/mobile test: # fail 1'
    expect(await retry(output, () => ({ ok: true, output: '' }))).toEqual(['apps/mobile/test/browserDisplay.test.mjs'])
    expect(runs[0]).toEqual({
      cwd: join(root, 'apps/mobile'),
      command: 'node --test-timeout=60000 --test test/browserDisplay.test.mjs',
    })
  })

  it('hands back a test that fails again', async () => {
    expect(await retry(vitestFailure, () => ({ ok: false, output: vitestFailure }))).toBeNull()
    expect(runs).toHaveLength(1)
  })

  it('runs the whole command once when the file rerun itself could not run, or no file was named', async () => {
    expect(
      await retry(vitestFailure, (command) =>
        command === 'pnpm check' ? { ok: true, output: '' } : { ok: false, output: 'vitest: command not found' },
      ),
    ).toEqual([])
    expect(runs.map((run) => run.command)).toEqual(['pnpm exec vitest run test/sdkRunners.test.ts', 'pnpm check'])
    runs = []
    expect(await retry('ℹ fail 1', () => ({ ok: true, output: '' }))).toEqual([])
    expect(runs).toEqual([{ cwd: root, command: 'pnpm check' }])
  })

  it('runs the whole command when a named file is not in the checkout', async () => {
    expect(await retry(' FAIL  test/gone.test.ts > x', () => ({ ok: true, output: '' }))).toEqual([])
    expect(runs.map((run) => run.command)).toEqual(['pnpm check'])
  })

  it('does not retry a failure that is not in tests', async () => {
    expect(await retry('src/a.ts(1,1): error TS2322', () => ({ ok: true, output: '' }))).toBeNull()
    expect(runs).toEqual([])
  })

  it('reruns only the named files an earlier checkout has, for bisecting a batch', async () => {
    const files = await failingTestFiles(root, vitestFailure)
    expect(files).toEqual([{ path: 'apps/server/test/sdkRunners.test.ts', runner: 'vitest' }])
    const run = async (cwd: string, command: string) => {
      runs.push({ cwd, command })
      return { ok: false, output: 'FAIL' }
    }
    expect(await runTestFiles(root, files!, run)).toEqual({
      ok: false,
      output: 'FAIL',
      command: 'pnpm exec vitest run test/sdkRunners.test.ts',
    })
    // A commit before the one that added the test file cannot fail it.
    rmSync(join(root, 'apps/server/test/sdkRunners.test.ts'))
    expect(await runTestFiles(root, files!, run)).toEqual({ ok: true, output: '', command: '' })
    expect(runs).toHaveLength(1)
  })

  it('knows the package manager by its lockfile', () => {
    expect(packageManagerOf(root)).toBe('pnpm')
    rmSync(join(root, 'pnpm-lock.yaml'))
    expect(packageManagerOf(root)).toBe('npm')
  })
})
