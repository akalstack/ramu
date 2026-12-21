import { describe, expect, it } from 'vitest'
import type { PullRequestSummary } from '../src/types'
import {
  READINESS_ACTION,
  pullRequestReadiness,
  readinessStep,
  reviewNeedsWords,
  reviewVerdicts,
} from '../src/pullRequestReadiness'
import { translate } from '../src/i18n'
import { pullRequestStatusOf } from '../src/pullRequestState'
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

const t = (key: string, values?: Record<string, string | number>) => translate('en', key, values)
const readiness = (overrides: Partial<PullRequestSummary> = {}, openThreads = 0) => {
  const { open, settled } = pullRequestReadiness(pr(overrides), openThreads, t)
  return { open: open.map((row) => [row.key, row.tone, row.text]), settled }
}

describe('pull request readiness', () => {
  it('folds everything already in place into one line', () => {
    expect(readiness({ reviewDecision: 'approved', approvedBy: ['bo'] })).toEqual({
      open: [],
      settled: ['Checks passed', 'Approved by bo', 'No conflicts', 'No open conversations'],
    })
    // Nobody has to review where the service asks for no review, so nothing says it waits for one.
    expect(readiness({ checks: null })).toEqual({
      open: [],
      settled: ['No checks', 'No review required', 'No conflicts', 'No open conversations'],
    })
  })

  it('leaves out whether it merges while the service does not know yet', () => {
    expect(readiness({ mergeable: 'unknown' }).settled).not.toContain('No conflicts')
  })

  it('shows what holds it in full, what is broken first', () => {
    const held = readiness({ checks: 'failure', mergeable: 'conflicts', requestedReviewers: ['bo', 'cy'] }, 2)
    expect(held).toEqual({
      open: [
        ['checks', 'bad', 'Checks failed'],
        ['merge', 'bad', 'Has conflicts with its base branch'],
        ['conversations', 'warn', '2 unresolved conversations'],
        ['review', 'muted', 'Waiting on review from bo, cy'],
      ],
      settled: [],
    })
    expect(readiness({}, 1).open).toEqual([['conversations', 'warn', '1 unresolved conversation']])
  })

  it('says the rules block it only when nothing else explains it', () => {
    expect(readiness({ mergeable: 'blocked' }).open).toEqual([['merge', 'muted', 'Blocked by the branch rules']])
    expect(readiness({ mergeable: 'blocked', checks: 'pending' }).open).toEqual([['checks', 'muted', 'Checks running']])
  })

  it('names who asked for changes, and why it waits when the service says', () => {
    expect(
      readiness({ reviewDecision: 'changes-requested', changesRequestedBy: ['bo'], approvedBy: ['cy'] }).open,
    ).toEqual([['review', 'warn', 'Changes requested by bo · approved by cy']])
    const waiting = { approvals: 1, from: ['bo'], codeOwner: false, conversations: 2, changesBy: [], queue: false }
    expect(readiness({ reviewDecision: 'review-required', waiting }).open).toEqual([
      ['review', 'muted', 'Needs 1 more approval from @bo'],
    ])
  })

  it('words a review owed by the person as its status does, and says what they gave once they review', () => {
    const asked = pr({ group: 'review', requestedReviewers: ['me', 'bo'], reviewDecision: 'review-required' })
    expect(pullRequestReadiness(asked, 0, t).open).toEqual([{ key: 'review', tone: 'warn', text: 'Review requested' }])
    expect(pullRequestStatusOf({ pr: asked, stage: 'review-required' }).badge.label).toBe('Review requested')
    const approved = withPullRequestWrite(asked, { kind: 'review', verdict: 'approve', body: '', comments: [] })
    const answered = { ...approved, viewerReview: { ...approved.viewerReview!, reviewedAt: 5 } }
    expect(pullRequestReadiness(answered, 0, t).open).toEqual([
      { key: 'review', tone: 'muted', text: 'You approved · still needs another approval' },
    ])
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
