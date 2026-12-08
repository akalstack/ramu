import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '../src/types'
import {
  cardGlyph,
  cardProgress,
  checkName,
  cardChangeable,
  changedFiles,
  checkShortLabel,
  deployState,
  inspectorChecks,
  masksStatus,
  mergeOrder,
  observedChecks,
  printedOutcome,
  ranNoTests,
  runsCheck,
  sharedFiles,
  splitProblem,
  threadCardAction,
  toolCommand,
  unobservedClaims,
} from '../src/workCards'

let ids = 0
const run = (command: string, result: { isError?: boolean; output?: string; running?: boolean } = {}) => {
  const toolUseId = `t${++ids}`
  return [
    { kind: 'tool-use', toolUseId, name: 'Bash', summary: '', input: JSON.stringify({ command }) },
    ...(result.running
      ? []
      : [
          {
            kind: 'tool-result',
            toolUseId,
            isError: !!result.isError,
            summary: '',
            content: [{ type: 'text', text: result.output ?? 'ok' }],
          },
        ]),
  ] as AgentEvent[]
}
const edit = (path: string) =>
  [
    { kind: 'tool-use', toolUseId: `e${++ids}`, name: 'Edit', summary: '', input: JSON.stringify({ file_path: path }) },
  ] as AgentEvent[]

describe('which commands are checks', () => {
  it('finds tests, typechecks, lints and builds through package runners and tools', () => {
    for (const command of [
      'pnpm test',
      'pnpm --filter @ramu/web typecheck',
      'cd apps/web && npm run lint',
      'CI=1 npx vitest run src',
      'python -m pytest -q',
      'go test ./...',
      'cargo clippy',
      'tsc --noEmit',
    ])
      expect(runsCheck(command), command).toBe(true)
    for (const command of [
      'git checkout main',
      'cat test.txt',
      'ls tests',
      'pnpm install',
      'echo test',
      'xcodebuild -version 2>&1 | head -n 1',
      'xcodebuild -showsdks',
      'eslint --version',
      'tsc -v',
      'vitest --help',
    ])
      expect(runsCheck(command), command).toBe(false)
    expect(runsCheck('pytest -v')).toBe(true)
    expect(runsCheck('xcodebuild test -scheme Ramu')).toBe(true)
  })

  it('does not count edit scripts, heredocs, sed, grep, cd or PATH chains as checks', () => {
    for (const command of [
      "python3 - <<'EOF'\np='apps/server/src/background/threads.ts'\ns=open(p).read()\ns=s.replace('pnpm test', 'pnpm lint')\nopen(p,'w').write(s)\nEOF",
      'export PATH="$HOME/.local/share/fnm/node-versions/v26/installation/bin:/opt/homebrew/bin:$PATH"',
      'cd /Users/me/ramu/apps/server/src/test && ls',
      "sed -i '' 's/pnpm test/pnpm check/' apps/web/src/lint/build.ts",
      'grep -n "typecheck\\|lint" apps/web/package.json',
      'tail -3 /tmp/people-build.log; cd /Users/me/ramu',
      'git checkout --ours apps/server/test/threads.test.ts',
      'cat > /tmp/x.sh <<EOF\npnpm test\nmake check\nEOF\nchmod +x /tmp/x.sh',
      'echo "$(pnpm --version)" # run pnpm test later',
      'node scripts/build-icons.mjs',
    ])
      expect(runsCheck(command), command).toBe(false)
  })

  it('names the check itself, not the whole command line', () => {
    expect(
      checkName(
        'export PATH="$HOME/.fnm/bin:$PATH" && cd /Users/me/ramu && pnpm --filter @ramu/web test 2>&1 | tail -20',
      ),
    ).toBe('pnpm --filter @ramu/web test')
    expect(checkName('cd apps/web && pnpm typecheck && pnpm test > /tmp/out.log')).toBe('pnpm typecheck && pnpm test')
    expect(checkName("python3 - <<'EOF'\nprint('pnpm test')\nEOF\npnpm lint")).toBe('pnpm lint')
  })

  it('reads the command from each provider’s input', () => {
    expect(toolCommand(JSON.stringify({ command: 'pnpm test' }))).toBe('pnpm test')
    expect(toolCommand(JSON.stringify({ command: ['bash', '-lc', 'pnpm lint'] }))).toBe('pnpm lint')
    expect(toolCommand(JSON.stringify({ CommandLine: 'go test ./...' }))).toBe('go test ./...')
    expect(toolCommand('pnpm build')).toBe('pnpm build')
    expect(toolCommand(undefined)).toBeNull()
  })
})

