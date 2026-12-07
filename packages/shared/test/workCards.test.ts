import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '../src/types'
import {
  briefsMatch,
  cardChangeable,
  changedFiles,
  deployState,
  masksStatus,
  mergeOrder,
  observedChecks,
  ranNoTests,
  runsCheck,
  sharedFiles,
  splitProblem,
  threadCardAction,
  toolCommand,
  unobservedClaims,
} from '../src/workCards'
import { groupedSidebar, hostPicker, hostPickerAgain, splitCardLayout, stopFalseMatches } from './threadBriefs'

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
    for (const command of ['git checkout main', 'cat test.txt', 'ls tests', 'pnpm install', 'echo test'])
      expect(runsCheck(command), command).toBe(false)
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
    expect(observedChecks(events)).toEqual([
      { command: 'pnpm lint', verdict: 'stale' },
      { command: 'pnpm typecheck || true', verdict: 'masked' },
      { command: 'pnpm test:unit', verdict: 'no-tests' },
      { command: 'pnpm test', verdict: 'passed' },
      { command: 'pnpm build', verdict: 'running' },
    ])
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
    expect(observedChecks(events)).toEqual([{ command: 'pnpm test', verdict: 'stale' }])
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

  it('matches a request asking for the same work as a running brief, and not unrelated work', () => {
    const brief = 'Add a deliveryEta field to GET /orders/{id} and document it in openapi.yaml.'
    expect(briefsMatch('Add the deliveryEta field to the orders endpoint', brief)).toBe(true)
    expect(briefsMatch('Upgrade the logging library', brief)).toBe(false)
    // One shared word is not the same work.
    expect(briefsMatch('orders', brief)).toBe(false)
  })

  it('does not match a short running title inside a long prompt about the same area', () => {
    // The title's words (host, picker, sidebar, clipped) all appear in a brief that only mentions that picker.
    expect(briefsMatch(groupedSidebar.brief, hostPicker.title, 'ramu')).toBe(false)
    expect(briefsMatch(splitCardLayout.brief, hostPicker.title, 'ramu')).toBe(false)
  })

  it('does not match the start card layout with the running host-picker fix: another file and feature', () => {
    expect(briefsMatch(splitCardLayout.title, hostPicker.title, 'ramu')).toBe(false)
    expect(briefsMatch(splitCardLayout.brief, hostPicker.brief, 'ramu')).toBe(false)
  })

  it('does not match grouping every host’s chats with the host-picker fix: it replaces that picker, a different change to the same file', () => {
    expect(briefsMatch(groupedSidebar.title, hostPicker.title, 'ramu')).toBe(false)
    expect(briefsMatch(groupedSidebar.brief, hostPicker.brief, 'ramu')).toBe(false)
  })

  it('does not match the false-match fix with the running start card layout fix that its brief quotes', () => {
    expect(briefsMatch(stopFalseMatches.title, splitCardLayout.title, 'ramu')).toBe(false)
    expect(briefsMatch(stopFalseMatches.brief, splitCardLayout.brief, 'ramu')).toBe(false)
    expect(briefsMatch(stopFalseMatches.title, hostPicker.title, 'ramu')).toBe(false)
    expect(briefsMatch(stopFalseMatches.brief, hostPicker.brief, 'ramu')).toBe(false)
  })

  it('matches the host-picker fix asked for again in other words, by title and by brief', () => {
    expect(briefsMatch(hostPickerAgain.title, hostPicker.title, 'ramu')).toBe(true)
    expect(briefsMatch(hostPickerAgain.brief, hostPicker.brief, 'ramu')).toBe(true)
    expect(briefsMatch(hostPicker.brief, hostPicker.brief, 'ramu')).toBe(true)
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
