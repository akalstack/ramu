import { describe, expect, it } from 'vitest'
import {
  PULL_REQUEST_CATEGORIES,
  PULL_REQUEST_CATEGORY_LABEL,
  groupPullRequestRows,
  pullRequestCategoryOf,
  type PullRequestCategory,
} from '../src/pullRequestCategories'
import { pullRequestStage, type PullRequestLocalState } from '../src/pullRequests'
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

const rowOf = (overrides: Partial<PullRequestSummary> = {}, local: PullRequestLocalState = {}) => {
  const summary = pr(overrides)
  return { pr: summary, stage: pullRequestStage(summary, local) }
}
const category = (overrides: Partial<PullRequestSummary> = {}, local: PullRequestLocalState = {}, stacked = false) =>
  pullRequestCategoryOf(rowOf(overrides, local), stacked)

describe('pull request categories', () => {
  it('files a review asked of you under Needs your review, ahead of everything else about it', () => {
    expect(category({ group: 'review', author: 'bo' })).toBe('review')
    expect(category({ group: 'review', checks: 'failure', draft: true, mergeable: 'conflicts' })).toBe('review')
    expect(category({ group: 'review', reviewDecision: 'approved' })).toBe('review')
  })

  it('moves a review you already answered, with nothing new since, out of Needs your review', () => {
    const reviewed = {
      group: 'review' as const,
      viewerReview: { verdict: 'approve' as const, current: true, reviewedAt: 2_000, latestCommitAt: 1_000 },
    }
    expect(category({ ...reviewed })).toBe('ready')
    expect(category({ ...reviewed, checks: 'failure' })).toBe('failing')
    expect(category({ ...reviewed, reviewDecision: 'review-required' })).toBe('waiting')
  })

  it('files your own pull requests that need you under Needs your attention', () => {
    expect(category({}, { draftsReady: true })).toBe('attention')
    expect(category({ mergeable: 'conflicts' })).toBe('attention')
    expect(category({ reviewDecision: 'changes-requested' })).toBe('attention')
    expect(category({ reviewDecision: 'changes-requested', checks: 'failure' })).toBe('attention')
    expect(category({ mergeable: 'conflicts', checks: 'success', reviewDecision: 'approved' })).toBe('attention')
  })

  it('does not call someone else’s conflicts or requested changes yours', () => {
    expect(category({ group: 'other', mergeable: 'conflicts' })).toBe('waiting')
    expect(category({ group: 'other', reviewDecision: 'changes-requested' })).toBe('waiting')
  })

  it('files failing checks, on yours or anyone’s', () => {
    expect(category({ checks: 'failure' })).toBe('failing')
    expect(category({ group: 'other', checks: 'failure' })).toBe('failing')
    expect(category({ checks: 'failure', draft: true })).toBe('failing')
    expect(category({ checks: 'failure', reviewDecision: 'approved' })).toBe('failing')
  })

  it('files running checks, unless a draft', () => {
    expect(category({ checks: 'pending' })).toBe('running')
    expect(category({ checks: 'pending', reviewDecision: 'approved' })).toBe('running')
    expect(category({ checks: 'pending', draft: true })).toBe('draft')
  })

  it('files an approved pull request with passed checks under Ready to merge', () => {
    expect(category({ reviewDecision: 'approved' })).toBe('ready')
    expect(category({ group: 'other', reviewDecision: 'approved' })).toBe('ready')
    expect(category({ reviewDecision: 'approved', mergeable: 'behind' })).toBe('ready')
  })

  it('files passed checks where no review is required under Ready to merge, not Waiting', () => {
    expect(category({ reviewDecision: null, checks: 'success' })).toBe('ready')
    expect(category({ reviewDecision: null, checks: 'success', mergeable: 'unknown' })).toBe('ready')
  })

  it('treats a pull request with no checks configured by its reviews alone', () => {
    expect(category({ checks: null, reviewDecision: 'approved' })).toBe('ready')
    expect(category({ checks: null, reviewDecision: null })).toBe('ready')
    expect(category({ checks: null, reviewDecision: 'review-required' })).toBe('waiting')
  })

  it('keeps a pull request that still needs review, a resolution or a blocker in Waiting on review', () => {
    expect(category({ reviewDecision: 'review-required' })).toBe('waiting')
    expect(category({ reviewDecision: 'approved', openThreads: 2 })).toBe('waiting')
    expect(category({ reviewDecision: 'approved', mergeable: 'blocked' })).toBe('waiting')
    expect(category({ group: 'other', reviewDecision: 'review-required' })).toBe('waiting')
    const waiting = { approvals: 1, from: ['bo'], codeOwner: false, conversations: 0, changesBy: [], queue: false }
    expect(category({ reviewDecision: null, waiting })).toBe('waiting')
  })

  it('files a draft under Draft even when its checks passed', () => {
    expect(category({ draft: true })).toBe('draft')
    expect(category({ draft: true, checks: 'success', reviewDecision: 'approved' })).toBe('draft')
    expect(category({ draft: true, checks: null })).toBe('draft')
    expect(category({ group: 'other', draft: true })).toBe('draft')
  })

  it('leaves your own pull request in Waiting while an agent works on it', () => {
    expect(category({ reviewDecision: 'approved' }, { agentWorking: true })).toBe('waiting')
  })

  it('files merged and closed pull requests under their own sections', () => {
    expect(category({ state: 'merged' })).toBe('merged')
    expect(category({ state: 'closed', draft: true })).toBe('closed')
    expect(category({ state: 'merged', group: 'review' })).toBe('merged')
  })

  it('holds a stacked pull request back until its parent merges', () => {
    expect(category({ reviewDecision: 'approved' }, {}, true)).toBe('waiting')
    // Its own trouble still shows first.
    expect(category({ checks: 'failure' }, {}, true)).toBe('failing')
    expect(category({ draft: true }, {}, true)).toBe('draft')
  })

  it('never files a pull request whose checks passed under Others', () => {
    const decisions = [null, 'approved', 'review-required', 'changes-requested'] as const
    const mergeables = ['clean', 'conflicts', 'behind', 'blocked', 'unknown'] as const
    for (const group of ['mine', 'review', 'other'] as const)
      for (const state of ['open', 'merged', 'closed'] as const)
        for (const reviewDecision of decisions)
          for (const mergeable of mergeables)
            for (const draft of [false, true])
              for (const checks of ['success', null] as const)
                expect(category({ group, state, reviewDecision, mergeable, draft, checks })).not.toBe('others')
  })

  it('only falls back to Others for a state it does not know', () => {
    expect(category({ state: 'archived' as PullRequestSummary['state'] })).toBe('others')
  })

  it('labels every section and lists each once, Others last', () => {
    expect(new Set(PULL_REQUEST_CATEGORIES).size).toBe(PULL_REQUEST_CATEGORIES.length)
    for (const key of PULL_REQUEST_CATEGORIES) expect(PULL_REQUEST_CATEGORY_LABEL[key]).toBeTruthy()
    expect(PULL_REQUEST_CATEGORIES.at(-1)).toBe('others')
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
      repoId: repo,
      projectName: repo,
      repoName: repo,
      service: 'github' as const,
    }
  }
  const sections = (rows: ReturnType<typeof row>[]) =>
    groupPullRequestRows(rows, 'needs').map((group) => [group.kind, group.rows.map((r) => r.pr.number)])

  it('draws sections in one fixed order whatever the row order, leaving empty ones out', () => {
    const rows = [
      row(1, { group: 'mine', draft: true }),
      row(2, { group: 'mine', checks: 'pending' }),
      row(3, { group: 'mine', reviewDecision: 'approved' }),
      row(4, { group: 'mine', checks: 'failure' }),
      row(5, { group: 'review', author: 'bo' }),
      row(6, { group: 'mine', mergeable: 'conflicts' }),
      row(7, { group: 'other', reviewDecision: 'review-required' }),
      row(8, { state: 'merged' }),
      row(9, { state: 'closed' }),
    ]
    const expected = [
      ['review', [5]],
      ['attention', [6]],
      ['failing', [4]],
      ['ready', [3]],
      ['running', [2]],
      ['waiting', [7]],
      ['draft', [1]],
      ['merged', [8]],
      ['closed', [9]],
    ]
    expect(sections(rows)).toEqual(expected)
    expect(sections([...rows].reverse())).toEqual(expected.map(([kind, numbers]) => [kind, numbers]))
    expect(groupPullRequestRows(rows, 'needs').map((group) => group.label)).toEqual(
      expected.map(([kind]) => PULL_REQUEST_CATEGORY_LABEL[kind as PullRequestCategory]),
    )
  })

  it('keeps the incoming order inside a section and counts each one', () => {
    const groups = groupPullRequestRows(
      [row(3, { checks: 'failure' }), row(1, { checks: 'failure' }), row(2, { checks: 'failure' })],
      'needs',
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]?.rows.map((r) => r.pr.number)).toEqual([3, 1, 2])
  })

  it('keeps yours and review requested apart', () => {
    expect(sections([row(1, { group: 'review' }), row(2, { group: 'mine', mergeable: 'conflicts' })])).toEqual([
      ['review', [1]],
      ['attention', [2]],
    ])
  })

  it('puts a pull request stacked on an open one in Waiting, and the bottom of the stack in Ready', () => {
    const rows = [
      row(1, { reviewDecision: 'approved', baseBranch: 'main', headBranch: 'layer-1' }),
      row(2, { reviewDecision: 'approved', baseBranch: 'layer-1', headBranch: 'layer-2' }),
    ]
    expect(sections(rows)).toEqual([
      ['ready', [1]],
      ['waiting', [2]],
    ])
  })

  it('releases a stacked pull request once its parent is no longer open', () => {
    const rows = [
      row(1, { state: 'merged', headBranch: 'layer-1' }),
      row(2, { reviewDecision: 'approved', baseBranch: 'layer-1', headBranch: 'layer-2' }),
    ]
    expect(sections(rows)).toEqual([
      ['ready', [2]],
      ['merged', [1]],
    ])
  })

  it('does not stack across repositories', () => {
    const rows = [
      row(1, { reviewDecision: 'approved', headBranch: 'dev' }, 'api'),
      row(2, { reviewDecision: 'approved', baseBranch: 'dev', headBranch: 'x' }, 'web'),
    ]
    expect(sections(rows)).toEqual([['ready', [1, 2]]])
  })

  it('groups by repository alphabetically or not at all, as before', () => {
    const rows = [row(1, {}, 'zeta'), row(2, {}, 'alpha'), row(3, {}, 'zeta')]
    expect(groupPullRequestRows(rows, 'repo').map((g) => [g.label, g.rows.map((r) => r.pr.number)])).toEqual([
      ['alpha', [2]],
      ['zeta', [1, 3]],
    ])
    expect(groupPullRequestRows(rows, 'none').map((g) => [g.kind, g.rows.length])).toEqual([['all', 3]])
    expect(groupPullRequestRows([], 'needs')).toEqual([])
  })
})
