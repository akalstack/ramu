import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pullRequestStatusOf } from '@ramu/shared/pullRequestState'
import type {
  PullRequestList,
  PullRequestListsPart,
  PullRequestSummary,
  PullRequestThread,
  RepositoryBinding,
  Task,
} from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import { PullRequestIndex } from '../src/background/pullRequestIndex'
import {
  forgeRemoteOf,
  listInvolvedElsewhere,
  listGithubPullRequestsAcross,
  listInvolvedPullRequests,
  listPullRequests,
  listRepositoryPullRequests,
  onePullRequest,
  reviewThreads,
  serviceOf,
} from '../src/workspace/forge'
import { currentBranch } from '../src/workspace/git'
import { parseForgeRemote } from '@ramu/shared/forgeRemote'
import { pullRequestRows, pullRequestStage } from '@ramu/shared/pullRequests'
import { publishRemoteUrl } from '../src/workspace/forge/github'
import { standInCheckout } from '../src/workspace/forge/standIn'

vi.mock('../src/workspace/forge', async (load) => {
  const actual = await load<typeof import('../src/workspace/forge')>()
  return {
    ForgeError: actual.ForgeError,
    forgeRemoteOf: vi.fn(async () => null),
    resolvedAccountChoice: vi.fn(async () => null),
    listGithubPullRequestsAcross: vi.fn(),
    listPullRequests: vi.fn(),
    onePullRequest: vi.fn(),
    listInvolvedPullRequests: vi.fn(),
    listInvolvedElsewhere: vi.fn(),
    listRepositoryPullRequests: vi.fn(),
    reviewThreads: vi.fn(),
    serviceOf: vi.fn(async () => 'github'),
  }
})
vi.mock('../src/workspace/forge/standIn', () => ({ standInCheckout: vi.fn() }))
vi.mock('../src/workspace/forge/azure', async (load) => ({
  ...(await load<typeof import('../src/workspace/forge/azure')>()),
  azureRepositoryOf: vi.fn(async () => null),
}))
vi.mock('../src/workspace/forge/github', async (load) => {
  const actual = await load<typeof import('../src/workspace/forge/github')>()
  return { ...actual, publishRemoteUrl: vi.fn(async () => null) }
})
vi.mock('../src/workspace/git', () => ({ currentBranch: vi.fn() }))

let db: Db, ws: Workspace, index: PullRequestIndex, changed: () => void
let tasks: Task[]
let bindings: Record<string, Partial<RepositoryBinding>>

const pr = (overrides: Partial<PullRequestSummary>): PullRequestSummary => ({
  number: 1,
  title: 'Change',
  url: 'https://github.com/o/r/pull/1',
  state: 'open',
  draft: false,
  baseBranch: 'main',
  headBranch: 'feature',
  author: 'me',
  fork: false,
  reviewDecision: null,
  checks: 'failure',
  mergeable: 'clean',
  openThreads: 0,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: 10,
  ...overrides,
})
const task = (id: string, lastActiveAt: number) => ({ id, title: id, status: 'idle', lastActiveAt }) as Task

const at = async (ms: number) => {
  vi.setSystemTime(1_000_000_000_000 + ms)
  await index.tick()
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  db = openDb(':memory:')
  ws = new Workspace(db, '/tmp/ramu-pr-index-test')
  tasks = [task('worktree', 1), task('old-shared', 2), task('new-shared', 3)]
  bindings = {
    worktree: { mode: 'worktree', taskBranch: 'feature' },
    'old-shared': { mode: 'current', taskBranch: null },
    'new-shared': { mode: 'current', taskBranch: null },
  }
  vi.spyOn(ws, 'listTasks').mockImplementation(() => tasks)
  vi.spyOn(ws, 'tasksOn').mockImplementation(() => tasks.filter((entry) => entry.status !== 'archived'))
  vi.spyOn(ws, 'listTaskBasics').mockImplementation(() => tasks)
  vi.spyOn(ws, 'listBindings').mockImplementation((id: string) => [
    { repoId: 'repo', cwd: '/repo', setupState: 'ready', ...bindings[id] } as RepositoryBinding,
  ])
  vi.spyOn(ws, 'getRepository').mockReturnValue({ id: 'repo', projectId: 'p', name: 'r', root: '/repo' })
  vi.mocked(currentBranch).mockResolvedValue('shared-branch')
  vi.mocked(listInvolvedPullRequests).mockResolvedValue([])
  vi.mocked(listInvolvedElsewhere).mockResolvedValue([])
  vi.mocked(standInCheckout).mockImplementation(async (folder, remote) => `${folder}/${remote.length}`)
  vi.mocked(listPullRequests).mockResolvedValue({
    availability: 'ready',
    viewer: 'me',
    pullRequests: [
      pr({}),
      pr({ number: 2, url: 'https://github.com/o/r/pull/2', headBranch: 'shared-branch', checks: 'success' }),
      pr({ number: 3, url: 'https://github.com/o/r/pull/3', headBranch: 'fork-branch', fork: true }),
    ],
  })
  changed = vi.fn()
  const agents = { list: () => [] } as unknown as AgentService
  index = new PullRequestIndex(ws, agents, changed, '/stand-ins')
})
afterEach(async () => {
  await index.stop()
  db.close()
  vi.useRealTimers()
})

describe('live updates', () => {
  it('reads a repository again at once when a live update names its root, and leaves other roots alone', async () => {
    await at(0)
    const reads = () => vi.mocked(listPullRequests).mock.calls.length
    const first = reads()
    await at(10_000)
    expect(reads()).toBe(first)
    await index.repositoriesChanged(['/elsewhere'])
    expect(reads()).toBe(first)
    await index.repositoriesChanged(['/repo'])
    expect(reads()).toBe(first + 1)
  })

  it('reads a repository with live updates only every ten minutes, as a safety net', async () => {
    index.liveRoot = (root) => root === '/repo'
    await at(0)
    const reads = () => vi.mocked(listPullRequests).mock.calls.length
    const first = reads()
    await at(5 * 60_000)
    expect(reads()).toBe(first)
    await at(10 * 60_000)
    expect(reads()).toBe(first + 1)
  })
})

