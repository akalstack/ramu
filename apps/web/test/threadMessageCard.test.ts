import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { MessageOrigin } from '@ramu/shared/types'
import { ThreadMessageCard } from '../src/views/agent/components/StartedThreads'

vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn() }))
vi.mock('../src/chat/MarkdownText', () => ({
  MarkdownText: ({ children }: { children: string }) => createElement('p', null, children),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ tasks: [{ id: 'sidebar', title: 'Group the sidebar' }], openTask: vi.fn() }),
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

it('opens a report whose check failed: title link, result, commit, push, failed checks first, its words and actions', () => {
  const html = render({
    kind: 'thread-report',
    taskId: 'sidebar',
    title: 'Group the sidebar',
    outcome: 'completed',
    detail: 'Grouped by project.',
    branch: 'ramu/group-the-sidebar',
    commit: '4d7899f03abc',
    pushed: true,
    checks: [
      { command: 'pnpm test', verdict: 'passed' },
      { command: 'pnpm lint', verdict: 'failed' },
    ],
  })
  expect(html).toContain('aria-label="Group the sidebar finished"')
  expect(html).toContain('title="Open thread"')
  // It needs the person, so its result reads as a tinted pill rather than a stripe down the card.
  expect(html).toMatch(/text-ok rounded-\(--radius-chip\)[^"]*bg-\(--ok-wash\)">Finished/)
  expect(html).not.toContain('inset_2px')
  expect(html).toContain('>4d7899f<')
  expect(html).toContain('Pushed from ramu/group-the-sidebar')
  expect(html).toMatch(/text-bad"[^>]*aria-label="pnpm lint: Failed"/)
  expect(html.indexOf('Failed: pnpm lint')).toBeLessThan(html.indexOf('Passed: pnpm test'))
  expect(html).toContain('Open diff')
  // A failed check needs the person, so what the thread said shows at once, with a way into it.
  expect(html).toContain('data-thread-report="open"')
  expect(html).toContain('Grouped by project.')
  expect(html).toContain('>Open thread<')
})

it('keeps routine success short, with where it landed and its screenshots, and its words behind Show more', () => {
  const html = render({
    kind: 'thread-report',
    taskId: 'sidebar',
    title: 'Group the sidebar',
    outcome: 'completed',
    detail: 'Grouped by project. ![Sidebar](/tmp/shots/sidebar.png)',
    branch: 'ramu/group-the-sidebar',
    commit: '4d7899f03abc',
    pushed: true,
    landed: 'origin/main',
    checks: [{ command: 'pnpm test', verdict: 'passed' }],
  })
  expect(html).toContain('data-thread-report="short"')
  expect(html).toContain('Landed on origin/main as 4d7899f')
  expect(html).toContain('<img src="/tmp/shots/sidebar.png" alt="Sidebar"')
  expect(html).toContain('Show more')
  expect(html).not.toContain('Grouped by project.')
  expect(html).not.toContain('>Open thread<')
})

it('folds a report the chat already answered to its result line, even a failure', () => {
  const html = render(
    {
      kind: 'thread-report',
      taskId: 'sidebar',
      title: 'Group the sidebar',
      outcome: 'failed',
      detail: 'Tests failed. ![Error](/tmp/shots/error.png)',
      checks: [{ command: 'pnpm test', verdict: 'failed' }],
    },
    true,
  )
  expect(html).toContain('data-thread-report="line"')
  expect(html).toContain('text-bad">Failed')
  expect(html).not.toContain('Tests failed.')
  expect(html).not.toContain('<img')
  expect(html).not.toContain('Failed: pnpm test')
  expect(html).toContain('Show more')
})

it('shows a batch as a line per routine thread, and opens the one that needs the person', () => {
  const html = render({
    kind: 'thread-report',
    taskId: 'sidebar',
    title: 'Group the sidebar',
    outcome: 'completed',
    detail: 'Grouped by project.',
    commit: '4d7899f03abc',
    pushed: true,
    branch: 'ramu/group',
    also: [
      {
        kind: 'thread-report',
        taskId: 'api',
        title: 'Fix the API',
        outcome: 'needs-input',
        detail: 'Which endpoint should stay?',
      },
    ],
  })
  expect(html).toContain('Updates from 2 threads')
  expect(html).toContain('data-thread-report="line"')
  expect(html).not.toContain('Pushed from ramu/group')
  expect(html).toContain('data-thread-report="open"')
  expect(html).toContain('Which endpoint should stay?')
})

it('shows a failed report from before its facts were recorded with only its title and status', () => {
  const html = render({ kind: 'thread-report', taskId: 'gone', title: 'Old thread', outcome: 'failed' })
  expect(html).toMatch(/text-bad rounded-\(--radius-chip\)[^"]*">Failed/)
  expect(html).not.toContain('title="Open thread"')
  expect(html).not.toContain('<ul')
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
