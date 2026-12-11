import { describe, expect, it } from 'vitest'
import {
  failingTests,
  flakyTestRow,
  nodeTestFlags,
  recordFlaky,
  rerunCommand,
  retryPlan,
  runnerOf,
  shellArg,
} from '../src/flakyTests'

describe('reading failing test files from a check’s output', () => {
  it('reads vitest failures under pnpm’s workspace prefix, once per file', () => {
    const output = [
      'apps/server test$ vitest run',
      'apps/server test:  ❯ test/sdkRunners.test.ts (12 tests | 1 failed) 2304ms',
      'apps/server test:    × runs the sdk > resumes 1203ms',
      'apps/server test:  FAIL  test/sdkRunners.test.ts > runs the sdk > resumes',
      'apps/server test:  Test Files  1 failed | 210 passed (211)',
      'apps/server test:       Tests  1 failed | 3000 passed (3001)',
    ].join('\n')
    expect(failingTests(output)).toEqual({
      failed: true,
      groups: [{ runner: 'vitest', scope: 'apps/server', files: ['test/sdkRunners.test.ts'] }],
    })
  })

  it('reads vitest colours and turbo’s package-name prefix', () => {
    const output =
      '@acme/web:test: \u001b[31m FAIL \u001b[39m src/a.spec.tsx > renders\n@acme/web:test: Test Files  1 failed'
    expect(failingTests(output).groups).toEqual([{ runner: 'vitest', scope: '@acme/web', files: ['src/a.spec.tsx'] }])
  })

  it('reads node --test failures from TAP and the spec reporter', () => {
    expect(
      failingTests('# Subtest: test/hostFolderClone.test.mjs\nnot ok 3 - test/hostFolderClone.test.mjs\n# fail 1')
        .groups,
    ).toEqual([{ runner: 'node', scope: null, files: ['test/hostFolderClone.test.mjs'] }])
    const spec = [
      '✖ failing tests:',
      '',
      'test at file:///repo/apps/mobile/test/browserDisplay.test.mjs:41:3',
      '✖ shows it (12ms)',
    ].join('\n')
    expect(failingTests(spec).groups).toEqual([
      { runner: 'node', scope: null, files: ['/repo/apps/mobile/test/browserDisplay.test.mjs'] },
    ])
  })

  it('reads jest failures', () => {
    expect(failingTests('FAIL src/cart.test.js\nTests:       1 failed, 9 passed').groups).toEqual([
      { runner: 'jest', scope: null, files: ['src/cart.test.js'] },
    ])
  })

  it('does not take a source file in a stack trace, or a type error, for a failing test', () => {
    expect(failingTests('src/app.ts(3,1): error TS2322: Type string is not number.')).toEqual({
      failed: false,
      groups: [],
    })
    expect(failingTests('    at run (src/app.ts:10:5)')).toEqual({ failed: false, groups: [] })
  })
})

describe('whether to retry a failed check', () => {
  it('reruns only the failing files when the output names them', () => {
    expect(retryPlan(' FAIL  test/a.test.ts > x\n Test Files  1 failed')).toEqual({
      kind: 'files',
      groups: [{ runner: 'vitest', scope: null, files: ['test/a.test.ts'] }],
    })
  })

  it('reruns the whole command when tests failed but no file was named', () => {
    expect(retryPlan('ℹ tests 40\nℹ pass 39\nℹ fail 1')).toEqual({ kind: 'whole' })
  })

  it('does not retry what is not a test failure, or a break across many files', () => {
    expect(retryPlan('error TS2322: Type string is not number.')).toEqual({ kind: 'none' })
    expect(retryPlan('ESLint found 3 problems')).toEqual({ kind: 'none' })
    expect(retryPlan('ℹ fail 0')).toEqual({ kind: 'none' })
    const many = Array.from({ length: 11 }, (_, index) => ` FAIL  test/t${index}.test.ts > x`).join('\n')
    expect(retryPlan(many)).toEqual({ kind: 'none' })
  })
})

describe('rerunning failing test files', () => {
  it('calls the package’s own runner through its package manager', () => {
    expect(rerunCommand('vitest', ['test/a.test.ts'], { packageManager: 'pnpm' })).toBe(
      'pnpm exec vitest run test/a.test.ts',
    )
    expect(rerunCommand('jest', ['src/a b.test.js'], { packageManager: 'npm' })).toBe(
      "npx --no-install jest 'src/a b.test.js'",
    )
    expect(
      rerunCommand('node', ['test/a.test.mjs'], { packageManager: 'pnpm', nodeFlags: ['--test-timeout=60000'] }),
    ).toBe('node --test-timeout=60000 --test test/a.test.mjs')
  })

  it('keeps the node flags a package’s test script passes, and leaves its globs out', () => {
    expect(nodeTestFlags('node --test --test-timeout=60000 test/*.test.mjs')).toEqual(['--test-timeout=60000'])
    expect(nodeTestFlags('node --import tsx --test "test/**/*.ts"')).toEqual(['--import', 'tsx'])
    expect(nodeTestFlags('vitest run')).toEqual([])
  })

  it('knows the runner from a test script', () => {
    expect(runnerOf('vitest run')).toBe('vitest')
    expect(runnerOf('jest --ci')).toBe('jest')
    expect(runnerOf('node --test test/*.test.mjs')).toBe('node')
    expect(runnerOf('mocha')).toBeNull()
    expect(runnerOf(null)).toBeNull()
  })

  it('quotes an argument only when the shell would read it otherwise', () => {
    expect(shellArg('test/a.test.ts')).toBe('test/a.test.ts')
    expect(shellArg("it's here.ts")).toBe(`'it'\\''s here.ts'`)
  })
})

describe('the repository’s flaky list', () => {
  it('counts each test, the most recently seen first', () => {
    const once = recordFlaky([], ['a.test.ts'], 10)
    const twice = recordFlaky(once, ['b.test.ts', 'a.test.ts'], 20)
    expect(twice).toEqual([
      { name: 'a.test.ts', count: 2, lastSeen: 20 },
      { name: 'b.test.ts', count: 1, lastSeen: 20 },
    ])
    expect(recordFlaky([], ['pnpm check'], 5, true)).toEqual([
      { name: 'pnpm check', whole: true, count: 1, lastSeen: 5 },
    ])
  })

  it('reads each test the same on every device', () => {
    const t = (key: string, values?: Record<string, string | number>) =>
      key.replace(/\{(\d)\}/g, (_, name: string) => String(values?.[name]))
    const ago = () => '2h'
    expect(flakyTestRow({ name: 'test/a.test.ts', count: 3, lastSeen: 1, repo: 'ramu' }, t, ago)).toEqual({
      title: 'test/a.test.ts',
      meta: 'ramu · 3 times · last 2h',
    })
    expect(flakyTestRow({ name: 'pnpm check', whole: true, count: 1, lastSeen: 1, repo: 'ramu' }, t, ago)).toEqual({
      title: 'Whole check: pnpm check',
      meta: 'ramu · once · last 2h',
    })
  })
})