describe('whose turn the review is', () => {
  const URL_ONE = 'https://github.com/o/r/pull/1'
  const NOW = 1_000_000_000_000
  const asked: Partial<PullRequestSummary> = {
    reviewDecision: 'changes-requested',
    changesRequestedBy: ['ana'],
    checks: 'success',
  }
  const listAs = (extra: Partial<PullRequestSummary>) =>
    vi.mocked(listPullRequests).mockResolvedValue({
      availability: 'ready',
      viewer: 'me',
      pullRequests: [pr({ ...asked, openThreads: 1, changesRequestedAt: NOW - 5_000, ...extra })],
    })
  const talk = (...authors: string[]): PullRequestThread[] => [
    {
      id: 't1',
      path: 'src/a.ts',
      line: 1,
      outdated: false,
      resolved: false,
      resolvable: true,
      comments: authors.map((author, position) => ({
        id: `c${position}`,
        author,
        bot: false,
        trusted: true,
        body: 'Text',
        createdAt: NOW - 4_000 + position,
      })),
    },
  ]
  const row = (from = index) => from.forTask(tasks[0]!)

  it('says replied on the thread’s row and in the list as soon as the replies are out, and after a restart', async () => {
    listAs({ lastReviewAt: NOW - 4_000 })
    await at(0)
    expect(row()).toMatchObject({ stage: 'changes-requested' })
    expect(row()).not.toHaveProperty('replied')
    vi.mocked(changed).mockClear()
    index.sawThreads('repo', URL_ONE, talk('ana', 'me'), NOW + 1_000, 'me')
    expect(changed).toHaveBeenCalled()
    expect(row()).toMatchObject({ stage: 'review-required', replied: ['ana'] })
    expect(index.known()[0]!.pr.answers).toMatchObject({ waiting: 0, on: ['ana'] })
    expect(index.reviewOf(URL_ONE)).toMatchObject({ reviewDecision: 'changes-requested', answers: { waiting: 0 } })
    // GitHub's list says nothing of answers: what the threads said stands.
    await at(10 * 60_000)
    expect(row()).toMatchObject({ replied: ['ana'] })
    const again = new PullRequestIndex(ws, { list: () => [] } as unknown as AgentService, () => {}, '/stand-ins')
    expect(row(again)).toMatchObject({ stage: 'review-required', replied: ['ana'] })
    await again.tick()
    expect(row(again)).toMatchObject({ stage: 'review-required', replied: ['ana'] })
    await again.stop()
  })

  it('needs the author again once someone reviews after the threads were read', async () => {
    listAs({ lastReviewAt: NOW - 4_000 })
    await at(0)
    index.sawThreads('repo', URL_ONE, talk('ana', 'me'), NOW + 1_000, 'me')
    listAs({ lastReviewAt: NOW + 60_000 })
    await at(10 * 60_000)
    expect(row()).toMatchObject({ stage: 'changes-requested' })
    expect(row()).not.toHaveProperty('replied')
  })

  it('takes a list that read the threads itself over an earlier word, but not one that began before the replies', async () => {
    const waiting = { answers: { waiting: 1, on: [] } }
    listAs(waiting)
    await at(0)
    expect(row()).toMatchObject({ stage: 'changes-requested' })
    // The list is on its way when the replies go out.
    let release = () => {}
    const list = await vi.mocked(listPullRequests)('/repo', { includeClosed: false })
    vi.mocked(listPullRequests).mockImplementationOnce(
      () => new Promise((done) => (release = () => done(structuredClone(list)))),
    )
    vi.setSystemTime(NOW + 10 * 60_000)
    const reading = index.tick()
    await vi.waitFor(() => expect(vi.mocked(listPullRequests).mock.calls.length).toBe(3))
    index.sawThreads('repo', URL_ONE, talk('ana', 'me'), NOW + 10 * 60_000 + 500, 'me')
    release()
    await reading
    expect(row()).toMatchObject({ replied: ['ana'] })
    // The reviewer comes back, and the next list says so.
    await at(20 * 60_000)
    expect(row()).toMatchObject({ stage: 'changes-requested' })
  })

  it('reads the threads again after a comment posted from Ramu, and keeps what it knew when that fails', async () => {
    listAs({})
    await at(0)
    vi.setSystemTime(NOW + 1_000)
    vi.mocked(reviewThreads).mockResolvedValue(talk('ana', 'me'))
    await index.rereadThreads('repo', '/repo', URL_ONE)
    expect(row()).toMatchObject({ replied: ['ana'] })
    vi.mocked(reviewThreads).mockRejectedValue(new Error('No network'))
    await index.rereadThreads('repo', '/repo', URL_ONE)
    expect(row()).toMatchObject({ replied: ['ana'] })
  })
})

describe('a head the files were read at', () => {
  const URL_ONE = 'https://github.com/o/r/pull/1'
  const listAt = (head: string) =>
    vi.mocked(listPullRequests).mockResolvedValue({
      availability: 'ready',
      viewer: 'me',
      pullRequests: [pr({ headCommit: head })],
    })
  const headNow = async () => {
    const list = await index.list('/repo', 'repo', { includeClosed: false, force: false })
    return list.pullRequests[0]!.headCommit
  }

  it('replaces an older one in the kept list, which is then read again', async () => {
    listAt('old')
    await at(0)
    vi.setSystemTime(1_000_000_010_000)
    expect(await headNow()).toBe('old')
    index.sawHead('repo', URL_ONE, 'new')
    expect(index.known()[0]!.pr.headCommit).toBe('new')
    listAt('new')
    const reads = vi.mocked(listPullRequests).mock.calls.length
    expect(await headNow()).toBe('new')
    expect(vi.mocked(listPullRequests).mock.calls.length).toBe(reads + 1)
  })

  it('leaves a list that already has it, or that was never read, alone', async () => {
    index.sawHead('repo', URL_ONE, 'new')
    listAt('new')
    await at(0)
    const reads = vi.mocked(listPullRequests).mock.calls.length
    index.sawHead('repo', URL_ONE, 'new')
    expect(await headNow()).toBe('new')
    expect(vi.mocked(listPullRequests).mock.calls.length).toBe(reads)
  })
})

