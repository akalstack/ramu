import { describe, expect, it } from 'vitest'
import {
  PULL_REQUEST_CATEGORIES,
  PULL_REQUEST_CATEGORY_LABEL,
  groupPullRequestRows,
  pullRequestCategoryOf,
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
    expect(category({ ...reviewed, checks: 'failure' })).toBe('waiting')
    expect(category({ ...reviewed, reviewDecision: 'review-required' })).toBe('waiting')
  })

  it('files your own pull requests whose next step is yours under Needs your attention', () => {
    expect(category({}, { draftsReady: true })).toBe('yours')
    expect(category({ mergeable: 'conflicts' })).toBe('yours')
    expect(category({ checks: 'failure' })).toBe('yours')
    expect(category({ checks: 'failure', draft: true })).toBe('yours')
    expect(category({ reviewDecision: 'changes-requested' })).toBe('yours')
    expect(category({ mergeable: 'conflicts', reviewDecision: 'approved' })).toBe('yours')
  })

  it('does not call someone else’s trouble yours', () => {
    expect(category({ group: 'other', mergeable: 'conflicts' })).toBe('waiting')
    expect(category({ group: 'other', checks: 'failure' })).toBe('waiting')
    expect(category({ group: 'other', reviewDecision: 'changes-requested' })).toBe('waiting')
  })

  it('files passed checks under Ready to merge when approved or no review is needed', () => {
    expect(category({ reviewDecision: 'approved' })).toBe('ready')
    expect(category({ reviewDecision: null })).toBe('ready')
    expect(category({ group: 'other', reviewDecision: 'approved' })).toBe('ready')
    expect(category({ reviewDecision: 'approved', mergeable: 'behind' })).toBe('ready')
    expect(category({ reviewDecision: null, mergeable: 'unknown' })).toBe('ready')
  })

  it('treats a pull request with no checks configured by its reviews alone', () => {
    expect(category({ checks: null, reviewDecision: 'approved' })).toBe('ready')
    expect(category({ checks: null, reviewDecision: null })).toBe('ready')
    expect(category({ checks: null, reviewDecision: 'review-required' })).toBe('waiting')
  })

  it('keeps running checks, a pending review, a resolution or a blocker in Waiting on others', () => {
    expect(category({ checks: 'pending', reviewDecision: 'approved' })).toBe('waiting')
    expect(category({ reviewDecision: 'review-required' })).toBe('waiting')
    expect(category({ reviewDecision: 'approved', openThreads: 2 })).toBe('waiting')
    expect(category({ reviewDecision: 'approved', mergeable: 'blocked' })).toBe('waiting')
    const waiting = { approvals: 1, from: ['bo'], codeOwner: false, conversations: 0, changesBy: [], queue: false }
    expect(category({ waiting })).toBe('waiting')
  })

  it('files a draft under Draft even when its checks passed', () => {
    expect(category({ draft: true })).toBe('draft')
    expect(category({ draft: true, reviewDecision: 'approved' })).toBe('draft')
    expect(category({ draft: true, checks: 'pending' })).toBe('draft')
    expect(category({ group: 'other', draft: true })).toBe('draft')
  })

  it('leaves your own pull request in Waiting while an agent works on it', () => {
    expect(category({ reviewDecision: 'approved' }, { agentWorking: true })).toBe('waiting')
    expect(category({ checks: 'failure' }, { agentWorking: true })).toBe('waiting')
  })

  it('holds a stacked pull request back until its parent merges', () => {
    expect(category({ reviewDecision: 'approved' }, {}, true)).toBe('waiting')
    // Its own trouble still shows first.
    expect(category({ checks: 'failure' }, {}, true)).toBe('yours')
    expect(category({ draft: true }, {}, true)).toBe('draft')
  })

  it('labels every section', () => {
    for (const key of PULL_REQUEST_CATEGORIES) expect(PULL_REQUEST_CATEGORY_LABEL[key]).toBeTruthy()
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
      row(1, { draft: true }),
      row(2, { checks: 'pending' }),
      row(3, { reviewDecision: 'approved' }),
      row(4, { checks: 'failure' }),
      row(5, { group: 'review', author: 'bo' }),
    ]
    const expected = [
      ['review', [5]],
      ['yours', [4]],
      ['ready', [3]],
      ['waiting', [2]],
      ['draft', [1]],
    ]
    expect(sections(rows)).toEqual(expected)
    expect(sections([...rows].reverse())).toEqual(expected)
    expect(groupPullRequestRows(rows, 'needs').map((group) => group.label)).toEqual(
      PULL_REQUEST_CATEGORIES.map((category) => PULL_REQUEST_CATEGORY_LABEL[category]),
    )
    expect(sections(rows.slice(0, 1))).toEqual([['draft', [1]]])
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
      ['yours', [2]],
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
    expect(sections([rows[1]!])).toEqual([['ready', [2]]])
  })

  it('keeps merged and closed lists flat under needs, but still groups them by repository', () => {
    const rows = [row(1, { state: 'merged' }, 'b'), row(2, { state: 'closed' }, 'a')]
    expect(groupPullRequestRows(rows, 'needs', true).map((group) => group.kind)).toEqual(['all'])
    expect(groupPullRequestRows(rows, 'repo', true).map((group) => group.label)).toEqual(['a', 'b'])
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
