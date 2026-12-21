import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { translate } from '@ramu/shared/i18n'
import { ThreadsStartedCard } from '../src/views/agent/components/StartedThreads'

vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/settings/accountNames', () => ({
  useAccountLabel: () => (_provider: string, accountId?: string) => (accountId === 'work' ? 'Work' : 'Personal'),
}))
vi.mock('../src/settings/Usage', () => ({ windowLabel: () => '5-hour' }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ catalogs: [] }),
  modelDisplayName: (id: string) => id,
}))
vi.mock('@/components/app-toaster', () => ({ notify: { add: vi.fn() } }))
vi.mock('../src/chat/MarkdownText', () => ({ MarkdownText: () => null }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  formatCount: (value: number) => String(value),
  t: (text: string, values?: Record<string, string | number | { ordinal: number }>) => translate('en', text, values),
}))
const limited = (id: string, extra: object = {}) => ({
  id,
  title: `Waits ${id}`,
  status: 'idle',
  startedFrom: { groupId: 'g', taskId: 'starter', title: 'Plan the release' },
  startLimit: {
    on: { provider: 'claude-code', model: 'opus', effort: null, accountId: 'default' },
    until: new Date(2026, 11, 21, 15, 30).getTime(),
    limit: { window: 'five_hour' },
    moveTo: { provider: 'claude-code', model: 'opus', effort: null, accountId: 'work' },
    ...extra,
  },
})
const tasks = [
  limited('limited-1'),
  limited('limited-2'),
  { ...limited('stuck', { moveTo: undefined, noFallback: true }) },
  {
    id: 'moved',
    title: 'Moved on',
    status: 'running',
    startMove: {
      from: { provider: 'claude-code', accountId: 'default' },
      to: { provider: 'codex', accountId: 'default' },
      limit: { window: 'five_hour' },
    },
  },
  {
    id: 'local-1',
    title: 'Release desktop and mobile, publish iOS',
    status: 'running',
    startedFrom: { groupId: 'g', taskId: 'starter', title: 'Plan the release' },
  },
  { id: 'taken', title: 'Taken over', status: 'running' },
  {
    id: 'waiting-1',
    title: 'Fix popover wrapping',
    status: 'idle',
    hold: {
      kind: 'room' as const,
      host: 'mac' as const,
      why: 'agents' as const,
      position: 1,
      running: 3,
      limit: 2,
      since: Date.now() - 12 * 60_000,
      holders: {
        agents: [
          { taskId: 'a1', title: 'Fix login' },
          { taskId: 'a2', title: 'Update docs' },
          { taskId: 'a3', title: 'Refactor API' },
        ],
        commands: [
          { taskId: 'a1', title: 'Fix login', command: 'pnpm test' },
          { taskId: 'c2', title: 'Release build', command: 'pnpm build' },
        ],
      },
    },
  },
]
/** Reviews the host lists, newest first, and what a checkout without one has uncommitted. */
const changes = vi.hoisted(() => ({ reviews: [] as unknown[], checkout: { count: 0, added: 0, removed: 0 } }))
vi.mock('../src/git/reviews', () => ({ useReviews: () => ({ reviews: changes.reviews }), openReview: vi.fn() }))
vi.mock('../src/git/useGitChangeCount', () => ({
  useGitChanges: (taskId: string | null) => (taskId ? changes.checkout : { count: 0, added: 0, removed: 0 }),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    ui: { activeTaskId: 'starter' },
    bindings: {},
    refreshBindings: vi.fn(),
    tasks,
    task: (id: string) => tasks.find((task) => task.id === id),
    openTask: vi.fn(),
  }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn() }) }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))

it('makes a thread on this host one row that opens it and says how it is doing', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [
        {
          taskId: 'local-1',
          title: 'Release desktop and mobile, publish iOS',
          projectName: 'ramu',
          provider: 'claude-code',
          model: 'sonnet',
          effort: 'medium',
        },
      ],
    }),
  )
  expect(html).toContain('Started a thread')
  expect(html).toContain('<button')
  // The running glyph, the title, the status word beside it, and one line on where and on what it runs.
  expect(html).toContain('data-status="running"')
  expect(html).toContain('data-phase="working"')
  expect(html).toMatch(/data-started-meta[^>]*>ramu · /)
  expect(html).toContain('title="Claude"')
  expect(html).toContain('Sonnet · Medium')
  expect(html).toMatch(/data-started-state[^>]*>Working</)
  // Started by an agent on its own: Stop and Undo sit on the card.
  expect(html).toContain('>Stop<')
  expect(html).toContain('>Undo<')
  // Its menu lets the person take it over.
  expect(html).toContain('aria-label="Actions for Release desktop and mobile, publish iOS"')
})