describe('pull requests on thread rows', () => {
  it('links a worktree thread by its branch and only the latest thread in the shared checkout', async () => {
    await at(0)
    expect(index.forTask(tasks[0]!)).toMatchObject({ number: 1, stage: 'checks-failing' })
    expect(index.forTask(tasks[1]!)).toBeNull()
    expect(index.forTask(tasks[2]!)).toMatchObject({ number: 2, stage: 'review-required' })
    expect(vi.mocked(changed)).toHaveBeenCalled()
    expect(index.viewer('repo')).toBe('me')
  })

  it('lists every pull request linked to a thread, and keeps one removed by hand from linking back', async () => {
    await at(0)
    index.link('worktree', 'repo', { url: 'https://github.com/o/r/pull/9', number: 9, title: 'Other' })
    expect(index.linksOf(tasks[0]!).map((entry) => entry.number)).toEqual([1, 9])

    index.unlink('worktree', 'https://github.com/o/r/pull/1')
    await at(10 * 60_000)
    expect(index.linksOf(tasks[0]!).map((entry) => entry.number)).toEqual([9])

    index.link('worktree', 'repo', { url: 'https://github.com/o/r/pull/1', number: 1 })
    expect(index.linksOf(tasks[0]!).map((entry) => entry.number)).toEqual([9, 1])
  })

  it('shows the most urgent open pull request with a count of the others, and its checks', async () => {
    await at(0)
    expect(index.forTask(tasks[0]!)?.otherCount).toBeUndefined()
    index.link('worktree', 'repo', {
      url: 'https://github.com/o/r/pull/9',
      number: 9,
      title: 'Later',
      checks: 'success',
    })
    const row = index.forTask(tasks[0]!)
    // The failing one stays the row's, though the other was linked later.
    expect(row).toMatchObject({ number: 1, stage: 'checks-failing', otherCount: 1 })
    expect(row?.others?.map((entry) => entry.number)).toEqual([9])
    expect(index.checksOf(tasks[0]!)).toBe('failure')
    index.unlink('worktree', 'https://github.com/o/r/pull/9')
    expect(index.forTask(tasks[0]!)?.others).toBeUndefined()
  })

  it('says on the thread’s row how a merge that was asked for stands, whoever holds it', async () => {
    await at(0)
    const url = 'https://github.com/o/r/pull/9'
    const link = (extra: object = {}) =>
      index.link('worktree', 'repo', { url, number: 9, title: 'Later', checks: 'pending', ...extra })
    link()
    const merging = () =>
      [index.forTask(tasks[0]!)!, ...index.forTask(tasks[0]!)!.others!].find((row) => row.url === url)?.merging
    expect(merging()).toBeUndefined()
    // Held by Ramu itself, on a service with no merge queue of its own.
    index.heldMerge = (asked) => (asked === url ? { state: 'waiting' } : null)
    expect(merging()).toBe('auto')
    index.heldMerge = () => ({ state: 'failed' })
    expect(merging()).toBe('refused')
    link({ merging: 'queued' })
    expect(merging()).toBe('queued')
    link({ state: 'merged' })
    expect(merging()).toBeUndefined()
  })

  it('gives a thread’s merged pull requests with the head each had, in one repository', async () => {
    await at(0)
    const url = 'https://github.com/o/r/pull/9'
    index.link('worktree', 'repo', { url, number: 9, state: 'merged', headCommit: 'abc' })
    expect(index.mergedOf('worktree', 'repo')).toEqual([{ url, number: 9, headCommit: 'abc' }])
    expect(index.mergedOf('worktree', 'elsewhere')).toEqual([])
  })

  it('keeps a link after the branch moves on, with its last-known state refreshed by later looks', async () => {
    await at(0)
    vi.mocked(currentBranch).mockResolvedValue('main')
    vi.mocked(listPullRequests).mockResolvedValue({
      availability: 'ready',
      viewer: 'me',
      pullRequests: [
        pr({ state: 'merged', checks: 'success' }),
        pr({ number: 2, url: 'https://github.com/o/r/pull/2', headBranch: 'shared-branch', state: 'merged' }),
      ],
    })
    await at(10 * 60_000)
    expect(index.forTask(tasks[2]!)).toMatchObject({ number: 2, state: 'merged', stage: 'merged' })
    expect(index.forTask(tasks[0]!)).toMatchObject({ stage: 'merged' })
  })

  it('looks less often while no app is connected and catches up once one is', async () => {
    let watched = false
    index.watched = () => watched
    await at(0)
    await at(3 * 60_000)
    expect(listPullRequests).toHaveBeenCalledTimes(1)
    watched = true
    await at(3 * 60_000 + 5_000)
    expect(listPullRequests).toHaveBeenCalledTimes(2)
    watched = false
    await at(9 * 60_000)
    expect(listPullRequests).toHaveBeenCalledTimes(3)
  })

  it('names a reviewer whose approval the next look no longer has, until they answer again', async () => {
    const waiting = { approvals: 1, from: [], codeOwner: false, conversations: 0, changesBy: [], queue: false }
    const look = (overrides: Partial<PullRequestSummary>) =>
      vi.mocked(listPullRequests).mockResolvedValue({
        availability: 'ready',
        viewer: 'me',
        pullRequests: [pr({ checks: 'success', ...overrides })],
      })
    look({ approvedBy: ['ana'], waiting })
    await at(0)
    expect(index.waitingOf('worktree', 'https://github.com/o/r/pull/1')?.dismissed).toBeUndefined()
    look({ approvedBy: [], waiting: { ...waiting, approvals: 2 } })
    await at(10 * 60_000)
    expect(index.waitingOf('worktree', 'https://github.com/o/r/pull/1')?.dismissed).toEqual(['ana'])
    await at(20 * 60_000)
    expect(index.waitingOf('worktree', 'https://github.com/o/r/pull/1')?.dismissed).toEqual(['ana'])
    look({ approvedBy: ['Ana'], waiting })
    await at(30 * 60_000)
    expect(index.waitingOf('worktree', 'https://github.com/o/r/pull/1')?.dismissed).toBeUndefined()
  })

  it('does not ask again before the list is stale, and backs off when the service is unavailable', async () => {
    await at(0)
    await at(30_000)
    expect(listPullRequests).toHaveBeenCalledTimes(1)
    index.invalidate('repo')
    vi.mocked(listPullRequests).mockResolvedValue({ availability: 'signed-out', viewer: null, pullRequests: [] })
    await at(31_000)
    await at(5 * 60_000)
    expect(listPullRequests).toHaveBeenCalledTimes(2)
  })

  it('reads only the open ones for the open view, and answers both views from a read that has the closed ones', async () => {
    const ask = (includeClosed: boolean, force = false) => index.list('/repo', 'repo', { includeClosed, force })
    await Promise.all([ask(false), ask(false)])
    expect(vi.mocked(listPullRequests).mock.calls.map(([, options]) => options.includeClosed)).toEqual([false])
    await Promise.all([ask(true), ask(true), ask(false)])
    await ask(true)
    expect(listPullRequests).toHaveBeenCalledTimes(2)
    await ask(true, true)
    expect(listPullRequests).toHaveBeenCalledTimes(3)
  })

  it('reads how a thread’s pull request ended once it leaves the open list', async () => {
    await at(0)
    vi.mocked(listPullRequests).mockImplementation(async (_cwd, { includeClosed }) => ({
      availability: 'ready',
      viewer: 'me',
      pullRequests: includeClosed ? [pr({ state: 'merged' })] : [],
    }))
    await index.list('/repo', 'repo', { includeClosed: false, force: true })
    await vi.waitFor(() => expect(index.forTask(tasks[0]!)?.state).toBe('merged'))
  })

  it('never keeps or answers with a list read before a change made meanwhile', async () => {
    const answers: ((list: PullRequestSummary[]) => void)[] = []
    vi.mocked(listPullRequests).mockImplementation(
      () =>
        new Promise((resolve) =>
          answers.push((pullRequests) => resolve({ availability: 'ready', viewer: 'me', pullRequests })),
        ),
    )
    const before = index.list('/repo', 'repo', { includeClosed: false, force: true })
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    index.invalidate('repo')
    const after = index.list('/repo', 'repo', { includeClosed: false, force: false })
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    answers[0]!([pr({ title: 'Old' })])
    // The first asker's answer looked before the change, so it looks once more.
    await vi.waitFor(() => expect(answers).toHaveLength(3))
    answers[1]!([pr({ title: 'New' })])
    answers[2]!([pr({ title: 'New' })])
    expect((await after).pullRequests[0]!.title).toBe('New')
    expect((await before).pullRequests[0]!.title).toBe('New')
  })

  it('shows replies ready when drafts wait for the person', async () => {
    await at(0)
    index.drafts = () => [
      {
        kind: 'replies',
        id: 'b',
        url: 'https://github.com/o/r/pull/1',
        number: 1,
        repoId: 'repo',
        branch: 'feature',
        sessionId: 's',
        threads: [],
        drafts: [
          { threadId: 't', outcome: 'question', reply: 'Which one?', commit: null },
          { threadId: 'u', outcome: 'fixed', reply: 'Fixed.', commit: 'abc' },
          { threadId: 'v', outcome: 'skipped', reply: '', commit: null },
        ],
        reviewers: [],
        createdAt: 1,
      },
    ]
    // The row leads with what is prepared: the replies still to send, not the skipped one.
    expect(index.forTask(tasks[0]!)).toMatchObject({
      stage: 'replies-ready',
      prepared: { kind: 'replies', count: 2 },
    })
  })

  it('reads the saved drafts once for all of a thread its pull requests', async () => {
    await at(0)
    for (const number of [2, 3])
      index.link('worktree', 'repo', { number, url: `https://github.com/o/r/pull/${number}` })
    index.drafts = vi.fn(() => [])
    expect(index.linksOf(tasks[0]!).length).toBeGreaterThan(1)
    expect(index.drafts).toHaveBeenCalledTimes(1)
  })

  it('tracks reviewer stages separately from author threads across drafting, sending and author pushes', async () => {
    const waiting = { approvals: 1, from: ['me'], codeOwner: false, conversations: 0, changesBy: [], queue: false }
    vi.mocked(listPullRequests).mockResolvedValue({
      availability: 'ready',
      viewer: 'me',
      pullRequests: [
        pr({
          number: 1,
          headBranch: 'feature',
          group: 'mine',
          checks: 'success',
          reviewDecision: 'review-required',
          waiting,
        }),
        pr({
          number: 2,
          url: 'https://github.com/o/r/pull/2',
          headBranch: 'shared-branch',
          group: 'review',
          author: 'alice',
          headCommit: 'commit-1',
          checks: 'success',
          reviewDecision: 'review-required',
          waiting,
        }),
      ],
    })
    await at(0)

    // Author thread keeps Waiting on review (no reviewStage) and preserves waiting.
    const authorPr = index.forTask(tasks[0]!)
    expect(authorPr).toMatchObject({ number: 1, stage: 'review-required', role: 'author', waiting })
    expect(authorPr?.reviewStage).toBeUndefined()

    // Review thread starts in Reviewing and drops author-side waiting.
    const reviewTask = tasks[2]!
    expect(index.forTask(reviewTask)).toMatchObject({
      number: 2,
      stage: 'review-required',
      role: 'reviewer',
      reviewStage: 'reviewing',
    })
    expect(index.forTask(reviewTask)?.waiting).toBeUndefined()

    // Sending a comment-only review moves it to Review sent.
    index.recordReview('https://github.com/o/r/pull/2', { verdict: 'comment', taskId: reviewTask.id })
    expect(index.forTask(reviewTask)?.reviewStage).toBe('review-sent')

    // Approving or requesting changes shows the submitted decision.
    index.recordReview('https://github.com/o/r/pull/2', { verdict: 'approve', taskId: reviewTask.id })
    expect(index.forTask(reviewTask)?.reviewStage).toBe('approved')

    index.recordReview('https://github.com/o/r/pull/2', { verdict: 'request-changes', taskId: reviewTask.id })
    expect(index.forTask(reviewTask)?.reviewStage).toBe('changes-requested')

    // When the author pushes a new commit, comparing headCommit with reviewedCommit shows Updated since your review.
    vi.mocked(listPullRequests).mockResolvedValue({
      availability: 'ready',
      viewer: 'me',
      pullRequests: [
        pr({
          number: 2,
          url: 'https://github.com/o/r/pull/2',
          headBranch: 'shared-branch',
          group: 'review',
          author: 'alice',
          headCommit: 'commit-2',
          checks: 'success',
          reviewDecision: 'review-required',
        }),
      ],
    })
    await at(10 * 60_000)
    expect(index.forTask(reviewTask)?.reviewStage).toBe('updated-since-review')

    // Once merged, the terminal Merged stage replaces reviewStage.
    vi.mocked(listPullRequests).mockResolvedValue({
      availability: 'ready',
      viewer: 'me',
      pullRequests: [
        pr({
          number: 2,
          url: 'https://github.com/o/r/pull/2',
          headBranch: 'shared-branch',
          group: 'review',
          author: 'alice',
          state: 'merged',
        }),
      ],
    })
    await at(20 * 60_000)
    expect(index.forTask(reviewTask)).toMatchObject({ state: 'merged', stage: 'merged' })
    expect(index.forTask(reviewTask)?.reviewStage).toBeUndefined()
  })
})

