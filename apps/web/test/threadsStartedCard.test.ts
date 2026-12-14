import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { translate } from '@ramu/shared/i18n'
import { ThreadsStartedCard } from '../src/views/agent/components/StartedThreads'

vi.mock('../src/ipc', () => ({ ramu: {} }))
vi.mock('../src/chat/MarkdownText', () => ({ MarkdownText: () => null }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  formatCount: (value: number) => String(value),
  t: (text: string, values?: Record<string, string | number | { ordinal: number }>) => translate('en', text, values),
}))
const tasks = [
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
        },
      ],
    }),
  )
  expect(html).toContain('Started a thread')
  expect(html).toContain('<button')
  // One fixed row: the running glyph, the title, what it is doing, and where it runs.
  expect(html).toContain('data-status="running"')
  expect(html).toMatch(/row-reason[^>]*>Working</)
  expect(html).toMatch(/row-meta[^>]*>ramu</)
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
  expect(html).toMatch(/row-reason[^>]*>Working · Doesn&#x27;t report back</)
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
  expect(html).toMatch(/row-reason[^>]*>Waiting for studio</)
  expect(html).toMatch(/row-meta[^>]*>ramu · on studio</)
  expect(html).toContain('No provider signed in')
  expect(html).toContain('data-status="failed"')
})

it('says about how many tokens the started threads will use, from what threads here used before', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [
        { taskId: 'local-1', title: 'API', projectName: 'ramu', estimate: 400_000 },
        { taskId: 'local-2', title: 'Web', projectName: 'ramu', estimate: 400_000 },
      ],
    }),
  )
  expect(html).toContain('about 800K tokens')
})

it('adds the typical cost only when every started thread has one', () => {
  const card = (second: number | undefined) =>
    renderToStaticMarkup(
      createElement(ThreadsStartedCard, {
        threads: [
          { taskId: 'local-1', title: 'API', projectName: 'ramu', estimate: 400_000, estimateUsd: 0.4 },
          { taskId: 'local-2', title: 'Web', projectName: 'ramu', estimate: 400_000, estimateUsd: second },
        ],
      }),
    )
  expect(card(0.35)).toContain('about 800K tokens, $0.75')
  expect(card(undefined)).toContain('about 800K tokens<')
})

it('names what holds the room, the holding thread titles, and wait duration on a waiting started thread', () => {
  const html = renderToStaticMarkup(
    createElement(ThreadsStartedCard, {
      threads: [{ taskId: 'waiting-1', title: 'Fix popover wrapping', projectName: 'ramu' }],
    }),
  )
  expect(html).toContain('Waiting for room: 3 agents working, 2 commands')
  expect(html).toContain('Fix login, Release build, Update docs +1')
  expect(html).toContain('12m')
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
