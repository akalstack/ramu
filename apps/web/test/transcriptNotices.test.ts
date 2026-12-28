import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { PullRequestWriteCard, PullRequestWriteItem } from '@ramu/shared/types'
import { IncomingMessage } from '../src/chat/IncomingMessage'
import { PullRequestWritesCard } from '../src/git/PullRequestWritesCard'
import { rowText } from './rowText'

const state = vi.hoisted(() => ({ card: null as unknown }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values?.[key] ?? '')),
}))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: (...key: unknown[]) => key }))
vi.mock('../src/chat/CardTime', () => ({ CardTime: () => null }))
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: state.card, isPending: false, refetch: vi.fn() }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: () => () => {} }) }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/git/PullRequestMarkdown', () => ({
  PullRequestMarkdown: ({ children }: { children: string }) => createElement('p', null, children),
}))

const item = (id: string, overrides: Partial<PullRequestWriteItem> = {}): PullRequestWriteItem => ({
  id,
  write: { kind: 'comment', body: `Words of ${id}` },
  decision: false,
  state: 'waiting',
  at: 1,
  ...overrides,
})
const writes = (...items: PullRequestWriteItem[]) => {
  state.card = {
    id: 'c',
    sessionId: 's',
    repoId: 'r',
    url: 'https://github.com/o/r/pull/42',
    number: 42,
    title: 'Show the estimate',
    service: 'github',
    account: 'sam',
    items,
    createdAt: 1,
  } satisfies PullRequestWriteCard
  return renderToStaticMarkup(createElement(PullRequestWritesCard, { cardId: 'c' }))
}

it('shows the exact words a waiting pull request comment posts, where and as whom, without opening it', () => {
  const html = writes(item('a'))
  expect(rowText(html)).toBe('Comment · Waiting for you · #42 Show the estimate')
  expect(html).toContain('Words of a')
  expect(html).toContain('Posts on GitHub as sam')
  expect(html).toContain('>Post<')
  expect(html).not.toContain('Post all')
})

it('folds a posted comment to one line that names its pull request', () => {
  const html = writes(item('a', { state: 'posted', undoable: true }))
  expect(rowText(html)).toBe('Comment · Posted · #42 Show the estimate')
  expect(html).not.toContain('Words of a')
  expect(html).toContain('Undo')
})

it('names the pull request once over several writes, and keeps a failure’s reason in view', () => {
  const html = writes(item('a'), item('b', { state: 'failed', error: 'GitHub refused it' }))
  expect(html.match(/#42/g)).toHaveLength(1)
  expect(html).toContain('Post all')
  expect(html).toContain('GitHub refused it')
  expect(html).toContain('role="alert"')
})

it('sits on one card only while something waits on the person, however many writes it lists', () => {
  const cards = (html: string) => html.match(/data-asks/g)?.length ?? 0
  expect(cards(writes(item('a')))).toBe(1)
  expect(cards(writes(item('a'), item('b')))).toBe(1)
  expect(cards(writes(item('a', { state: 'posted' })))).toBe(0)
  expect(cards(writes(item('a', { state: 'posted' }), item('b', { state: 'dismissed' })))).toBe(0)
})

it('names a sender once for messages back to back, and says how one came only when it changed a running turn', () => {
  const draw = (props: object) =>
    renderToStaticMarkup(
      createElement(IncomingMessage, {
        label: 'Message from Plan',
        icon: null,
        name: 'Plan',
        text: 'Hi',
        at: 1,
        ...props,
      }),
    )
  expect(draw({})).toContain('data-incoming-sender')
  expect(draw({})).not.toContain('Steered')
  expect(draw({ steered: true })).toContain('Steered')
  const next = draw({ follows: true })
  expect(next).not.toContain('data-incoming-sender')
  // A screen reader still hears who sent it.
  expect(next).toContain('aria-label="Message from Plan"')
})