describe('a hidden exit status', () => {
  it('is hidden by || true, a pipe or a later command', () => {
    expect(masksStatus('pnpm test || true')).toBe(true)
    expect(masksStatus('pnpm test || echo failed')).toBe(true)
    expect(masksStatus('pnpm test 2>&1 | tail -20')).toBe(true)
    expect(masksStatus('pnpm test; echo done')).toBe(true)
    expect(masksStatus('pnpm lint; pnpm test')).toBe(true)
  })

  it('is kept by &&, redirects, a line continuation and pipefail', () => {
    expect(masksStatus('cd web && pnpm test && echo ok')).toBe(false)
    expect(masksStatus('pnpm test 2>&1')).toBe(false)
    expect(masksStatus('pnpm build &&\n  pnpm test')).toBe(false)
    expect(masksStatus('set -o pipefail; pnpm test | tail -20')).toBe(false)
    expect(masksStatus('echo "a || b" && pnpm test')).toBe(false)
    expect(masksStatus('pnpm test || exit 1')).toBe(false)
    expect(masksStatus("grep -n x a.ts | head; sed -n '1,5p' a.ts; tail -3 /tmp/build.log")).toBe(false)
  })

  it('knows a run that collected no tests', () => {
    expect(ranNoTests('collected 0 items')).toBe(true)
    expect(ranNoTests('No tests found, exiting with code 0')).toBe(true)
    expect(ranNoTests('ok  \tapi\t0.1s [no tests to run]')).toBe(true)
    expect(ranNoTests('running 0 tests\nrunning 0 tests')).toBe(true)
    expect(ranNoTests('running 4 tests\nrunning 0 tests')).toBe(false)
    expect(ranNoTests('Tests  12 passed (12)')).toBe(false)
  })
})

/** The checks with only their command and verdict, for tests about which verdict each got. */
const verdicts = (events: AgentEvent[]) => observedChecks(events).map(({ command, verdict }) => ({ command, verdict }))

describe('checks from exit codes', () => {
  it('passes a check only after the last edit, with its own status and some tests', () => {
    const events = [
      ...run('pnpm lint'),
      ...edit('src/a.ts'),
      ...run('pnpm test', { isError: true }),
      ...run('pnpm typecheck || true'),
      ...run('pnpm test:unit', { output: 'collected 0 items' }),
      ...run('pnpm test'),
      ...run('pnpm build', { running: true }),
    ]
    expect(verdicts(events)).toEqual([
      { command: 'pnpm lint', verdict: 'stale' },
      { command: 'pnpm typecheck', verdict: 'masked' },
      { command: 'pnpm test:unit', verdict: 'no-tests' },
      { command: 'pnpm test', verdict: 'passed' },
      { command: 'pnpm build', verdict: 'running' },
    ])
  })

  it('drops a hidden, empty or stale run once the same check later passed on its own', () => {
    const events = [...run('pnpm test 2>&1 | tail -20'), ...run('pnpm lint || true'), ...run('CI=1 pnpm test')]
    expect(verdicts(events)).toEqual([
      { command: 'pnpm lint', verdict: 'masked' },
      { command: 'pnpm test', verdict: 'passed' },
    ])
  })

  it('drops a masked run once the same check runs again with its own status', () => {
    const events = [...run('cd web && pnpm test | tail -5'), ...run('pnpm test')]
    expect(verdicts(events)).toEqual([{ command: 'pnpm test', verdict: 'passed' }])
  })

  it('leaves edits and shell chores off the card', () => {
    const events = [
      ...run("python3 - <<'EOF'\nopen('a').write('pnpm test')\nEOF"),
      ...run('export PATH="$HOME/.local/bin:$PATH"; cd /tmp && grep -n lint package.json | head'),
    ]
    expect(observedChecks(events)).toEqual([])
  })

  it('keeps each check’s short name, its own exit code and how long it ran', () => {
    const timed = (
      command: string,
      start: number,
      end: number,
      result: { isError?: boolean; output?: string } = {},
    ) => {
      const [use, done] = run(command, result)
      return [
        { ...use, at: start },
        { ...done, at: end },
      ] as AgentEvent[]
    }
    const events = [
      ...timed('pnpm --filter @ramu/web test', 1_000, 43_000),
      ...timed('pnpm typecheck', 50_000, 52_500, { isError: true, output: 'Exit code 2\nerror TS2322: nope' }),
      ...run('pnpm test:desktop-smoke'),
    ]
    expect(observedChecks(events)).toEqual([
      {
        command: 'pnpm --filter @ramu/web test',
        verdict: 'passed',
        label: 'web tests',
        exitCode: 0,
        durationMs: 42_000,
      },
      { command: 'pnpm typecheck', verdict: 'failed', label: 'typecheck', exitCode: 2, durationMs: 2_500 },
      { command: 'pnpm test:desktop-smoke', verdict: 'passed', label: 'desktop smoke', exitCode: 0 },
    ])
  })

  it('reads a piped check’s result from what its tool printed, and leaves it unknown when it printed neither', () => {
    const events = [
      ...run('pnpm --filter @ramu/web test 2>&1 | tail -5', {
        output: ' Test Files  12 passed (12)\n      Tests  80 passed (80)',
      }),
      ...run('pnpm typecheck | tail -3', {
        output: "src/a.ts(1,1): error TS2322: Type 'x'\n ELIFECYCLE  Command failed.",
      }),
      ...run('pnpm lint | tail -3', { output: '' }),
    ]
    expect(verdicts(events)).toEqual([
      { command: 'pnpm --filter @ramu/web test', verdict: 'passed' },
      { command: 'pnpm typecheck', verdict: 'failed' },
      { command: 'pnpm lint', verdict: 'masked' },
    ])
    // A hidden exit status has no exit code of its own, whatever the run printed.
    expect(observedChecks(events).every((check) => check.exitCode === undefined)).toBe(true)
  })

  it('counts a file written through a diff as an edit', () => {
    const events = [
      ...run('pnpm test'),
      {
        kind: 'tool-result',
        toolUseId: 'p',
        isError: false,
        summary: '',
        content: [{ type: 'diff', path: 'a.ts', oldText: '', newText: 'x' }],
      } as AgentEvent,
    ]
    expect(verdicts(events)).toEqual([{ command: 'pnpm test', verdict: 'stale' }])
  })
})

