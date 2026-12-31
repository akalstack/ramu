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
vi.mock('../src/settings/accountNames', () => ({ useAccountLabel: () => () => 'Work' }))
vi.mock('../src/settings/Usage', () => ({ windowLabel: () => '5-hour' }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ catalogs: [] }),
  modelDisplayName: (id: string) => id,
}))
vi.mock('@/components/app-toaster', () => ({ notify: { add: vi.fn() } }))
vi.mock('../src/views/agent/components/RowAsk', () => ({ RowQuestion: () => null, RowActionButtons: () => null }))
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

const render = (from: Exclude<MessageOrigin, { kind: 'ramu' }>) =>
  renderToStaticMarkup(createElement(ThreadMessageCard, { from, at: 1 }))
/** The same with every row opened. */
const opened = (from: Exclude<MessageOrigin, { kind: 'ramu' }>) => {
  ui.open = true
  const html = render(from)
  ui.open = false
  return html
}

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

it('is one row with its state and title, holding the report until it is opened', () => {
  const html = render(finished)
  expect(html).toContain('aria-label="Group the sidebar: Finished"')
  expect(html).toMatch(/data-row-state="">Finished</)
  expect(html).toContain('aria-expanded="false"')
  expect(html).not.toContain('Grouped by project.')
  expect(html).not.toContain('data-report-delivery')
  const open = opened(finished)
  expect(open).toContain('>4d7899f<')
  expect(open).toMatch(/data-thread-place[^>]*>.*ramu\/group-the-sidebar/)
  expect(open).toMatch(/data-report-delivery="">.*Not pushed/)
  expect(open).toContain('Grouped by project.')
})

it('shows no check history, open or folded, even for a report that carries one', () => {
  for (const open of [false, true]) {
    ui.open = open
    const html = render(withHistory)
    // A finished thread with an early failed run is done, not failed, and lists neither run nor claim.
    expect(html).toMatch(/data-row-state="">Finished</)
    expect(html.includes('data-report-delivery')).toBe(open)
    expect(html).not.toContain('data-report-checks')
    expect(html).not.toContain('data-report-check-rows')
    expect(html).not.toContain('typecheck')
    expect(html).not.toContain('web tests')
    expect(html).not.toContain('did not see')
    expect(html).not.toContain('checks failed')
  }
})

it('says every state with the sidebar’s glyph and one state word in the same place', () => {
  // With no live thread to read, the report speaks for it.
  ui.tasks = []
  const states = [
    render({ ...finished, outcome: 'needs-input', detail: 'Which endpoint?' }),
    render({ ...finished, outcome: 'failed' }),
    render({ ...finished, outcome: 'interrupted' }),
    render(finished),
  ]
  const words = states.map((html) => /<span class="([^"]*)" data-row-state="">([^<]*)</.exec(html))
  expect(words.map((word) => word?.[2])).toEqual(['Needs you', 'Failed', 'Interrupted', 'Finished'])
  // The same word every time; only its tone changes.
  const shape = (classes: string) => classes.replace(/text-(?!caption)\S+/g, '').trim()
  expect(new Set(words.map((word) => shape(word![1]!))).size).toBe(1)
  expect(states.map((html) => /data-status="([^"]+)"/.exec(html)?.[1])).toEqual(['needs-you', 'failed', 'idle', 'done'])
  expect(states.every((html) => !html.includes('Not pushed yet'))).toBe(true)
  ui.tasks = [sidebar({ status: 'running', executionState: 'running', lifecycle: undefined })]
  // Started again since it reported: the word sets the live state apart from what the report says.
  expect(render(finished)).toMatch(/data-row-state="">Working again</)
})

