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

const labels = (
  service: ForgeService,
  change: Partial<PullRequestSummary> = {},
  extra: Partial<Parameters<typeof moreActions>[0]['on']> = {},
) =>
  moreActions({
    service,
    pr: { ...pr, ...change },
    on: {
      onRefresh() {},
      onCopyLink() {},
      onPeople() {},
      onDraft() {},
      onRerun() {},
      onWithdraw() {},
      onClose() {},
      ...extra,
    },
  }).flatMap((entry) => ('label' in entry && typeof entry.label === 'string' ? [entry.label] : []))

it('offers each service only the actions it has', () => {
  expect(labels('github')).toEqual([
    'Re-run failed checks',
    'Back to draft',
    'Reviewers…',
    'Labels…',
    'Assignees…',
    'Milestone…',
    'Copy link',
    'Refresh',
    'Close pull request',
  ])
  expect(labels('bitbucket')).toEqual([
    'Re-run failed checks',
    'Back to draft',
    'Reviewers…',
    'Copy link',
    'Refresh',
    'Close pull request',
  ])
  expect(labels('azure')).toContain('Labels…')
  expect(labels('azure')).not.toContain('Milestone…')
  expect(labels('gitlab')).toContain('Milestone…')
})

it('keeps every action reachable for each state, and offers none that does not apply', () => {
  const all = { onReview() {}, onReady() {}, onUpdate() {}, onRevert() {}, onReopen() {} }
  expect(labels('github', { checks: 'success' }, all)).toContain('Review with agent')
  expect(labels('github', { mergeable: 'behind' }, all)).toContain('Update branch')
  expect(labels('github', { mergeable: 'conflicts' }, all)).toContain('Resolve conflicts')
  expect(labels('github', { draft: true }, all)).toContain('Ready for review')
  expect(labels('github', {}, all)).not.toContain('Ready for review')
  expect(labels('github', { state: 'merged' }, all)).toEqual(['Revert', 'Copy link', 'Refresh'])
  expect(labels('github', { state: 'closed' }, all)).toEqual(['Reopen', 'Copy link', 'Refresh'])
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

it('offers the Pull requests page only where it is shown somewhere else', () => {
  expect(labels('github')).not.toContain('Open in Pull requests')
  expect(labels('github', {}, { onOpenPage() {} })).toContain('Open in Pull requests')
})

it('offers another round on answered comments from the menu, only when it is handed one', () => {
  expect(labels('bitbucket', {}, { onAddress() {} })).toContain('Address review comments again')
  expect(labels('bitbucket')).not.toContain('Address review comments again')
})