describe('the card’s files and claims', () => {
  const review = (files: { path: string; status: 'added' | 'modified' | 'deleted' }[], extra = {}) => ({
    state: 'ready' as const,
    undoneAt: null,
    files: files.map((file) => ({ ...file, repoName: 'ramu' })) as never,
    ...extra,
  })

  it('lists each file’s latest change, leaving out undone turns', () => {
    const files = changedFiles([
      review([{ path: 'a.ts', status: 'modified' }]),
      review([{ path: 'b.ts', status: 'added' }]),
      review([{ path: 'b.ts', status: 'modified' }]),
      review([{ path: 'c.ts', status: 'added' }]),
      review([{ path: 'c.ts', status: 'deleted' }]),
      review([{ path: 'd.ts', status: 'modified' }], { undoneAt: 5 }),
    ])
    expect(files).toEqual([
      { repoName: 'ramu', path: 'a.ts', status: 'modified' },
      { repoName: 'ramu', path: 'b.ts', status: 'added' },
    ])
    expect(cardChangeable({ status: 'running' }, files)).toBe(false)
    expect(cardChangeable({ status: 'running' }, [])).toBe(true)
    expect(cardChangeable({ status: 'archived' }, [])).toBe(false)
  })

  it('marks files and passing checks the report claims that the host did not see', () => {
    const files = [{ repoName: 'ramu', path: 'src/ci.ts', status: 'modified' as const }]
    const checks = [
      { command: 'pnpm test', verdict: 'passed' as const },
      { command: 'pnpm lint || true', verdict: 'masked' as const },
    ]
    expect(
      unobservedClaims(
        {
          changedFiles: ['./src/ci.ts', '/work/ramu/src/ci.ts', 'src/other.ts'],
          checks: [
            { name: 'pnpm test', passed: true },
            { name: 'pnpm lint', passed: true },
            { name: 'pnpm e2e', passed: false },
          ],
        },
        files,
        checks,
      ),
    ).toEqual([
      { kind: 'file', text: 'src/other.ts' },
      { kind: 'check', text: 'pnpm lint' },
    ])
    expect(unobservedClaims(null, files, checks)).toEqual([])
    // A file a script changed is not in Changes, but the checkout shows it changed, so the claim stands.
    expect(
      unobservedClaims({ changedFiles: ['src/generated.ts'], checks: [] }, files, checks, ['src/generated.ts']),
    ).toEqual([])
  })

  it('follows a production deploy request to its answer', () => {
    const asked = {
      kind: 'permission-request',
      requestId: 'r1',
      toolName: 'Bash',
      title: 'Deploy',
      detail: '',
      productionDeploy: true,
    } as AgentEvent
    expect(deployState([])).toBeNull()
    expect(deployState([asked])).toBe('asked')
    expect(deployState([asked, { kind: 'request-resolved', requestId: 'r1', outcome: 'allowed' } as AgentEvent])).toBe(
      'allowed',
    )
    expect(deployState([asked, { kind: 'request-resolved', requestId: 'r1', outcome: 'denied' } as AgentEvent])).toBe(
      'declined',
    )
  })
})