it('leads to the thread for an approval, nothing once the thread no longer waits, and no base commit as its own', () => {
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
  expect(html).toMatch(/data-row-state="">Needs you</)
  expect(html).toContain('data-row-ask="approval"')
  expect(html).toContain('>Open thread<')
  expect(html).not.toContain('>Answer<')
  expect(html).not.toContain('On main')
  expect(html).not.toContain('65d5afb')
  // The approval was answered and the thread works again: the card says so and asks nothing.
  ui.tasks = [sidebar({ status: 'running', executionState: 'running', lifecycle: undefined })]
  const working = render(waiting)
  expect(working).toMatch(/data-row-state="">Working</)
  expect(working).not.toContain('data-row-ask')
})

it('says why it failed under the title, and in full once opened, without an Error: line', () => {
  const failed = {
    ...finished,
    outcome: 'failed' as const,
    reason: 'Out of disk space',
    detail: 'Error: Out of disk space\n\nI could not write the build.',
  }
  ui.tasks = []
  const html = render(failed)
  expect(html).toMatch(/text-bad[^>]*data-row-line="">Out of disk space</)
  expect(html).not.toContain('I could not write the build.')
  const open = opened(failed)
  expect(open).toMatch(/data-report-reason="">Out of disk space</)
  expect(open).not.toContain('Error:')
  expect(open).toContain('I could not write the build.')
})

it('shows what it asks under the title with Answer, and its pictures only once opened', () => {
  const asks = { ...finished, outcome: 'needs-input' as const, detail: 'Which endpoint?\n![Shot](/tmp/shots/a.png)' }
  ui.tasks = [
    sidebar({
      status: 'needs-input',
      executionState: 'running',
      lifecycle: undefined,
      inputSummary: {
        count: 1,
        approvals: 0,
        connectors: 0,
        requests: [{ sessionId: 's', requestId: 'q', kind: 'question', title: 'Which endpoint?' }],
      },
    }),
  ]
  const html = render(asks)
  expect(html).toMatch(/data-row-line="">Which endpoint\?</)
  expect(html).toContain('>Answer<')
  expect(html).toContain('data-ongoing')
  expect(html).not.toContain('<img')
  expect(opened(asks)).toContain('<img')
})

it('asks nothing once the thread went on, though its report still says it needs the person', () => {
  const html = render({ ...finished, outcome: 'needs-input', detail: 'Which endpoint?' })
  expect(html).toMatch(/data-row-state="">Finished</)
  expect(html).not.toContain('Needs you')
  expect(html).not.toContain('data-row-ask')
  expect(html).not.toContain('data-asks')
})

it('shows a batch as one row per thread under one line, and only the reports still to draw here', () => {
  const batch = { ...finished, also: [{ ...finished, taskId: 'docs', title: 'Update the docs' }] }
  const html = render(batch)
  expect(html).toContain('2 threads finished')
  expect(html.match(/data-thread-row=/g)).toHaveLength(2)
  const one = renderToStaticMarkup(createElement(ThreadMessageCard, { from: batch, at: 1, reports: [batch.also[0]!] }))
  expect(one).not.toContain('2 threads finished')
  expect(one.match(/data-thread-row=/g)).toHaveLength(1)
  expect(renderToStaticMarkup(createElement(ThreadMessageCard, { from: batch, at: 1, reports: [] }))).toBe('')
})

it('heads the threads of one request with it, those that need the person first', () => {
  const html = render({
    ...finished,
    request: { id: 'r', text: 'Add dark mode' },
    also: [{ ...finished, taskId: 'docs', title: 'Update the docs', outcome: 'failed' }],
  })
  expect(html).toContain('Add dark mode')
  expect(html).toContain('1 of 2 done · 1 needs you')
  expect(html.indexOf('Update the docs')).toBeLessThan(html.indexOf('Group the sidebar'))
})

