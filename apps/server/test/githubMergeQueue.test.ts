import { beforeEach, describe, expect, it, vi } from 'vitest'
import { forgeRemoteOf, githubGraphql, githubRest } from '../src/workspace/forge/github'
import {
  commitsBetween,
  dequeuePullRequest,
  enqueuePullRequest,
  mergeOptions,
  mergeQueueRemoval,
  mergeQueueStatus,
  pullRequestAction,
  requiresMergeQueue,
} from '../src/workspace/forge/githubPulls'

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
      return { node: { isMergeQueueEnabled: queue } }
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
  vi.mocked(githubRest).mockResolvedValue({ ahead_by: 3 })
  expect(await commitsBetween('/repo', URL, 'aaa', 'bbb')).toBe(3)
  expect(vi.mocked(githubRest)).toHaveBeenCalledWith('/repo', 'GET', '/repos/o/r/compare/aaa...bbb')
})

describe('Deliver handing work to the merge queue', () => {
  beforeEach(() => vi.mocked(forgeRemoteOf).mockResolvedValue({ origin: 'github.com', owner: 'o', repo: 'r' } as never))

  /** GitHub answering each query and mutation by what it asks, refusing the mutations named in `refuse`. */
  function answers(refuse: Record<string, string> = {}, status: unknown = null) {
    const sent: string[] = []
    vi.mocked(githubGraphql).mockImplementation(async (_cwd, query) => {
      sent.push(query)
      for (const [mutation, error] of Object.entries(refuse)) if (query.includes(`${mutation}(`)) throw new Error(error)
      if (query.includes('mergeQueueEntry')) return { repository: { pullRequest: status } }
      return query.startsWith('query') ? one : {}
    })
    return sent
  }

  it('detects a branch that takes changes only through a merge queue', async () => {
    vi.mocked(githubGraphql).mockResolvedValueOnce({ repository: { mergeQueue: { id: 'MQ_1' } } })
    expect(await requiresMergeQueue('/repo', 'main')).toBe(true)
    expect(vi.mocked(githubGraphql).mock.calls.at(-1)![2]).toEqual({ owner: 'o', repo: 'r', branch: 'main' })
    vi.mocked(githubGraphql).mockResolvedValueOnce({ repository: { mergeQueue: null } })
    expect(await requiresMergeQueue('/repo', 'main')).toBe(false)
    // A server too old to know merge queues lands as before.
    vi.mocked(githubGraphql).mockRejectedValueOnce(new Error("Field 'mergeQueue' doesn't exist on type 'Repository'"))
    expect(await requiresMergeQueue('/repo', 'main')).toBe(false)
  })

  it('enqueues the pull request at its current head', async () => {
    const sent = answers()
    await enqueuePullRequest('/repo', URL)
    const enqueue = vi.mocked(githubGraphql).mock.calls.find(([, query]) => query.includes('enqueuePullRequest('))
    expect(enqueue![2]).toEqual({ id: 'PR_1', head: 'abc' })
    expect(sent.some((query) => query.includes('enablePullRequestAutoMerge'))).toBe(false)
  })

  it('sets it to join once its own checks pass when GitHub will not queue it yet', async () => {
    const sent = answers({ enqueuePullRequest: 'Required status checks have not succeeded' })
    await enqueuePullRequest('/repo', URL)
    expect(sent.some((query) => query.includes('enablePullRequestAutoMerge'))).toBe(true)
  })

  it('names a missing permission clearly', async () => {
    answers({ enqueuePullRequest: 'Resource not accessible by integration' })
    await expect(enqueuePullRequest('/repo', URL)).rejects.toThrow(
      /cannot add pull requests to the merge queue of o\/r: it needs write access.*Resource not accessible/,
    )
    // The fallback refused alike is named the same way.
    answers({
      enqueuePullRequest: 'Pull request is not in a mergeable state',
      enablePullRequestAutoMerge: 'Viewer does not have permission to enable auto-merge',
    })
    await expect(enqueuePullRequest('/repo', URL)).rejects.toThrow(/cannot add pull requests to the merge queue/)
  })

  it('reads the queue entry: position and checks, merged with its commit, dropped out', async () => {
    const pr = (more: object) => ({
      state: 'OPEN',
      mergeCommit: null,
      autoMergeRequest: null,
      mergeQueueEntry: null,
      ...more,
    })
    answers({}, pr({ mergeQueueEntry: { position: 3, state: 'AWAITING_CHECKS', headCommit: { oid: 'grp' } } }))
    expect(await mergeQueueStatus('/repo', URL)).toEqual({ state: 'checking', position: 3, group: 'grp' })
    answers({}, pr({ mergeQueueEntry: { position: 1, state: 'QUEUED', headCommit: null } }))
    expect(await mergeQueueStatus('/repo', URL)).toEqual({ state: 'queued', position: 1, group: null })
    answers({}, pr({ mergeQueueEntry: { position: 1, state: 'MERGEABLE', headCommit: { oid: 'grp' } } }))
    expect((await mergeQueueStatus('/repo', URL)).state).toBe('mergeable')
    answers({}, pr({ autoMergeRequest: { enabledAt: '2026-12-01T10:00:00Z' } }))
    expect(await mergeQueueStatus('/repo', URL)).toEqual({ state: 'waiting' })
    answers({}, pr({ state: 'MERGED', mergeCommit: { oid: 'feed' } }))
    expect(await mergeQueueStatus('/repo', URL)).toEqual({ state: 'merged', commit: 'feed' })
    answers({}, pr({}))
    expect(await mergeQueueStatus('/repo', URL)).toEqual({ state: 'out' })
  })

  it('dequeues a queued pull request, and refuses once the queue merged it', async () => {
    const queued = {
      state: 'OPEN',
      mergeCommit: null,
      autoMergeRequest: null,
      mergeQueueEntry: { position: 2, state: 'QUEUED', headCommit: null },
    }
    const sent = answers({}, queued)
    await dequeuePullRequest('/repo', URL)
    expect(sent.some((query) => query.includes('dequeuePullRequest('))).toBe(true)
    answers({}, { ...queued, state: 'MERGED', mergeCommit: { oid: 'feed' }, mergeQueueEntry: null })
    await expect(dequeuePullRequest('/repo', URL)).rejects.toThrow('already merged')
  })
})
