import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { MessageOrigin, Task } from '@ramu/shared/types'
import { ThreadMessageCard } from '../src/views/agent/components/StartedThreads'
import { RamuEventRow } from '../src/views/agent/components/RamuEventRow'

/** The card's own open state: false renders it folded, true as after Show more. */
const ui = vi.hoisted(() => ({ open: false, tasks: [] as unknown[] }))
vi.mock('react', async (original) => {
  const React = await original<typeof import('react')>()
  return {
    ...React,
    useState: <S>(initial: S) => React.useState(ui.open && (initial as unknown) === false ? (true as S) : initial),
  }
})
vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/settings/Usage', () => ({ windowLabel: () => '5-hour' }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ catalogs: [] }),
  modelDisplayName: (id: string) => id,
}))
vi.mock('@/components/app-toaster', () => ({ notify: { add: vi.fn() } }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/chat/MarkdownText', () => ({
  MarkdownText: ({ children }: { children: string }) => createElement('p', null, children),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  formatCount: (value: number) => String(value),
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({
    tasks: ui.tasks,
    projects: [],
    task: (id: string) => (ui.tasks as Task[]).find((task) => task.id === id),
    openTask: vi.fn(),
    ui: {},
    bindings: {},
    refreshBindings: vi.fn(),
  }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/git/reviews', () => ({
  useReviews: () => ({
    reviews: [{ id: 'review-1', taskId: 'sidebar', files: [{ binary: false, addedLines: 12, removedLines: 3 }] }],
  }),
  openReview: vi.fn(),
}))
vi.mock('../src/git/useGitChangeCount', () => ({ useGitChanges: () => ({ count: 0, added: 0, removed: 0 }) }))
vi.mock('../src/views/agent/components/MessageTime', () => ({ MessageTime: () => null }))
vi.mock('../src/chat/ChatImage', () => ({
  ChatMarkdownImage: ({ src, alt }: { src: string; alt: string }) => createElement('img', { src, alt }),
}))

const render = (from: Exclude<MessageOrigin, { kind: 'ramu' }>, answered = false) =>
  renderToStaticMarkup(createElement(ThreadMessageCard, { from, at: 1, answered }))

/** The sidebar thread as the workspace lists it: resting, with committed work its base does not hold. */
const sidebar = (more: Partial<Task> = {}) =>
  ({
    id: 'sidebar',
    title: 'Group the sidebar',
    status: 'idle',
    executionState: 'idle',
    branch: 'ramu/group-the-sidebar',
    lifecycle: { state: 'running', outcome: 'finished', undelivered: { commits: 2 } },
    ...more,
  }) as unknown as Task

const finished: Extract<MessageOrigin, { kind: 'thread-report' }> = {
  kind: 'thread-report',
  taskId: 'sidebar',
  title: 'Group the sidebar',
  outcome: 'completed',
  detail: 'Grouped by project.',
  branch: 'ramu/group-the-sidebar',
  commit: '4d7899f03abc',
  pushed: false,
  delivery: 'local',
}

/** A report as a host from before the checks list was dropped sent it: each run it saw, and what it did not see. */
const withHistory = {
  ...finished,
  checks: [
    { command: 'pnpm --filter @ramu/shared typecheck', verdict: 'failed', label: 'shared typecheck' },
    { command: 'pnpm --filter @ramu/web test', verdict: 'passed', label: 'web tests', durationMs: 42_000 },
  ],
  unobserved: [{ kind: 'check', text: 'prettier --check' }],
} as typeof finished

beforeEach(() => {
  ui.open = false
  ui.tasks = [sidebar()]
})

it('folds a report to its title and branch, one state word and where it stands with its commit', () => {
  const html = render(finished)
  expect(html).toContain('aria-label="Group the sidebar finished"')
  expect(html).toMatch(/data-thread-status="">Finished</)
  expect(html).toContain('>4d7899f<')
  expect(html).toMatch(/data-thread-place[^>]*>.*ramu\/group-the-sidebar/)
  expect(html).toMatch(/data-report-delivery="">.*Not pushed/)
  expect(html).toContain('Grouped by project.')
})

it('shows no check history, open or folded, even for a report that carries one', () => {
  for (const open of [false, true]) {
    ui.open = open
    const html = render(withHistory)
    // A finished thread with an early failed run is done, not failed, and lists neither run nor claim.
    expect(html).toMatch(/data-thread-status="">Finished</)
    expect(html).toMatch(/data-report-delivery="">.*Not pushed/)
    expect(html).not.toContain('data-report-checks')
    expect(html).not.toContain('data-report-check-rows')
    expect(html).not.toContain('typecheck')
    expect(html).not.toContain('web tests')
    expect(html).not.toContain('did not see')
    expect(html).not.toContain('checks failed')
  }
})

