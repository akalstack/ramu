import { describe, expect, it } from 'vitest'
import type { PullRequestSummary } from '../src/types'
import {
  READINESS_ACTION,
  readinessRows,
  readinessStep,
  reviewNeedsWords,
  reviewVerdicts,
} from '../src/pullRequestReadiness'
import { reviewedByYou } from '../src/pullRequests'
import { pullRequestStageBadge } from '../src/pullRequestState'
import { withPullRequestWrite } from '../src/pullRequestThreadWrites'

const pr = (overrides: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  number: 4,
  title: 'Add CSV export',
  url: 'https://example.com/pull/4',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'csv-export',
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

describe('pull request readiness', () => {
  it('reads checks, reviews, merging and conversations in that order', () => {
    expect(readinessRows(pr(), 0).map((row) => [row.key, row.tone, row.text])).toEqual([
      ['checks', 'ok', 'All checks passed'],
      ['review', 'muted', 'Waiting on review'],
      ['merge', 'ok', 'No conflicts with its base branch'],
      ['conversations', 'ok', 'All conversations resolved'],
    ])
  })

  it('leaves out whether it merges while the service does not know yet', () => {
    expect(readinessRows(pr({ mergeable: 'unknown' }), 0).map((row) => row.key)).toEqual([
      'checks',
      'review',
      'conversations',
    ])
  })

  it('names what blocks it and who was asked to review', () => {
    const rows = readinessRows(pr({ checks: 'failure', mergeable: 'conflicts', requestedReviewers: ['bo', 'cy'] }), 2)
    expect(rows[0]).toMatchObject({ tone: 'bad', text: 'Checks failed' })
    expect(rows[1]).toMatchObject({ text: 'Waiting on review from {0}', values: { 0: 'bo, cy' } })
    expect(rows[2]).toMatchObject({ tone: 'bad', text: 'Has conflicts with its base branch' })
    expect(rows[3]).toMatchObject({ tone: 'warn', values: { 0: 2 } })
  })

  it('words a review owed by the person as its stage badge does, and says what they gave once they review', () => {
    const asked = pr({ group: 'review', requestedReviewers: ['me', 'bo'] })
    expect(readinessRows(asked, 0)[1]).toMatchObject({ tone: 'warn', text: 'Review requested' })
    expect(pullRequestStageBadge('review-required', { asked: true }).label).toBe('Review requested')
    const approved = withPullRequestWrite(asked, { kind: 'review', verdict: 'approve', body: '', comments: [] })
    expect(readinessRows(approved, 0)[1]).toMatchObject({
      tone: 'muted',
      text: 'You approved · still needs another approval',
    })
    expect(reviewedByYou(approved, 'review-required')).toBe(true)
    expect(pullRequestStageBadge('review-required', { asked: true, reviewed: true }).label).toBe('You reviewed')
  })

  it('holds back the steps that need a checkout for a repository in no project', () => {
    for (const step of ['review', 'fix-checks', 'address-comments', 'resolve-conflicts'] as const) {
      expect(readinessStep(step, true)).toBe('none')
      expect(readinessStep(step, false)).toBe(step)
    }
    expect(readinessStep('merge', true)).toBe('merge')
    expect(readinessStep('update-branch', true)).toBe('update-branch')
    expect(READINESS_ACTION.merge).toBe('Merge…')
  })

  it('lets a review approve or request changes only on someone else’s pull request, where the service can', () => {
    expect(reviewVerdicts('github', false)).toEqual(['comment', 'approve', 'request-changes'])
    expect(reviewVerdicts('github', true)).toEqual(['comment'])
    expect(reviewVerdicts('gitlab', false)).toEqual(['comment', 'approve', 'request-changes'])
    expect(reviewVerdicts('bitbucket', false)).toEqual(['comment', 'approve', 'request-changes'])
    // Azure DevOps votes: approve, approve with suggestions, wait for author and reject.
    expect(reviewVerdicts('azure', false)).toEqual([
      'comment',
      'approve',
      'approve-with-suggestions',
      'request-changes',
      'reject',
    ])
    expect(reviewVerdicts('azure', true)).toEqual(['comment'])
  })
})

it('asks for words only where the service needs them to send the review', () => {
  for (const service of ['github', 'gitlab', 'bitbucket', 'azure'] as const) {
    expect(reviewNeedsWords(service, 'comment')).toBe(true)
    expect(reviewNeedsWords(service, 'approve')).toBe(false)
  }
  expect(reviewNeedsWords('github', 'request-changes')).toBe(true)
  expect(reviewNeedsWords('bitbucket', 'request-changes')).toBe(false)
  expect(reviewNeedsWords('azure', 'request-changes')).toBe(false)
})
