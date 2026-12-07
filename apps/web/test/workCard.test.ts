import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS } from '@ramu/shared/types'
import type { WorkCard } from '@ramu/shared/workCards'
import { WorkCardView } from '../src/ramu/WorkCard'

vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: [], projects: [], openTask: vi.fn(), task: () => undefined }),
  useWorkspaceTask: () => undefined,
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', isLocal: true, status: 'connected', invoke: vi.fn() }),
}))
vi.mock('../src/workspace/HostContent', () => ({ HostContent: () => null }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/needs-you/PendingInput', () => ({
  PendingInput: ({ sessionId }: { sessionId: string }) => `pending:${sessionId}`,
}))
vi.mock('../src/views/agent/components/SettingsChange', () => ({
  SettingsChange: ({ next }: { next: { model: string; access: string } }) => `${next.model} · ${next.access}`,
}))
vi.mock('../src/views/agent/components/StartedThreads', () => ({ ThreadsStartedCard: () => null }))
vi.mock('../src/chat/AgentControls', () => ({ AgentControls: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/Menu', () => ({ Menu: () => null }))

const card = (extra: Partial<WorkCard> = {}): WorkCard => ({
  taskId: 't1',
  sessionId: 's1',
  job: 'Fix red CI on main',
  owner: { kind: 'ramu' },
  project: { id: 'p1', name: 'ramu' },
  identity: { id: 'work', name: 'Work', color: 'blue' },
  host: 'MacBook',
  settings: { ...DEFAULT_AGENT_SETTINGS, model: 'opus', access: 'auto' },
  state: 'running',
  working: true,
  files: [],
  checks: [],
  pullRequest: null,
  deploy: null,
  unobserved: [],
  waiting: null,
  goal: null,
  changeable: true,
  ...extra,
})

const render = (value: WorkCard) =>
  renderToStaticMarkup(createElement(WorkCardView, { card: value, onChanged: () => {} }))

it('shows where the work runs first, with Change, Reply, Stop and Open before files change', () => {
  const html = render(card())
  expect(html).toContain('Fix red CI on main')
  expect(html).toContain('Ramu · ramu · on MacBook')
  expect(html).toContain('Work')
  expect(html).toContain('opus · auto')
  expect(html).toContain('Working')
  for (const action of ['Change', 'Reply', 'Stop', 'Open']) expect(html).toContain(action)
})

it('shows checks by exit code and marks claims the host did not see, with no Change once files changed', () => {
  const html = render(
    card({
      working: false,
      state: 'ready-for-review',
      changeable: false,
      files: [{ repoName: 'ramu', path: 'src/ci.ts', status: 'modified' }],
      checks: [
        { command: 'pnpm test', verdict: 'passed' },
        { command: 'pnpm lint', verdict: 'masked' },
        { command: 'pnpm typecheck', verdict: 'stale' },
        { command: 'pytest -k nothing', verdict: 'no-tests' },
      ],
      unobserved: [
        { kind: 'file', text: 'src/other.ts' },
        { kind: 'check', text: 'pnpm e2e' },
      ],
      deploy: 'allowed',
    }),
  )
  expect(html).toContain('1 file changed')
  expect(html).toContain('src/ci.ts')
  // One line counts the checks; the list stays behind it.
  expect(html).toContain('1 passed')
  expect(html).toContain('1 before the last edit')
  expect(html).toContain('1 ran no tests')
  expect(html).toContain('1 status unknown')
  expect(html).not.toContain('Exit status hidden')
  expect(html).not.toContain('pnpm lint')
  expect(html).toContain('Reported src/other.ts changed; Ramu did not see it change')
  expect(html).toContain('Reported pnpm e2e passed; Ramu did not see it pass')
  expect(html).toContain('Production deploy allowed')
  expect(html).not.toContain('Change<')
  expect(html).not.toContain('Stop')
})

it('puts the thread’s approvals and questions on the card', () => {
  const html = render(
    card({
      state: 'needs-input',
      waiting: {
        count: 1,
        approvals: 1,
        connectors: 0,
        requests: [{ sessionId: 's1', requestId: 'r1', kind: 'approval', title: 'Run pnpm install' }],
      },
    }),
  )
  expect(html).toContain('pending:s1')
})

it('stays compact while its thread works: one live line and one line of checks, however many commands ran', () => {
  const checks = Array.from({ length: 20 }, (_, index) => ({
    command: `pnpm --filter @ramu/server test -- case${index}.test.ts`,
    verdict: index === 3 ? ('failed' as const) : ('passed' as const),
  }))
  const html = render(
    card({
      step: { label: 'Running', detail: 'git checkout --ours apps/server/test/threads.test.ts' },
      files: [{ repoName: 'ramu', path: 'src/ci.ts', status: 'modified' }],
      checks,
      goal: { objective: 'People and group profiles', status: 'active', checked: null },
    }),
  )
  expect(html).toContain('git checkout --ours apps/server/test/threads.test.ts')
  expect(html).toContain('Checks')
  expect(html).toContain('1 failed')
  expect(html).toContain('19 passed')
  expect(html).not.toContain('case0.test.ts')
  // The files a turn changed are listed once it is done.
  expect(html).not.toContain('src/ci.ts')
  expect(html).toContain('People and group profiles')
})

it('says nothing about checks before any ran', () => {
  expect(render(card())).not.toContain('Checks')
})
