import { describe, expect, it } from 'vitest'
import {
  TASK_PULL_REQUEST_OTHERS_SHOWN,
  linkedPullRequests,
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
    const { items, hidden } = linkedPullRequests(picked)
    expect(items).toHaveLength(6)
    expect(items[0]!.chosen).toBe(true)
    expect(items.slice(1).every((i) => !i.chosen)).toBe(true)
    expect(hidden).toBe(3)
  })

  it('reads a payload from an older host as a lone pull request', () => {
    const { items, hidden } = linkedPullRequests({ ...link(1, 'ready') })
    expect(items).toHaveLength(1)
    expect(hidden).toBe(0)
  })

  it('gives each listed pull request its lifecycle and its most urgent badge', () => {
    const picked = taskPullRequestOf([link(1, 'conflicts'), link(2, 'draft', { draft: true })])!
    const { items } = linkedPullRequests(picked)
    expect(items[0]!.lifecycle.key).toBe('open')
    expect(items[0]!.urgent?.key).toBe('conflicts')
    expect(items[1]!.lifecycle.key).toBe('draft')
    expect(items[1]!.urgent).toBeNull()
  })
})
