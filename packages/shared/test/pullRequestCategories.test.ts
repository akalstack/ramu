import { describe, expect, it } from 'vitest'
import {
  PULL_REQUEST_SECTIONS,
  groupPullRequestRows,
  inPullRequestFilter,
  pullRequestNeedsYou,
} from '../src/pullRequestCategories'
import {
  PULL_REQUEST_FILTERS,
  pullRequestStage,
  sortPullRequestRows,
  type PullRequestLocalState,
} from '../src/pullRequests'
import type { PullRequestSummary } from '../src/types'

const pr = (overrides: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  number: 1,
  title: 'Add CSV export',
  url: 'https://example.com/pull/1',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'csv',
  author: 'ana',
  fork: false,
  reviewDecision: null,
  checks: 'success',
  mergeable: 'clean',
  openThreads: 0,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: 1,
  ...overrides,
})

const rowOf = (overrides: Partial<PullRequestSummary> = {}, local: PullRequestLocalState = {}, stacked = false) => {
  const summary = pr(overrides)
  return { pr: summary, stage: pullRequestStage(summary, local), stacked }
}
const needsYou = (...args: Parameters<typeof rowOf>) => pullRequestNeedsYou(rowOf(...args))

describe('whether a pull request needs the person', () => {
  it('needs a review asked of you, ahead of everything else about it, until you answered it', () => {
    expect(needsYou({ group: 'review', author: 'bo' })).toBe(true)
    expect(needsYou({ group: 'review', checks: 'failure', draft: true, mergeable: 'conflicts' })).toBe(true)
    const viewerReview = { verdict: 'approve' as const, current: true, reviewedAt: 2_000, latestCommitAt: 1_000 }
    expect(needsYou({ group: 'review', viewerReview })).toBe(false)
    expect(needsYou({ group: 'review', viewerReview, checks: 'failure' })).toBe(false)
  })

  it('needs you to fix, answer or merge your own', () => {
    expect(needsYou({}, { draftsReady: true })).toBe(true)
    expect(needsYou({ mergeable: 'conflicts' })).toBe(true)
    expect(needsYou({ checks: 'failure', draft: true })).toBe(true)
    expect(needsYou({ reviewDecision: 'changes-requested' })).toBe(true)
    expect(needsYou({ reviewDecision: 'approved', openThreads: 2 })).toBe(true)
    expect(needsYou({ reviewDecision: 'approved', mergeable: 'behind' })).toBe(true)
    expect(needsYou({ reviewDecision: 'approved' })).toBe(true)
  })

  it('leaves your own alone while it waits on something else', () => {
    expect(needsYou({ checks: 'pending' })).toBe(false)
    expect(needsYou({ reviewDecision: 'review-required' })).toBe(false)
    expect(needsYou({ draft: true })).toBe(false)
    expect(needsYou({ checks: 'failure' }, { agentWorking: true })).toBe(false)
    expect(needsYou({ reviewDecision: 'approved' }, {}, true)).toBe(false)
    expect(needsYou({ state: 'merged' })).toBe(false)
  })

  it('does not call someone else’s trouble yours', () => {
    expect(needsYou({ group: 'other', mergeable: 'conflicts' })).toBe(false)
    expect(needsYou({ group: 'other', checks: 'failure' })).toBe(false)
    expect(needsYou({ group: 'other', reviewDecision: 'approved' })).toBe(false)
  })
})

