import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestSummary } from '@ramu/shared/types'
import { PullRequestReadiness } from '../src/git/PullRequestReadiness'

const state = vi.hoisted(() => ({
  buttons: [] as (ComponentProps<'button'> & { label: string })[],
}))

vi.mock('../src/i18n', () => ({
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? '')),
}))

vi.mock('@/components/status-glyph', () => ({
  StatusGlyph: ({ status }: { status: string }) => createElement('span', { 'data-status': status }),
}))

vi.mock('@/components/desktop-button', () => ({
  Button: ({
    variant: _variant,
    size: _size,
    children,
    ...props
  }: ComponentProps<'button'> & { variant?: string; size?: string }) => {
    const label = Array.isArray(children)
      ? children.filter((part) => typeof part === 'string').join('')
      : typeof children === 'string'
        ? children
        : ''
    state.buttons.push({ ...props, label })
    return createElement('button', props, children)
  },
}))

beforeEach(() => {
  state.buttons = []
})

const pr = (overrides: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  number: 12,
  title: 'Fix login redirect',
  url: 'https://github.com/org/repo/pull/12',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'fix-login',
  author: 'ana',
  fork: false,
  reviewDecision: null,
  checks: 'failure',
  mergeable: 'clean',
  openThreads: 2,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: 1,
  ...overrides,
})

it('offers inline quick actions for failing checks, missing reviewers and open conversations', () => {
  const onStep = vi.fn()
  const onRerunChecks = vi.fn()
  const onViewChecks = vi.fn()
  const onRequestReviewers = vi.fn()
  const onViewConversations = vi.fn()

  renderToStaticMarkup(
    createElement(PullRequestReadiness, {
      pr: pr({ reviewDecision: 'review-required' }),
      openThreads: 2,
      step: 'fix-checks',
      busy: false,
      onStep,
      onRerunChecks,
      onViewChecks,
      onRequestReviewers,
      onViewConversations,
    }),
  )

  expect(state.buttons.map((button) => button.label)).toEqual([
    'Re-run',
    'View checks',
    'View conversations',
    'Request reviewers',
    'Fix failing checks',
  ])

  state.buttons.find((b) => b.label === 'Re-run')!.onClick!({} as never)
  state.buttons.find((b) => b.label === 'View checks')!.onClick!({} as never)
  state.buttons.find((b) => b.label === 'Request reviewers')!.onClick!({} as never)
  state.buttons.find((b) => b.label === 'View conversations')!.onClick!({} as never)
  expect(onRerunChecks).toHaveBeenCalledTimes(1)
  expect(onViewChecks).toHaveBeenCalledTimes(1)
  expect(onRequestReviewers).toHaveBeenCalledTimes(1)
  expect(onViewConversations).toHaveBeenCalledTimes(1)
})

const panel = (overrides: Partial<PullRequestSummary>, props: Partial<ComponentProps<typeof PullRequestReadiness>>) =>
  renderToStaticMarkup(
    createElement(PullRequestReadiness, {
      pr: pr({ checks: 'success', reviewDecision: 'approved', approvedBy: ['bo'], openThreads: 0, ...overrides }),
      openThreads: 0,
      step: 'merge',
      busy: false,
      onStep() {},
      merge: (button) => createElement('i', { 'data-merge': button }),
      ...props,
    }),
  )

it('folds what is in place into one line and leads with the merge choices once nothing holds it', () => {
  const html = panel({}, {})
  expect(html).toContain('Checks passed · Approved by bo · No conflicts · No open conversations')
  expect(html).toContain('data-merge="default"')
  expect(state.buttons).toEqual([])
})

it('keeps one main action: the merge choices wait behind Merge options while something else comes first', () => {
  const html = panel({ checks: 'failure' }, { step: 'fix-checks' })
  expect(html).not.toContain('data-merge')
  expect(state.buttons.map((button) => button.label)).toEqual(['Fix failing checks', 'Merge options'])
})

it('offers leaving it to merge on its own while it only waits', () => {
  const html = panel({ checks: 'pending' }, { step: 'wait-checks' })
  // Its own row says so; the line under the rows would only say it again.
  expect(html).toContain('Checks running')
  expect(html).not.toContain('Waiting for checks to finish.')
  expect(html).toContain('data-merge="outline"')
})

it('says who is waited for once, and that nobody has to, only where the service said so', () => {
  const waits = { checks: 'success', reviewDecision: null, approvedBy: [], requestedReviewers: ['noah'] } as const
  const text = (over: object) =>
    panel({ ...waits, approvedBy: [], requestedReviewers: ['noah'] }, { step: 'wait-review', ...over }).replace(
      /<[^>]*>/g,
      '\n',
    )
  expect(text({}).match(/waiting/gi)).toHaveLength(1)
  expect(text({})).not.toContain('optional')
  expect(text({ reviewOptional: true })).toContain('Waiting on review from noah · Review is optional')
})

it('shows a merge the host holds in place of the choices', () => {
  const html = panel({ checks: 'pending' }, { step: 'none', notice: createElement('b', null, 'Held') })
  expect(html).toContain('Held')
  expect(html).not.toContain('data-merge')
})

it('gives a review line cut off by a dozen reviewers its whole text as a tip', () => {
  const requestedReviewers = [
    'aleksandra-wisniewska-kowalczyk',
    'christopher-alexander-montgomery-iii',
    'konstantin-oberhauser-wettstein',
    'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
    'j',
    'jo',
  ]
  const html = renderToStaticMarkup(
    createElement(PullRequestReadiness, {
      pr: pr({ checks: 'success', requestedReviewers }),
      openThreads: 0,
      step: 'wait-review',
      busy: false,
      onStep() {},
    }),
  )
  expect(html).toContain(`title="Waiting on review from ${requestedReviewers.join(', ')}"`)
})

it('offers to cancel a re-run that waits for its run to end, in place of Re-run', () => {
  const onCancelRerun = vi.fn()
  const markup = renderToStaticMarkup(
    createElement(PullRequestReadiness, {
      pr: pr({ checks: 'failure' }),
      openThreads: 0,
      step: 'fix-checks',
      busy: false,
      onStep: vi.fn(),
      onRerunChecks: vi.fn(),
      rerun: { id: '1', url: '', state: 'waiting', note: { text: 'Re-runs when the current run finishes.' } },
      onCancelRerun,
    }),
  )
  expect(markup).toContain('Re-runs when the current run finishes.')
  const labels = state.buttons.map((button) => button.label)
  expect(labels).toContain('Cancel re-run')
  expect(labels).not.toContain('Re-run')
})

it('shows the merge running, then the thread the conflicts went to', () => {
  const props = {
    pr: pr({ mergeable: 'conflicts', checks: 'success', openThreads: 0 }),
    openThreads: 0,
    step: 'resolve-conflicts' as const,
    onStep: vi.fn(),
    onOpenThread: vi.fn(),
  }
  renderToStaticMarkup(createElement(PullRequestReadiness, { ...props, busy: true, resolving: 'merging' }))
  expect(state.buttons.find((button) => button.label === 'Merging main in…')?.disabled).toBe(true)
  state.buttons = []
  const html = renderToStaticMarkup(
    createElement(PullRequestReadiness, { ...props, busy: false, resolving: { taskId: 'lists', title: 'Lists' } }),
  )
  expect(html).toContain('Resolving in Lists')
  expect(state.buttons.map((button) => button.label)).not.toContain('Resolve conflicts')
  state.buttons.find((button) => button.label === 'Open')!.onClick!({} as never)
  expect(props.onOpenThread).toHaveBeenCalledWith('lists')
})
