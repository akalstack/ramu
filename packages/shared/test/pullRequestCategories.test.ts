import { describe, expect, it } from 'vitest'
import {
  PULL_REQUEST_SECTIONS,
  groupPullRequestRows,
  inPullRequestFilter,
  pullRequestNeedsYou,
} from '../src/pullRequestCategories'
import { pullRequestStatusOf } from '../src/pullRequestState'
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

  it('leaves conflicts and failed checks to the thread that is at them, until it stops', () => {
    const own = (overrides: Partial<PullRequestSummary>, handled: boolean) =>
      pullRequestNeedsYou({ ...rowOf(overrides), handled })
    for (const trouble of [{ checks: 'failure' as const }, { mergeable: 'conflicts' as const }]) {
      expect(own(trouble, true)).toBe(false)
      expect(own(trouble, false)).toBe(true)
    }
    // What a thread is not at stays the person's.
    expect(own({ reviewDecision: 'approved' }, true)).toBe(true)
    expect(own({ reviewDecision: 'changes-requested' }, true)).toBe(true)
  })

  it('does not take a cancelled check for a failed one', () => {
    const cancelled = { checks: 'failure' as const, checksCancelled: true as const }
    expect(needsYou(cancelled)).toBe(false)
    expect(needsYou({ ...cancelled, mergeable: 'conflicts' })).toBe(true)
    expect(pullRequestStatusOf(rowOf(cancelled)).badge.label).toBe('Checks cancelled')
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

  // A review the person has given: it no longer waits on them.
  const reviewed: Partial<PullRequestSummary> = {
    group: 'review',
    author: 'bo',
    viewerReview: { verdict: 'approve', current: true, reviewedAt: 2_000, latestCommitAt: 1_000 },
  }

  it('draws Needs you, Yours, To review and Others in that order whatever the row order, leaving empty ones out', () => {
    const rows = [
      row(1, { group: 'other' }),
      row(2, reviewed),
      row(3, { checks: 'pending' }),
      row(4, { group: 'review', author: 'bo' }),
    ]
    const expected = [
      ['Needs you', [4]],
      ['Yours', [3]],
      ['To review', [2]],
      ['Others', [1]],
    ]
    expect(sections(rows)).toEqual(expected)
    expect(sections([...rows].reverse())).toEqual(expected)
    expect(sections(rows.slice(0, 1))).toEqual([['Others', [1]]])
  })

  it('has every pull request in exactly one section, so the counts add up to the tab’s', () => {
    const states: Partial<PullRequestSummary>[] = [
      {},
      { checks: 'failure' },
      { checks: 'pending' },
      { draft: true },
      { draft: true, checks: 'failure' },
      { mergeable: 'conflicts' },
      { reviewDecision: 'approved' },
      { reviewDecision: 'changes-requested' },
    ]
    const rows = PULL_REQUEST_SECTIONS.flatMap((group, at) =>
      states.map((state, index) => row(at * 100 + index, { group, ...state })),
    )
    const groups = groupPullRequestRows(rows, 'needs', 'open')
    expect(groups.flatMap(numbers).sort((a, b) => a - b)).toEqual(rows.map((r) => r.pr.number).sort((a, b) => a - b))
    expect(numbers(groups[0]!).sort((a, b) => a - b)).toEqual(
      rows
        .filter(pullRequestNeedsYou)
        .map((r) => r.pr.number)
        .sort((a, b) => a - b),
    )
  })

  it('puts drafts last in a section, in the chosen sort within those', () => {
    const rows = [
      row(1, { draft: true, updatedAt: 60 }),
      row(2, { checks: 'pending', updatedAt: 50 }),
      row(3, { checks: 'failure', updatedAt: 40 }),
      row(4, { reviewDecision: 'review-required', updatedAt: 30 }),
      row(5, { reviewDecision: 'approved', updatedAt: 20 }),
      row(6, { draft: true, checks: 'failure', updatedAt: 10 }),
    ]
    expect(sections(sortPullRequestRows(rows, 'updated'))).toEqual([
      ['Needs you', [3, 5, 6]],
      ['Yours', [2, 4, 1]],
    ])
    expect(sections(sortPullRequestRows(rows, 'oldest'))).toEqual([
      ['Needs you', [5, 3, 6]],
      ['Yours', [4, 2, 1]],
    ])
  })

  it('has Needs you first on Yours and To review too, and no heading when nothing needs the person', () => {
    const waiting = [row(1, { checks: 'pending' }), row(2, { checks: 'failure' })]
    const shown = (rows: ReturnType<typeof row>[], filter: 'mine' | 'review') =>
      groupPullRequestRows(rows, 'needs', filter).map((g) => [g.kind, numbers(g)])
    expect(shown(waiting, 'mine')).toEqual([
      ['needs-you', [2]],
      ['mine', [1]],
    ])
    expect(shown([row(3, { group: 'review', author: 'bo' })], 'review')).toEqual([['needs-you', [3]]])
    expect(shown([row(1, { draft: true }), row(2, { checks: 'pending' })], 'mine')).toEqual([['all', [2, 1]]])
    expect(groupPullRequestRows(waiting, 'repo', 'mine').map((g) => g.label)).toEqual(['api'])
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