/** This repository's own checkout: the page lists only folders with Git. */
const CHECKOUT = fileURLToPath(new URL('../../..', import.meta.url))

describe('the Pull requests page', () => {
  beforeEach(() => {
    vi.spyOn(ws, 'listProjects').mockReturnValue([
      { id: 'p', name: 'Shop' },
      { id: 'q', name: 'Shop again' },
      { id: 'no-project', name: 'No project' },
    ] as ReturnType<Workspace['listProjects']>)
    vi.spyOn(ws, 'listRepositories').mockImplementation((projectId: string) =>
      projectId === 'no-project' ? [] : [{ id: `repo-${projectId}`, projectId, name: 'r', root: CHECKOUT }],
    )
  })

  it('lists every project repository once, with the threads on each pull request', async () => {
    await at(0)
    const pages = await index.overview({ includeClosed: false, force: true })
    expect(pages.map((entry) => entry.projectName)).toEqual(['Shop', 'Shop again'])
    // The same remote reached from two projects shows its pull requests only under the first.
    expect(pages[0]!.pullRequests.map((entry) => entry.number)).toEqual([1, 2, 3])
    expect(pages[1]!.pullRequests).toEqual([])
    expect(pages[0]!.threads?.['https://github.com/o/r/pull/1']).toEqual([{ taskId: 'worktree', title: 'worktree' }])
  })

  it('says when a thread or a re-run is at what is broken, and asks only about what is', async () => {
    await at(0)
    index.handled = vi.fn(() => true)
    const handled = async () => (await index.overview({ includeClosed: false, force: false }))[0]!.local
    expect(await handled()).toEqual({
      'https://github.com/o/r/pull/1': expect.objectContaining({ handled: true }),
      'https://github.com/o/r/pull/3': expect.objectContaining({ handled: true }),
    })
    index.handled = () => false
    expect(await handled()).toEqual({})
  })

  it('reads the page once for everyone asking while it is read', async () => {
    vi.mocked(listPullRequests).mockClear()
    const together = await Promise.all([
      index.overview({ includeClosed: false, force: true }),
      index.overview({ includeClosed: false, force: true }),
      index.overview({ includeClosed: false, force: false }),
    ])
    expect(new Set(together).size).toBe(1)
    // One read per repository, not one per caller.
    expect(listPullRequests).toHaveBeenCalledTimes(2)
    // A refresh asked for after that one finished reads again.
    await index.overview({ includeClosed: false, force: true })
    expect(listPullRequests).toHaveBeenCalledTimes(4)
  })

  it('keeps the other repositories when one cannot be read', async () => {
    vi.mocked(listPullRequests)
      .mockRejectedValueOnce(new Error('gh: not signed in'))
      .mockResolvedValue({ availability: 'ready', viewer: 'me', pullRequests: [pr({})] })
    const pages = await index.overview({ includeClosed: false, force: true })
    expect(pages.map((entry) => entry.error ?? null)).toEqual(['gh: not signed in', null])
    expect(pages[1]!.pullRequests).toHaveLength(1)
  })

  it('keeps the last loaded pull requests and pagination cursors when a refresh is rate limited', async () => {
    const cursor = { state: 'open' as const, before: 10, seen: [1], delivered: 50, token: null }
    vi.mocked(listPullRequests).mockResolvedValue({
      availability: 'ready',
      viewer: 'me',
      pullRequests: [pr({})],
      more: { open: cursor },
    })
    const initial = await index.overview({ includeClosed: false, force: true })
    expect(initial[0]!.pullRequests).toHaveLength(1)
    expect(initial[0]!.more?.open).toEqual(cursor)

    vi.mocked(listPullRequests).mockRejectedValue(new Error('HTTP 429: API rate limit already exceeded for user ID 1.'))
    const limited = await index.overview({ includeClosed: false, force: true })
    expect(limited[0]!.pullRequests).toHaveLength(1)
    expect(limited[0]!.more?.open).toEqual(cursor)
    expect(limited[0]!.error).toMatch(/rate limit/i)
    expect(limited[0]!.retryAt).toBeGreaterThan(Date.now())

    // Subsequent non-forced overview during backoff returns cached rows without calling GitHub again.
    vi.mocked(listPullRequests).mockClear()
    const held = await index.overview({ includeClosed: false, force: false })
    expect(listPullRequests).not.toHaveBeenCalled()
    expect(held[0]!.pullRequests).toHaveLength(1)
    expect(held[0]!.more?.open).toEqual(cursor)
    expect(held[0]!.retryAt).toBeGreaterThan(Date.now())
  })
})

