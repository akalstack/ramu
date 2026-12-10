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
      pr: pr(),
      openThreads: 2,
      step: 'fix-checks',
      busy: false,
      onStep,
      mergeLabel: 'Merge',
      onRerunChecks,
      onViewChecks,
      onRequestReviewers,
      onViewConversations,
    }),
  )

  expect(state.buttons.map((button) => button.label)).toEqual([
    'Re-run',
    'View checks',
    'Request reviewers',
    'View conversations',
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

it('hides inline quick actions when checks pass, reviewers exist, and all conversations are resolved', () => {
  renderToStaticMarkup(
    createElement(PullRequestReadiness, {
      pr: pr({ checks: 'success', reviewDecision: 'approved', approvedBy: ['bo'], openThreads: 0 }),
      openThreads: 0,
      step: 'merge',
      busy: false,
      onStep: vi.fn(),
      mergeLabel: 'Merge',
      onRerunChecks: vi.fn(),
      onViewChecks: vi.fn(),
      onRequestReviewers: vi.fn(),
      onViewConversations: vi.fn(),
    }),
  )

  expect(state.buttons.map((button) => button.label)).toEqual(['Merge'])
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
      mergeLabel: 'Merge',
    }),
  )
  expect(html).toContain(`title="Waiting on review from ${requestedReviewers.join(', ')}"`)
})