it('says every state with the sidebar’s glyph and one state word in the same place', () => {
  const states = [
    render({ ...finished, outcome: 'needs-input', detail: 'Which endpoint?' }),
    render({ ...finished, outcome: 'failed' }),
    render({ ...finished, outcome: 'interrupted' }),
    render(finished),
  ]
  const words = states.map((html) => /<span class="([^"]*)" data-thread-status="">([^<]*)</.exec(html))
  expect(words.map((word) => word?.[2])).toEqual(['Needs you', 'Failed', 'Waiting', 'Finished'])
  // The same word every time; only its tone changes.
  const shape = (classes: string) => classes.replace(/text-(?!caption)\S+/g, '').trim()
  expect(new Set(words.map((word) => shape(word![1]!))).size).toBe(1)
  expect(states.map((html) => /data-status="([^"]+)"/.exec(html)?.[1])).toEqual(['needs-you', 'failed', 'idle', 'done'])
  expect(states.every((html) => !html.includes('Not pushed yet'))).toBe(true)
  ui.tasks = [sidebar({ status: 'running', executionState: 'running', lifecycle: undefined })]
  // Started again since it reported: the word sets the live state apart from what the report says.
  expect(render(finished)).toMatch(/data-thread-status="">Working again</)
})

it('offers Review request for an approval, nothing once the thread no longer waits, and no base commit as its own', () => {
  // As an older host sent it: a branch with no commits of its own, read as landed with the base's head.
  const waiting = {
    ...finished,
    outcome: 'needs-input' as const,
    commit: '65d5afb66fcc',
    pushed: false,
    landed: 'origin/main',
    delivery: undefined,
    lifecycle: { state: 'waiting' as const, waiting: { on: 'person' as const, why: 'approval' as const, requests: 1 } },
  }
  ui.tasks = [
    sidebar({
      status: 'running',
      executionState: 'running',
      lifecycle: undefined,
      inputSummary: { count: 1, approvals: 1, connectors: 0, requests: [] },
    }),
  ]
  const html = render(waiting)
  expect(html).toMatch(/data-thread-status="">Needs you</)
  expect(html).toContain('data-report-ask="approval"')
  expect(html).toContain('>Review request<')
  expect(html).not.toContain('>Answer<')
  expect(html).not.toContain('On main')
  expect(html).not.toContain('65d5afb')
  // The approval was answered and the thread works again: the card says so and asks nothing.
  ui.tasks = [sidebar({ status: 'running', executionState: 'running', lifecycle: undefined })]
  const working = render(waiting)
  expect(working).toMatch(/data-thread-status="">Working</)
  expect(working).not.toContain('data-report-ask')
})

it('says why it stopped once, as a callout, without an Error: line', () => {
  const html = render({
    ...finished,
    outcome: 'failed',
    reason: 'Out of disk space',
    detail: 'Error: Out of disk space\n\nI could not write the build.',
  })
  expect(html).toMatch(/data-report-reason="">.*Out of disk space/)
  expect(html).not.toContain('Error:')
  expect(html.match(/Out of disk space/g)).toHaveLength(1)
  expect(html).toContain('I could not write the build.')
})

it('folds a report the chat already answered to its first line, with one Show more', () => {
  const html = render({ ...finished, outcome: 'failed', detail: 'Tests failed. ![Error](/tmp/shots/error.png)' }, true)
  expect(html).toContain('data-thread-report="line"')
  expect(html).toMatch(/data-thread-status="">Failed</)
  expect(html).not.toContain('Tests failed.')
  expect(html).not.toContain('<img')
  expect(html.match(/Show more/g)).toHaveLength(1)
})

it('shows a batch as a card per thread', () => {
  const html = render({
    ...finished,
    also: [
      { kind: 'thread-report', taskId: 'api', title: 'Fix the API', outcome: 'needs-input', detail: 'Which one?' },
    ],
  })
  expect(html).toContain('Updates from 2 threads')
  expect(html).toContain('Which one?')
})

it('shows a report from before its facts were recorded with only its title and state', () => {
  ui.tasks = []
  const html = render({ kind: 'thread-report', taskId: 'gone', title: 'Old thread', outcome: 'failed' })
  expect(html).toMatch(/data-thread-status="">Failed</)
  expect(html).not.toContain('title="Open thread"')
  expect(html).not.toContain('data-report-delivery')
  expect(html).not.toContain('Open diff')
})

it('shows a message from Ramu’s chat as an incoming message, not a bubble the person wrote, folding long text', () => {
  const short = render({
    kind: 'thread-message',
    taskId: 'chat',
    title: 'Ramu',
    ramuChat: true,
    detail: 'Fix the card.',
  })
  expect(short).toContain('data-message-from')
  expect(short).toContain('From Ramu’s chat')
  expect(short).toContain('Fix the card.')
  expect(short).not.toContain('Show more')

  const long = render({
    kind: 'thread-message',
    taskId: 'chat',
    title: 'Ramu',
    ramuChat: true,
    detail: 'x'.repeat(900),
  })
  expect(long).toContain('Show more')
  expect(long).toContain('aria-expanded="false"')
})

it('names the sending thread as a link to it', () => {
  const html = render({ kind: 'thread-message', taskId: 'sidebar', title: 'Group the sidebar', detail: 'Rebased.' })
  expect(html).toContain('From')
  expect(html).toContain('title="Open thread"')
  expect(html).toContain('Group the sidebar')
})

