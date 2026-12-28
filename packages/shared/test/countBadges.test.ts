import { expect, it } from 'vitest'
import {
  badgeText,
  needsYouThreadKeys,
  pullRequestCounts,
  pullRequestsWaiting,
  pullRequestsWaitingText,
} from '../src/countBadges'
import { groupPullRequestRows } from '../src/pullRequestCategories'
import type { MergedPullRequestRow } from '../src/pullRequests'
import type { NeedsYouChat } from '../src/needsYou'

/** What the service reports of a pull request in each stage. */
const REPORTED: Record<string, object> = {
  'checks-failing': { checks: 'failure' },
  'changes-requested': { reviewDecision: 'changes-requested' },
  'checks-pending': { checks: 'pending' },
  'review-required': { reviewDecision: 'review-required' },
  ready: { reviewDecision: 'approved' },
}

const row = (
  number: number,
  fields: { group?: string; stage?: string; state?: string; host?: string; taskId?: string } = {},
) => {
  const source = {
    host: fields.host ?? 'mac',
    threads: fields.taskId ? [{ taskId: fields.taskId, title: 't' }] : [],
  }
  const stage = fields.stage ?? 'checks-pending'
  return {
    ...source,
    pr: {
      number,
      state: fields.state ?? 'open',
      group: fields.group ?? 'mine',
      requestedReviewers: [],
      ...REPORTED[stage],
    },
    stage,
    sources: [source],
  } as unknown as MergedPullRequestRow
}

it('caps a badge at 99+', () => {
  expect(badgeText(7)).toBe('7')
  expect(badgeText(99)).toBe('99')
  expect(badgeText(100)).toBe('99+')
})

it('splits open pull requests into those waiting on the person and the rest, leaving closed ones out', () => {
  const rows = [
    row(1, { stage: 'checks-failing' }),
    row(2, { stage: 'changes-requested' }),
    row(3, { group: 'review', stage: 'review-required' }),
    row(4, { stage: 'ready' }),
    row(5, { stage: 'checks-pending' }),
    row(6, { group: 'other', stage: 'ready' }),
    row(7, { state: 'merged', stage: 'ready' }),
  ]
  expect(pullRequestCounts(rows)).toEqual({ waiting: 4, other: 2 })
})

it('counts every pull request that needs the person, as the page’s group does, and how many Needs you lists too', () => {
  const chat = (computerId: string, taskId: string) => ({ computerId, taskId }) as NeedsYouChat
  const counted = needsYouThreadKeys({ waiting: [chat('mac', 'a')], failed: [], pullRequests: [chat('mini', 'b')] })
  const rows = [
    row(1, { stage: 'ready', taskId: 'a' }),
    row(2, { stage: 'ready', host: 'mini', taskId: 'b' }),
    row(3, { stage: 'ready', host: 'mini', taskId: 'a' }),
    row(4, { stage: 'ready' }),
    row(5, { stage: 'checks-pending', taskId: 'z' }),
  ]
  const waiting = pullRequestsWaiting(rows, counted)
  expect(waiting).toEqual({ count: 4, alsoInNeedsYou: 2 })
  const group = groupPullRequestRows(rows, 'needs', 'open')[0]!
  expect([group.kind, group.rows.length]).toEqual(['needs-you', waiting.count])

  const t = (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key]))
  expect(pullRequestsWaitingText(waiting, t)).toBe('4 need you, 2 of them in Needs you')
  expect(pullRequestsWaitingText({ count: 3, alsoInNeedsYou: 0 }, t)).toBe('3 need you')
})