describe('grouping rows into sections', () => {
  const row = (
    number: number,
    overrides: Partial<PullRequestSummary> = {},
    repo = 'api',
    local: PullRequestLocalState = {},
  ) => {
    const summary = pr({ number, url: `u/${number}`, headBranch: `b${number}`, ...overrides })
    return {
      pr: summary,
      stage: pullRequestStage(summary, local),
      projectName: repo,
      repoName: repo,
      service: 'github' as const,
    }
  }
  const numbers = (group: { rows: { pr: PullRequestSummary }[] }) => group.rows.map((r) => r.pr.number)
  const sections = (rows: ReturnType<typeof row>[]) =>
    groupPullRequestRows(rows, 'needs', 'open').map((group) => [group.label, numbers(group)])

  it('draws Yours, To review and Others in that order whatever the row order, leaving empty ones out', () => {
    const rows = [row(1, { group: 'other' }), row(2, { group: 'review', author: 'bo' }), row(3)]
    const expected = [
      ['Yours', [3]],
      ['To review', [2]],
      ['Others', [1]],
    ]
    expect(sections(rows)).toEqual(expected)
    expect(sections([...rows].reverse())).toEqual(expected)
    expect(sections(rows.slice(0, 1))).toEqual([['Others', [1]]])
  })

  it('keeps a pull request in its section whatever happens to its checks and reviews', () => {
    const states: Partial<PullRequestSummary>[] = [
      {},
      { checks: 'failure' },
      { checks: 'pending' },
      { draft: true },
      { mergeable: 'conflicts' },
      { reviewDecision: 'approved' },
      { reviewDecision: 'changes-requested' },
    ]
    for (const group of PULL_REQUEST_SECTIONS)
      for (const state of states)
        expect(groupPullRequestRows([row(1, { group, ...state })], 'needs', 'open').map((g) => g.kind)).toEqual([group])
  })

  it('puts what needs you first and drafts last in a section, in the chosen sort within those', () => {
    const rows = [
      row(1, { draft: true, updatedAt: 60 }),
      row(2, { checks: 'pending', updatedAt: 50 }),
      row(3, { checks: 'failure', updatedAt: 40 }),
      row(4, { reviewDecision: 'review-required', updatedAt: 30 }),
      row(5, { reviewDecision: 'approved', updatedAt: 20 }),
      row(6, { draft: true, checks: 'failure', updatedAt: 10 }),
    ]
    expect(sections(sortPullRequestRows(rows, 'updated'))).toEqual([['Yours', [3, 5, 6, 2, 4, 1]]])
    expect(sections(sortPullRequestRows(rows, 'oldest'))).toEqual([['Yours', [6, 5, 3, 4, 2, 1]]])
  })

  it('leaves out a heading that would repeat the tab, keeping the order', () => {
    const rows = [row(1, { draft: true }), row(2, { checks: 'failure' })]
    for (const filter of ['mine', 'review'] as const)
      expect(groupPullRequestRows(rows, 'needs', filter).map((g) => [g.kind, numbers(g)])).toEqual([['all', [2, 1]]])
    expect(groupPullRequestRows(rows, 'repo', 'mine').map((g) => g.label)).toEqual(['api'])
  })

  it('keeps merged and closed lists flat in the chosen sort, but still groups them by repository', () => {
    const rows = [row(1, { state: 'closed', draft: true }, 'b'), row(2, { state: 'merged' }, 'a')]
    expect(groupPullRequestRows(rows, 'needs', 'closed').map((g) => [g.kind, numbers(g)])).toEqual([['all', [1, 2]]])
    expect(groupPullRequestRows(rows, 'repo', 'closed').map((g) => g.label)).toEqual(['a', 'b'])
  })

  it('groups by repository alphabetically or not at all, as before', () => {
    const rows = [row(1, {}, 'zeta'), row(2, {}, 'alpha'), row(3, {}, 'zeta')]
    expect(groupPullRequestRows(rows, 'repo', 'open').map((g) => [g.label, g.rows.map((r) => r.pr.number)])).toEqual([
      ['alpha', [2]],
      ['zeta', [1, 3]],
    ])
    expect(groupPullRequestRows(rows, 'none', 'open').map((g) => [g.kind, g.rows.length])).toEqual([['all', 3]])
    expect(groupPullRequestRows([], 'needs', 'open')).toEqual([])
  })
})

describe('the tabs', () => {
  const rows = [
    rowOf({ number: 1 }),
    rowOf({ number: 2, group: 'review' }),
    rowOf({ number: 3, group: 'other' }),
    rowOf({ number: 4, state: 'merged' }),
    rowOf({ number: 5, state: 'closed', group: 'review' }),
  ]

  it('lists every open one, yours, those to review, and the closed ones', () => {
    const listed = PULL_REQUEST_FILTERS.map((filter) => [
      filter,
      rows.filter((row) => inPullRequestFilter(row, filter)).map((row) => row.pr.number),
    ])
    expect(listed).toEqual([
      ['open', [1, 2, 3]],
      ['mine', [1]],
      ['review', [2]],
      ['closed', [4, 5]],
    ])
  })
})
