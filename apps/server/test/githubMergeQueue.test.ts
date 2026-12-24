import { beforeEach, describe, expect, it, vi } from 'vitest'
import { forgeRemoteOf, githubGraphql, githubRest } from '../src/workspace/forge/github'
import { commitsBetween, mergeOptions, mergeQueueRemoval, pullRequestAction } from '../src/workspace/forge/githubPulls'

// Only what the pull request adapter takes from its sibling, which would otherwise load the adapter back.
vi.mock('../src/workspace/forge/github', () => ({
  ForgeError: class extends Error {},
  forgeRemoteOf: vi.fn(),
  githubAvailability: vi.fn(),
  githubGraphql: vi.fn(),
  githubRest: vi.fn(),
}))

const URL = 'https://github.com/o/r/pull/12'
const one = {
  repository: {
    mergeCommitAllowed: true,
    squashMergeAllowed: true,
    rebaseMergeAllowed: false,
    deleteBranchOnMerge: false,
    viewerPermission: 'WRITE',
    pullRequest: {
      id: 'PR_1',
      body: '',
      number: 12,
      title: 'Add export',
      url: URL,
      state: 'OPEN',
      isDraft: false,
      baseRefName: 'main',
      headRefName: 'export',
      headRefOid: 'abc',
      updatedAt: '2026-11-01T10:00:00Z',
      isCrossRepository: false,
      reviewDecision: 'APPROVED',
      mergeable: 'MERGEABLE',
      mergeStateStatus: 'CLEAN',
      author: { login: 'me' },
    },
  },
}

/** GitHub as the adapter sees it: one pull request, on a branch with or without a merge queue. */
function github(queue: boolean | 'unknown') {
  const sent: string[] = []
  vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', owner: 'o', repo: 'r' } as never)
  vi.mocked(githubGraphql).mockImplementation(async (_cwd, query) => {
    sent.push(query)
    if (query.includes('isMergeQueueEnabled')) {
      if (queue === 'unknown') throw new Error("Field 'isMergeQueueEnabled' doesn't exist on type 'PullRequest'")
      return { repository: { pullRequest: { isMergeQueueEnabled: queue } } }
    }
    return query.startsWith('query') ? one : {}
  })
  return sent
}

beforeEach(() => vi.clearAllMocks())

describe('a GitHub branch with a merge queue', () => {
  it('says so and leaves the method and the branch to the queue', async () => {
    github(true)
    expect(await mergeOptions('/repo', URL)).toEqual({ methods: [], blockers: [], canDeleteBranch: false, queue: true })
    github(false)
    expect(await mergeOptions('/repo', URL)).toEqual({
      methods: ['squash', 'merge'],
      blockers: [],
      canDeleteBranch: true,
    })
  })

  it('asks about the pull request and its queue together, since each takes GitHub about half a second', async () => {
    let running = 0
    let most = 0
    vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', owner: 'o', repo: 'r' } as never)
    vi.mocked(githubGraphql).mockImplementation(async (_cwd, query) => {
      most = Math.max(most, ++running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running--
      return query.includes('isMergeQueueEnabled') ? { repository: { pullRequest: {} } } : one
    })
    await mergeOptions('/repo', URL)
    expect(githubGraphql).toHaveBeenCalledTimes(2)
    expect(most).toBe(2)
  })

  it('adds the pull request to the queue instead of merging it directly', async () => {
    const sent = github(true)
    await pullRequestAction('/repo', URL, { kind: 'merge', method: 'squash', deleteBranch: true })
    expect(sent.some((query) => query.includes('enablePullRequestAutoMerge'))).toBe(true)
    expect(sent.some((query) => query.includes('mergePullRequest('))).toBe(false)
  })

  it('merges directly where there is no queue, or the service is too old to have one', async () => {
    for (const queue of [false, 'unknown'] as const) {
      const sent = github(queue)
      await pullRequestAction('/repo', URL, { kind: 'merge', method: 'squash', deleteBranch: false })
      expect(sent.some((query) => query.includes('mergePullRequest('))).toBe(true)
    }
  })
})

describe('merge queue removals', () => {
  beforeEach(() => vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', owner: 'o', repo: 'r' } as never))
  const answer = (nodes: unknown[]) =>
    vi.mocked(githubGraphql).mockResolvedValue({ repository: { pullRequest: { timelineItems: { nodes } } } })

  it('reads the newest removal with GitHub’s reason', async () => {
    answer([{ createdAt: '2026-12-01T10:00:00Z', reason: 'The merge group failed its required checks' }])
    expect(await mergeQueueRemoval('/repo', URL)).toEqual({
      at: Date.parse('2026-12-01T10:00:00Z'),
      reason: 'The merge group failed its required checks',
    })
    expect(vi.mocked(githubGraphql).mock.calls.at(-1)![2]).toEqual({ owner: 'o', repo: 'r', number: 12 })
  })

  it('says when GitHub gave no reason, and nothing when it was never removed', async () => {
    answer([{ createdAt: '2026-12-01T10:00:00Z', reason: null }])
    expect((await mergeQueueRemoval('/repo', URL))?.reason).toBe('GitHub gave no reason.')
    answer([])
    expect(await mergeQueueRemoval('/repo', URL)).toBeNull()
  })
})

it('counts the commits a pull request gained from GitHub’s comparison of the two heads', async () => {
  vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', owner: 'o', repo: 'r' } as never)
  vi.mocked(githubRest).mockResolvedValue({ status: 'ahead', ahead_by: 3 })
  expect(await commitsBetween('/repo', URL, 'aaa', 'bbb')).toBe(3)
  expect(vi.mocked(githubRest)).toHaveBeenCalledWith('/repo', 'GET', '/repos/o/r/compare/aaa...bbb')
  // After a force push GitHub counts every commit since the common one, which the person has mostly read.
  vi.mocked(githubRest).mockResolvedValue({ status: 'diverged', ahead_by: 41 })
  expect(await commitsBetween('/repo', URL, 'aaa', 'bbb')).toBeNull()
  vi.mocked(githubRest).mockResolvedValue({ status: 'behind', ahead_by: 0 })
  expect(await commitsBetween('/repo', URL, 'aaa', 'bbb')).toBeNull()
})