describe('pull requests elsewhere', () => {
  beforeEach(() => {
    vi.spyOn(ws, 'listProjects').mockReturnValue([{ id: 'p', name: 'Shop' }] as ReturnType<Workspace['listProjects']>)
    vi.spyOn(ws, 'listRepositories').mockReturnValue([{ id: 'repo-p', projectId: 'p', name: 'r', root: CHECKOUT }])
  })

  it('adds the open pull requests that involve the account in repositories no project holds, once', async () => {
    vi.mocked(listInvolvedPullRequests).mockResolvedValue([
      // Already listed under the project: not repeated.
      { viewer: 'me', repository: 'o/r', pr: pr({}) },
      { viewer: 'me', repository: 'friend/site', pr: pr({ number: 7, url: 'https://github.com/friend/site/pull/7' }) },
    ])
    const pages = await index.overview({ includeClosed: false, force: true })
    expect(pages.map((entry) => [entry.repoName, entry.outside ?? false, entry.pullRequests.length])).toEqual([
      ['r', false, 3],
      ['friend/site', true, 1],
    ])
    expect(listInvolvedPullRequests).toHaveBeenCalledTimes(1)
    // The merged and closed list stays to the projects' own repositories.
    vi.mocked(listInvolvedPullRequests).mockClear()
    await index.overview({ includeClosed: true, force: false })
    expect(listInvolvedPullRequests).not.toHaveBeenCalled()
  })

  it('starts a refresh’s account search beside the repositories and asks each account only once', async () => {
    await index.overview({ includeClosed: false, force: true })
    vi.mocked(listInvolvedPullRequests).mockClear()
    const order: string[] = []
    vi.mocked(listInvolvedPullRequests).mockImplementation(async () => {
      order.push('search')
      return []
    })
    const listed = await vi.mocked(listPullRequests).getMockImplementation()!('/repo', { includeClosed: false })
    vi.mocked(listPullRequests).mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      order.push('repository read')
      return listed
    })
    await index.overview({ includeClosed: false, force: true })
    expect(order).toEqual(['search', 'repository read'])
  })

  it('reads a repository in no project through the checkout whose account found it', async () => {
    const elsewhere = pr({ number: 7, url: 'https://github.com/friend/site/pull/7', group: 'review' })
    vi.mocked(listInvolvedPullRequests).mockResolvedValue([{ viewer: 'me', repository: 'friend/site', pr: elsewhere }])
    vi.mocked(listRepositoryPullRequests).mockResolvedValue({
      availability: 'ready',
      viewer: 'me',
      pullRequests: [elsewhere],
    })
    // A host that has not listed the page yet searches before answering.
    expect(await index.outsideRoot('outside:Friend/Site')).toBe(CHECKOUT)
    expect(await index.outsideRoot('outside:someone/else')).toBeNull()
    vi.mocked(listPullRequests).mockClear()
    const list = await index.list(CHECKOUT, 'outside:friend/site', { includeClosed: false, force: false })
    expect(list.pullRequests.map((entry) => entry.url)).toEqual([elsewhere.url])
    expect(listRepositoryPullRequests).toHaveBeenCalledWith(CHECKOUT, 'friend/site')
    expect(listPullRequests).not.toHaveBeenCalled()
    // Served from the cache until forced, and still found after the search stops listing it, as once it is merged.
    await index.list(CHECKOUT, 'outside:friend/site', { includeClosed: true, force: false })
    expect(listRepositoryPullRequests).toHaveBeenCalledTimes(1)
    vi.mocked(listInvolvedPullRequests).mockResolvedValue([])
    await index.overview({ includeClosed: false, force: true })
    expect(await index.outsideRoot('outside:friend/site')).toBe(CHECKOUT)
  })

  it('lists pull requests on GitLab, Bitbucket and Azure DevOps with no project on that service', async () => {
    const remote = 'https://gitlab.com/team/apps/site.git'
    const mr = pr({ number: 4, url: 'https://gitlab.com/team/apps/site/-/merge_requests/4', group: 'review' })
    vi.mocked(listInvolvedElsewhere).mockResolvedValue([
      { service: 'gitlab', origin: 'gitlab.com', repository: 'team/apps/site', remote, viewer: 'me', pr: mr },
      {
        service: 'bitbucket',
        origin: 'bitbucket.org',
        repository: 'ws/api',
        remote: 'https://bitbucket.org/ws/api.git',
        viewer: 'Me',
        pr: pr({ number: 9, url: 'https://bitbucket.org/ws/api/pull-requests/9' }),
      },
    ])
    const pages = await index.overview({ includeClosed: false, force: true })
    expect(pages.map((entry) => [entry.repoId, entry.service ?? 'github', entry.outside ?? false])).toEqual([
      ['repo-p', 'github', false],
      ['outside:gitlab@gitlab.com/team/apps/site', 'gitlab', true],
      ['outside:bitbucket@bitbucket.org/ws/api', 'bitbucket', true],
    ])
    // Calls for it run in a stand-in checkout whose remote is the repository; one no search listed has none.
    const repoId = 'outside:gitlab@gitlab.com/team/apps/site'
    const root = await index.outsideRoot(repoId)
    expect(standInCheckout).toHaveBeenCalledWith('/stand-ins', remote)
    expect(await index.outsideRoot('outside:gitlab@gitlab.com/team/apps/other')).toBeNull()
    vi.mocked(listPullRequests).mockResolvedValue({
      availability: 'ready',
      service: 'gitlab',
      viewer: 'me',
      pullRequests: [mr],
    })
    const list = await index.list(root!, repoId, { includeClosed: true, force: true })
    expect(list.pullRequests).toEqual([mr])
    expect(listPullRequests).toHaveBeenLastCalledWith(root, { includeClosed: true })
    expect(listRepositoryPullRequests).not.toHaveBeenCalled()
  })

  it('keeps the page when the search elsewhere fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(listInvolvedPullRequests).mockRejectedValue(new Error('rate limited'))
    const pages = await index.overview({ includeClosed: false, force: true })
    expect(pages.map((entry) => entry.repoName)).toEqual(['r'])
  })
})

