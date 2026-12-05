import { expect, it } from 'vitest'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { PullRequestList, PullRequestSummary } from '@ramu/shared/types'
import { PullRequestAlerts, pullRequestAlert } from '../src/background/pullRequestAlerts'

const pr = (number: number, extra: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
  number,
  title: `Change ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: `b${number}`,
  headCommit: 'c1',
  author: 'me',
  fork: false,
  reviewDecision: null,
  checks: 'success',
  mergeable: 'clean',
  openThreads: 0,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: 0,
  ...extra,
})
const list = (...pullRequests: PullRequestSummary[]): PullRequestList => ({
  availability: 'ready',
  viewer: 'me',
  pullRequests,
})

const watch = () => {
  const state = new Map<string, unknown>()
  const raised: NeedsYouNotice[] = []
  const notified: string[] = []
  const cleared: string[] = []
  const alerts = new PullRequestAlerts({
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => state.set(key, value),
    raise: (notice) => raised.push(notice),
    notify: (alert) => notified.push(alert.id),
    clear: (id) => cleared.push(id),
  })
  return { alerts, raised, notified, cleared }
}

it('alerts on a failing check of the person’s own pull request and a review asked of them, per commit', () => {
  expect(pullRequestAlert(pr(1, { checks: 'failure' }))).toMatchObject({ kind: 'check', id: `check:${pr(1).url}:c1` })
  expect(pullRequestAlert(pr(2, { group: 'review' }))).toMatchObject({ kind: 'review' })
  expect(pullRequestAlert(pr(3, { group: 'review', viewerReview: { verdict: 'approve', current: true } }))).toBeNull()
  expect(pullRequestAlert(pr(4, { group: 'review', draft: true }))).toBeNull()
  expect(pullRequestAlert(pr(5, { group: 'other', checks: 'failure' }))).toBeNull()
  expect(pullRequestAlert(pr(6, { checks: 'failure', state: 'merged' }))).toBeNull()
})

it('learns what is already so on the first look, then tells each new event once and clears what no longer stands', () => {
  const { alerts, raised, notified, cleared } = watch()
  alerts.observe('repo', list(pr(1, { checks: 'failure' })))
  expect([raised, notified]).toEqual([[], []])

  alerts.observe('repo', list(pr(1, { checks: 'failure' }), pr(2, { group: 'review' })))
  alerts.observe('repo', list(pr(1, { checks: 'failure' }), pr(2, { group: 'review' })))
  expect(notified).toEqual([`review:${pr(2).url}:c1`])
  expect(raised).toMatchObject([{ kind: 'review', title: '#2 Change 2', url: pr(2).url, taskId: '' }])

  // A new push that fails again is a new event; the old commit's alert no longer stands.
  alerts.observe('repo', list(pr(1, { checks: 'failure', headCommit: 'c2' })))
  expect(notified.at(-1)).toBe(`check:${pr(1).url}:c2`)
  // Its repository is where Fix it starts a thread.
  expect(raised.at(-1)).toMatchObject({ kind: 'check', repoId: 'repo' })
  expect(cleared).toEqual(expect.arrayContaining([`check:${pr(1).url}:c1`, `review:${pr(2).url}:c1`]))
})
