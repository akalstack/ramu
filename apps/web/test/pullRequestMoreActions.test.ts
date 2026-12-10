import { expect, it, vi } from 'vitest'
import type { ForgeService, PullRequestSummary } from '@ramu/shared/types'
import { moreActions } from '../src/git/pullRequestMoreActions'

vi.mock('../src/i18n', () => ({ t: (text: string) => text }))

const pr = {
  number: 3,
  title: 'Add search',
  url: 'https://example.com/pr/3',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 's',
  author: 'ana',
  fork: false,
  reviewDecision: null,
  checks: 'failure',
  mergeable: 'clean',
  openThreads: 0,
  requestedReviewers: [],
  group: 'review',
  updatedAt: 0,
} satisfies PullRequestSummary

const labels = (service: ForgeService, change: Partial<PullRequestSummary> = {}) =>
  moreActions({
    service,
    pr: { ...pr, ...change },
    onDraft: () => {},
    onRerun: () => {},
    onWithdraw: () => {},
    onClose: () => {},
    onPeople: () => {},
  }).flatMap((entry) => ('label' in entry && typeof entry.label === 'string' ? [entry.label] : []))

it('offers each service only the actions it has', () => {
  expect(labels('github')).toEqual([
    'Reviewers…',
    'Labels…',
    'Assignees…',
    'Milestone…',
    'Re-run failed checks',
    'Back to draft',
    'Close pull request',
  ])
  expect(labels('bitbucket')).toEqual(['Reviewers…', 'Re-run failed checks', 'Back to draft', 'Close pull request'])
  expect(labels('azure')).toEqual([
    'Reviewers…',
    'Labels…',
    'Re-run failed checks',
    'Back to draft',
    'Close pull request',
  ])
  expect(labels('gitlab')).toContain('Milestone…')
})

it('offers to take back the person’s standing verdict in the service’s words', () => {
  const approved = { viewerReview: { verdict: 'approve' as const, current: true } }
  expect(labels('bitbucket', approved)).toContain('Take back your approval')
  expect(labels('gitlab', { viewerReview: { verdict: 'request-changes', current: true } })).toContain(
    'Take back your change request',
  )
  expect(labels('azure', { viewerReview: { verdict: 'reject', current: true } })).toContain('Reset your vote')
  // Nothing to take back on one's own pull request, or for a plain comment review.
  expect(labels('bitbucket', { ...approved, group: 'mine' })).not.toContain('Take back your approval')
  expect(labels('github', { viewerReview: { verdict: 'comment', current: true } }).join()).not.toContain('Take back')
})