describe('the page as it arrives', () => {
  const list = (number: number) => ({
    availability: 'ready' as const,
    viewer: 'me',
    pullRequests: [pr({ number, url: `https://github.com/o/r/pull/${number}` })],
  })
  /** Follows the page to its end, noting what each part brought. */
  const follow = async (onPart: (part: PullRequestListsPart) => void) => {
    let after: string | null = null
    do {
      const part: PullRequestListsPart = await index.overviewPart({ includeClosed: false, force: !after, after })
      onPart(part)
      after = part.next
    } while (after)
  }
  let roots: string[]
  beforeEach(() => {
    roots = [CHECKOUT, `${CHECKOUT}/.`]
    vi.spyOn(ws, 'listProjects').mockReturnValue([{ id: 'p', name: 'Shop' }] as ReturnType<Workspace['listProjects']>)
    vi.spyOn(ws, 'listRepositories').mockReturnValue(
      roots.map((root, at) => ({ id: `repo-${at}`, projectId: 'p', name: `r${at}`, root })),
    )
  })

  it('shows each repository when it answers, naming the ones still being read', async () => {
    let answerSlow = () => {}
    vi.mocked(listPullRequests).mockImplementation(async (cwd) => {
      if (cwd === roots[0]) await new Promise<void>((resolve) => (answerSlow = resolve))
      return list(cwd === roots[0] ? 1 : 2)
    })
    const parts: PullRequestListsPart[] = []
    await follow((part) => {
      parts.push(part)
      if (part.repositories.some((entry) => entry.repoId === 'repo-1' && !entry.reading)) answerSlow()
    })
    // The slow repository is listed first, and held up neither the other one nor its own name.
    expect(parts[0]!.order).toEqual(['repo-0', 'repo-1'])
    const slow = parts.findIndex((part) =>
      part.repositories.some((entry) => entry.repoId === 'repo-0' && !entry.reading),
    )
    const quick = parts.findIndex((part) =>
      part.repositories.some((entry) => entry.repoId === 'repo-1' && !entry.reading),
    )
    expect(quick).toBeLessThan(slow)
    expect(listPullRequests).toHaveBeenCalledTimes(2)
  })

  it('shows what was kept, then rows, then their details', async () => {
    await index.overview({ includeClosed: false, force: true })
    let finish = () => {}
    const fresh = list(9)
    vi.mocked(listPullRequests).mockImplementation(async (_cwd, { onRows }) => {
      onRows?.({ ...fresh, pullRequests: [{ ...fresh.pullRequests[0]!, checks: null }] })
      await new Promise<void>((resolve) => (finish = resolve))
      return fresh
    })
    roots.pop()
    vi.mocked(ws.listRepositories).mockReturnValue([{ id: 'repo-0', projectId: 'p', name: 'r', root: CHECKOUT }])
    const checks: unknown[] = []
    await follow((part) => {
      for (const entry of part.repositories) checks.push([entry.reading ?? false, entry.pullRequests[0]!.checks])
      finish()
    })
    expect(checks).toEqual([
      [true, null],
      [false, 'failure'],
    ])
  })

  it('answers for a repository found elsewhere without waiting for a slow one here', async () => {
    vi.mocked(listPullRequests).mockImplementation((cwd) =>
      cwd === roots[0] ? new Promise(() => {}) : Promise.resolve(list(2)),
    )
    vi.mocked(listInvolvedPullRequests).mockResolvedValue([
      { viewer: 'me', repository: 'friend/site', pr: pr({ number: 7, url: 'https://github.com/friend/site/pull/7' }) },
    ])
    expect(await index.outsideRoot('outside:friend/site')).toBe(roots[1])
  })
})

