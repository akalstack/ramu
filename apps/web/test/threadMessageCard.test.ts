import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { MessageOrigin, Task } from '@ramu/shared/types'
import { ThreadMessageCard } from '../src/views/agent/components/StartedThreads'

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
vi.mock('../src/chat/MarkdownText', () => ({
  MarkdownText: ({ children }: { children: string }) => createElement('p', null, children),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: ui.tasks, openTask: vi.fn() }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/git/reviews', () => ({
  useReviews: () => ({ reviews: [{ id: 'review-1', taskId: 'sidebar' }] }),
  openReview: vi.fn(),
}))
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
  checks: [
    { command: 'pnpm --filter @ramu/web test', verdict: 'passed', label: 'web tests', durationMs: 42_000 },
    { command: 'pnpm typecheck', verdict: 'passed', label: 'typecheck', durationMs: 9_000 },
  ],
}

beforeEach(() => {
  ui.open = false
  ui.tasks = [sidebar()]
})

it('folds a report to its title, one state chip, short commit, branch with where it stands, and a checks summary', () => {
  const html = render(finished)
  expect(html).toContain('aria-label="Group the sidebar finished"')
  expect(html).toMatch(/data-report-state=""><span[^>]*>Done</)
  expect(html).toContain('>4d7899f<')
  expect(html).toMatch(/data-report-delivery="">.*ramu\/group-the-sidebar.*Not pushed/)
  expect(html).toMatch(/data-report-checks="">.*2 checks passed/)
  expect(html).toContain('Grouped by project.')
  // Folded, the checks are summed up rather than listed, and no command shows.
  expect(html).not.toContain('data-report-check-rows')
  expect(html).not.toContain('pnpm --filter')
  // One expand control.
  expect(html.match(/Show more/g)).toHaveLength(1)
})

it('opens to each check as a row with its short name and time, its full command only on hover and copy', () => {
  ui.open = true
  const html = render({
    ...finished,
    checks: [...finished.checks!, { command: 'pnpm lint | tail -3', verdict: 'masked' }],
  })
  expect(html).toContain('data-report-check-rows')
  expect(html).toMatch(/title="pnpm --filter @ramu\/web test">web tests</)
  expect(html).toContain('>42s<')
  expect(html).toMatch(/title="pnpm lint \| tail -3">lint</)
  expect(html).toContain('Status unknown')
  expect(html).toContain('aria-label="Copy command: pnpm typecheck"')
  expect(html).toContain('Show less')
})

it('says every state with the same chip, never as plain text or a second line', () => {
  const states = [
    render({ ...finished, outcome: 'needs-input', detail: 'Which endpoint?' }),
    render({ ...finished, outcome: 'failed' }),
    render({ ...finished, outcome: 'interrupted' }),
    render(finished),
  ]
  const chips = states.map((html) => /<span class="([^"]*)" data-report-state=""><span[^>]*>([^<]*)</.exec(html))
  expect(chips.map((chip) => chip?.[2])).toEqual(['Needs you', 'Failed', 'Waiting', 'Done'])
  // The same pill every time; only its tone changes.
  const shape = (classes: string) => classes.replace(/bg-\S+|text-\S+/g, '').trim()
  expect(new Set(chips.map((chip) => shape(chip![1]!))).size).toBe(1)
  expect(states.every((html) => !html.includes('Not pushed yet'))).toBe(true)
  ui.tasks = [sidebar({ status: 'running', executionState: 'running', lifecycle: undefined })]
  expect(render(finished)).toMatch(/data-report-state=""><span[^>]*>Working</)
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

it('offers Deliver while the thread has committed work to deliver, and hides it once in line or landed', () => {
  expect(render(finished)).toContain('data-report-deliver=""')
  ui.tasks = [
    sidebar({
      delivery: { position: 2, state: 'queued' },
      lifecycle: { state: 'waiting', waiting: { on: 'delivery', position: 2 }, undelivered: { commits: 2 } } as never,
    }),
  ]
  const queued = render(finished)
  expect(queued).not.toContain('data-report-deliver=""')
  expect(queued).toMatch(/data-report-delivery="">.*In line to land · /)
  ui.tasks = [
    sidebar({
      lifecycle: { state: 'delivered', delivered: { via: 'merged', commit: '4d7899f', branch: 'main' } } as never,
    }),
  ]
  const landed = render(finished)
  expect(landed).not.toContain('data-report-deliver=""')
  expect(landed).toMatch(/data-report-delivery="">.*On main/)
  // Nothing committed: nothing to deliver.
  ui.tasks = [sidebar({ lifecycle: { state: 'running', outcome: 'finished' } as never })]
  expect(render({ ...finished, delivery: 'none', commit: undefined })).not.toContain('data-report-deliver=""')
})

it('folds a report the chat already answered to its first line, with one Show more', () => {
  const html = render({ ...finished, outcome: 'failed', detail: 'Tests failed. ![Error](/tmp/shots/error.png)' }, true)
  expect(html).toContain('data-thread-report="line"')
  expect(html).toMatch(/data-report-state=""><span[^>]*>Failed</)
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
  expect(html).toMatch(/data-report-state=""><span[^>]*>Failed</)
  expect(html).not.toContain('title="Open thread"')
  expect(html).not.toContain('data-report-delivery')
  expect(html).not.toContain('Open diff')
})

it('shows a brief from Ramu’s chat as a quieter block, not a bubble the person wrote, folding long text', () => {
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
