import { describe, expect, it } from 'vitest'
import {
  PULL_REQUEST_ROW_PILLS_MAX,
  PULL_REQUEST_ROW_REVIEWERS_MAX,
  pullRequestRowModel,
  pullRequestRowReviewers,
} from '../src/pullRequestRowModel'
import { pullRequestStage } from '../src/pullRequests'
import type { PullRequestSummary } from '../src/types'

const pr = (extra: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  number: 126,
  title: 'fix(users): keep the avatar when a profile is saved twice in a row',
  url: 'https://github.com/o/r/pull/126',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'fix/avatar',
  author: 'ana',
  fork: false,
  reviewDecision: null,
  checks: null,
  mergeable: 'clean',
  openThreads: 0,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: 5000,
  ...extra,
})

const row = (extra: Partial<PullRequestSummary> = {}, threads: { taskId: string; title: string }[] = []) => {
  const summary = pr(extra)
  return {
    pr: summary,
    stage: pullRequestStage(summary),
    repoName: 'styling-assistant-backend',
    service: 'github' as const,
    threads,
  }
}

describe('pullRequestRowModel', () => {
  it('keeps the whole title and names repository, number, author and stack place', () => {
    const model = pullRequestRowModel(row({ authorAvatarUrl: 'https://a/ana.png' }), {
      stack: { position: 2, total: 2 },
    })
    expect(model.title).toContain('profile is saved twice')
    expect(model).toMatchObject({
      repo: 'styling-assistant-backend',
      ref: '#126',
      time: 5000,
      author: { login: 'ana', avatarUrl: 'https://a/ana.png' },
      stack: { position: 2, total: 2 },
    })
  })

  it('numbers GitLab merge requests with a bang', () => {
    expect(pullRequestRowModel({ ...row(), service: 'gitlab' }).ref).toBe('!126')
  })

  it('leaves out the author, diff and stack when asked or when the data is missing', () => {
    const model = pullRequestRowModel(row({ additions: 3 }), { showAuthor: false })
    expect(model.author).toBeNull()
    expect(model.diff).toBeNull()
    expect(model.stack).toBeNull()
    expect(pullRequestRowModel(row({ author: null })).author).toBeNull()
    expect(pullRequestRowModel(row({ additions: 3, deletions: 1 }), { showDiffSize: false }).diff).toBeNull()
  })

  it('shows lines added and removed, and open threads only when there are some', () => {
    const model = pullRequestRowModel(row({ additions: 12, deletions: 4, openThreads: 2 }))
    expect(model.diff).toEqual({ additions: 12, deletions: 4 })
    expect(model.openThreads).toBe(2)
    expect(pullRequestRowModel(row({ openThreads: 0 })).openThreads).toBeNull()
    expect(pullRequestRowModel(row({ openThreads: null })).openThreads).toBeNull()
  })

  it('picks the leading mark from lifecycle, with conflicts marking an open one', () => {
    expect(pullRequestRowModel(row()).mark).toBe('open')
    expect(pullRequestRowModel(row({ draft: true })).mark).toBe('draft')
    expect(pullRequestRowModel(row({ mergeable: 'conflicts' })).mark).toBe('conflict')
    expect(pullRequestRowModel(row({ state: 'merged', mergeable: 'conflicts' })).mark).toBe('merged')
    expect(pullRequestRowModel(row({ state: 'closed' })).mark).toBe('closed')
  })

  it('puts the most urgent status first, never repeats the lifecycle badge and folds the overflow', () => {
    const model = pullRequestRowModel(
      row({ checks: 'failure', mergeable: 'conflicts', reviewDecision: 'changes-requested' }),
    )
    expect(model.pills.length).toBeLessThanOrEqual(PULL_REQUEST_ROW_PILLS_MAX)
    expect(model.pills.map((badge) => badge.dimension)).not.toContain('lifecycle')
    expect(['conflicts', 'checks-failed', 'changes-requested']).toContain(model.pills[0]!.key)
    expect(model.pills.length + model.morePills.length).toBeGreaterThan(PULL_REQUEST_ROW_PILLS_MAX - 1)
  })

  it('says whether a thread already works on it', () => {
    expect(pullRequestRowModel(row()).linked).toBe(false)
    expect(pullRequestRowModel(row({}, [{ taskId: 't', title: 'Fix avatar' }])).linked).toBe(true)
  })
})

describe('pullRequestRowReviewers', () => {
  it('orders changes requested, approved, then still asked, once per person', () => {
    expect(
      pullRequestRowReviewers({
        changesRequestedBy: ['Bo'],
        approvedBy: ['cy', 'bo'],
        requestedReviewers: ['dee', 'CY'],
      }),
    ).toEqual([
      { login: 'Bo', state: 'changes-requested' },
      { login: 'cy', state: 'approved' },
      { login: 'dee', state: 'requested' },
    ])
  })

  it('works on an older host that lists only requested reviewers', () => {
    expect(pullRequestRowReviewers({ requestedReviewers: ['dee'] })).toEqual([{ login: 'dee', state: 'requested' }])
    expect(pullRequestRowReviewers({ requestedReviewers: [] })).toEqual([])
  })

  it('shows a few faces and counts the rest', () => {
    const logins = ['a', 'b', 'c', 'd', 'e']
    const model = pullRequestRowModel(row({ approvedBy: logins }))
    expect(model.reviewers).toHaveLength(PULL_REQUEST_ROW_REVIEWERS_MAX)
    expect(model.moreReviewers).toBe(logins.length - PULL_REQUEST_ROW_REVIEWERS_MAX)
  })
})
