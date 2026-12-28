import { describe, expect, it } from 'vitest'
import {
  TASK_PULL_REQUEST_OTHERS_SHOWN,
  otherOpenPullRequests,
  pullRequestGlance,
  pullRequestTotalsText,
  pullRequestsByUrgency,
  taskPullRequestOf,
} from '../src/pullRequestState'
import type { PullRequestStage, TaskPullRequestOther } from '../src/types'

const link = (
  number: number,
  stage: PullRequestStage,
  extra: Partial<TaskPullRequestOther> = {},
): TaskPullRequestOther => ({
  repoId: 'outside:acme/app',
  number,
  title: `PR ${number}`,
  url: `https://example.com/pull/${number}`,
  state: 'open',
  draft: false,
  stage,
  ...extra,
})

describe('a thread row picks its pull request', () => {
  it('shows nothing for no links and no +N for a single one', () => {
    expect(taskPullRequestOf([])).toBeNull()
    const one = taskPullRequestOf([link(1, 'checks-failing')])!
    expect(one.number).toBe(1)
    expect(one.otherCount).toBeUndefined()
    expect(one.others).toBeUndefined()
  })

  it('prefers the most urgent open pull request over a later calmer one', () => {
    const picked = taskPullRequestOf([link(1, 'conflicts'), link(2, 'ready'), link(3, 'review-required')])!
    expect(picked.number).toBe(1)
    expect(picked.otherCount).toBe(2)
    expect(picked.others?.map((o) => o.number)).toEqual([3, 2])
  })

  it('ranks by the shared priority: replies ready, conflicts, checks failed, changes requested', () => {
    const order = pullRequestsByUrgency([
      link(1, 'changes-requested'),
      link(2, 'checks-failing'),
      link(3, 'conflicts'),
      link(4, 'replies-ready'),
    ])
    expect(order.map((o) => o.number)).toEqual([4, 3, 2, 1])
  })

  it('breaks ties by the latest link', () => {
    const picked = taskPullRequestOf([link(1, 'checks-failing'), link(2, 'checks-failing')])!
    expect(picked.number).toBe(2)
  })

  it('shows a merged or closed one only when none is open', () => {
    expect(taskPullRequestOf([link(1, 'ready'), link(2, 'merged', { state: 'merged' })])!.number).toBe(1)
    const none = taskPullRequestOf([link(1, 'merged', { state: 'merged' }), link(2, 'closed', { state: 'closed' })])!
    expect(none.number).toBe(2)
    expect(none.otherCount).toBe(1)
  })

  it('lists at most five others and counts them all', () => {
    const many = Array.from({ length: 9 }, (_, i) => link(i + 1, 'review-required'))
    const picked = taskPullRequestOf(many)!
    expect(picked.otherCount).toBe(8)
    expect(picked.others).toHaveLength(TASK_PULL_REQUEST_OTHERS_SHOWN)
    expect(picked.counts).toEqual({ 'review-waiting': 9 })
  })
})

describe('a thread’s pull requests at a glance', () => {
  const t = (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]))
  const merged = (number: number) => link(number, 'merged', { state: 'merged' })
  const glance = (links: TaskPullRequestOther[]) => {
    const { rows, moreOpen } = pullRequestGlance(taskPullRequestOf(links)!)
    return [rows.map(({ pr }) => pr.number), moreOpen]
  }

  it('counts all of them and names three at most: broken, waiting on people, running, ready', () => {
    const links = [
      ...Array.from({ length: 36 }, (_, index) => merged(100 + index)),
      ...[1, 2, 3, 4].map((number) => link(number, 'checks-pending')),
      link(5, 'review-required'),
      link(6, 'checks-failing'),
      link(7, 'conflicts'),
      link(8, 'ready'),
    ]
    expect(glance(links)).toEqual([[7, 6, 5], 5])
    expect(pullRequestTotalsText(taskPullRequestOf(links)!, t)).toBe(
      '1 with conflicts · 1 failed · 1 waiting on review · 4 checks running · 1 ready to merge · 36 merged',
    )
    expect(otherOpenPullRequests(taskPullRequestOf(links)!)).toBe(7)
  })

  it('never names merged, closed or draft ones, and still counts an open draft', () => {
    expect(glance([merged(1), link(2, 'closed', { state: 'closed' })])).toEqual([[], 0])
    expect(glance([merged(1), link(2, 'draft', { draft: true }), link(3, 'ready')])).toEqual([[3], 1])
    expect(otherOpenPullRequests(taskPullRequestOf([merged(1), merged(2)])!)).toBe(0)
  })

  it('is its one row for a thread with one, whatever its state, with no totals', () => {
    expect(pullRequestGlance(merged(1))).toMatchObject({ rows: [{ pr: { number: 1 } }], totals: [], moreOpen: 0 })
  })

  it('counts what an older host carries and says how many more there are', () => {
    const { counts: _counts, ...older } = taskPullRequestOf(
      Array.from({ length: 9 }, (_, index) => link(index + 1, 'checks-failing')),
    )!
    expect(pullRequestTotalsText(older, t)).toBe('6 failed · 3 more')
    expect(otherOpenPullRequests(older)).toBe(8)
  })

  it('names one of each kind in words that fit one', () => {
    const picked = taskPullRequestOf([link(1, 'changes-requested'), link(2, 'checks-pending')])!
    expect(pullRequestTotalsText(picked, t)).toBe('1 with changes requested · 1 with checks running')
  })
})