it('says a thread no longer reports back, and offers no menu to stop it', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, { threads: [{ taskId: 'taken', title: 'Taken over', projectName: 'ramu' }] }),
  )
  expect(html).toMatch(/data-started-meta[^>]*>ramu · Doesn&#x27;t report back</)
  expect(html).toMatch(/data-started-state[^>]*>Working</)
  expect(html).not.toContain('Actions for')
})

it('lists a thread on another host without an open button, with its host and wait', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [
        { taskId: 'remote-1', title: 'Build', projectName: 'ramu', host: 'studio', pending: true },
        { taskId: '', title: 'Lint', projectName: 'ramu', error: 'No provider signed in' },
      ],
    }),
  )
  expect(html).toContain('Started 2 threads')
  expect(html).not.toContain('<button')
  expect(html).toMatch(/data-started-meta[^>]*>ramu · on studio</)
  expect(html).toMatch(/data-started-reason[^>]*>Waiting for studio</)
  expect(html).toMatch(/text-bad[^>]*data-started-state[^>]*>Failed</)
  expect(html).toContain('No provider signed in')
  expect(html).toContain('data-status="failed"')
})

it('says why a thread waits in plain words, keeping what holds the room for a press', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [{ taskId: 'waiting-1', title: 'Fix popover wrapping', projectName: 'ramu' }],
    }),
  )
  expect(html).toMatch(/data-started-state[^>]*>Waiting</)
  expect(html).toContain('Waiting for a free slot')
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('3 agents working')
})

const row = () =>
  renderToStaticMarkup(
    createElement(ThreadsStartedCard, { threads: [{ taskId: 'local-1', title: 'API', projectName: 'ramu' }] }),
  )

it('offers Review changes with line counts on a row, from its newest review or else its checkout', () => {
  expect(row()).not.toContain('Review changes')

  changes.checkout = { count: 2, added: 7, removed: 1 }
  expect(row()).toMatch(/Review changes.*\+7.*−1/)

  changes.reviews = [
    { id: 'new', taskId: 'local-1', files: [{ binary: false, addedLines: 40, removedLines: 5 }] },
    { id: 'old', taskId: 'local-1', files: [{ binary: false, addedLines: 900, removedLines: 900 }] },
  ]
  expect(row()).toMatch(/Review changes.*\+40.*−5/)
  changes.reviews = []
  changes.checkout = { count: 0, added: 0, removed: 0 }
})

it('offers a chat no Review changes for uncommitted work in its checkout, which is not its own', () => {
  const chat = { id: 'chat-1', title: 'Chat', status: 'idle', projectId: 'no-project', channel: { id: 'ramu-chat' } }
  tasks.push(chat as (typeof tasks)[number])
  changes.checkout = { count: 2, added: 7, removed: 1 }
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, { threads: [{ taskId: 'chat-1', title: 'Chat', projectName: 'ramu' }] }),
  )
  tasks.pop()
  changes.checkout = { count: 0, added: 0, removed: 0 }
  expect(html).not.toContain('Review changes')
})

it('names a login the agent chose, and none where the thread follows its chat', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [
        {
          taskId: 'a',
          title: 'Review auth',
          projectName: 'api',
          provider: 'claude-code',
          model: 'opus',
          accountId: 'work',
          namedLogin: { provider: 'claude-code', accountId: 'work' },
        },
        { taskId: 'b', title: 'Review ui', projectName: 'api', provider: 'claude-code', accountId: 'default' },
      ],
    }),
  )
  expect(html).toContain('Login: Work')
  expect(html.match(/Login: /g)).toHaveLength(1)
})

it('says until when a login is at its limit, with one button that moves every thread waiting on it', () => {
  const draw = (...ids: string[]) =>
    renderToStaticMarkup(
      createElement(ThreadsStartedCard, {
        threads: ids.map((taskId) => ({ taskId, title: taskId, projectName: 'app' })),
      }),
    )
  const card = draw('limited-1')
  expect(card).toMatch(/At its limit until [^<]*3:30/)
  // The other thread on that login moves too, wherever its card is.
  expect(card).toContain('Move 2 threads to Work')
  expect(card).toContain('Choose another…')
  expect(draw('limited-1', 'limited-2').match(/data-login-move/g)).toHaveLength(1)
})

it('names the limit and offers a fallback model when nothing can take over', () => {
  const card = renderToStaticMarkup(
    createElement(ThreadsStartedCard, { threads: [{ taskId: 'stuck', title: 'Stuck', projectName: 'app' }] }),
  )
  expect(card).toMatch(/Claude 5-hour limit reached, resets/)
  expect(card).toContain('Choose a fallback model')
  expect(card).not.toContain('data-login-move')
})

it('says where a limit moved a thread and why', () => {
  const card = renderToStaticMarkup(
    createElement(ThreadsStartedCard, { threads: [{ taskId: 'moved', title: 'Moved on', projectName: 'app' }] }),
  )
  expect(card).toMatch(/Moved to Codex: Claude 5-hour limit reached/)
})
