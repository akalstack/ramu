import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSessionInfo, PullRequestInfo, QueuedMessage } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import { MessageDispatcher, type MessageDispatcherHost } from '../src/agent/messageDispatcher'
import { PullRequestWatchService } from '../src/background/pullRequestWatches'
import { currentBranch, switchObstacle } from '../src/workspace/git'
import { pullRequestStatus } from '../src/workspace/forge'

vi.mock('../src/workspace/git', () => ({ currentBranch: vi.fn(), switchObstacle: vi.fn() }))
vi.mock('../src/workspace/forge', () => ({ pullRequestStatus: vi.fn() }))

const cwd = process.cwd()
const url = (number: number) => `https://github.com/o/r/pull/${number}`
let db: Db, ws: Workspace, watches: PullRequestWatchService, dispatcher: MessageDispatcher
let messages: QueuedMessage[], paused: boolean, errors: AgentEvent[]
let state: AgentSessionInfo['state'], own: boolean, doneAt: number | null
let prs: Record<string, Partial<PullRequestInfo>>
let send: ReturnType<typeof vi.fn>

/** A real dispatcher and watcher over one thread, as a restarted host has them. */
function start() {
  dispatcher = new MessageDispatcher({
    shutdown: () => false,
    has: () => true,
    get: () => ({ id: 'session', taskId: 'task', state, provider: 'claude-code', covers: [cwd] }),
    queued: () => messages,
    queuePaused: () => paused,
    stoppedByPerson: () => false,
    stopMark: () => null,
    markStop: () => {},
    latestEvent: () => undefined,
    threadDone: () => !!doneAt,
    providerWait: () => null,
    transitioning: new Set(),
    activeTools: new Map(),
    runners: new Map(),
    live: new Map(),
    feedbackStale: (message: QueuedMessage) => watches.isStale(message),
    ownsCheckout: () => own,
    record: (_id: string, event: AgentEvent) => {
      if (event.kind === 'queue') {
        messages = event.messages
        paused = !!event.paused
      } else errors.push(event)
    },
    send,
  } as unknown as MessageDispatcherHost)
  watches = new PullRequestWatchService(
    db,
    ws,
    {
      list: () => [{ id: 'session', covers: [cwd] }],
      queued: () => messages,
      dropQueued: (id: string, ids: string[]) => dispatcher.dropQueued(id, ids),
      markWaits: (id: string) => dispatcher.markWaits(id),
    } as unknown as AgentService,
    () => {},
  )
}

function feedback(number: number, title: string, branch = 'fix', extra: Partial<QueuedMessage> = {}): QueuedMessage {
  const text = `${title} ${number}`
  return {
    id: `${title}-${number}`,
    text,
    mode: 'queue',
    checkout: { cwd, branch },
    from: { kind: 'ramu', title, values: { '0': url(number) }, detail: text },
    ...extra,
  }
}
const merged = (number: number, branch = 'fix') =>
  feedback(number, 'Pull request {0} was merged', branch, { joins: true })
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 10))
const sent = () => send.mock.calls.map((call) => call[1] as string)
const ids = () => messages.map((message) => message.id)

beforeEach(() => {
  vi.resetAllMocks()
  db = openDb(':memory:')
  ws = new Workspace(db, '/tmp/ramu-stale-feedback-test')
  vi.spyOn(ws, 'listTasks').mockImplementation(
    () => [{ id: 'task', title: 'Fix', status: 'idle', doneAt }] as ReturnType<Workspace['listTasks']>,
  )
  messages = []
  errors = []
  paused = false
  state = 'idle'
  own = true
  doneAt = null
  prs = {}
  send = vi.fn().mockResolvedValue(undefined)
  vi.mocked(currentBranch).mockResolvedValue('fix')
  vi.mocked(switchObstacle).mockResolvedValue(null)
  vi.mocked(pullRequestStatus).mockImplementation(async (_cwd, link) => ({
    availability: 'ready',
    pullRequest: { url: link, state: 'open', checks: [], ...prs[link!] } as PullRequestInfo,
  }))
  start()
})
afterEach(async () => {
  await watches.stop()
  db.close()
})