it('makes the kept lists due and tells the apps when pull requests or accounts changed, and when a thread links one', async () => {
  await at(0)
  const told = vi.fn()
  index.onAnnounced = told
  const reads = () => vi.mocked(listPullRequests).mock.calls.length
  const look = () => index.list('/repo', 'repo', { includeClosed: false, force: false })
  await look()
  const before = reads()
  await look()
  expect(reads()).toBe(before)
  index.announce()
  expect(told).toHaveBeenCalledTimes(1)
  await look()
  expect(reads()).toBe(before + 1)
  const linked = { url: 'https://github.com/o/r/pull/50', number: 50 }
  index.link('worktree', 'repo', linked)
  expect(told).toHaveBeenCalledTimes(2)
  // Seen again, it is no news.
  index.link('worktree', 'repo', linked)
  expect(told).toHaveBeenCalledTimes(2)
})

describe('reading a thread’s open pull requests again', () => {
  const one = (found: Partial<PullRequestSummary>) => ({
    availability: 'ready' as const,
    viewer: 'me',
    pullRequests: [pr(found)],
  })

  it('sees one that landed without Ramu, and leaves one it cannot read as it was', async () => {
    await at(0)
    expect(index.forTask(tasks[0]!)?.state).toBe('open')
    vi.mocked(onePullRequest).mockRejectedValueOnce(new Error('offline'))
    await index.rereadOpen('worktree')
    expect(index.forTask(tasks[0]!)?.state).toBe('open')
    vi.mocked(onePullRequest).mockResolvedValueOnce(one({ state: 'merged' }))
    await index.rereadOpen('worktree')
    expect(onePullRequest).toHaveBeenLastCalledWith('/repo', 'https://github.com/o/r/pull/1')
    expect(index.forTask(tasks[0]!)?.state).toBe('merged')
    // Nothing of it is open now, so nothing is asked.
    await index.rereadOpen('worktree')
    expect(onePullRequest).toHaveBeenCalledTimes(2)
  })
})

