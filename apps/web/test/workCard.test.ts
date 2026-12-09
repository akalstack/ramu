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
  PendingApprovals: ({ sessionId }: { sessionId: string }) => `approval:${sessionId}`,
}))
vi.mock('../src/views/agent/components/StartedThreads', () => ({ ThreadsStartedCard: () => null }))
vi.mock('../src/chat/AgentControls', () => ({ AgentControls: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/Menu', () => ({ Menu: () => null }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({
    catalogs: [
      {
        provider: 'claude-code',
        models: [
          {
            provider: 'claude-code',
            id: 'opus',
            name: 'Opus 5.5',
            efforts: [],
            defaultEffort: 'high',
            isDefault: true,
          },
        ],
      },
    ],
  }),
}))
vi.mock('../src/models/limitCopy', () => ({ resumeTime: () => '5:00 PM' }))

const card = (extra: Partial<WorkCard> = {}): WorkCard => ({
  taskId: 't1',
  sessionId: 's1',
  job: 'Fix red CI on main',
  owner: { kind: 'ramu' },
  project: { id: 'p1', name: 'ramu' },
  identity: { id: 'work', name: 'Work', color: 'blue' },
  host: 'MacBook',
  settings: { ...DEFAULT_AGENT_SETTINGS, provider: 'claude-code', model: 'opus', effort: 'high', access: 'auto' },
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

/** The card's lines under its header, each a CardLine. */
const rows = (html: string) => html.split('min-h-5').length - 1

it('leads with a header naming its project, and Reply, one Stop and Open thread in its action row, with no empty lines', () => {
  const html = render(card())
  expect(html).toContain('Fix red CI on main')
  expect(html).toMatch(/<header.*>ramu<.*<\/header>/)
  // The host is this one, so it is named only on hover.
  expect(html).toContain('title="Ramu · Work · MacBook"')
  const actions = html.slice(html.indexOf('data-card-actions'))
  for (const action of ['Reply', 'Stop', 'Open thread']) expect(actions).toContain(action)
  expect(html.match(/>Stop</g)).toHaveLength(1)
  expect(html).toContain('data-status="running"')
  expect(html).not.toContain('h-full rounded-full bg-(--run)')
  // Nothing measured and no step yet: only what it runs with, rather than empty lines held for later.
  expect(rows(html)).toBe(1)
  expect(html).toContain('Claude · Opus 5.5 High · Auto')
})

it('once stopped, shows what it left and its checks in one line each, with no Stop', () => {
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
  expect(html).toContain('1 passed')
  expect(html).toContain('1 before the last edit')
  expect(html).toContain('1 ran no tests')
  expect(html).toContain('1 status unknown')
  expect(html).toContain('2 claims not seen')
  expect(html).toContain('Reported src/other.ts changed; Ramu did not see it change')
  expect(html).toContain('Claude · Opus 5.5 High · Auto')
  expect(html).not.toContain('Stop')
  expect(html).toContain('data-status="done"')
  expect(html).toContain('width:100%')
  expect(rows(html)).toBe(3)
})

it('answers from the strip: a question’s choices as buttons, and an approval as the approval card', () => {
  const html = render(
    card({
      state: 'needs-input',
      working: false,
      waiting: {
        count: 2,
        approvals: 1,
        connectors: 0,
        requests: [
          { sessionId: 's1', requestId: 'r1', kind: 'approval', title: 'Run pnpm install' },
          {
            sessionId: 's1',
            requestId: 'r2',
            kind: 'question',
            title: 'One app per repo, or one shared app?',
            choices: { key: 'q', options: ['Per repo', 'Shared'] },
          },
        ],
      },
    }),
  )
  expect(html).toContain('data-status="needs-you"')
  expect(html).toContain('Asks')
  expect(html).toContain('One app per repo, or one shared app?')
  expect(html).toContain('>Per repo</span></button>')
  expect(html).toContain('>Shared</span></button>')
  expect(html).toContain('approval:s1')
})

it('sends a question without choices to the thread', () => {
  const html = render(
    card({
      state: 'needs-input',
      working: false,
      waiting: {
        count: 1,
        approvals: 0,
        connectors: 0,
        requests: [{ sessionId: 's1', requestId: 'r1', kind: 'question', title: 'Which tables?' }],
      },
    }),
  )
  expect(html).toContain('Which tables?')
  expect(html).toContain('Answer in the thread')
})

it('never grows while its thread works: the goal, one live line, one line of checks however many ran, and what it runs with', () => {
  const checks = Array.from({ length: 20 }, (_, index) => ({
    command: `pnpm --filter @ramu/server test -- case${index}.test.ts`,
    verdict: index === 3 ? ('failed' as const) : ('passed' as const),
  }))
  const html = render(
    card({
      step: { label: 'Running', detail: 'git checkout --ours apps/server/test/threads.test.ts' },
      files: [{ repoName: 'ramu', path: 'src/ci.ts', status: 'modified' }],
      checks,
      goal: { objective: 'People and group profiles', status: 'active', checked: null, turns: 4, limit: 20 },
    }),
  )
  expect(html).toContain('git checkout --ours apps/server/test/threads.test.ts')
  expect(html).toContain('1 failed')
  expect(html).toContain('19 passed')
  expect(html).not.toContain('case0.test.ts')
  // The files a turn changed are listed once it is done.
  expect(html).not.toContain('src/ci.ts')
  expect(html).toContain('People and group profiles')
  // The goal says what it works toward, never how many turns it has taken.
  expect(html).not.toContain('turn 4')
  expect(html).toContain('width:20%')
  expect(rows(html)).toBe(4)
})

it('says nothing about checks before any ran', () => {
  expect(render(card())).not.toContain('Checks')
})

it('says from the start what a waiting thread runs with and the thread or limit it waits for', () => {
  const waiting = card({ sessionId: null, state: 'idle', working: false })
  const after = render({ ...waiting, startsAfter: { taskId: 't0', title: 'Rename the field' } })
  expect(after).toContain('Starts once “Rename the field” has stopped, on its latest commit')
  expect(after).toContain('data-card-runs')
  const limited = render({ ...waiting, limit: { until: Date.now() + 3_600_000 } })
  expect(limited).toContain('Limit reached · resumes around 5:00 PM')
  expect(render({ ...waiting, limit: { until: null } })).toContain('Limit reached')
})