describe('feedback that no longer applies', () => {
  it.each(['merged', 'closed'] as const)('leaves a paused queue once its pull request is %s', async (ended) => {
    prs[url(1)] = { state: ended }
    paused = true
    messages = [
      feedback(1, 'Failing checks on {0}'),
      feedback(1, 'Merge conflict on {0}'),
      feedback(1, 'Merge did not happen on {0}'),
      feedback(1, 'Checks passed on {0}'),
    ]
    await watches.tick(0)
    expect(messages).toEqual([])
    // A pause over nothing would only hold back the thread's goal and later messages.
    expect(paused).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it('goes when the checks pass or the conflict is gone, and stays while the service says neither', async () => {
    paused = true
    prs[url(1)] = { checks: [{ name: 'Build', state: 'success', url: null }], mergeable: 'clean' }
    prs[url(2)] = { checks: [{ name: 'Build', state: 'pending', url: null }], mergeable: 'unknown' }
    messages = [1, 2].flatMap((number) => [
      feedback(number, 'Failing checks on {0}'),
      feedback(number, 'Merge conflict on {0}'),
    ])
    await watches.tick(0)
    expect(ids()).toEqual(['Failing checks on {0}-2', 'Merge conflict on {0}-2'])
  })

  it('never takes a message a person wrote, asked for, edited or is editing, nor review comments', async () => {
    prs[url(1)] = { state: 'merged' }
    paused = true
    const theirs: QueuedMessage[] = [
      { id: 'typed', text: `Look at ${url(1)}`, mode: 'queue' },
      feedback(1, 'Review comments on {0}'),
      feedback(1, 'Failing checks on {0}', 'fix', { id: 'asked', chosen: true }),
      feedback(1, 'Failing checks on {0}', 'fix', { id: 'edited', text: 'Only fix the lint job' }),
      feedback(1, 'Merge conflict on {0}', 'fix', { id: 'held', held: true }),
    ]
    messages = theirs
    await watches.tick(0)
    expect(ids()).toEqual(theirs.map((message) => message.id))
  })

  it('keeps everything when the pull request cannot be read', async () => {
    paused = true
    vi.mocked(pullRequestStatus).mockRejectedValue(new Error('offline'))
    messages = [feedback(1, 'Failing checks on {0}')]
    await watches.tick(0)
    expect(ids()).toHaveLength(1)
  })

  it('is not sent by a restarted host before the first poll', async () => {
    prs[url(1)] = { state: 'merged' }
    messages = [feedback(1, 'Failing checks on {0}')]
    dispatcher.wakeBackground('session')
    await settle()
    expect(send).not.toHaveBeenCalled()
    expect(messages).toEqual([])
  })

  it('clears a stuck queue of two merged pull requests, so the thread hears of both merges and can finish', async () => {
    prs[url(1)] = prs[url(2)] = { state: 'merged' }
    messages = [
      feedback(1, 'Merge conflict on {0}', 'other'),
      feedback(1, 'Failing checks on {0}', 'other'),
      feedback(2, 'Merge conflict on {0}'),
      feedback(2, 'Failing checks on {0}'),
      merged(2),
      merged(1, 'other'),
    ]
    await watches.tick(0)
    await settle()
    expect(send).toHaveBeenCalledOnce()
    expect(sent()[0]).toContain('Pull request {0} was merged 2')
    expect(sent()[0]).toContain('Pull request {0} was merged 1')
    expect(sent()[0]).not.toContain('Failing checks')
    expect(messages).toEqual([])
  })

  it('drops the merge notices of a thread already marked done', async () => {
    prs[url(1)] = { state: 'merged' }
    paused = true
    doneAt = 1
    messages = [feedback(1, 'Merge conflict on {0}'), merged(1)]
    await watches.tick(0)
    expect(messages).toEqual([])
  })
})

describe('feedback for an open pull request on another branch', () => {
  beforeEach(() => {
    vi.mocked(currentBranch).mockResolvedValue('second')
  })

  it('has the agent switch first in the thread’s own clean worktree', async () => {
    messages = [feedback(1, 'Failing checks on {0}')]
    await dispatcher.dispatchQueued('session')
    expect(sent()[0]).toContain('git switch fix')
    expect(sent()[0]).toContain('git switch second')
    expect(messages).toEqual([])
  })

  it('waits for Send now in the project’s own folder', async () => {
    own = false
    messages = [feedback(1, 'Failing checks on {0}')]
    await dispatcher.dispatchQueued('session')
    expect(send).not.toHaveBeenCalled()
    expect(messages[0]!.waits).toEqual({ reason: 'branch', branch: 'fix', on: 'second' })
    await dispatcher.sendQueuedNow('session', messages[0]!.id)
    expect(sent()[0]).toContain('git switch fix')
  })

  it.each(['changes', 'elsewhere', 'missing'] as const)(
    'says why on the row and refuses Send now: %s',
    async (reason) => {
      vi.mocked(switchObstacle).mockResolvedValue(reason)
      messages = [feedback(1, 'Failing checks on {0}')]
      await dispatcher.dispatchQueued('session')
      expect(messages[0]!.waits).toEqual({ reason, branch: 'fix', on: 'second' })
      await expect(dispatcher.sendQueuedNow('session', messages[0]!.id)).rejects.toThrow('waiting for branch fix')
      expect(send).not.toHaveBeenCalled()
      expect(paused).toBe(false)
      expect(errors).toEqual([])
    },
  )

  it('switches nothing under a running turn, then delivers when it ends', async () => {
    state = 'running'
    dispatcher.enqueueBackground(
      'session',
      'Fix it',
      { cwd, branch: 'fix' },
      { kind: 'ramu', title: 'Failing checks on {0}', values: { '0': url(1) } },
    )
    await settle()
    expect(messages[0]!.waits).toEqual({ reason: 'turn', branch: 'fix', on: 'second' })
    await expect(dispatcher.sendQueuedNow('session', messages[0]!.id, true)).rejects.toThrow('turn ends')
    expect(send).not.toHaveBeenCalled()
    state = 'idle'
    await dispatcher.dispatchQueued('session')
    expect(sent()[0]).toContain('git switch fix')
  })

  it('never holds back what can go now, whatever order it was queued in', async () => {
    vi.mocked(switchObstacle).mockResolvedValue('changes')
    messages = [feedback(1, 'Merge conflict on {0}'), feedback(2, 'Failing checks on {0}', 'second'), merged(3, 'fix')]
    await dispatcher.dispatchQueued('session')
    await settle()
    expect(sent()[0]).toContain('Failing checks on {0} 2')
    expect(sent()[0]).toContain('Pull request {0} was merged 3')
    expect(ids()).toEqual(['Merge conflict on {0}-1'])
  })
})
