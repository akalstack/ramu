import { PullRequestReader } from '../src/background/pullRequestReader'
import { folderOf } from '../src/workspace/forge/mergeBase'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentSessionInfo, PullRequestInfo, PullRequestThread } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import {
  MAX_READS_PER_POLL,
  MAX_REVIEW_ROUNDS_PER_DAY,
  PullRequestWatchService,
  REVIEW_PUSH_QUIET_MS,
  REVIEW_QUIET_MS,
} from '../src/background/pullRequestWatches'
import { commitBranchInfo, currentBranch, git, headOid, publishedBranch, pushedBranches } from '../src/workspace/git'
import {
  commitChecks,
  commitChecksFeedback,
  mergeQueueRemoval,
  noVerdictChecks,
  pullRequestConflicts,
  pullRequestFeedback,
  pullRequestMarks,
  pullRequestStatus,
  resolvedAccountChoice,
  reviewThreads,
} from '../src/workspace/forge'

vi.mock('../src/workspace/git', () => ({
  currentBranch: vi.fn(),
  commitBranchInfo: vi.fn(),
  headOid: vi.fn(),
  publishedBranch: vi.fn(),
  pushedBranches: vi.fn(),
  git: vi.fn(),
}))
vi.mock('../src/workspace/forge/mergeBase', () => ({ folderOf: vi.fn(async () => null) }))
vi.mock('../src/workspace/forge', () => ({
  pullRequestMarks: vi.fn(),
  commitChecks: vi.fn(),
  commitChecksFeedback: vi.fn(),
  listPullRequests: vi.fn(),
  mergeQueueRemoval: vi.fn(async () => null),
  noVerdictChecks: vi.fn(async () => []),
  pullRequestConflicts: vi.fn(async () => false),
  pullRequestFeedback: vi.fn(),
  pullRequestStatus: vi.fn(),
  resolvedConnectionId: vi.fn(async () => null),
  resolvedAccountChoice: vi.fn(async () => null),
  reviewThreads: vi.fn(async () => []),
}))

let db: Db, ws: Workspace, service: PullRequestWatchService
let session: AgentSessionInfo
let goal: { status: string } | null
let archived: boolean, paused: boolean, gone: boolean
let pr: PullRequestInfo
let enqueue: ReturnType<typeof vi.fn>
let removeQueued: ReturnType<typeof vi.fn>
let agents: AgentService
let threads: PullRequestThread[]
const comment = (id: string, author: string, trusted = true) => ({
  id,
  author,
  bot: false,
  trusted,
  body: `Comment ${id}`,
  createdAt: 1,
})
const thread = (id: string, comments: ReturnType<typeof comment>[], resolved = false): PullRequestThread => ({
  id,
  path: 'src/a.ts',
  line: 3,
  outdated: false,
  resolved,
  resolvable: true,
  comments,
})
const queued = () => ws.getAppState<unknown[]>('test-queue', [])
const createService = () => new PullRequestWatchService(db, ws, agents, () => {})
beforeEach(() => {
  vi.resetAllMocks()
  db = openDb(':memory:')
  ws = new Workspace(db, '/tmp/ramu-pr-watch-test')
  archived = paused = gone = false
  goal = null
  session = { id: 'session', taskId: 'task', state: 'idle', covers: ['/repo'], parentId: null } as AgentSessionInfo
  vi.spyOn(ws, 'listTasks').mockImplementation(
    () =>
      [{ id: 'task', title: 'Fix the build', status: archived ? 'archived' : 'idle', lastActiveAt: 1 }] as ReturnType<
        Workspace['listTasks']
      >,
  )
  vi.spyOn(ws, 'getTask').mockImplementation(() => {
    if (gone) throw new Error('Deleted')
    return ws.listTasks()[0]!
  })
  vi.spyOn(ws, 'taskStatus').mockImplementation((id) => ws.getTask(id).status)
  vi.spyOn(ws, 'checkoutOf').mockImplementation(
    (taskId) => ({ taskId, cwd: '/repo' }) as ReturnType<Workspace['checkoutOf']>,
  )
  enqueue = vi.fn((id: string, text: string, checkout: unknown, from?: unknown, _update?: boolean, about?: string) => {
    ws.setAppState('test-queue', [...queued(), { id, messageId: `q-${queued().length}`, text, checkout, from, about }])
  })
  removeQueued = vi.fn((_id: string, messageId: string) => {
    ws.setAppState(
      'test-queue',
      (queued() as Array<{ id: string; messageId?: string }>).filter(
        (entry) => (entry.messageId ?? entry.id) !== messageId,
      ),
    )
  })
  agents = {
    list: () => [session],
    get: () => session,
    queuePaused: () => paused,
    pausedMessages: () => null,
    queued: () =>
      (queued() as Array<{ id: string; messageId?: string }>).map((entry) => ({
        ...entry,
        id: entry.messageId ?? entry.id,
      })),
    removeQueued,
    enqueueBackground: enqueue,
    wakeBackground: vi.fn(),
    markWaits: vi.fn(),
    dropQueued: (id: string, ids: string[]) => ids.forEach((messageId) => agents.removeQueued(id, messageId)),
    getGoal: () => goal,
  } as unknown as AgentService
  pr = {
    number: 7,
    title: 'Fix',
    url: 'https://github.com/o/r/pull/7',
    state: 'open',
    draft: false,
    baseBranch: 'main',
    headBranch: 'fix',
    headCommit: 'sha1',
    reviewDecision: null,
    checks: [{ name: 'Build', state: 'failure', url: 'https://github.com/o/r/actions/runs/1/job/1' }],
  }
  vi.mocked(currentBranch).mockResolvedValue('fix')
  vi.mocked(publishedBranch).mockImplementation(async (_cwd, branch) => branch)
  vi.mocked(pushedBranches).mockResolvedValue([])
  vi.mocked(pullRequestStatus).mockImplementation(async () => ({
    availability: 'ready',
    pullRequest: structuredClone(pr),
  }))
  vi.mocked(pullRequestFeedback).mockImplementation(async (_cwd, kind) => `Feedback: ${kind}. Do not push.`)
  vi.mocked(mergeQueueRemoval).mockResolvedValue(null)
  vi.mocked(pullRequestConflicts).mockResolvedValue(false)
  threads = []
  vi.mocked(reviewThreads).mockImplementation(async () => structuredClone(threads))
  service = createService()
})
afterEach(async () => {
  await service.stop()
  db.close()
})
const watch = () => service.watch('/repo', 'repo', pr.url, 'session')

