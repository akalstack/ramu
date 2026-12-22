import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ChecksRerun, PullRequestWriteItem } from '@ramu/shared/types'

const state = vi.hoisted(() => ({ card: null as unknown }))
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: state.card, isPending: false, refetch: vi.fn() }) }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', invoke: vi.fn() }) }))
vi.mock('../src/workspace/workspace', () => ({ useHostRuntime: () => ({ on: () => () => {} }) }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/i18n', () => ({
  useLanguage: () => {},
  t: (text: string, values: Record<string, string> = {}) => text.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? ''),
}))
vi.mock('../src/dataQueries', () => ({ ipcQueryKeyOn: () => [] }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/git/PullRequestMarkdown', () => ({ PullRequestMarkdown: () => null }))
const { PullRequestWritesCard } = await import('../src/git/PullRequestWritesCard')

const show = (item: Partial<PullRequestWriteItem>) => {
  state.card = {
    id: 'c',
    url: 'https://github.com/o/r/pull/7',
    number: 7,
    title: 'Fix',
    service: 'github',
    items: [{ id: 'i', write: { kind: 'rerun-checks' }, decision: false, state: 'posted', at: 1, ...item }],
  }
  return renderToStaticMarkup(createElement(PullRequestWritesCard, { cardId: 'c' }))
}
const rerun = (part: Partial<ChecksRerun>): ChecksRerun => ({
  id: 'r',
  url: '',
  state: 'done',
  note: { text: 'Checks are already running again.' },
  ...part,
})
beforeEach(() => void (state.card = null))

it('shows checks already running as done, with nothing to press', () => {
  const markup = show({ rerun: rerun({}) })
  expect(markup).toContain('Checks are already running again.')
  expect(markup).not.toMatch(/text-bad|Try again|Dismiss|Cancel/)
})

it('shows a re-run that waits, with only Cancel', () => {
  const markup = show({ rerun: rerun({ state: 'waiting' }) })
  expect(markup).toContain('Waiting for checks')
  expect(markup).toContain('Cancel re-run')
  expect(markup).not.toContain('Try again')
})

it('links another service’s checks without offering another try', () => {
  const markup = show({
    state: 'failed',
    error: 'x',
    retry: false,
    rerun: rerun({ state: 'failed', checks: [{ name: 'Vercel', url: 'https://vercel.com/1' }] }),
  })
  expect(markup).toContain('href="https://vercel.com/1"')
  expect(markup).not.toMatch(/text-bad|Try again/)
})

it('shows a real failure as failed, with Try again', () => {
  const markup = show({ state: 'failed', error: 'x', rerun: rerun({ state: 'failed', note: { text: 'HTTP 502' } }) })
  expect(markup).toContain('HTTP 502')
  expect(markup).toMatch(/text-bad/)
  expect(markup).toContain('Try again')
})

it('shows a failure from a host that does not follow re-runs as before', () => {
  const markup = show({ state: 'failed', error: 'No run failed' })
  expect(markup).toContain('No run failed')
  expect(markup).toContain('Try again')
})