it('shows a report from another host with only its title and state', () => {
  ui.tasks = []
  const html = render({ kind: 'thread-report', taskId: 'x', title: 'Ship it', outcome: 'failed', host: 'studio' })
  expect(html).toMatch(/data-row-state="">Failed</)
  expect(html).not.toContain('title="Open thread"')
  expect(html).not.toContain('data-report-delivery')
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
  expect(short).toContain('aria-label="Message from a project in Ramu"')
  // The bubble has an outline and no fill, and is not marked as the person's.
  expect(short).toContain('bg-transparent!')
  expect(short).not.toContain('msg user')
  expect(short).toContain('Fix the card.')
  expect(short).not.toContain('aria-expanded')

  const long = render({
    kind: 'thread-message',
    taskId: 'chat',
    title: 'Ramu',
    ramuChat: true,
    detail: 'x'.repeat(900),
  })
  // Four lines stay in view and the rest stays on the page, so Find still reaches it.
  expect(long).toContain('max-h-[4lh]')
})

it('names the sending thread as a link to it', () => {
  const html = render({ kind: 'thread-message', taskId: 'sidebar', title: 'Group the sidebar', detail: 'Rebased.' })
  expect(html).toContain('aria-label="Message from Group the sidebar"')
  expect(html).not.toContain('>Message from')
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
  // What the agent read is written for the agent, so it stays behind Show more.
  expect(notice).not.toContain('Log…')
  expect(notice).toContain('aria-expanded="false"')
  ui.open = true
  expect(ramu({ kind: 'ramu', title: 'Checks failed on {0}', values: { '0': 'main' }, detail: 'Log…' })).toContain(
    'Log…',
  )
  ui.open = false
})

it('puts the message a chat app message answers before its words', () => {
  const quote = { sender: 'Ramu', ramu: true as const, text: 'Done.' }
  const from = { kind: 'channel-message' as const, channel: 'Telegram', sender: 'Budi', detail: 'Is this green?' }
  expect(render({ ...from, quote })).toMatch(/\[chip\]\([^)]+\)Is this green\?/)
  expect(render(from)).not.toContain('[chip]')
})

it("offers Don't report back only on a report from a thread that still reports here", () => {
  const draw = (here?: string) =>
    renderToStaticMarkup(createElement(ThreadMessageCard, { from: finished, at: 1, here }))
  // The action sits in the card's ⋯ menu, never as a button in its action row.
  const menu = 'aria-label="Actions for Group the sidebar"'
  const startedFrom = { groupId: 'g', taskId: 'chat', title: 'Chat' }
  ui.tasks = [sidebar({ startedFrom, status: 'running' })]
  expect(draw('chat')).toContain(menu)
  expect(draw('chat')).not.toContain('Don&#x27;t report back')
  expect(draw('another')).not.toContain(menu)
  expect(draw()).not.toContain(menu)
  ui.tasks = [sidebar({ status: 'running' })]
  expect(draw('chat')).not.toContain(menu)
  // Finished, it has nothing left to report.
  ui.tasks = [sidebar({ startedFrom })]
  expect(draw('chat')).not.toContain(menu)
  ui.tasks = [sidebar({ status: 'running', followedBy: [{ taskId: 'chat', title: 'Chat' }] })]
  expect(draw('chat')).toContain(menu)
})

it('says in one phrase how its pull request stands, and offers Merge only when it can merge now', () => {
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
  expect(running).toContain('Pull request #251 is open')
  expect(running).not.toContain('Checks running')
  expect(running).not.toContain('data-row-merge')
  ui.tasks = [sidebar({ pullRequest: pullRequest('ready', 'success') })]
  expect(render({ ...finished, delivery: 'pull-request' })).toContain('data-row-merge')
  expect(opened({ ...finished, delivery: 'pull-request' })).not.toContain('In a pull request')
})

it('draws every report without a surface or a coloured edge, brighter only while the thread goes on', () => {
  const settled = render(finished)
  ui.tasks = [sidebar({ status: 'running', executionState: 'running', lifecycle: undefined })]
  const working = render(finished)
  for (const html of [settled, working]) {
    const card = html.match(/<section[^>]*>/)![0]
    expect(card).not.toMatch(/bg-|inset_2px|wash/)
  }
  const title = (html: string) => /<span class="([^"]*)"[^>]*data-row-title/.exec(html)![1]
  expect(title(working)).toContain('text-foreground')
  expect(title(settled)).not.toContain('text-foreground')
})