it('draws every sender the person is not as the same incoming message, with its own sender line', () => {
  const thread = render({ kind: 'thread-message', taskId: 'sidebar', title: 'Group the sidebar', detail: 'Rebased.' })
  expect(thread).toContain('data-incoming=""')
  expect(thread).toContain('data-incoming-kind="thread"')

  const channel = render({
    kind: 'channel-message',
    channel: 'Telegram',
    sender: 'Budi',
    detail: 'Is the build green?',
  })
  expect(channel).toContain('data-incoming-kind="channel"')
  expect(channel).toContain('Budi')
  expect(channel).toContain('Is the build green?')

  const ramu = (from: Extract<MessageOrigin, { kind: 'ramu' }>) =>
    renderToStaticMarkup(createElement(RamuEventRow, { from, at: 1 }))
  const notice = ramu({ kind: 'ramu', title: 'Checks failed on {0}', values: { '0': 'main' }, detail: 'Log…' })
  expect(notice).toContain('data-incoming-kind="ramu"')
  expect(notice).toContain('aria-label="Ramu: Checks failed on main"')
  // One quiet line: what the agent read is written for the agent, so it stays behind Details.
  expect(notice).not.toContain('Log…')
  expect(notice).toContain('Details')
  expect(notice).not.toContain('Show more')
  ui.open = true
  expect(ramu({ kind: 'ramu', title: 'Checks failed on {0}', values: { '0': 'main' }, detail: 'Log…' })).toContain(
    'Log…',
  )
  ui.open = false
})

it("offers Don't report back only on a report from a thread that still reports here", () => {
  const draw = (here?: string) =>
    renderToStaticMarkup(createElement(ThreadMessageCard, { from: finished, at: 1, here }))
  // The action sits in the card's ⋯ menu, never as a button in its action row.
  const menu = 'aria-label="Actions for Group the sidebar"'
  ui.tasks = [sidebar({ startedFrom: { groupId: 'g', taskId: 'chat', title: 'Chat' } })]
  expect(draw('chat')).toContain(menu)
  expect(draw('another')).not.toContain(menu)
  expect(draw()).not.toContain(menu)
  ui.tasks = [sidebar()]
  expect(draw('chat')).not.toContain(menu)
  ui.tasks = [sidebar({ followedBy: [{ taskId: 'chat', title: 'Chat' }] })]
  expect(draw('chat')).toContain(menu)
})

it('names an open pull request once, with the commit on its line, and offers Merge only when it can merge now', () => {
  const pullRequest = (stage: string, checks: string) =>
    ({
      repoId: 'r',
      number: 251,
      title: 'Change',
      url: 'https://github.com/o/r/pull/251',
      state: 'open',
      draft: false,
      stage,
      checks,
    }) as never
  ui.tasks = [sidebar({ pullRequest: pullRequest('checks-pending', 'pending') })]
  const running = render({ ...finished, delivery: 'pull-request' })
  expect(running).not.toContain('In a pull request')
  expect(running).toMatch(/data-report-pull-request="">.*Checks running.*4d7899f/)
  expect(running).not.toContain('data-report-merge')
  ui.tasks = [sidebar({ pullRequest: pullRequest('ready', 'success') })]
  expect(render({ ...finished, delivery: 'pull-request' })).toContain('data-report-merge')
  expect(running).not.toMatch(/bg-accent|accent-wash|inset_2px/)
})

it('draws the report as the started card does: a heading line, then the shared row with status, time and menu in order', () => {
  ui.tasks = [sidebar({ projectId: 'p1' })]
  const html = render(finished)
  expect(html).toMatch(/Thread finished.*data-thread-row/)
  expect(html).toMatch(/data-thread-status="">Finished<.*<time/)
  // Delivery is said once and the branch stays in the place line while the work is not delivered.
  expect(html.match(/data-report-delivery/g)).toHaveLength(1)
  expect(html).toMatch(/data-thread-place[^>]*>.*ramu\/group-the-sidebar/)
  const landed = render({ ...finished, delivery: 'landed', landed: 'origin/main', pushed: true })
  expect(landed).toContain('Merged into main')
  expect(landed).not.toMatch(/data-thread-place[^>]*>.*ramu\/group-the-sidebar/)
})

it('keeps one neutral card surface across report states, with no coloured edge', () => {
  const settled = [
    render({ ...finished, outcome: 'needs-input', detail: 'Which endpoint?' }),
    render({ ...finished, outcome: 'failed' }),
    render({ ...finished, outcome: 'interrupted' }),
    render(finished),
  ]
  ui.tasks = [sidebar({ status: 'running', executionState: 'running', lifecycle: undefined })]
  settled.push(render({ ...finished, outcome: 'needs-input' }))
  for (const html of settled) {
    const card = html.match(/<section[^>]*>/)![0]
    expect(card).toContain('rounded-(--radius-m) bg-fill text-control')
    expect(card).not.toMatch(/inset_2px|need-wash|accent-wash/)
  }
})
