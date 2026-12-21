import { describe, expect, it } from 'vitest'
import {
  PULL_REQUEST_CATEGORIES,
  PULL_REQUEST_CATEGORY_LABEL,
  groupPullRequestRows,
  inPullRequestFilter,
  pullRequestCategoryOf,
  pullRequestRowBadge,
} from '../src/pullRequestCategories'
import { pullRequestStatusOf } from '../src/pullRequestState'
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

const rowOf = (overrides: Partial<PullRequestSummary> = {}, local: PullRequestLocalState = {}, stacked = false) => {
  const summary = pr(overrides)
  return { pr: summary, stage: pullRequestStage(summary, local), stacked }
}
const category = (...args: Parameters<typeof rowOf>) => pullRequestCategoryOf(rowOf(...args))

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

  it('files your own pull requests whose next step is yours under Yours to fix', () => {
    expect(category({}, { draftsReady: true })).toBe('yours')
    expect(category({ mergeable: 'conflicts' })).toBe('yours')
    expect(category({ checks: 'failure' })).toBe('yours')
    expect(category({ checks: 'failure', draft: true })).toBe('yours')
    expect(category({ reviewDecision: 'changes-requested' })).toBe('yours')
    expect(category({ mergeable: 'conflicts', reviewDecision: 'approved' })).toBe('yours')
    expect(category({ reviewDecision: 'approved', openThreads: 2 })).toBe('yours')
    expect(category({ reviewDecision: 'approved', mergeable: 'behind' })).toBe('yours')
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
    expect(category({ reviewDecision: null, mergeable: 'unknown' })).toBe('ready')
  })

  it('treats a pull request with no checks configured by its reviews alone', () => {
    expect(category({ checks: null, reviewDecision: 'approved' })).toBe('ready')
    expect(category({ checks: null, reviewDecision: null })).toBe('ready')
    expect(category({ checks: null, reviewDecision: 'review-required' })).toBe('waiting')
  })

  it('keeps running checks, a pending review, an author’s conversations or a blocker in Waiting on others', () => {
    expect(category({ checks: 'pending', reviewDecision: 'approved' })).toBe('waiting')
    expect(category({ reviewDecision: 'review-required' })).toBe('waiting')
    expect(category({ group: 'other', reviewDecision: 'approved', openThreads: 2 })).toBe('waiting')
    expect(category({ reviewDecision: 'approved', mergeable: 'blocked' })).toBe('waiting')
    const waiting = { approvals: 1, from: ['bo'], codeOwner: false, conversations: 0, changesBy: [], queue: false }
    expect(category({ waiting })).toBe('waiting')
  })

  it('files a draft under Drafts even when its checks passed', () => {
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

  it('keeps merged and closed lists flat under needs, but still groups them by repository', () => {
    const rows = [row(1, { state: 'merged' }, 'b'), row(2, { state: 'closed' }, 'a')]
    expect(groupPullRequestRows(rows, 'needs', true).map((group) => group.kind)).toEqual(['all'])
    expect(groupPullRequestRows(rows, 'repo', true).map((group) => group.label)).toEqual(['a', 'b'])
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

describe('status, section and filter agree', () => {
  const FIELDS = {
    group: ['mine', 'review', 'other'],
    draft: [false, true],
    checks: ['success', 'failure', 'pending', null],
    reviewDecision: ['approved', 'changes-requested', 'review-required', null],
    mergeable: ['clean', 'conflicts', 'behind', 'blocked', 'unknown'],
    openThreads: [0, 2],
    viewerReview: [
      undefined,
      { verdict: 'comment', current: true, reviewedAt: 2 },
      { verdict: 'approve', current: true, reviewedAt: 2 },
      { verdict: 'comment', current: true, reviewedAt: 2, latestReplyAt: 3 },
    ],
  } as const
  const every = Object.entries(FIELDS).reduce<Partial<PullRequestSummary>[]>(
    (all, [field, values]) => all.flatMap((made) => values.map((value) => ({ ...made, [field]: value }))),
    [{}],
  )
  const locals: PullRequestLocalState[] = [{}, { draftsReady: true }, { agentWorking: true }]
  const rows = locals.flatMap((local) =>
    every.map((overrides, index) => ({
      ...rowOf({ ...overrides, url: `u/${index}/${JSON.stringify(local)}` }, local),
      projectName: 'api',
      repoName: 'api',
      service: 'github' as const,
    })),
  )

  it('lists each pull request in exactly one section, whatever is true of it', () => {
    const listed = groupPullRequestRows(rows, 'needs').flatMap((group) => group.rows.map((row) => row.pr.url))
    expect(listed).toHaveLength(rows.length)
    expect(new Set(listed).size).toBe(rows.length)
  })

  it('never shows a section and a status that say different things', () => {
    const allowed: Record<string, string[]> = {
      review: ['needs-review', 'replies-ready'],
      yours: ['replies-ready', 'conflicts', 'checks-failed', 'needs-changes'],
      ready: ['ready'],
      waiting: ['waiting', 'conflicts', 'checks-failed'],
      draft: ['draft'],
    }
    for (const group of groupPullRequestRows(rows, 'needs')) {
      const keys = new Set(group.rows.map((row) => pullRequestStatusOf(row).key))
      expect([...keys].sort(), group.key).toEqual([...allowed[group.key]!].sort())
    }
  })

  it('puts under Needs you what is yours to review, fix or merge', () => {
    for (const row of rows) {
      const section = pullRequestCategoryOf(row)
      const yours = section === 'review' || section === 'yours' || (section === 'ready' && row.pr.group === 'mine')
      expect(inPullRequestFilter(row, 'needs-you')).toBe(yours)
    }
  })

  it('leaves the badge off a row whose section already says it, and keeps it everywhere else', () => {
    const badge = (overrides: Partial<PullRequestSummary>, section: Parameters<typeof pullRequestRowBadge>[1]) =>
      pullRequestRowBadge(rowOf(overrides), section)?.label ?? null
    expect(badge({ group: 'review' }, 'review')).toBeNull()
    expect(badge({}, 'ready')).toBeNull()
    expect(badge({ draft: true }, 'draft')).toBeNull()
    expect(badge({ checks: 'failure' }, 'yours')).toBe('Checks failed')
    expect(badge({ checks: 'pending' }, 'waiting')).toBe('Checks running')
    expect(badge({ group: 'review' }, 'repo')).toBe('Review requested')
    expect(badge({ state: 'merged' }, 'all')).toBe('Merged')
  })
})
