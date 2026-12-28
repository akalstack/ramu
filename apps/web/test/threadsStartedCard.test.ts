import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { translate } from '@ramu/shared/i18n'
import { ThreadsStartedCard } from '../src/views/agent/components/StartedThreads'

/** Whether every row is drawn opened. */
const fold = vi.hoisted(() => ({ open: false }))
vi.mock('../src/chat/FoldPanel', () => ({
  FoldPanel: ({ children }: { children: unknown }) => (fold.open ? createElement('div', {}, children as string) : null),
}))
vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/settings/accountNames', () => ({
  useAccountLabel: () => (_provider: string, accountId?: string) => (accountId === 'work' ? 'Work' : 'Personal'),
}))
vi.mock('../src/settings/Usage', () => ({ windowLabel: () => '5-hour' }))
vi.mock('../src/views/agent/components/RowAsk', () => ({ RowQuestion: () => null, RowActionButtons: () => null }))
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
  { ...limited('stuck', { moveTo: undefined, noFallback: 'limited' }) },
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
      why: 'memory' as const,
      position: 1,
      since: Date.now() - 12 * 60_000,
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
    projects: [],
    task: (id: string) => tasks.find((task) => task.id === id),
    openTask: vi.fn(),
  }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ invoke: vi.fn() }) }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))

beforeEach(() => {
  fold.open = true
})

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
  expect(html).not.toContain('Started a thread')
  expect(html).toContain('<button')
  // One card: the title, how it stands now, then what it is and where it runs.
  expect(html.match(/data-card/g)).toHaveLength(1)
  expect(html).toMatch(/data-row-title.*data-row-state[^>]*>Working<.*data-row-meta[^>]*>.*Thread.*ramu/)
  // Closed, its line ends with what it runs on; opened, that is not said again.
  expect(html).toMatch(/data-row-meta[^>]*>.*ramu.*data-row-model/)
  expect(html).toContain('title="Claude · Sonnet · Medium"')
  expect(html.match(/data-runs-on/g)).toHaveLength(1)
  expect(html).toMatch(/data-row-state[^>]*>Working</)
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
  expect(html).toMatch(/data-thread-place[^>]*>.*ramu/)
  expect(html).toContain('Doesn&#x27;t report back')
  expect(html).toMatch(/data-row-state[^>]*>Working</)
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
  expect(html).not.toContain('title="Open thread"')
  expect(html).toMatch(/data-thread-place[^>]*>.*ramu.*on studio</)
  expect(html).toMatch(/data-row-meta.*ramu.*Waiting for studio</)
  expect(html).toMatch(/text-bad[^>]*data-row-state[^>]*>Failed</)
  expect(html).toContain('No provider signed in')
  expect(html).toContain('data-status="failed"')
})

it('says why a thread waits in plain words, with no count of what else runs', () => {
  fold.open = false
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [{ taskId: 'waiting-1', title: 'Fix popover wrapping', projectName: 'ramu' }],
    }),
  )
  expect(html).toMatch(/data-row-state[^>]*>Waiting</)
  expect(html).toContain('Waiting for memory')
  expect(html).not.toContain('agents working')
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

it('keeps to which limit a thread waits on and its reset, with the buttons beside the message box instead', () => {
  const draw = (...ids: string[]) =>
    renderToStaticMarkup(
      createElement(ThreadsStartedCard, {
        threads: ids.map((taskId) => ({ taskId, title: taskId, projectName: 'app' })),
      }),
    )
  const card = draw('limited-1', 'stuck')
  expect(card.match(/data-row-meta="".*?Claude 5-hour limit reached, resets/g)).toHaveLength(2)
  expect(card).not.toContain('data-login-move')
  expect(card).not.toContain('Choose another…')
  expect(card).not.toContain('Set up fallback')
})

it('says where a limit moved a thread and why', () => {
  const card = renderToStaticMarkup(
    createElement(ThreadsStartedCard, { threads: [{ taskId: 'moved', title: 'Moved on', projectName: 'app' }] }),
  )
  expect(card).toMatch(/Moved to Codex: Claude 5-hour limit reached/)
})

it('holds the report of a thread that came back on its own row, which changes in place', () => {
  fold.open = false
  const threads = [{ taskId: 'elsewhere', title: 'Build', projectName: 'ramu', host: 'studio' }]
  const report = {
    kind: 'thread-report' as const,
    taskId: 'elsewhere',
    title: 'Build',
    host: 'studio',
    outcome: 'completed' as const,
    detail: 'Built it.',
  }
  const draw = () =>
    renderToStaticMarkup(
      createElement(ThreadsStartedCard, { threads, news: new Map([['studio:elsewhere', { report, at: 5 }]]) }),
    )
  expect(renderToStaticMarkup(createElement(ThreadsStartedCard, { threads }))).toMatch(/data-row-state[^>]*>Working</)
  expect(draw()).toMatch(/data-row-state[^>]*>Finished</)
  expect(draw().match(/data-thread-row=/g)).toHaveLength(1)
  // Its result is one plain line; the rest waits behind the arrow.
  expect(draw().match(/>Built it\.</g)).toHaveLength(1)
})

it('names a model every thread of a group runs on once above them, and on each card where they differ', () => {
  const group = (second: string) =>
    renderToStaticMarkup(
      createElement(ThreadsStartedCard, {
        threads: ['sonnet', second].map((model, index) => ({
          taskId: `gone-${index}`,
          title: `Part ${index}`,
          projectName: 'ramu',
          provider: 'claude-code' as const,
          model,
        })),
      }),
    )
  const same = group('sonnet')
  expect(same.match(/data-runs-on/g)).toHaveLength(1)
  expect(same.indexOf('data-runs-on')).toBeLessThan(same.indexOf('data-row-title'))
  expect(group('opus').match(/data-row-meta[^>]*>.*?data-runs-on/g)).toHaveLength(2)
})
