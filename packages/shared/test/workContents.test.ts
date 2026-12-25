import { expect, it } from 'vitest'
import { workArtifacts, workPullRequests, workRoutines } from '../src/chat/workContents'
import type { ArtifactInfo } from '../src/artifacts'
import type { Routine, TaskPullRequest } from '../src/types'

const pr = (number: number, state: string, others?: TaskPullRequest[]) =>
  ({ number, url: `u${number}`, state, ...(others ? { others } : {}) }) as TaskPullRequest

it('lists each pull request once, the open ones first, with the thread it came from', () => {
  const threads = [
    { id: 'chat', pullRequest: undefined },
    { id: 'a', pullRequest: pr(1, 'merged') },
    { id: 'b', pullRequest: pr(2, 'open', [pr(3, 'open'), pr(1, 'merged')]) },
  ]
  const all = workPullRequests(threads, (thread) => thread)
  expect(all.map(({ pullRequest, thread }) => [pullRequest.number, thread.id])).toEqual([
    [2, 'b'],
    [3, 'b'],
    [1, 'a'],
  ])
})

it('keeps the artifacts of these conversations, latest first', () => {
  const made = (id: string, sessionId: string, changedAt: number) => ({ id, sessionId, changedAt }) as ArtifactInfo
  const list = [made('a', 's', 1), made('b', 'other', 9), made('c', 't', 5)]
  expect(workArtifacts(list, { s: 'x', t: 'y' }).map((entry) => entry.id)).toEqual(['c', 'a'])
})

it('keeps the routines made in these threads or running in them, active ones first', () => {
  const routine = (id: string, state: string, sourceTaskId: string | null, targetTaskId: string | null = null) =>
    ({ id, state, sourceTaskId, targetTaskId }) as Routine
  const list = [
    routine('paused', 'paused', 'chat'),
    routine('elsewhere', 'active', 'other'),
    routine('free', 'active', null),
    routine('into', 'active', null, 'thread'),
  ]
  expect(workRoutines(list, new Set(['chat', 'thread'])).map((entry) => entry.id)).toEqual(['into', 'paused'])
})
