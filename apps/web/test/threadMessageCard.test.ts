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

const render = (from: Exclude<MessageOrigin, { kind: 'ramu' }>) =>
  renderToStaticMarkup(createElement(ThreadMessageCard, { from, at: 1 }))

it('shows a finished thread’s report in short form: title link, result, commit, push, failed checks first and Open diff', () => {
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
  expect(html).toContain('text-ok">Finished')
  expect(html).toContain('>4d7899f<')
  expect(html).toContain('Pushed from ramu/group-the-sidebar')
  expect(html).toMatch(/text-bad"[^>]*aria-label="pnpm lint: Failed"/)
  expect(html.indexOf('Failed: pnpm lint')).toBeLessThan(html.indexOf('Passed: pnpm test'))
  expect(html).toContain('Open diff')
  // What the thread said stays folded behind Show more.
  expect(html).toContain('Show more')
  expect(html).not.toContain('Grouped by project.')
})

it('shows a failed report from before its facts were recorded with only its title and status', () => {
  const html = render({ kind: 'thread-report', taskId: 'gone', title: 'Old thread', outcome: 'failed' })
  expect(html).toContain('text-bad">Failed')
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