describe('split cards', () => {
  const parts = [
    { id: 'web', needs: ['api'] },
    { id: 'mobile', needs: ['api'] },
    { id: 'api', needs: [] },
  ]

  it('merges each part after the parts it needs, otherwise in the card’s order', () => {
    expect(mergeOrder(parts)).toEqual(['api', 'web', 'mobile'])
    expect(
      mergeOrder([
        { id: 'a', needs: [] },
        { id: 'b', needs: [] },
      ]),
    ).toEqual(['a', 'b'])
    expect(
      mergeOrder([
        { id: 'c', needs: ['b'] },
        { id: 'b', needs: ['a'] },
        { id: 'a', needs: [] },
      ]),
    ).toEqual(['a', 'b', 'c'])
  })

  it('names what makes a split unusable', () => {
    expect(splitProblem(parts)).toBeNull()
    expect(splitProblem([...parts, { id: 'api', needs: [] }])).toMatch(/Two parts/)
    expect(splitProblem([{ id: 'a', needs: ['a'] }])).toMatch(/itself/)
    expect(splitProblem([{ id: 'a', needs: ['z'] }])).toMatch(/not one of the parts/)
    expect(
      splitProblem([
        { id: 'a', needs: ['b'] },
        { id: 'b', needs: ['a'] },
      ]),
    ).toMatch(/circle/)
  })

  it('briefs dependent parts with the shared files: the ones named, otherwise the contract files', () => {
    const changed = ['openapi.yaml', 'src/orders.ts', 'src/types/order.ts', 'schema.prisma', 'README.md']
    expect(sharedFiles(changed, [])).toEqual(['openapi.yaml', 'src/types/order.ts', 'schema.prisma'])
    expect(sharedFiles(changed, ['./src/'])).toEqual(['src/orders.ts', 'src/types/order.ts'])
    expect(sharedFiles(['src/app.ts'], [])).toEqual([])
  })
})

describe('threadCardAction', () => {
  const room = { kind: 'room', host: 'mac' } as const

  it('offers Start now only while the start waits for room', () => {
    expect(threadCardAction({ status: 'idle', hold: room })).toBe('start')
    // The same thread once it runs, however it started: the card follows, and Start now is gone.
    expect(threadCardAction({ status: 'running', hold: null, executionState: 'running' })).toBe('running')
    expect(threadCardAction({ status: 'idle', hold: null, executionState: 'starting' })).toBe('running')
    // A running thread never offers it, even while something is still in line for it.
    expect(threadCardAction({ status: 'running', hold: room, executionState: 'running' })).toBe('running')
  })

  it('waits without Start now for its turn on the screen or an app', () => {
    expect(threadCardAction({ status: 'running', hold: { kind: 'screen', position: 2 } })).toBe('waiting')
  })

  it('asks for an answer before anything else', () => {
    expect(threadCardAction({ status: 'needs-input', hold: null })).toBe('answer')
    expect(
      threadCardAction({
        status: 'running',
        hold: room,
        executionState: 'running',
        inputSummary: { count: 1, approvals: 1, requests: [] } as never,
      }),
    ).toBe('answer')
  })

  it('reads helpers still at work as running, then a finished result as Review', () => {
    expect(threadCardAction({ status: 'idle', helperSummary: { active: 1, waiting: 0 } as never })).toBe('running')
    expect(threadCardAction({ status: 'ready-for-review', executionState: 'idle' })).toBe('review')
    expect(threadCardAction({ status: 'idle', executionState: 'idle' })).toBe('open')
    expect(threadCardAction({ status: 'failed', executionState: 'failed' })).toBe('open')
  })
})

