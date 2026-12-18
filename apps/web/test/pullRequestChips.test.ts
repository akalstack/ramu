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

it('leaves Open out and shows review then nothing else for a plain open pull request', () => {
  const state = pullRequestStateOf(
    pr({ reviewDecision: 'changes-requested', checks: 'success' }),
    {},
    'changes-requested',
  )
  const chips = listChips(state)
  expect(chips.shown.map((b) => b.key)).toEqual(['changes-requested'])
  expect(chips.extra.map((b) => b.key)).toEqual(['checks-passed'])
})

it('puts conflicts and failed checks first, then review, then ready, two at most', () => {
  const state = pullRequestStateOf(
    pr({ checks: 'failure', reviewDecision: 'approved', mergeable: 'conflicts' }),
    {},
    'checks-failing',
  )
  const chips = listChips(state)
  expect(chips.shown.map((b) => b.key)).toEqual(['checks-failed', 'conflicts'])
  expect(chips.extra.map((b) => b.key)).toEqual(['approved'])
})

it('shows ready to merge last', () => {
  const state = pullRequestStateOf(
    pr({ checks: 'success', reviewDecision: 'approved', mergeable: 'clean' }),
    {},
    'ready',
  )
  expect(listChips(state).shown.map((b) => b.key)).toEqual(['approved', 'ready'])
})

it('keeps a differing lifecycle and has nothing else for a merged pull request', () => {
  const chips = listChips(pullRequestStateOf(pr({ state: 'merged', checks: 'success' }), {}, 'merged'))
  expect(chips.shown.map((b) => b.key)).toEqual(['merged'])
  expect(chips.extra).toEqual([])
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