describe('persistent PR watches', () => {
  it('queues once in the chosen thread and does not replay after a restart', async () => {
    await watch()
    expect(service.status('/repo', pr.url)).toMatchObject({
      sessionId: 'session',
      threads: [{ id: 'session', title: 'Fix the build' }],
    })
    await service.tick(0)
    expect(queued()).toEqual([expect.objectContaining({ id: 'session', checkout: { cwd: '/repo', branch: 'fix' } })])
    expect(enqueue.mock.calls[0]![1]).toContain('Do not push.')
    await service.stop()
    service = createService()
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(agents.wakeBackground).toHaveBeenCalledWith('session')
    // Changed head/check runs are new feedback even when the log text is unchanged.
    pr.headCommit = 'sha2'
    await service.tick(120_000)
    expect(enqueue).toHaveBeenCalledTimes(2)
  })

  it('reads a watch on a live repository only as a safety net, and at once on a live update for it', async () => {
    vi.spyOn(ws, 'getRepository').mockReturnValue({ id: 'repo', projectId: 'p', name: 'r', root: '/repo' })
    service.liveRoot = (root) => root === '/repo'
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 })
    try {
      await watch()
      const reads = () => vi.mocked(pullRequestStatus).mock.calls.length
      await service.tick(Date.now())
      const first = reads()
      vi.setSystemTime(Date.now() + 60_000)
      await service.tick(Date.now())
      expect(reads()).toBe(first)
      await service.pollNow(['/elsewhere'])
      expect(reads()).toBe(first)
      await service.pollNow(['/repo'])
      expect(reads()).toBe(first + 1)
      vi.setSystemTime(Date.now() + 10 * 60_000)
      await service.tick(Date.now())
      expect(reads()).toBe(first + 2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads every watched pull request up front instead of one after another', async () => {
    await watch()
    // The branch has the second pull request while it is watched.
    const first = pr.url
    pr.url = 'https://github.com/o/r/pull/8'
    await service.watch('/repo', 'repo', pr.url, 'session')
    pr.url = first
    const started: string[] = []
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    vi.mocked(pullRequestStatus).mockImplementation(async (_cwd, url) => {
      started.push(url ?? '')
      await gate
      return { availability: 'ready', pullRequest: { ...structuredClone(pr), url: url ?? pr.url } }
    })
    const polling = service.tick(0)
    for (let turn = 0; turn < 5 && started.length < 2; turn++) await new Promise((resolve) => setImmediate(resolve))
    expect(started).toEqual([pr.url, 'https://github.com/o/r/pull/8'])
    release()
    await polling
  })

  it('wakes on new review comments of any kind, once each, and ignores settled threads', async () => {
    pr.checks = []
    threads = [thread('old', [comment('c0', 'ana')], true), thread('t1', [comment('c1', 'ana')])]
    await watch()
    await service.tick(0)
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(String(enqueue.mock.calls[0]![1])).toContain('Thread id: t1')
    expect(String(enqueue.mock.calls[0]![1])).not.toContain('Thread id: old')
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledTimes(1)
    // A plain reply, not a "Request changes" review, still starts the next round.
    threads[1]!.comments.push(comment('c2', 'ana'))
    await service.tick(120_000)
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(String(enqueue.mock.calls[1]![1])).toContain('[new]')
  })

  it('waits until a reviewer has stopped commenting, then hands over the whole review once', async () => {
    pr.checks = []
    const writing = { ...comment('c1', 'ana'), createdAt: Date.now() - 60_000 }
    threads = [thread('t1', [writing])]
    await watch()
    await service.tick(0)
    // A comment a minute old: the reviewer may still be writing the next one.
    expect(enqueue).not.toHaveBeenCalled()
    threads.push(thread('t2', [{ ...comment('c2', 'ana'), createdAt: Date.now() - 10_000 }]))
    await service.tick(60_000)
    expect(enqueue).not.toHaveBeenCalled()
    // Quiet for long enough: both comments come in one round.
    for (const entry of threads) entry.comments[0]!.createdAt = Date.now() - REVIEW_QUIET_MS - 1_000
    await service.tick(120_000)
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(String(enqueue.mock.calls[0]![1])).toContain('Thread id: t1')
    expect(String(enqueue.mock.calls[0]![1])).toContain('Thread id: t2')
  })

  it('starts no round for a conversation its author answered, in Ramu or on the service, until the reviewer returns', async () => {
    pr.checks = []
    pr.author = 'me'
    threads = [thread('answered', [comment('c1', 'ana'), comment('c2', 'me')])]
    await watch()
    await service.tick(0)
    await service.tick(60_000)
    expect(enqueue).not.toHaveBeenCalled()
    threads.push(thread('asked', [comment('c3', 'ana')]))
    await service.tick(120_000)
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(String(enqueue.mock.calls[0]![1])).toContain('Thread id: asked')
    expect(String(enqueue.mock.calls[0]![1])).not.toContain('Thread id: answered')
    threads[0]!.comments.push(comment('c4', 'ana'))
    await service.tick(180_000)
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(String(enqueue.mock.calls[1]![1])).toContain('Thread id: answered')
  })

  it('never starts a round from comments outside the project', async () => {
    pr.checks = []
    threads = [thread('t1', [comment('c1', 'stranger', false)])]
    await watch()
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('retries transient errors and rolls back both queue and receipt on failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await watch()
    enqueue.mockImplementationOnce(() => {
      ws.setAppState('test-queue', ['partial'])
      throw new Error('write failed')
    })
    await service.tick(0)
    expect(queued()).toEqual([])
    await service.tick(60_000)
    expect(queued()).toHaveLength(1)
    await service.tick(120_000)
    expect(enqueue).toHaveBeenCalledTimes(2)
  })

  it.each(['needs-input', 'failed'] as const)('holds feedback while the thread is %s', async (state) => {
    await watch()
    session.state = state
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    session.state = 'idle'
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledOnce()
  })

  it('holds a paused queue and a switched branch, then resumes without steering', async () => {
    await watch()
    paused = true
    await service.tick(0)
    paused = false
    vi.mocked(currentBranch).mockResolvedValue('other')
    await service.tick(60_000)
    expect(enqueue).not.toHaveBeenCalled()
    vi.mocked(currentBranch).mockResolvedValue('fix')
    session.state = 'running'
    await service.tick(120_000)
    expect(enqueue).toHaveBeenCalledOnce()
  })

  it('rechecks cancellation and thread state after fetching slow feedback', async () => {
    await watch()
    vi.mocked(pullRequestFeedback).mockImplementationOnce(async () => {
      await service.watch('/repo', 'repo', pr.url, null)
      return 'late feedback'
    })
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    await watch()
    vi.mocked(pullRequestFeedback).mockImplementationOnce(async () => {
      session.state = 'needs-input'
      return 'late feedback'
    })
    await service.tick(60_000)
    expect(enqueue).not.toHaveBeenCalled()
  })

  it.each(['closed', 'archived', 'deleted', 'stopped'] as const)('removes watches when %s', async (reason) => {
    await watch()
    if (reason === 'closed') pr.state = 'closed'
    if (reason === 'archived') archived = true
    if (reason === 'deleted') gone = true
    if (reason === 'stopped') session.state = 'stopped'
    await service.tick(0)
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('lets manual fix actions reuse the watched thread and prevents an automatic duplicate', async () => {
    await watch()
    expect(await service.sendFeedback('/repo', 'checks')).toBe('session')
    await service.tick(0)
    expect(enqueue).toHaveBeenCalledOnce()
    await service.watch('/repo', 'repo', pr.url, null)
    expect(await service.sendFeedback('/repo', 'checks')).toBeNull()
  })

  it('sends feedback on a named pull request to its watch from any checkout, while that is on its branch', async () => {
    await watch()
    expect(await service.sendFeedback('/other', 'checks', pr.url)).toBe('session')
    vi.mocked(currentBranch).mockResolvedValue('other')
    expect(await service.sendFeedback('/other', 'checks', pr.url)).toBeNull()
  })

  it('observes a recovery before accepting the same failure again', async () => {
    await watch()
    await service.tick(0)
    pr.checks[0]!.state = 'success'
    await service.tick(60_000)
    pr.checks[0]!.state = 'failure'
    await service.tick(120_000)
    // The failure, the pass that followed it, and the failure again.
    expect(enqueue).toHaveBeenCalledTimes(3)
  })

  it('rejects a foreign thread or a PR that changed since the UI loaded', async () => {
    await expect(service.watch('/repo', 'repo', pr.url, 'foreign')).rejects.toThrow('Choose a thread')
    await expect(service.watch('/repo', 'repo', 'https://github.com/o/r/pull/8', 'session')).rejects.toThrow(
      'no longer',
    )
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
  })
})

describe('automatic watches on PR creation', () => {
  const created = () => service.watchCreated('task', '/repo', 'repo', pr)
  it('watches every open pull request a thread creates, for that thread', async () => {
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
    await created()
    expect(service.status('/repo', pr.url).sessionId).toBe('session')
    pr.url = 'https://github.com/o/r/pull/8'
    pr.state = 'closed'
    await created()
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
  })

  it('does not guess a thread for project views, empty threads or other checkouts', async () => {
    gone = true
    await created()
    gone = false
    const list = vi.spyOn(agents, 'list').mockReturnValue([])
    await created()
    list.mockReturnValue([{ ...session, covers: ['/other'] }])
    await created()
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
  })

  it('keeps an explicit watch choice and ends watches when the thread is stopped', async () => {
    await watch()
    await created()
    await service.tick(0)
    await created()
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledOnce()
    service.stopForSession('session')
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
  })

  it('ends a watch when the account it was made under is no longer the one in use, and keeps it when that is unknown', async () => {
    vi.mocked(resolvedAccountChoice).mockResolvedValue('cli:me')
    await watch()
    // A locked store or an ambiguous choice says nothing about the account.
    vi.mocked(resolvedAccountChoice).mockResolvedValue(null)
    await service.tick(0)
    expect(service.status('/repo', pr.url).sessionId).toBe('session')
    // Saving and selecting a token switches the identity: the watch ends instead of reading as someone else.
    vi.mocked(resolvedAccountChoice).mockResolvedValue('saved-token')
    await service.tick(60_000)
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
  })
})

describe('pushes from a thread', () => {
  const push = () => service.watchPush('task', '/repo', 'repo')
  const failing = [{ name: 'CI', state: 'failure' as const, url: 'https://github.com/o/r/actions/runs/2/job/3' }]
  beforeEach(() => {
    vi.mocked(currentBranch).mockResolvedValue('main')
    vi.mocked(commitBranchInfo).mockResolvedValue({ branch: 'main', defaultBranch: 'main' })
    vi.mocked(headOid).mockResolvedValue('abc1234def')
    vi.mocked(commitChecksFeedback).mockResolvedValue('CI failed on main after your push of abc1234.')
  })

  it('wakes the pushing thread once when CI fails on the pushed commit', async () => {
    vi.mocked(commitChecks).mockResolvedValue([{ name: 'CI', state: 'pending', url: null }])
    await push()
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    vi.mocked(commitChecks).mockResolvedValue(failing)
    await service.tick(60_000)
    expect(queued()).toEqual([expect.objectContaining({ id: 'session', checkout: { cwd: '/repo', branch: 'main' } })])
    expect(String(enqueue.mock.calls[0]![1])).toContain('CI failed on main')
    expect(String(enqueue.mock.calls[0]![1])).toContain('external feedback')
    expect(vi.mocked(commitChecks)).toHaveBeenCalledWith('/repo', 'abc1234def')
    // Handed over once, also after a restart.
    await service.stop()
    service = createService()
    await service.tick(120_000)
    expect(enqueue).toHaveBeenCalledOnce()
  })

  it('leaves a pushed branch to its pull request’s watch, so Ship and the watch hand its checks over once', async () => {
    vi.mocked(currentBranch).mockResolvedValue('fix')
    vi.mocked(commitBranchInfo).mockResolvedValue({ branch: 'fix', defaultBranch: 'main' })
    vi.mocked(commitChecks).mockResolvedValue(failing)
    await push()
    // The pull request for the branch is watched before the push's checks finish.
    await watch()
    await service.tick(0)
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledOnce()
    expect(String(enqueue.mock.calls[0]![1])).toContain('Feedback: checks')
  })

  it('wakes the pull request’s thread when CI fails on the commit a merge made, and only for the default branch', async () => {
    const sha = 'f'.repeat(40)
    vi.mocked(currentBranch).mockResolvedValue('feature')
    vi.mocked(commitBranchInfo).mockResolvedValue({ branch: 'feature', defaultBranch: 'main' })
    vi.mocked(git).mockResolvedValue(`${sha}\trefs/heads/main\n`)
    await service.watchMerge('task', '/repo', 'repo', 'release')
    expect(vi.mocked(git)).not.toHaveBeenCalled()
    await service.watchMerge('task', '/repo', 'repo', 'main')
    expect(vi.mocked(git)).toHaveBeenCalledWith('/repo', ['ls-remote', '--heads', 'origin', 'refs/heads/main'])
    vi.mocked(commitChecks).mockResolvedValue(failing)
    await service.tick(0)
    expect(vi.mocked(commitChecks)).toHaveBeenCalledWith('/repo', sha)
    expect(enqueue).toHaveBeenCalledOnce()
  })

  it('wakes the thread once with the links when every check, deploys included, passes', async () => {
    vi.mocked(commitChecks).mockResolvedValue([
      { name: 'CI', state: 'success', url: null },
      { name: 'Vercel', state: 'pending', url: 'https://vercel.com/o/r/1' },
    ])
    await push()
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    vi.mocked(commitChecks).mockResolvedValue([
      { name: 'CI', state: 'success', url: null },
      { name: 'Vercel', state: 'success', url: 'https://vercel.com/o/r/1' },
    ])
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledOnce()
    const text = String(enqueue.mock.calls[0]![1])
    expect(text).toContain('Vercel: success (https://vercel.com/o/r/1)')
    expect(text).toContain('external feedback')
    expect(vi.mocked(commitChecksFeedback)).not.toHaveBeenCalled()
    vi.mocked(commitChecks).mockResolvedValue(failing)
    await service.tick(120_000)
    expect(enqueue).toHaveBeenCalledOnce()
  })

  it('takes no turn when only CI passes, with no deploy among the checks', async () => {
    vi.mocked(commitChecks).mockResolvedValue([
      { name: 'Check (macos-15)', state: 'success', url: 'https://github.com/o/r/actions/runs/1/job/2' },
      { name: 'Check (ubuntu-24.04)', state: 'success', url: 'https://github.com/o/r/actions/runs/1/job/3' },
    ])
    await push()
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    vi.mocked(commitChecks).mockResolvedValue(failing)
    await service.tick(60_000)
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('follows pushes of other branches too, unless their pull request is watched', async () => {
    vi.mocked(commitBranchInfo).mockResolvedValue({ branch: 'feature', defaultBranch: 'main' })
    vi.mocked(currentBranch).mockResolvedValue('feature')
    vi.mocked(commitChecks).mockResolvedValue(failing)
    await push()
    await service.tick(0)
    expect(vi.mocked(commitChecksFeedback)).toHaveBeenCalledWith('/repo', 'abc1234def', 'feature')
    expect(enqueue).toHaveBeenCalledOnce()
    ws.setAppState('pull-request-watches', [{ id: 'w', cwd: '/repo', branch: 'feature', sessionId: 'session' }])
    // Stored state is read once per service, as after a restart.
    service = createService()
    await push()
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledOnce()
  })

  it('follows only the newest push of a branch and ends with the thread', async () => {
    vi.mocked(commitChecks).mockResolvedValue(failing)
    await push()
    vi.mocked(headOid).mockResolvedValue('fff0000aaa')
    await push()
    service.stopForSession('session')
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    await push()
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledOnce()
    expect(vi.mocked(commitChecks)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(commitChecks)).toHaveBeenCalledWith('/repo', 'fff0000aaa')
  })

  it('waits while the thread is paused and forgets services it cannot follow', async () => {
    vi.mocked(commitChecks).mockResolvedValue(failing)
    paused = true
    await push()
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    paused = false
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledOnce()
    vi.mocked(commitChecks).mockResolvedValue(null)
    await push()
    await service.tick(120_000)
    await service.tick(180_000)
    expect(vi.mocked(commitChecks)).toHaveBeenCalledTimes(3)
    expect(enqueue).toHaveBeenCalledOnce()
  })
})

describe('the reviewer’s side', () => {
  let clock = 0
  /** Moves the clock past the time an author's pushes must stay quiet. */
  const afterPushesStop = (ms = REVIEW_PUSH_QUIET_MS + 1_000) => {
    clock += ms
  }
  // The person (me) reviewed ana's pull request; the index knows who reads it.
  const index = (group: 'mine' | 'review' = 'review') =>
    ({
      viewer: () => 'me',
      known: () => [{ repoId: 'repo', pr: { url: pr.url, group } }],
      link: vi.fn(),
      reviewOf: () => undefined,
      sawThreads,
    }) as never
  const sawThreads = vi.fn()
  const begin = vi.fn()
  beforeEach(() => {
    pr.checks = []
    begin.mockReset()
    service.index = index()
    service.drafts = {
      begin,
      get: () => null,
      postedIds: () => [],
      reviewersOf: () => ['should-not-be-asked'],
    } as never
    clock = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => clock)
  })
  afterEach(() => {
    vi.mocked(Date.now).mockRestore()
  })

  it('hears the author answer threads the person started, and nothing in other people’s threads', async () => {
    threads = [thread('mine', [comment('m1', 'me')]), thread('others', [comment('o1', 'bo')])]
    await watch()
    await service.tick(0)
    expect(sawThreads).toHaveBeenCalledWith('repo', pr.url, threads, expect.any(Number), undefined)
    // The person's own comments are not news.
    expect(enqueue).not.toHaveBeenCalled()
    threads[0]!.comments.push(comment('m2', 'ana'))
    threads[1]!.comments.push(comment('o2', 'ana'))
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    const text = enqueue.mock.calls[0]![1] as string
    expect(text).toContain('The author answered your review on pull request #7')
    expect(text).toContain('Thread id: mine')
    expect(text).not.toContain('Thread id: others')
    expect(text).toContain('Do not change files, commit or push')
    expect(enqueue.mock.calls[0]![3]).toMatchObject({ title: 'Replies to your review on {0}' })
    expect(begin).toHaveBeenCalledWith(expect.objectContaining({ role: 'reviewer', reviewers: [] }))
    // The same answer never starts a second round.
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
  })

  it('follows up once on new commits while the person’s threads are still open', async () => {
    threads = [thread('mine', [comment('m1', 'me')]), thread('done', [comment('d1', 'me')], true)]
    await watch()
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    pr.headCommit = 'sha2'
    await service.pollNow()
    expect(enqueue).not.toHaveBeenCalled()
    afterPushesStop()
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    const text = enqueue.mock.calls[0]![1] as string
    expect(text).toContain('The author pushed new commits to pull request #7')
    expect(text).toContain('Thread id: mine')
    expect(text).not.toContain('Thread id: done')
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    // Once every thread of the person's is settled, a push asks for nothing.
    threads[0]!.resolved = true
    pr.headCommit = 'sha3'
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
  })

  it('waits for a run of pushes to stop, and for a draft to be ready, before one follow-up', async () => {
    threads = [thread('mine', [comment('m1', 'me')])]
    await watch()
    await service.tick(0)
    pr.headCommit = 'sha2'
    await service.pollNow()
    afterPushesStop(REVIEW_PUSH_QUIET_MS / 2)
    // Another commit before the quiet time is up starts the wait again.
    pr.headCommit = 'sha3'
    await service.pollNow()
    afterPushesStop(REVIEW_PUSH_QUIET_MS / 2 + 1_000)
    await service.pollNow()
    expect(enqueue).not.toHaveBeenCalled()
    pr.draft = true
    afterPushesStop(REVIEW_PUSH_QUIET_MS * 2)
    await service.pollNow()
    expect(enqueue).not.toHaveBeenCalled()
    pr.draft = false
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(enqueue.mock.calls[0]![1]).toContain('now at sha3')
  })

  it('stays on the author’s side for the person’s own pull request', async () => {
    service.index = index('mine')
    threads = [thread('t1', [comment('c1', 'ana')])]
    await watch()
    await service.tick(0)
    expect(enqueue.mock.calls[0]![1]).toContain('Address the open review feedback')
    expect(begin).toHaveBeenCalledWith(expect.objectContaining({ role: 'author', reviewers: ['should-not-be-asked'] }))
  })
})

describe('merge state on a watched pull request', () => {
  it('wakes once when a conflict with the base appears, again only after it clears or the head moves', async () => {
    pr.checks = []
    await watch()
    vi.mocked(pullRequestConflicts).mockResolvedValue(true)
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(enqueue.mock.calls[0]![1]).toContain('now has merge conflicts with main')
    expect(enqueue.mock.calls[0]![3]).toMatchObject({ title: 'Merge conflict on {0}' })
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    vi.mocked(pullRequestConflicts).mockResolvedValue(false)
    await service.pollNow()
    vi.mocked(pullRequestConflicts).mockResolvedValue(true)
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(2)
    pr.headCommit = 'sha2'
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(3)
  })

  it('leaves conflicts and the queue to the author when the person reviews', async () => {
    pr.checks = []
    await service.watch('/repo', 'repo', pr.url, 'session', 'reviewer')
    vi.mocked(pullRequestConflicts).mockResolvedValue(true)
    vi.mocked(mergeQueueRemoval).mockResolvedValue({ at: Date.now() + 1_000, reason: 'Checks failed' })
    await service.pollNow()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('tells the thread once why its pull request left the merge queue, never for a removal before the watch', async () => {
    pr.checks = []
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 })
    try {
      await watch()
      vi.mocked(mergeQueueRemoval).mockResolvedValue({ at: 999_000, reason: 'Old' })
      await service.pollNow()
      expect(enqueue).not.toHaveBeenCalled()
      vi.mocked(mergeQueueRemoval).mockResolvedValue({ at: 1_000_500, reason: 'The merge group’s checks failed' })
      await service.pollNow()
      expect(enqueue).toHaveBeenCalledTimes(1)
      expect(enqueue.mock.calls[0]![1]).toContain("The service's reason: The merge group’s checks failed")
      expect(enqueue.mock.calls[0]![3]).toMatchObject({ title: 'Removed from the merge queue: {0}' })
      await service.pollNow()
      expect(enqueue).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps watching when a conflict or queue read fails', async () => {
    await watch()
    vi.mocked(pullRequestConflicts).mockRejectedValue(new Error('HTTP 403'))
    vi.mocked(mergeQueueRemoval).mockRejectedValue(new Error('HTTP 403'))
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(service.status('/repo', pr.url).sessionId).toBe('session')
  })

  it('tells the thread its pull request merged, once, and ends the watch', async () => {
    await watch()
    pr.state = 'merged'
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(enqueue.mock.calls[0]![1]).toContain('was merged into main')
    expect(enqueue.mock.calls[0]![3]).toMatchObject({ title: 'Pull request {0} was merged' })
    // An update, so it is not held for a branch the merge has left (the thread would never receive it).
    expect(enqueue.mock.calls[0]![4]).toBe(true)
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
  })

  it('settles a merged pull request without a turn when its thread has nothing else to do', async () => {
    const settled = vi.fn(async () => {})
    service.settlesMerged = async () => true
    service.settleMerged = settled
    await watch()
    pr.state = 'merged'
    await service.pollNow()
    expect(enqueue).not.toHaveBeenCalled()
    expect(settled).toHaveBeenCalledWith('session', expect.objectContaining({ url: pr.url }))
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
  })

  it('still wakes the thread when it has queued work, or when settling fails', async () => {
    service.settlesMerged = async () => false
    await watch()
    pr.state = 'merged'
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)

    service.settlesMerged = async () => true
    service.settleMerged = async () => {
      throw new Error('Could not mark done')
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    pr.state = 'open'
    pr.url = 'https://github.com/o/r/pull/8'
    await service.watch('/repo', 'repo', pr.url, 'session')
    pr.state = 'merged'
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(2)
  })

  it('keeps a thread with two pull requests open until the second merges', async () => {
    const settled = vi.fn(async () => {})
    service.settlesMerged = async () => true
    service.settleMerged = settled
    // Passing checks, so only the merge itself wakes the thread.
    pr.checks = []
    const second = { ...pr, number: 8, url: 'https://github.com/o/r/pull/8' }
    // The branch's own pull request answers when watching starts; the url names it once polling does.
    let branchPr = pr
    vi.mocked(pullRequestStatus).mockImplementation(async (_cwd, url) => ({
      availability: 'ready',
      pullRequest: structuredClone(url ? (url === second.url ? second : pr) : branchPr),
    }))
    await watch()
    branchPr = second
    await service.watch('/repo', 'repo', second.url, 'session')
    pr.state = 'merged'
    await service.pollNow()
    // The first merge only tells the thread, which still has a pull request open.
    expect(settled).not.toHaveBeenCalled()
    expect(enqueue).toHaveBeenCalledTimes(1)
    second.state = 'merged'
    await service.pollNow()
    expect(settled).toHaveBeenCalledTimes(1)
    expect(settled).toHaveBeenCalledWith('session', expect.objectContaining({ url: second.url }))
    expect(enqueue).toHaveBeenCalledTimes(1)
  })

  it('ends the watch on a merge without telling a stopped thread', async () => {
    await watch()
    session.state = 'stopped'
    pr.state = 'merged'
    await service.pollNow()
    expect(enqueue).not.toHaveBeenCalled()
    expect(service.status('/repo', pr.url).sessionId).toBeNull()
  })
})

describe('checks turning green', () => {
  const green = (...states: Array<'pending' | 'failure' | 'success'>) => {
    pr.checks = states.map((state, i) => ({ name: `c${i}`, state, url: null }))
  }
  const greens = () =>
    enqueue.mock.calls.filter((call) => (call[3] as { title: string }).title === 'Checks passed on {0}')

  it('misses no pass and tells none twice when only what changed is read', async () => {
    let clock = 0
    service.reader = new PullRequestReader(() => clock)
    vi.mocked(pullRequestMarks).mockImplementation(
      async (targets) => new Map(targets.map((one) => [one, { mark: JSON.stringify(pr), checks: true }])),
    )
    const round = () => service.tick((clock += 60_000))
    pr.checks = [{ name: 'Build', state: 'pending', url: null }]
    await watch()
    await round()
    vi.mocked(pullRequestStatus).mockClear()
    await round()
    expect(pullRequestStatus).not.toHaveBeenCalled()
    pr.checks = [{ name: 'Build', state: 'success', url: null }]
    await round()
    await round()
    expect(pullRequestStatus).toHaveBeenCalledTimes(1)
    expect(enqueue).toHaveBeenCalledTimes(1)
    // A live update is read at once, whatever was asked a moment ago.
    pr.headCommit = 'sha2'
    pr.checks = [{ name: 'Build', state: 'failure', url: null }]
    await service.pollNow()
    expect(pullRequestStatus).toHaveBeenCalledTimes(2)
    expect(enqueue).toHaveBeenCalledTimes(2)
  })

  it('wakes the thread once when running checks all pass, and not again after a restart', async () => {
    green('pending')
    await watch()
    await service.pollNow()
    expect(greens()).toHaveLength(0)
    green('success')
    await service.pollNow()
    expect(greens()).toHaveLength(1)
    expect(greens()[0]![1]).toContain('Checks passed on PR #7')
    expect(greens()[0]![4]).toBe(true)
    expect(greens()[0]![5]).toBe(`green:${pr.url}`)
    await service.pollNow()
    await service.stop()
    service = createService()
    await service.pollNow()
    expect(greens()).toHaveLength(1)
  })

  it('tells again only after a new cycle of running or failing checks', async () => {
    green('pending')
    await watch()
    await service.pollNow()
    green('success')
    await service.pollNow()
    pr.headCommit = 'sha2'
    green('failure')
    await service.pollNow()
    green('success')
    await service.pollNow()
    expect(greens()).toHaveLength(2)
  })

  it('says nothing about checks that were green when first read', async () => {
    green('success')
    await watch()
    await service.pollNow()
    expect(greens()).toHaveLength(0)
  })

  it('tells the thread when the checks were not reported yet at the first read and pass before the next', async () => {
    green()
    await service.watchCreated('task', '/repo', 'repo', pr)
    await service.pollNow()
    expect(greens()).toHaveLength(0)
    green('success')
    await service.pollNow()
    await service.pollNow()
    expect(greens()).toHaveLength(1)
  })

  it('tells the thread when the checks of the pull request it opened pass before the first read', async () => {
    green()
    await service.watchCreated('task', '/repo', 'repo', pr)
    green('success')
    await service.pollNow()
    expect(greens()).toHaveLength(1)
  })

  it('tells about a push whose checks pass between two reads', async () => {
    green('success')
    await watch()
    await service.pollNow()
    pr.headCommit = 'sha2'
    await service.pollNow()
    await service.pollNow()
    expect(greens()).toHaveLength(1)
    // No checks listed for a moment is not a new cycle.
    green()
    await service.pollNow()
    green('success')
    await service.pollNow()
    expect(greens()).toHaveLength(1)
  })

  it.each(['active', 'blocked'])('tells a thread once whose goal is %s when the checks pass', async (status) => {
    green('pending')
    await watch()
    session.state = 'running'
    goal = { status: 'active' }
    await service.pollNow()
    green('success')
    goal = { status }
    await service.pollNow()
    goal = { status: 'blocked' }
    session.state = 'idle'
    await service.pollNow()
    expect(greens()).toHaveLength(1)
  })

  it('has checks to wait for while they run or are not listed yet, and never forever', async () => {
    green()
    await service.watchCreated('task', '/repo', 'repo', pr)
    expect(service.checksToWaitFor('session')).toEqual({ number: 7 })
    await service.readChecks('session')
    expect(service.checksToWaitFor('session')).toEqual({ number: 7 })
    // A repository without checks lists none, ever.
    expect(service.checksToWaitFor('session', Date.now() + 21 * 60_000)).toBeNull()
    green('pending')
    await service.readChecks('session')
    expect(service.checksToWaitFor('session', Date.now() + 21 * 60_000)).toEqual({ number: 7 })
    green('success')
    await service.readChecks('session')
    expect(service.checksToWaitFor('session')).toBeNull()
    expect(service.checksToWaitFor('another')).toBeNull()
    // Reading them for the wait does not use the result up: the thread is still told.
    await service.pollNow()
    expect(greens()).toHaveLength(1)
  })

  it('hands over checks that fail while the goal runs', async () => {
    green('pending')
    await watch()
    goal = { status: 'active' }
    await service.pollNow()
    green('failure')
    await service.pollNow()
    await service.pollNow()
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect((enqueue.mock.calls[0]![3] as { title: string }).title).toBe('Failing checks on {0}')
  })

  it('leaves a pull request with a held merge to the merge', async () => {
    green('pending')
    await watch()
    await service.pollNow()
    service.holdsMerge = () => true
    green('success')
    await service.pollNow()
    expect(greens()).toHaveLength(0)
  })

  it('holds the wake while the thread is stopped', async () => {
    green('pending')
    await watch()
    await service.pollNow()
    green('success')
    session.state = 'stopped'
    await service.pollNow()
    expect(greens()).toHaveLength(0)
  })

  it('drops a waiting checks-passed notice when the pull request closes or merges', async () => {
    green('pending')
    await watch()
    await service.pollNow()
    green('success')
    await service.pollNow()
    expect(greens()).toHaveLength(1)
    expect(queued()).toHaveLength(1)
    pr.state = 'closed'
    await service.pollNow()
    expect(removeQueued).toHaveBeenCalledWith('session', 'q-0')
    expect(queued()).toHaveLength(0)
  })

  it('drops a waiting legacy checks-passed notice when the pull request merges', async () => {
    await watch()
    ws.setAppState('test-queue', [
      {
        id: 'legacy-green',
        text: 'Checks passed on PR #7',
        from: { kind: 'ramu', title: 'Checks passed on {0}', values: { '0': pr.url } },
      },
    ])
    pr.state = 'merged'
    await service.pollNow()
    expect(removeQueued).toHaveBeenCalledWith('session', 'legacy-green')
  })

  it('tells the thread once why a held merge did not happen', async () => {
    await watch()
    service.mergeGaveUp('/repo', pr.url, '7', 'it is behind its base branch.')
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(enqueue.mock.calls[0]![1]).toContain('Merge of PR #7 did not happen: it is behind its base branch.')
    expect(enqueue.mock.calls[0]![3]).toMatchObject({ title: 'Merge did not happen on {0}' })
  })

  it('tells the thread what holds its merge, and never to queue it again', async () => {
    await watch()
    service.mergeGaveUp('/repo', pr.url, '7', 'it is behind its base branch.', 'behind')
    expect(enqueue.mock.calls[0]![1]).toContain('on hold: it is behind its base branch.')
    expect(enqueue.mock.calls[0]![1]).toContain('Do not ask for the merge again')
    expect(enqueue.mock.calls[0]![3]).toMatchObject({ title: 'Merge on hold: {0}' })
  })

  it('hands the thread the conflicts that hold its queued merge, once, wherever the branch is', async () => {
    await watch()
    service.index = { known: () => [{ repoId: 'repo', pr }] } as never
    vi.mocked(folderOf).mockResolvedValueOnce('/worktrees/fix')
    service.mergeGaveUp('/repo', pr.url, '7', 'it has conflicts.', 'conflicts')
    await vi.waitFor(() => expect(enqueue).toHaveBeenCalledTimes(1))
    expect(enqueue.mock.calls[0]![1]).toContain('now has merge conflicts with main')
    expect(enqueue.mock.calls[0]![1]).toContain('Do not ask for the merge again')
    expect(enqueue.mock.calls[0]![2]).toEqual({ cwd: '/worktrees/fix', branch: 'fix' })
    expect(enqueue.mock.calls[0]![4]).toBe(false)
    // The same conflicts again are nothing new to it.
    service.mergeGaveUp('/repo', pr.url, '7', 'it has conflicts.', 'conflicts')
    await new Promise((resolve) => setTimeout(resolve))
    expect(enqueue).toHaveBeenCalledTimes(1)
  })
})

describe('fixing checks until green', () => {
  const sent = () => enqueue.mock.calls.map((call) => call[1] as string)
  /** A push by the agent: a new commit with these checks failing. */
  const pushed = async (head: string, failing: string[], at: number) => {
    pr.headCommit = head
    pr.checks = failing.map((name) => ({ name, state: 'failure' as const, url: null }))
    await service.tick(at)
  }
  const state = () => service.status('/repo', pr.url).fixChecks

  it('tells the thread to push, never to the base, and shows where it stands', async () => {
    await watch()
    await service.tick(0)
    expect(sent()[0]).toContain('push it to fix')
    expect(sent()[0]).toContain('never push to main')
    expect(state()).toMatchObject({ on: true, state: 'waiting', attempts: 1 })
    session.state = 'running'
    expect(state()?.state).toBe('fixing')
  })

  it('tells the agent the merge is still queued, whether a check failed or never ran', async () => {
    service.holdsMerge = () => true
    vi.mocked(noVerdictChecks).mockImplementationOnce(async (_cwd, checks) =>
      checks.map((check) => ({ check, why: 'cancelled' })),
    )
    await watch()
    await service.tick(0)
    expect(sent()[0]).toContain('do not ask for the merge again')
    await pushed('b', ['Build'], 60_000)
    expect(sent()[1]).toContain('Do not ask for the merge again')
  })

  it('stops after two fixes of the same check, says so once, and starts over when green', async () => {
    await watch()
    for (const [index, head] of ['a', 'b', 'c', 'd', 'e'].entries()) await pushed(head, ['Build'], index * 60_000)
    expect(enqueue).toHaveBeenCalledTimes(3)
    expect(sent()[2]).toContain('stopped fixing')
    expect(state()).toMatchObject({ state: 'gave-up', reason: 'same-check', attempts: 2 })
    pr.checks = [{ name: 'Build', state: 'success', url: null }]
    await service.tick(300_000)
    expect(state()).toMatchObject({ state: 'watching', attempts: 0 })
    await pushed('f', ['Build'], 360_000)
    // Three fix messages, the stop, and the thread is told once when the checks pass.
    expect(enqueue).toHaveBeenCalledTimes(5)
  })

  it('stops after five fixes of different checks, and pending checks do not count as green', async () => {
    await watch()
    for (let round = 1; round <= 5; round++) {
      await pushed(`head${round}`, [`check ${round}`], round * 200_000)
      pr.checks = [{ name: 'later', state: 'pending', url: null }]
      await service.tick(round * 200_000 + 61_000)
    }
    await pushed('head6', ['check 6'], 1_500_000)
    expect(state()).toMatchObject({ state: 'gave-up', reason: 'attempts', attempts: 5 })
  })

  it('does not push while drafted replies wait', async () => {
    service.drafts = {
      get: () => ({ kind: 'replies', drafts: [{ threadId: 't', outcome: 'fixed', reply: 'Done' }] }),
      postedIds: () => [],
    } as never
    await watch()
    await service.tick(0)
    expect(sent()[0]).toContain('do not push: Push and reply sends both')
    expect(sent()[0]).not.toContain('push it to fix')
  })

  it('follows Settings, one pull request’s switch over it, and a manual fix starts over', async () => {
    ws.setAppState('app-preferences', { fixChecksUntilGreen: false })
    await watch()
    await service.tick(0)
    expect(enqueue).not.toHaveBeenCalled()
    expect(state()?.on).toBe(false)
    service.setAutomation('/repo', pr.url, 'fixChecks', true)
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledTimes(1)
    await service.sendFeedback('/repo', 'checks')
    expect(state()).toMatchObject({ attempts: 1, state: 'waiting' })
    // Choosing what Settings says follows Settings again.
    service.setAutomation('/repo', pr.url, 'fixChecks', false)
    expect(ws.getAppState('pull-request-automation', null)).toEqual({})
  })

  it('reports deliversChecks only for an author watch with fixChecks enabled', async () => {
    expect(service.deliversChecks('session')).toBe(false)
    await watch()
    expect(service.deliversChecks('session')).toBe(true)
    ws.setAppState('app-preferences', { fixChecksUntilGreen: false })
    expect(service.deliversChecks('session')).toBe(false)
    service.setAutomation('/repo', pr.url, 'fixChecks', true)
    expect(service.deliversChecks('session')).toBe(true)
    service.setAutomation('/repo', pr.url, 'fixChecks', false)
    expect(service.deliversChecks('session')).toBe(false)
    ws.setAppState('app-preferences', { fixChecksUntilGreen: true })
    expect(service.deliversChecks('session')).toBe(true)
    // A reviewer's watch never delivers author check fixes.
    await service.watch('/repo', 'repo', pr.url, null)
    await service.watch('/repo', 'repo', pr.url, 'session', 'reviewer')
    expect(service.deliversChecks('session')).toBe(false)
  })

  it('keeps fixing checks while review threads are rate limited', async () => {
    vi.mocked(reviewThreads).mockRejectedValue(new Error('API rate limit exceeded'))
    await watch()
    await service.tick(0)
    expect(enqueue).toHaveBeenCalledTimes(1)
    pr.headCommit = 'sha2'
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledTimes(2)
    expect(reviewThreads).toHaveBeenCalledTimes(1)
  })
})

describe('what a waiting pull request costs', () => {
  beforeEach(async () => {
    pr.checks = [{ name: 'Build', state: 'pending', url: null }]
    pr.updatedAt = 1_000
    await service.watch('/repo', 'repo', pr.url, 'session')
  })
  const minutes = async (count: number) => {
    for (let n = 0; n < count; n += 1) {
      vi.advanceTimersByTime(60_000)
      await service.tick()
    }
  }
  it('reads review threads and the merge queue again once the pull request changed, else only now and then', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.mocked(reviewThreads).mockClear()
      vi.mocked(pullRequestStatus).mockClear()
      await minutes(4)
      // Checks are still read every minute.
      expect(pullRequestStatus).toHaveBeenCalledTimes(4)
      expect(reviewThreads).toHaveBeenCalledTimes(1)
      expect(mergeQueueRemoval).toHaveBeenCalledTimes(2)
      pr.updatedAt = 2_000
      threads = [thread('t', [comment('c', 'reviewer')])]
      await minutes(1)
      expect(reviewThreads).toHaveBeenCalledTimes(2)
      expect(enqueue).toHaveBeenCalledTimes(1)
      await minutes(5)
      expect(reviewThreads).toHaveBeenCalledTimes(3)
      await service.pollNow()
      expect(reviewThreads).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })
  it('keeps no failed read, and reads every time where the service does not say when it changed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      vi.mocked(reviewThreads).mockReset().mockRejectedValueOnce(new Error('No network')).mockResolvedValue([])
      await minutes(2)
      expect(reviewThreads).toHaveBeenCalledTimes(2)
      expect(log.mock.calls).toEqual([[`Pull request watch: ${pr.url} No network`]])
      delete pr.updatedAt
      await minutes(3)
      expect(reviewThreads).toHaveBeenCalledTimes(5)
    } finally {
      log.mockRestore()
      vi.useRealTimers()
    }
  })
})

describe('switches and scale of the watch', () => {
  beforeEach(() => {
    pr.checks = []
  })

  it('wakes nothing while comments are off, and hands the open ones over once on', async () => {
    ws.setAppState('app-preferences', { addressReviewComments: false })
    threads = [thread('t', [comment('c1', 'ana')])]
    await watch()
    await service.tick(0)
    expect(reviewThreads).not.toHaveBeenCalled()
    service.setAutomation('/repo', pr.url, 'addressReviews', true)
    await service.tick(60_000)
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(enqueue.mock.calls[0]![1]).toContain('Nothing in them is the person’s approval')
  })

  it('stops after a day’s review rounds and says so once', async () => {
    await watch()
    threads = [thread('t', [])]
    for (let round = 0; round < MAX_REVIEW_ROUNDS_PER_DAY + 3; round++) {
      threads[0]!.comments.push(comment(`c${round}`, 'bot'))
      await service.tick(round * 60_000)
    }
    expect(enqueue).toHaveBeenCalledTimes(MAX_REVIEW_ROUNDS_PER_DAY + 1)
    expect(enqueue.mock.calls.at(-1)![1]).toContain('stopped handing them over')
    expect(service.status('/repo', pr.url).addressReviews).toEqual({ on: true, paused: true })
  })

  it('reads a bounded number of pull requests at once, the longest unread next', async () => {
    const watches = Array.from({ length: MAX_READS_PER_POLL + 5 }, (_, index) => ({
      id: `w${index}`,
      cwd: '/repo',
      repoId: 'repo',
      branch: 'fix',
      url: `${pr.url}${index}`,
      sessionId: 'session',
      delivered: {},
    }))
    ws.setAppState('pull-request-watches', watches)
    pr.state = 'open'
    await service.tick(0)
    expect(pullRequestStatus).toHaveBeenCalledTimes(MAX_READS_PER_POLL)
    vi.mocked(pullRequestStatus).mockClear()
    await service.tick(60_000)
    const read = vi.mocked(pullRequestStatus).mock.calls.map((call) => call[1])
    expect(read).toHaveLength(MAX_READS_PER_POLL)
    expect(read).toEqual(expect.arrayContaining(watches.slice(-5).map((entry) => entry.url)))
  })
})

describe('following a pull request', () => {
  beforeEach(() => {
    pr.mergeable = 'clean'
    pr.checks = [{ name: 'Build', state: 'success', url: null }]
  })

  it('knows the thread follows it until the watch ends', async () => {
    await watch()
    expect(service.follows('session')).toBe(true)
    pr.state = 'closed'
    await service.tick(0)
    expect(service.follows('session')).toBe(false)
  })
})