describe('one answer about a pull request everywhere', () => {
  const url = 'https://bitbucket.org/ws/api/pull-requests/9'
  const ready = pr({ number: 9, url, checks: 'success', headCommit: 'c1' })
  const asked = { ...ready, requestedReviewers: ['noah'], updatedAt: 20 }
  const found = (row: PullRequestSummary) => ({
    service: 'bitbucket' as const,
    origin: 'bitbucket.org',
    repository: 'ws/api',
    remote: 'https://bitbucket.org/ws/api.git',
    viewer: 'me',
    pr: row,
  })
  const only = (...pullRequests: PullRequestSummary[]) => ({
    availability: 'ready' as const,
    viewer: 'me',
    pullRequests,
  })
  const rowOf = async (force = false) =>
    (await index.overview({ includeClosed: false, force }))
      .flatMap((entry) => entry.pullRequests)
      .find((row) => row.url === url)
  const badge = (row: PullRequestSummary | undefined) =>
    row && pullRequestStatusOf({ pr: row, stage: pullRequestStage(row) })
  beforeEach(() => {
    vi.setSystemTime(1_000_000_000_000)
    vi.spyOn(ws, 'listProjects').mockReturnValue([{ id: 'p', name: 'Shop' }] as ReturnType<Workspace['listProjects']>)
    vi.spyOn(ws, 'listRepositories').mockReturnValue([{ id: 'repo', projectId: 'p', name: 'r', root: CHECKOUT }])
  })

  it('says a reviewer was asked on the list as soon as the page has read it, with no read of the list', async () => {
    vi.mocked(listPullRequests).mockResolvedValue(only(ready))
    index.link('worktree', 'repo', { url, number: 9, title: 'Change' })
    expect(badge(await rowOf(true))).toMatchObject({ key: 'ready' })
    const reads = vi.mocked(listPullRequests).mock.calls.length
    vi.setSystemTime(1_000_000_010_000)
    vi.mocked(onePullRequest).mockResolvedValue(only(asked))
    await index.one('/repo', url)
    expect(badge(await rowOf())).toMatchObject({ key: 'waiting', badge: { label: 'Waiting on review' } })
    expect(index.forTask(tasks[0]!)).toMatchObject({ stage: 'review-required' })
    expect(vi.mocked(listPullRequests).mock.calls).toHaveLength(reads)
  })

  it('does so for a row an account search found', async () => {
    vi.mocked(listInvolvedElsewhere).mockResolvedValue([found(ready)])
    expect(badge(await rowOf(true))).toMatchObject({ key: 'ready' })
    vi.setSystemTime(1_000_000_010_000)
    vi.mocked(onePullRequest).mockResolvedValue(only(asked))
    await index.one('/repo', url)
    expect(badge(await rowOf())).toMatchObject({ key: 'waiting' })
  })

  it('never takes an older read over a newer one', async () => {
    let answer = (_list: ReturnType<typeof only>) => {}
    vi.mocked(listPullRequests).mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    const listing = index.list('/repo', 'repo', { includeClosed: false, force: true })
    vi.setSystemTime(1_000_000_010_000)
    vi.mocked(onePullRequest).mockResolvedValue(only(asked))
    await index.one('/repo', url)
    // The list was asked for first and answers last.
    answer(only(ready))
    expect((await listing).pullRequests[0]!.requestedReviewers).toEqual(['noah'])
  })

  it('reads the row again after somebody was asked or taken off, and tells the apps only when it changed', async () => {
    vi.mocked(listPullRequests).mockResolvedValue(only(ready))
    await rowOf(true)
    const told = vi.fn()
    index.onAnnounced = told
    vi.setSystemTime(1_000_000_010_000)
    vi.mocked(onePullRequest).mockResolvedValue(only(ready))
    await index.reread('/repo', url)
    expect(told).not.toHaveBeenCalled()
    vi.setSystemTime(1_000_000_020_000)
    vi.mocked(onePullRequest).mockResolvedValue(only(asked))
    await index.reread('/repo', url)
    expect(told).toHaveBeenCalledTimes(1)
    expect(badge(await rowOf())).toMatchObject({ key: 'waiting' })
  })

  describe('in an entry with several repositories', () => {
    let root: string
    const list = (api: PullRequestList) =>
      vi.mocked(listPullRequests).mockImplementation(async (cwd) => (basename(cwd) === 'api' ? api : only()))
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'ramu-pr-entry-'))
      const entry = ['web', 'api'].map((name) => ({ id: name, projectId: 'p', name, root: join(root, name) }))
      for (const repo of entry) mkdirSync(join(repo.root, '.git'), { recursive: true })
      vi.spyOn(ws, 'listProjects').mockReturnValue([{ id: 'p', name: 'shop' }] as never)
      vi.spyOn(ws, 'listRepositories').mockReturnValue(entry)
      vi.mocked(publishRemoteUrl).mockImplementation(async (cwd) => `git@bitbucket.org:ws/${basename(cwd)}.git`)
      vi.mocked(listInvolvedElsewhere).mockResolvedValue([found(ready)])
    })
    afterEach(() => rmSync(root, { recursive: true, force: true }))

    it('keeps a pull request its repository has not listed yet with that repository', async () => {
      list(only())
      const pages = await index.overview({ includeClosed: false, force: true })
      expect(pages.map((page) => [page.repoId, !!page.outside, page.pullRequests.length])).toEqual([
        ['web', false, 0],
        ['api', false, 1],
      ])
    })

    it('names the project when its own account cannot read the repository', async () => {
      list({ availability: 'signed-out', viewer: null, pullRequests: [] } as PullRequestList)
      const pages = await index.overview({ includeClosed: false, force: true })
      expect(pages.at(-1)).toMatchObject({ outside: true, heldBy: 'shop', pullRequests: [{ url }] })
      expect(pages.find((page) => page.repoId === 'api')!.pullRequests).toEqual([])
    })

    it('never asks GitHub about checkouts on another service, and keeps their rows on that service', async () => {
      vi.mocked(serviceOf).mockResolvedValue('bitbucket')
      vi.mocked(forgeRemoteOf).mockImplementation(async (cwd) => parseForgeRemote((await publishRemoteUrl(cwd))!))
      // GitHub answers a search for repositories it does not have as if they had no pull requests.
      vi.mocked(listGithubPullRequestsAcross).mockImplementation(
        async (_cwd, slugs) =>
          new Map(slugs.map((slug) => [slug, { ...only(), service: 'github' as const, pullRequests: [] }])),
      )
      list({ ...only(), service: 'bitbucket' })
      const pages = await index.overview({ includeClosed: false, force: true })
      expect(listGithubPullRequestsAcross).not.toHaveBeenCalled()
      expect(pages.find((page) => page.repoId === 'api')).toMatchObject({ service: 'bitbucket' })
      expect(pullRequestRows(pages).map((row) => [row.pr.url, row.service])).toEqual([[url, 'bitbucket']])
    })

    it('leaves a pull request out of a checkout with the same owner and name on another server', async () => {
      vi.mocked(publishRemoteUrl).mockImplementation(async (cwd) => `git@git.example.com:ws/${basename(cwd)}.git`)
      list(only())
      const pages = await index.overview({ includeClosed: false, force: true })
      expect(pages.find((page) => page.repoId === 'api')!.pullRequests).toEqual([])
      expect(pages.at(-1)).toMatchObject({ outside: true, service: 'bitbucket', pullRequests: [{ url }] })
      expect(pages.at(-1)).not.toHaveProperty('heldBy')
    })

    it('says which service a repository is on when its list could not be read', async () => {
      vi.mocked(serviceOf).mockResolvedValue('bitbucket')
      vi.mocked(listPullRequests).mockRejectedValue(new Error('Bitbucket answered 503. Try again in a moment.'))
      vi.mocked(listInvolvedElsewhere).mockResolvedValue([])
      const pages = await index.overview({ includeClosed: false, force: true })
      expect(pages.map((page) => [page.repoId, page.service, !!page.error])).toEqual([
        ['web', 'bitbucket', true],
        ['api', 'bitbucket', true],
      ])
    })
  })
})