describe('the live strip', () => {
  it('draws the glyph from what the thread needs first: you, then a failure, then work, then a result', () => {
    const waiting = { count: 1, approvals: 1, connectors: 0, requests: [] }
    expect(cardGlyph({ state: 'running', working: true, waiting })).toBe('needs-you')
    expect(cardGlyph({ state: 'failed', working: false, waiting: null })).toBe('failed')
    expect(cardGlyph({ state: 'running', working: true, waiting: null })).toBe('running')
    expect(cardGlyph({ state: 'idle', working: false, waiting: null, goal: { status: 'completed' } })).toBe('done')
    expect(cardGlyph({ state: 'idle', working: false, waiting: null })).toBe('idle')
  })

  it('cleans and prioritizes checks for the thread inspector: drops non-checks, deduplicates, and puts failures first', () => {
    const cleaned = inspectorChecks([
      { command: "python3 - <<'EOF'\np='apps/web/test/a.ts'\nEOF", verdict: 'masked' },
      { command: "cat >> apps/server/test/git.test.ts <<'EOF'\nhello\nEOF", verdict: 'failed' },
      { command: 'xcodebuild -version 2>&1 | head -1', verdict: 'masked' },
      { command: 'source /tmp/env.sh; cd /repo && pnpm build 2>&1 | tail -5', verdict: 'masked' },
      { command: 'pnpm typecheck', verdict: 'passed' },
      { command: 'pnpm test', verdict: 'failed' },
      { command: 'cd /repo && pnpm build', verdict: 'passed' },
    ])
    expect(cleaned).toEqual([
      { command: 'pnpm test', verdict: 'failed' },
      { command: 'pnpm build', verdict: 'passed' },
      { command: 'pnpm typecheck', verdict: 'passed' },
    ])
  })

  it('measures the hairline by goal turns, else by checks that passed, and leaves it empty when nothing measured it', () => {
    const goal = { objective: 'x', status: 'active' as const, checked: null, turns: 5, limit: 20 }
    expect(cardProgress({ state: 'running', checks: [], goal })).toBe(0.25)
    expect(
      cardProgress({
        state: 'running',
        goal: null,
        checks: [
          { command: 'pnpm test', verdict: 'passed' },
          { command: 'pnpm lint', verdict: 'failed' },
          { command: 'x', verdict: 'masked' },
        ],
      }),
    ).toBe(0.5)
    expect(cardProgress({ state: 'running', checks: [], goal: null })).toBeNull()
    expect(cardProgress({ state: 'ready-for-review', checks: [], goal: null })).toBe(1)
  })
})

describe('a check’s short name', () => {
  it('names what it runs and the one package it runs in', () => {
    expect(checkShortLabel('pnpm --filter @ramu/web test')).toBe('web tests')
    expect(checkShortLabel('pnpm --filter=@ramu/server typecheck')).toBe('server typecheck')
    expect(checkShortLabel('pnpm test:desktop-smoke')).toBe('desktop smoke')
    expect(checkShortLabel('pnpm build')).toBe('build')
    expect(checkShortLabel('vitest run test/a.test.ts')).toBe('tests')
    expect(checkShortLabel('pnpm --filter @ramu/server exec vitest run test/threads.test.ts')).toBe('server tests')
  })

  it('leaves out a filter that names a set of packages', () => {
    expect(
      checkShortLabel(
        'pnpm --filter "{apps/**}[origin/main]" --filter "{packages/**}[origin/main]" --workspace-concurrency=1 typecheck',
      ),
    ).toBe('typecheck')
  })

  it('joins the checks of one command line', () => {
    expect(checkShortLabel('pnpm lint && pnpm --filter @ramu/web test')).toBe('lint + web tests')
  })
})

describe('what a run with a hidden status printed', () => {
  it('reads failures and success summaries of common tools, and nothing from silence', () => {
    expect(printedOutcome('Tests  3 failed | 10 passed (13)')).toBe('failed')
    expect(printedOutcome('ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL')).toBe('failed')
    expect(printedOutcome('Found 2 errors in 1 file.')).toBe('failed')
    expect(printedOutcome('Tests  80 passed (80)')).toBe('passed')
    expect(printedOutcome('apps/web typecheck: Done')).toBe('passed')
    expect(printedOutcome('test result: ok. 4 passed; 0 failed')).toBe('passed')
    expect(printedOutcome('')).toBeNull()
    expect(printedOutcome('Found 0 errors.')).toBeNull()
  })
})
