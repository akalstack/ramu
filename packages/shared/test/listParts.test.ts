import { describe, expect, it, vi } from 'vitest'
import { followIssueList, followPullRequestLists } from '../src/listParts'
import type { IssueList, IssueListPart, TrackedIssue } from '../src/issues'
import type { PullRequestListsPart, PullRequestSummary, RepositoryPullRequests } from '../src/types'

const lists = (repoId: string, titles: string[], more: Partial<RepositoryPullRequests> = {}) =>
  ({
    repoId,
    availability: 'ready',
    pullRequests: titles.map((title) => ({ title }) as PullRequestSummary),
    ...more,
  }) as RepositoryPullRequests
const shape = (shown: RepositoryPullRequests[]) =>
  shown.map((entry) => [entry.repoId, entry.pullRequests.map((pr) => pr.title), entry.reading ?? false])
/** A host answering these parts in turn. */
const host = <T>(parts: T[]) => {
  const left = [...parts]
  return vi.fn(async (_after: string | null) => left.shift()!)
}

describe('following pull request lists', () => {
  const slow = lists('slow', [], { reading: true })

  it('shows a fast repository while a slow one keeps the rows shown before, then exactly what the host listed', async () => {
    const part = host<PullRequestListsPart>([
      { order: ['fast', 'slow'], repositories: [lists('fast', ['New']), slow], next: 'r:2' },
      { order: ['fast', 'slow'], repositories: [lists('slow', ['Now'])], next: null },
    ])
    const seen: unknown[] = []
    const whole = vi.fn()
    const kept = [lists('fast', ['Old']), lists('slow', ['Before']), lists('elsewhere', ['Asked'], { outside: 'o/r' })]
    const answer = await followPullRequestLists({ part, whole, kept, show: (shown) => seen.push(shape(shown)) })
    expect(seen).toEqual([
      [
        ['fast', ['New'], false],
        ['slow', ['Before'], true],
        // Found by a search that has not answered yet.
        ['elsewhere', ['Asked'], false],
      ],
    ])
    expect(shape(answer)).toEqual([
      ['fast', ['New'], false],
      ['slow', ['Now'], false],
    ])
    expect(part.mock.calls).toEqual([[null], ['r:2']])
    expect(whole).not.toHaveBeenCalled()
  })

  it('asks a host too old for parts for the whole list, once', async () => {
    const whole = vi.fn(async () => [lists('a', ['One'])])
    const part = vi.fn(async () => Promise.reject(new Error('Unknown method: forge.allPullRequestsPart')))
    const show = vi.fn()
    expect(shape(await followPullRequestLists({ part, whole, kept: undefined, show }))).toEqual([['a', ['One'], false]])
    expect([part.mock.calls.length, whole.mock.calls.length, show.mock.calls.length]).toEqual([1, 1, 0])
  })

  it('stops asking once a newer read or a change replaced it, and passes a failure on', async () => {
    const part = host<PullRequestListsPart>([{ order: ['slow'], repositories: [slow], next: 'r:1' }])
    const show = vi.fn()
    await followPullRequestLists({ part, whole: vi.fn(), kept: undefined, show, stopped: () => true })
    expect(part).toHaveBeenCalledTimes(1)
    expect(show).not.toHaveBeenCalled()
    const whole = vi.fn()
    await expect(
      followPullRequestLists({
        part: async () => Promise.reject(new Error('offline')),
        whole,
        kept: undefined,
        show,
      }),
    ).rejects.toThrow('offline')
    expect(whole).not.toHaveBeenCalled()
  })
})

it('keeps the issues of a tracker still being read, and drops them when it answers without them', async () => {
  const issue = (id: string, tracker: string, updatedAt: number) => ({ id, tracker, updatedAt }) as TrackedIssue
  const github = { id: 'github', name: 'GitHub' } as unknown as IssueList['trackers'][number]
  const jira = { id: 'jira', name: 'Jira' } as unknown as IssueList['trackers'][number]
  const list = (issues: TrackedIssue[], more: Partial<IssueList> = {}): IssueList => ({
    available: true,
    trackers: [github],
    projects: [],
    issues,
    total: issues.length,
    errors: [],
    ...more,
  })
  const part = host<IssueListPart>([
    { list: list([issue('g2', 'github', 5)], { reading: [jira] }), next: 'r:1' },
    { list: list([issue('g2', 'github', 5)], { trackers: [github, jira] }), next: null },
  ])
  const seen: string[][] = []
  const answer = await followIssueList({
    part,
    whole: vi.fn(),
    kept: list([issue('g1', 'github', 9), issue('j1', 'jira', 7)], { trackers: [github, jira] }),
    show: (shown) => seen.push(shown.issues.map((entry) => entry.id)),
  })
  // The GitHub issue that left the list goes at once; Jira's stay until Jira answers.
  expect(seen).toEqual([['j1', 'g2']])
  expect(answer.issues.map((entry) => entry.id)).toEqual(['g2'])
})
