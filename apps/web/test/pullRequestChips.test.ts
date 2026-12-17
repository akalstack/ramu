import { expect, it } from 'vitest'
import { pullRequestStateOf } from '@ramu/shared/pullRequestState'
import type { PullRequestSummary } from '@ramu/shared/types'
import { capReviewers, listChips, reviewerRows } from '../src/git/pullRequestChips'

const pr = (over: Partial<PullRequestSummary>): PullRequestSummary =>
  ({
    url: 'https://example.com/pr/1',
    number: 1,
    title: 't',
    state: 'open',
    draft: false,
    checks: null,
    reviewDecision: null,
    mergeable: null,
    updatedAt: 0,
    ...over,
  }) as PullRequestSummary

it('shows the lifecycle, one headline and checks as a lone mark', () => {
  const state = pullRequestStateOf(
    pr({ reviewDecision: 'changes-requested', checks: 'success' }),
    {},
    'changes-requested',
  )
  const chips = listChips(state)
  expect(chips.lifecycle.key).toBe('open')
  expect(chips.headline?.key).toBe('changes-requested')
  expect(chips.checks?.key).toBe('checks-passed')
})

it('never makes failing checks the headline chip', () => {
  const state = pullRequestStateOf(pr({ checks: 'failure', reviewDecision: 'approved' }), {}, 'checks-failing')
  const chips = listChips(state)
  expect(chips.checks?.key).toBe('checks-failed')
  expect(chips.headline?.key).toBe('approved')
})

it('has no headline or checks mark for a merged pull request', () => {
  const chips = listChips(pullRequestStateOf(pr({ state: 'merged', checks: 'success' }), {}, 'merged'))
  expect(chips.headline).toBeNull()
  expect(chips.checks).toBeNull()
})

it('orders reviewers by how they stand and counts a login once', () => {
  const rows = reviewerRows(['ann', 'Bob', 'cy'], ['bob', 'dee'], ['cy'])
  expect(rows).toEqual([
    { value: 'cy', status: 'changes' },
    { value: 'Bob', status: 'approved' },
    { value: 'dee', status: 'approved' },
    { value: 'ann', status: 'pending' },
  ])
})

it('caps visible reviewers and keeps the rest', () => {
  const rows = reviewerRows(['a', 'b', 'c', 'd', 'e'], [], [])
  const { shown, hidden } = capReviewers(rows)
  expect(shown.map((row) => row.value)).toEqual(['a', 'b', 'c'])
  expect(hidden.map((row) => row.value)).toEqual(['d', 'e'])
})
