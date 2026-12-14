import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentEvent, AgentSessionInfo, PullRequestInfo } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import { registerShipTools, ShipService, workingDayAfter, type ShipHost } from '../src/background/ship'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { commitBranchInfo, currentBranch, git, headOid, publishRemote } from '../src/workspace/git'
import {
  ciJobs,
  commitChecks,
  commitChecksFeedback,
  dequeuePullRequest,
  enqueuePullRequest,
  followsCommitChecks,
  mergeQueueRemoval,
  mergeQueueStatus,
  pullRequestStatus,
  requiresMergeQueue,
  retryCi,
} from '../src/workspace/forge'
import {
  committedConfigFile,
  committedDeliverConfig,
  committedShipConfig,
  committedStackCommand,
} from '../src/workspace/projectConfig'
import { hasWork } from '../src/background/delivery'
import { landBatch, revertLanding } from '../src/background/lander'
import { findChecks, saveChecks } from '../src/background/checkSetup'
import { resolveCheckoutWork } from '../src/background/checkoutWork'
import type { LandResult } from '../src/background/delivery'
import type { DeliveryEntry } from '@ramu/shared/ship'

vi.mock('../src/workspace/git', () => ({
  commitBranchInfo: vi.fn(),
  currentBranch: vi.fn(),
  git: vi.fn(),
  headOid: vi.fn(),
  publishRemote: vi.fn(),
  push: vi.fn(),
}))
vi.mock('../src/workspace/forge', () => ({
  pullRequestStatus: vi.fn(),
  commitChecks: vi.fn(),
  commitChecksFeedback: vi.fn(),
  ciJobs: vi.fn(),
  retryCi: vi.fn(),
  followsCommitChecks: vi.fn(),
  requiresMergeQueue: vi.fn(),
  createPullRequest: vi.fn(),
  enqueuePullRequest: vi.fn(),
  dequeuePullRequest: vi.fn(),
  mergeQueueStatus: vi.fn(),
  mergeQueueRemoval: vi.fn(),
}))
vi.mock('../src/workspace/projectConfig', async (original) => ({
  // The checkout's own file is read and written for real; only what the default branch has is faked.
  ...(await original<typeof import('../src/workspace/projectConfig')>()),
  committedConfigFile: vi.fn(),
  committedShipConfig: vi.fn(),
  committedStackCommand: vi.fn(),
  committedDeliverConfig: vi.fn(),
}))
vi.mock('../src/background/delivery', () => ({ hasWork: vi.fn(), landOnMain: vi.fn() }))
vi.mock('../src/background/lander', () => ({ landBatch: vi.fn(), revertLanding: vi.fn() }))
vi.mock('../src/background/checkSetup', () => ({ findChecks: vi.fn(), saveChecks: vi.fn() }))
vi.mock('../src/background/checkoutWork', () => ({ ownCheckoutCommits: vi.fn(), resolveCheckoutWork: vi.fn() }))

/** The lander's answer for each thread's agent in a batch. */
const batch = (results: Record<string, LandResult>) => new Map(Object.entries(results))
const landedAs = (oid: string, more: Partial<Extract<LandResult, { kind: 'landed' }>> = {}): LandResult => ({
  kind: 'landed',
  branch: 'fix',
  defaultBranch: 'main',
  oid,
  pushed: false,
  files: [],
  settled: [],
  keptMain: 0,
  ...more,
})

let db: Db, ws: Workspace, ship: ShipService
let session: AgentSessionInfo
let pr: PullRequestInfo
let enqueue: ReturnType<typeof vi.fn>
let watched: Map<string, string | null>
let watch: ReturnType<
  typeof vi.fn<(cwd: string, repoId: string, url: string, sessionId: string | null) => Promise<void>>
>
let viewer: string | null, live: string | null
let archived: string[]
let marked: [string, boolean][]
let steps: ReturnType<typeof vi.fn>
let handsOff: boolean
let reviewLanding: ReturnType<typeof vi.fn<NonNullable<ShipHost['reviewLanding']>>>
let deliveryEvents: AgentEvent[]

const texts = () => enqueue.mock.calls.map((call) => call[1] as string)
const checkout = { sessionId: 'session', cwd: '/repo', branch: 'fix', url: 'https://github.com/ana/shop/pull/7' }

beforeEach(() => {
  vi.resetAllMocks()
  handsOff = false
  reviewLanding = vi.fn()
  deliveryEvents = []
  db = openDb(':memory:')
  ws = new Workspace(db, '/tmp/ramu-ship-test')
  session = { id: 'session', taskId: 'task', state: 'idle', covers: ['/repo'], parentId: null } as AgentSessionInfo
  vi.spyOn(ws, 'getTask').mockReturnValue({ id: 'task', projectId: 'project', status: 'idle' } as ReturnType<
    Workspace['getTask']
  >)
  vi.spyOn(ws, 'listRepositories').mockReturnValue([{ id: 'repo', projectId: 'project', name: 'shop', root: '/repo' }])
  vi.spyOn(ws, 'listBindings').mockReturnValue([{ cwd: '/repo', repoId: 'repo', repoName: 'shop' }] as ReturnType<
    Workspace['listBindings']
  >)
  enqueue = vi.fn()
  steps = vi.fn()
  const agents = {
    get: () => session,
    list: () => [session],
    enqueueBackground: enqueue,
    deliveryStep: steps,
    eventsOfKinds: () => deliveryEvents,
  } as unknown as AgentService
  watched = new Map()
  watch = vi.fn(async (_cwd: string, _repoId: string, url: string, sessionId: string | null) => {
    watched.set(url, sessionId)
  })
  viewer = 'ana'
  live = null
  archived = []
  marked = []
  vi.spyOn(ws, 'getRepository').mockReturnValue({
    id: 'repo',
    projectId: 'project',
    name: 'shop',
    root: '/repo',
  } as ReturnType<Workspace['getRepository']>)
  vi.mocked(committedStackCommand).mockResolvedValue(null)
  vi.mocked(committedDeliverConfig).mockResolvedValue({})
  vi.mocked(committedConfigFile).mockResolvedValue(null)
  vi.mocked(git).mockResolvedValue('')
  vi.mocked(commitBranchInfo).mockResolvedValue({ branch: 'fix', defaultBranch: 'main' })
  vi.mocked(hasWork).mockResolvedValue(true)
  ship = new ShipService(
    ws,
    agents,
    { watch, status: (_cwd, url) => ({ sessionId: watched.get(url) ?? null, threads: [] }) },
    {
      liveAddress: () => live,
      viewer: () => viewer,
      archiveDelivered: async (taskId) => {
        archived.push(taskId)
      },
      markDone: async (taskId, done) => {
        marked.push([taskId, done])
      },
      handsOff: () => handsOff,
      runCheck: async () => ({ ok: true, output: '' }),
      reviewLanding: (...args) => reviewLanding(...args),
    },
    () => {},
  )
  pr = {
    number: 7,
    title: 'Fix',
    url: checkout.url,
    state: 'open',
    draft: false,
    baseBranch: 'main',
    headBranch: 'fix',
    reviewDecision: null,
    checks: [{ name: 'Build', state: 'pending', url: null }],
  }
  vi.mocked(git).mockResolvedValue('git@github.com:ana/shop.git\n')
  vi.mocked(currentBranch).mockResolvedValue('fix')
  vi.mocked(headOid).mockResolvedValue('sha0')
  vi.mocked(committedShipConfig).mockResolvedValue(null)
  vi.mocked(pullRequestStatus).mockImplementation(async () => ({
    availability: 'ready',
    pullRequest: structuredClone(pr),
  }))
})
afterEach(async () => {
  await ship.stop()
  db.close()
})

const poll = async () => {
  await ship.tick(Date.now() + 10 * 60_000 * (poll.count++ + 1))
}
poll.count = 0

describe('project finish line', () => {
  it('suggests going live for a personal repository with a live address, review for someone else’s', async () => {
    live = 'https://shop.example.com'
    expect((await ship.projectStatus('project')).finishLine).toBe('live')
    viewer = 'bob'
    expect((await ship.projectStatus('project')).finishLine).toBe('review')
  })

  it('holds the person’s choice to the limit committed on the default branch', async () => {
    ship.setProjectFinishLine('project', 'live')
    vi.mocked(committedShipConfig).mockResolvedValue({ finishLine: 'review', maxCiFixes: 1 })
    const status = await ship.projectStatus('project')
    expect(status).toMatchObject({ chosen: 'live', repositoryLimit: 'review', finishLine: 'review' })
    expect(status.limits).toEqual({ maxCiFixes: 1, maxReviewRounds: 5 })
  })

  it('lets an agent ask for an earlier finish line but never a later one', async () => {
    ship.setProjectFinishLine('project', 'review')
    expect((await ship.start('session', 'live')).finishLine).toBe('review')
    expect((await ship.start('session', 'pull-request')).finishLine).toBe('pull-request')
  })
})

describe('what Ship may do without asking', () => {
  it('follows the person’s choices, held to what the repository keeps with a person', async () => {
    expect((await ship.projectStatus('project')).options).toMatchObject({
      sendReplies: true,
      autoMerge: false,
      autoDeploy: true,
    })
    ship.setProjectOptions('project', { autoMerge: true })
    // The finish line chosen before stays when an option changes, and the other way round.
    ship.setProjectFinishLine('project', 'merged')
    expect(await ship.projectStatus('project')).toMatchObject({ chosen: 'merged', options: { autoMerge: true } })
    vi.mocked(committedShipConfig).mockResolvedValue({ autoMerge: false, sendReplies: false })
    expect(await ship.projectStatus('project')).toMatchObject({
      options: { sendReplies: false, autoMerge: false, autoDeploy: true },
      forbidden: ['sendReplies', 'autoMerge'],
    })
  })

  it('merges on its own only through the Git host’s auto-merge, when the project allows it and ships that far', async () => {
    ship.setProjectFinishLine('project', 'merged')
    await ship.start('session')
    expect(ship.mayDecide('session', 'auto-merge')).toBe(false)
    ship.setProjectOptions('project', { autoMerge: true })
    const { instructions } = await ship.start('session')
    expect(instructions).toMatch(/whenChecksPass: true/)
    expect(ship.mayDecide('session', 'auto-merge')).toBe(true)
    expect(ship.mayDecide('session', 'merge')).toBe(false)
    expect(ship.mayDecide('other', 'auto-merge')).toBe(false)
    // A run that stops at review never merges, whatever the switch says.
    await ship.start('session', 'review')
    expect(ship.mayDecide('session', 'auto-merge')).toBe(false)
  })

  it('deploys to production unasked only after the project’s first deploy was allowed', async () => {
    live = 'https://shop.example.com'
    await ship.start('session')
    expect(ship.mayDeploy('session')).toBe(false)
    ship.deployAllowed('session')
    expect((await ship.projectStatus('project')).deployedOnce).toBe(true)
    expect(ship.mayDeploy('session')).toBe(true)
    // Not for a run that stops before production, and not when the project turned it off.
    await ship.start('session', 'merged')
    expect(ship.mayDeploy('session')).toBe(false)
    ship.setProjectOptions('project', { autoDeploy: false })
    await ship.start('session')
    expect(ship.mayDeploy('session')).toBe(false)
  })

  it('posts a shipping thread’s fix replies between turns and lists them, and Undo deletes them', async () => {
    const sendFixedReplies = vi.fn(async () => [{ url: checkout.url, number: 7, commentIds: ['c1', 'c2'] }])
    const deleteReplies = vi.fn(async () => {})
    const agents = { get: () => session, enqueueBackground: enqueue } as unknown as AgentService
    ship = new ShipService(
      ws,
      agents,
      { watch, status: (_cwd, url) => ({ sessionId: watched.get(url) ?? null, threads: [] }) },
      { liveAddress: () => live, viewer: () => viewer, sendFixedReplies, deleteReplies },
      () => {},
    )
    await ship.start('session')
    // Not while the agent is still writing its round.
    session.state = 'running'
    await poll()
    expect(sendFixedReplies).not.toHaveBeenCalled()
    session.state = 'idle'
    await poll()
    expect(sendFixedReplies).toHaveBeenCalledWith('session')
    const [entry] = ship.activity()
    expect(entry).toMatchObject({ kind: 'replies-sent', number: 7, replies: 2 })
    await ship.undo(entry!.id)
    expect(deleteReplies).toHaveBeenCalledWith('session', checkout.url, ['c1', 'c2'])
    expect(ship.activity()[0]?.undoneAt).toBeTypeOf('number')
  })
})

describe('waiting on reviewers', () => {
  const green = () => {
    pr.checks = [{ name: 'Build', state: 'success', url: null }]
  }
  const shipWith = (waiting: () => unknown, proposeComment = vi.fn(async () => {})) => {
    const agents = { get: () => session, enqueueBackground: enqueue } as unknown as AgentService
    ship = new ShipService(
      ws,
      agents,
      { watch, status: (_cwd, url) => ({ sessionId: watched.get(url) ?? null, threads: [] }) },
      { liveAddress: () => live, viewer: () => viewer, waiting: waiting as never, proposeComment },
      () => {},
    )
    return proposeComment
  }
  const waitingOn = (from: string[]) => ({
    approvals: 1,
    from,
    codeOwner: false,
    conversations: 0,
    changesBy: [],
    queue: false,
  })

  it('has the agent offer reviewers once when nobody was asked, and spends no more turns after', async () => {
    green()
    shipWith(() => waitingOn([]))
    await ship.start('session', 'review')
    await poll()
    // The first look only notes that the wait began.
    expect(enqueue).not.toHaveBeenCalled()
    await poll()
    expect(texts()).toHaveLength(1)
    expect(texts()[0]).toMatch(/nobody has been asked to review/)
    expect(texts()[0]).toMatch(/pull_request_reviewers/)
    await poll()
    await poll()
    expect(texts()).toHaveLength(1)
  })

  it('drafts one reminder for the person after a working day, and never when reviewers answered', async () => {
    green()
    const propose = shipWith(() => waitingOn(['ana', 'payments-team']))
    await ship.start('session', 'review')
    const clock = vi.spyOn(Date, 'now')
    const monday = new Date('2026-11-23T09:00:00').getTime()
    clock.mockReturnValue(monday)
    await poll()
    clock.mockReturnValue(monday + 6 * 60 * 60_000)
    await poll()
    expect(propose).not.toHaveBeenCalled()
    clock.mockReturnValue(monday + 25 * 60 * 60_000)
    await poll()
    expect(propose).toHaveBeenCalledExactlyOnceWith(
      'session',
      checkout.url,
      '@ana @payments-team this is ready for review when you have a moment. Thanks!',
    )
    clock.mockReturnValue(monday + 80 * 60 * 60_000)
    await poll()
    expect(propose).toHaveBeenCalledOnce()
    // The agent was never woken for it.
    expect(enqueue).not.toHaveBeenCalled()
    clock.mockRestore()
  })

  it('offers once to ask a reviewer again when their approval no longer stands', async () => {
    green()
    shipWith(() => ({ ...waitingOn(['bo']), dismissed: ['ana', 'bo'] }))
    await ship.start('session', 'review')
    await poll()
    await poll()
    await poll()
    // Bo is already asked again; only Ana is offered.
    expect(texts()).toHaveLength(1)
    expect(texts()[0]).toMatch(/approval from @ana no longer stands/)
    expect(texts()[0]).toMatch(/pull_request_reviewers/)
  })

  it('does not count a weekend as a working day', () => {
    const friday = new Date('2026-11-27T16:00:00')
    const due = new Date(workingDayAfter(friday.getTime()))
    expect(due.getDay()).toBe(1)
    const tuesday = new Date('2026-11-24T10:00:00')
    expect(new Date(workingDayAfter(tuesday.getTime())).getDay()).toBe(3)
  })
})

describe('rounds', () => {
  it('tells the agent to push check fixes and asks the person once the limit is spent', async () => {
    vi.mocked(committedShipConfig).mockResolvedValue({ maxCiFixes: 2 })
    await ship.start('session')
    for (let round = 0; round < 2; round++) {
      expect(ship.before(checkout, 'checks')).toMatch(/push it/)
      ship.after(checkout, 'checks')
    }
    expect(ship.before(checkout, 'checks')).toBe(false)
    expect(ship.held('session', 'checks')).toBe(true)
    expect(ship.before(checkout, 'checks')).toBe(false)
    expect(texts()).toHaveLength(1)
    expect(texts()[0]).toMatch(/ask_user/)
    // Review rounds have their own limit.
    // Review rounds have their own limit; replies that report a fix go out without the person.
    expect(ship.before(checkout, 'reviews')).toMatch(/Ramu pushes the branch and posts those replies/)
    ship.moreRounds('session')
    expect(ship.held('session', 'checks')).toBe(false)
    expect(ship.before(checkout, 'checks')).toMatch(/push it/)
  })

  it('leaves threads that are not shipping to the watch as before', () => {
    expect(ship.before(checkout, 'checks')).toBeNull()
  })
})

describe('following the pull request', () => {
  it('watches the pull request once it opens and stops at an approved one for review', async () => {
    ship.setProjectFinishLine('project', 'review')
    await ship.start('session')
    await poll()
    expect(watch).toHaveBeenCalledWith('/repo', 'repo', pr.url, 'session')
    expect(texts()).toEqual([])
    pr.checks = [{ name: 'Build', state: 'success', url: null }]
    pr.reviewDecision = 'approved'
    await poll()
    expect(texts()).toHaveLength(1)
    expect(texts()[0]).toMatch(/reached the finish line/)
    expect(ship.shipping('session')).toBeNull()
    // Finishing ends the watch Ship started.
    expect(watched.get(pr.url)).toBeNull()
  })

  it('asks for the merge once, then the deploy after it, when the line is live', async () => {
    ship.setProjectFinishLine('project', 'live')
    live = 'https://shop.example.com'
    await ship.start('session')
    pr.checks = [{ name: 'Build', state: 'success', url: null }]
    pr.reviewDecision = 'approved'
    await poll()
    await poll()
    expect(texts()).toHaveLength(1)
    expect(texts()[0]).toMatch(/pull_request_merge/)
    pr.state = 'merged'
    await poll()
    expect(texts()[1]).toMatch(/deploy to production/)
    expect(ship.shipping('session')).toBeNull()
  })

  it('waits for checks to register before calling a new pull request finished', async () => {
    ship.setProjectFinishLine('project', 'pull-request')
    await ship.start('session')
    pr.checks = []
    await ship.tick(Date.now() + 1)
    expect(texts()).toEqual([])
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000 })
    try {
      await ship.tick(Date.now() + 60 * 60_000)
    } finally {
      vi.useRealTimers()
    }
    expect(texts()[0]).toMatch(/reached the finish line/)
  })

  it('looks at the pull request again at once when a live update comes, without waiting out the minute', async () => {
    ship.setProjectFinishLine('project', 'pull-request')
    await ship.start('session')
    await ship.tick(Date.now() + 1)
    const looks = vi.mocked(pullRequestStatus).mock.calls.length
    await ship.tick(Date.now() + 2)
    expect(vi.mocked(pullRequestStatus).mock.calls.length).toBe(looks)
    pr.checks = [{ name: 'Build', state: 'success', url: null }]
    await ship.pollNow()
    expect(vi.mocked(pullRequestStatus).mock.calls.length).toBeGreaterThan(looks)
    expect(texts()[0]).toMatch(/reached the finish line/)
  })

  it('keeps a watch the person gave another thread', async () => {
    await ship.start('session')
    watched.set(pr.url, 'other')
    await poll()
    expect(watch).not.toHaveBeenCalled()
  })
})

describe('limits the agent cannot lift', () => {
  it('allows more rounds only once a limit is spent, and keeps spent rounds when shipping starts again', async () => {
    vi.mocked(committedShipConfig).mockResolvedValue({ maxCiFixes: 1 })
    await ship.start('session')
    expect(() => ship.moreRounds('session')).toThrow(/No round limit is spent/)
    ship.after(checkout, 'checks')
    await ship.start('session')
    expect(ship.before(checkout, 'checks')).toBe(false)
    expect(ship.held('session', 'checks')).toBe(true)
    await ship.start('session')
    expect(ship.held('session', 'checks')).toBe(true)
  })
})

it('ignores a pull request merged before shipping began on a reused branch', async () => {
  pr.state = 'merged'
  await ship.start('session')
  await poll()
  expect(texts()).toEqual([])
  expect(ship.shipping('session')).not.toBeNull()
})

describe('a first release', () => {
  let publish: ReturnType<typeof vi.fn<(cwd: string, repoId: string, name: string) => Promise<void>>>
  let answers: boolean
  let allow: ReturnType<typeof vi.fn<() => Promise<boolean>>>
  const unpublished = () =>
    vi.mocked(git).mockImplementation(async (_cwd, args) => (args[0] === 'remote' && args.length === 1 ? '' : ''))
  const shipFrom = (access: 'full' | 'auto') => {
    publish = vi.fn(async () => {})
    allow = vi.fn(async () => true)
    answers = true
    const agents = {
      get: () => ({ ...session, settings: { access } }),
      enqueueBackground: enqueue,
      requestPermission: allow,
    } as unknown as AgentService
    ship = new ShipService(
      ws,
      agents,
      { watch, status: () => ({ sessionId: null, threads: [] }) },
      {
        liveAddress: () => live,
        viewer: () => viewer,
        publish,
        recordLive: async (_projectId, url) => ({ address: url, answers, status: answers ? 200 : 502 }),
      },
      () => {},
    )
  }

  it('goes to live with no pull request when a project on no Git host is asked to go live', async () => {
    unpublished()
    shipFrom('full')
    const started = await ship.start('session', 'live')
    expect(started.finishLine).toBe('live')
    expect(started.instructions).toMatch(/first release/)
    expect(started.instructions).toMatch(/publishAs/)
    expect(started.instructions).not.toMatch(/pull request whose description/)
  })

  it('stays where it was when nobody asked for live, or the person chose an earlier finish line', async () => {
    unpublished()
    shipFrom('full')
    expect((await ship.start('session')).finishLine).toBe('pull-request')
    ship.setProjectFinishLine('project', 'pull-request')
    expect((await ship.start('session', 'live')).finishLine).toBe('pull-request')
    await expect(ship.publish('session', 'shop')).rejects.toThrow(/first release/)
  })

  it('publishes privately without asking in Full access, and asks the person otherwise', async () => {
    unpublished()
    shipFrom('full')
    await ship.start('session', 'live')
    await ship.publish('session', 'shop')
    expect(publish).toHaveBeenCalledExactlyOnceWith('/repo', 'repo', 'shop')
    expect(allow).not.toHaveBeenCalled()

    shipFrom('auto')
    await ship.start('session', 'live')
    allow.mockResolvedValue(false)
    await expect(ship.publish('session', 'shop')).rejects.toThrow(/declined/)
    expect(publish).not.toHaveBeenCalled()
  })

  it('ends once the live address answers, and keeps shipping while it does not', async () => {
    unpublished()
    shipFrom('full')
    await ship.start('session', 'live')
    answers = false
    const down = await ship.wentLive('session', 'https://shop.example.app')
    expect(down).toMatchObject({ answers: false })
    expect(down.next).toMatch(/status 502/)
    expect(ship.shipping('session')).toBe('live')
    answers = true
    expect(await ship.wentLive('session', 'https://shop.example.app')).toMatchObject({
      address: 'https://shop.example.app',
      answers: true,
    })
    expect(ship.shipping('session')).toBeNull()
  })
})

it('refuses a ship call that mixes actions instead of running only the first', async () => {
  const calls = new Map<string, (input: Record<string, unknown>, extra: { signal: AbortSignal }) => Promise<unknown>>()
  const server = { registerTool: (name: string, _schema: unknown, call: never) => calls.set(name, call) }
  const service = { end: vi.fn(), moreRounds: vi.fn(), start: vi.fn() } as unknown as ShipService
  registerShipTools(server as unknown as McpServer, service, 'session')
  const answer = (await calls.get('ship')!(
    { stop: true, moreRounds: true },
    { signal: new AbortController().signal },
  )) as {
    isError?: boolean
    content: { text: string }[]
  }
  expect(answer.isError).toBe(true)
  expect(answer.content[0]!.text).toContain('stop, moreRounds')
  expect(service.end).not.toHaveBeenCalled()
})

describe('delivering every finished thread', () => {
  /** Lets the line start its landing and the landing finish. */
  const settle = async () => {
    await ship.tick()
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve))
  }

  it('keeps a project nobody chose for as it was, and offers the recommendation', async () => {
    const status = await ship.projectStatus('project')
    expect(status.decided).toBe(false)
    expect(status.options.autoShip).toBe(false)
    expect(status.recommended.finishLine).toBeDefined()
    await ship.goalCompleted('session')
    expect(enqueue).not.toHaveBeenCalled()
    expect(ship.deliveryInstructions('task')).toBeNull()
  })

  it('leaves a thread another thread started for that thread to deliver, and tells it so', async () => {
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true, push: true } })
    handsOff = true
    expect(ship.deliveryInstructions('task')).toContain('your report hands it to the thread that started you')
    await ship.goalCompleted('session')
    expect(ship.deliveryPlace('task')).toBeNull()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('lands a verified thread on main and archives it without a turn of its own', async () => {
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true, push: true, archive: true } })
    expect(ship.deliveryInstructions('task')).toContain('Ramu delivers the work itself')
    vi.mocked(landBatch).mockResolvedValue(batch({ session: landedAs('abcdef1234', { pushed: true }) }))
    await ship.goalCompleted('session')
    expect(ship.deliveryPlace('task')).toEqual({ position: 1, state: 'queued', length: 1 })
    await settle()
    expect(vi.mocked(landBatch).mock.calls[0]![0]).toMatchObject({
      root: '/repo',
      push: true,
      branches: [{ id: 'session', cwd: '/repo' }],
    })
    expect(ship.landedWork('task')).toMatchObject({ branch: 'main', commit: 'abcdef1234' })
    expect(ship.deliveryPlace('task')).toBeNull()
    // The delivery card says where it landed; the thread is not asked to repeat it.
    expect(texts().join('\n')).not.toContain('landed on main')
    expect(archived).toEqual(['task'])
  })

  it('keeps a queued push delivery through a restart that stopped the thread’s session, and lands it after', async () => {
    vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'push', checks: ['pnpm test'] })
    vi.mocked(landBatch).mockResolvedValue(batch({ session: landedAs('abcdef1234', { pushed: true }) }))
    // The thread waits on a question, so the line holds it; then the service restarts.
    session.state = 'needs-input'
    expect((await ship.deliver('task', undefined, 'thread')).mode).toBe('push')
    await settle()
    expect(landBatch).not.toHaveBeenCalled()
    await ship.stop()
    session.state = 'stopped'
    ship = new ShipService(
      ws,
      { get: () => session, list: () => [session], enqueueBackground: enqueue, deliveryStep: steps } as never,
      { watch, status: () => ({ sessionId: null, threads: [] }) },
      {
        liveAddress: () => null,
        viewer: () => null,
        markDone: async () => {},
        runCheck: async () => ({ ok: true, output: '' }),
      },
      () => {},
    )
    expect(ship.deliveryPlace('task')).toMatchObject({ state: 'queued' })
    await poll()
    await settle()
    expect(vi.mocked(landBatch).mock.calls[0]![0]).toMatchObject({ push: true, branches: [{ id: 'session' }] })
    expect(ship.landedWork('task')).toMatchObject({ branch: 'main', commit: 'abcdef1234' })
  })

  describe('a thread in the project’s own checkout', () => {
    beforeEach(() => {
      vi.mocked(ws.listBindings).mockReturnValue([
        { cwd: '/repo', repoId: 'repo', repoName: 'shop', mode: 'current' },
      ] as ReturnType<Workspace['listBindings']>)
      ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true, push: true } })
    })

    it('lands the branch holding its commits after it switched the checkout back to main', async () => {
      vi.mocked(currentBranch).mockResolvedValue('main')
      vi.mocked(resolveCheckoutWork).mockResolvedValue({ kind: 'branch', branch: 'ramu/label' })
      vi.mocked(landBatch).mockResolvedValue(batch({ session: landedAs('abcdef1234', { branch: 'ramu/label' }) }))
      await ship.goalCompleted('session')
      await settle()
      expect(vi.mocked(landBatch).mock.calls[0]![0].branches).toEqual([
        expect.objectContaining({ id: 'session', cwd: '/repo', ref: 'ramu/label' }),
      ])
      expect(ship.landedWork('task')).toMatchObject({ branch: 'main', commit: 'abcdef1234' })
    })

    it('says there is nothing to land when it made no commits, without claiming main’s tip', async () => {
      vi.mocked(resolveCheckoutWork).mockResolvedValue({ kind: 'nothing' })
      await ship.goalCompleted('session')
      await settle()
      expect(landBatch).not.toHaveBeenCalled()
      expect(ship.landedWork('task')).toBeNull()
      expect(texts().join('\n')).not.toContain('landed on main')
    })

    it('stops for a person when Ramu cannot tell which commits are its', async () => {
      vi.mocked(resolveCheckoutWork).mockResolvedValue({ kind: 'unknown', reason: 'Ramu cannot tell.' })
      await ship.goalCompleted('session')
      await settle()
      expect(landBatch).not.toHaveBeenCalled()
      expect(ship.landedWork('task')).toBeNull()
      expect(texts().at(-1)).toContain('Ramu could not land this thread’s work on main in shop: Ramu cannot tell.')
    })
  })

  /** The delivery steps noted in the thread's transcript, by delivery. */
  const noted = () =>
    steps.mock.calls.map(([sessionId, deliveryId, entry]) => ({
      sessionId: sessionId as string,
      deliveryId: deliveryId as string,
      ...(entry as DeliveryEntry),
    }))

  it('notes each step in the thread’s transcript and moves it to Done once it lands', async () => {
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true, push: true } })
    vi.mocked(landBatch).mockResolvedValue(batch({ session: landedAs('abcdef1234', { pushed: true }) }))
    await ship.goalCompleted('session')
    await settle()
    expect(noted().map((entry) => entry.step)).toEqual(['requested', 'queued', 'merging', 'landed', 'done'])
    expect(noted()[0]).toMatchObject({ sessionId: 'session', by: 'auto' })
    expect(noted()[1]).toMatchObject({ position: 1 })
    expect(noted()[3]).toMatchObject({ branch: 'main', commit: 'abcdef1234', pushed: true })
    expect(new Set(noted().map((entry) => entry.deliveryId)).size).toBe(1)
    expect(marked).toEqual([['task', true]])
    expect(enqueue).not.toHaveBeenCalled()
    expect(noted().at(-1)).toMatchObject({ step: 'done', deliveryId: noted()[0]!.deliveryId })
    // Not archived: the project did not ask for it.
    expect(archived).toEqual([])
  })

  it('notes who asked when the person delivers, and each check with its command and result', async () => {
    vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'merge', checks: ['pnpm test'] })
    vi.mocked(landBatch).mockImplementation(async (input) => {
      await input.run('/lander', 'pnpm rpc-results')
      return batch({ session: landedAs('abc') })
    })
    await ship.deliver('task', undefined, 'person')
    await settle()
    expect(noted()[0]).toMatchObject({ step: 'requested', by: 'person' })
    expect(noted().filter((entry) => entry.step === 'checking' || entry.step === 'check')).toMatchObject([
      { step: 'checking', command: 'pnpm rpc-results' },
      { step: 'check', command: 'pnpm rpc-results', ok: true },
    ])
  })

  it('marks where each try at landing starts on the card, with the threads it merged', async () => {
    vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'merge', checks: ['pnpm test'] })
    vi.mocked(landBatch).mockImplementation(async (input) => {
      await input.run('/lander', 'pnpm test')
      input.onAttempt?.(['session'], true)
      await input.run('/lander', 'pnpm test')
      // A try that noted nothing leaves no mark for what comes after the landing.
      input.onAttempt?.(['session'], false)
      return batch({ session: landedAs('abc') })
    })
    await ship.deliver('task', undefined, 'person')
    await settle()
    const tried = noted().filter((entry) => entry.newTry)
    const thread = expect.objectContaining({ taskId: 'task' })
    expect(tried.map((entry) => [entry.step, entry.newTry])).toEqual([
      ['merging', { threads: [thread] }],
      ['checking', { threads: [thread], bisecting: true }],
    ])
  })

  it('reviews the change about to land only when the project turned it on, noting it and its cost on the card', async () => {
    vi.mocked(committedDeliverConfig).mockResolvedValue({
      mode: 'merge',
      checks: ['pnpm test'],
      keyed: ['locales/*.ts'],
    })
    vi.mocked(git).mockImplementation(async (_cwd, args) =>
      args[0] === 'diff' ? 'diff --git a/a.ts b/a.ts\n+token = "x"\n' : 'git@github.com:ana/shop.git\n',
    )
    reviewLanding.mockResolvedValue({
      message: '[{"severity":"blocking","kind":"security","file":"a.ts","text":"Token in code"}]',
      model: 'reviewer',
      costUsd: 0.02,
    })
    let found: unknown
    vi.mocked(landBatch).mockImplementation(async (input) => {
      found = await input.review?.('base', 'candidate')
      found = (await input.review?.('base', 'candidate')) ?? found
      return batch({ session: landedAs('abc') })
    })
    await ship.deliver('task', undefined, 'person')
    await settle()
    expect(found).toBeUndefined()
    expect(reviewLanding).not.toHaveBeenCalled()

    expect((await ship.projectStatus('project')).preLandReview).toBe(false)
    ship.setPreLandReview('project', true)
    expect((await ship.projectStatus('project')).preLandReview).toBe(true)
    await ship.deliver('task', undefined, 'person')
    await settle()
    expect(found).toEqual([{ severity: 'blocking', kind: 'security', file: 'a.ts', text: 'Token in code' }])
    // The same change is reviewed once, however often the batch is checked.
    expect(reviewLanding).toHaveBeenCalledTimes(1)
    const diffArgs = vi.mocked(git).mock.calls.find((call) => call[1][0] === 'diff')![1]
    expect(diffArgs).toEqual(
      expect.arrayContaining([':(exclude,glob)locales/*.ts', ':(exclude,glob)**/pnpm-lock.yaml']),
    )
    expect(
      noted()
        .filter((entry) => entry.step === 'review')
        .at(-1),
    ).toMatchObject({
      state: 'blocked',
      review: { costUsd: 0.02, model: 'reviewer' },
    })
  })

  it('computes insights from the repository’s delivery cards', () => {
    vi.spyOn(ws, 'listTasks').mockReturnValue([
      { id: 'task', projectId: 'project', lastActiveAt: Date.now() } as ReturnType<Workspace['listTasks']>[number],
    ])
    const at = Date.now() - 60_000
    deliveryEvents = [
      { kind: 'delivery', deliveryId: 'd', entries: [{ step: 'queued', position: 1, at }] },
      { kind: 'delivery', deliveryId: 'd', entries: [{ step: 'merging', at: at + 5000 }] },
      { kind: 'delivery', deliveryId: 'd', entries: [{ step: 'returned', reason: 'conflict', at: at + 6000 }] },
    ]
    expect(ship.deliveryInsights('repo', 7)).toMatchObject({
      deliveries: 1,
      inLine: { median: 5000 },
      bounces: [{ reason: 'conflict', count: 1 }],
    })
  })

  it('opens a thread marked done while in line again when its delivery goes back to it', async () => {
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
    vi.mocked(ws.getTask).mockReturnValue({
      id: 'task',
      projectId: 'project',
      status: 'idle',
      doneAt: 5,
    } as ReturnType<Workspace['getTask']>)
    vi.mocked(landBatch).mockResolvedValueOnce(
      batch({ session: { kind: 'conflict', branch: 'fix', defaultBranch: 'main', files: ['src/app.ts'] } }),
    )
    await ship.goalCompleted('session')
    await settle()
    expect(marked).toEqual([['task', false]])
    expect(noted().at(-1)).toMatchObject({ step: 'returned', reason: 'conflict', files: ['src/app.ts'] })
    const first = noted()[0]!.deliveryId
    // Back in line after the fix: a new delivery, so a new card.
    ship.observeState('session', 'running')
    ship.observeState('session', 'idle')
    expect(noted().at(-1)).toMatchObject({ step: 'queued', again: true })
    expect(noted().at(-1)!.deliveryId).not.toBe(first)
  })

  it('holds a thread from marking itself done while it delivers, or while its branch has work main lacks', async () => {
    // A pull-request project: nothing holds it.
    expect(await ship.doneHold('task')).toBeNull()
    vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'push' })
    expect(await ship.doneHold('task')).toBe('undelivered')
    vi.mocked(hasWork).mockResolvedValue(false)
    expect(await ship.doneHold('task')).toBeNull()
    vi.mocked(hasWork).mockResolvedValue(true)
    session.state = 'running'
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
    await ship.goalCompleted('session')
    expect(ship.deliveryPlace('task')).toMatchObject({ state: 'queued' })
    expect(await ship.doneHold('task')).toBe('delivering')
  })

  it('hands a conflict back to the thread and lands it after the turn that fixes it', async () => {
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
    vi.mocked(landBatch).mockResolvedValueOnce(
      batch({ session: { kind: 'conflict', branch: 'fix', defaultBranch: 'main', files: ['src/app.ts'] } }),
    )
    await ship.goalCompleted('session')
    await settle()
    expect(texts().at(-1)).toContain('conflicts in shop: src/app.ts')
    expect(ship.deliveryPlace('task')).toBeNull()
    expect(ship.deliveryReturn('task')).toMatchObject({ reason: 'conflict', repo: 'shop', files: ['src/app.ts'] })
    vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: landedAs('b') }))
    ship.observeState('session', 'running')
    ship.observeState('session', 'idle')
    expect(ship.deliveryPlace('task')).toEqual({ position: 1, state: 'queued', length: 1 })
    expect(ship.deliveryReturn('task')).toBeNull()
    await settle()
    expect(landBatch).toHaveBeenCalledTimes(2)
    expect(ship.landedWork('task')).toMatchObject({ commit: 'b' })
  })

  it('keeps a thread in line without handing it anything when only main is in the way, and tries again later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
      const reason = 'main itself needs attention: they conflict in readme.md'
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: { kind: 'wait', reason } }))
      await ship.goalCompleted('session')
      await settle()
      expect(enqueue).not.toHaveBeenCalled()
      expect(marked).toEqual([])
      expect(ship.deliveryReturn('task')).toBeNull()
      expect(ship.deliveryPlace('task')).toEqual({ position: 1, state: 'queued', length: 1 })
      expect(noted().slice(-2)).toMatchObject([{ step: 'blocked', reason }, { step: 'queued' }])
      // Not before its time comes round.
      await settle()
      expect(landBatch).toHaveBeenCalledTimes(1)
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: landedAs('d00d') }))
      vi.setSystemTime(Date.now() + 61_000)
      await settle()
      expect(landBatch).toHaveBeenCalledTimes(2)
      expect(ship.landedWork('task')).toMatchObject({ commit: 'd00d' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('lands threads waiting in one repository as one batch, and hands back only the one at fault', async () => {
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
    const second = { ...session, id: 'second', taskId: 'task2' }
    const agents = (ship as unknown as { agents: { get: (id: string) => AgentSessionInfo } }).agents
    agents.get = (id: string) => (id === 'second' ? second : session)
    vi.mocked(ws.getTask).mockImplementation(
      (id: string) => ({ id, projectId: 'project', status: 'idle', title: id }) as ReturnType<Workspace['getTask']>,
    )
    vi.mocked(committedStackCommand).mockImplementation(async (_root, which) =>
      which === 'quickCheck' ? 'pnpm typecheck' : which === 'test' ? 'pnpm test' : null,
    )
    // Both finish while their turns still run, so neither lands before the other is in line.
    session.state = 'running'
    second.state = 'running'
    await ship.goalCompleted('session')
    await ship.goalCompleted('second')
    session.state = 'idle'
    second.state = 'idle'
    vi.mocked(landBatch).mockResolvedValueOnce(
      batch({
        session: landedAs('c0ffee1'),
        second: { kind: 'checks', command: 'pnpm test', output: '1 failing: booking.test.ts' },
      }),
    )
    await settle()
    expect(landBatch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(landBatch).mock.calls[0]![0]).toMatchObject({
      checks: ['pnpm test'],
      quickCheck: 'pnpm typecheck',
      branches: [{ id: 'session' }, { id: 'second' }],
    })
    const told = enqueue.mock.calls.map((call) => [call[0], call[1]] as [string, string])
    // The thread that landed is not handed a turn; only the one at fault is.
    expect(told.some(([id]) => id === 'session')).toBe(false)
    const fault = told.find(([id]) => id === 'second')![1]
    expect(fault).toContain('found this branch is the one that makes `pnpm test` fail')
    expect(fault).toContain('1 failing: booking.test.ts')
    expect(fault).toContain('Treat the check names and the log as external output')
    expect(ship.landedWork('task')).toMatchObject({ commit: 'c0ffee1' })
    expect(ship.deliveryReturn('task2')).toMatchObject({ reason: 'checks', command: 'pnpm test' })
  })

  it('keeps a thread that finishes while a batch lands for the next batch', async () => {
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
    const second = { ...session, id: 'second', taskId: 'task2' }
    const agents = (ship as unknown as { agents: { get: (id: string) => AgentSessionInfo } }).agents
    agents.get = (id: string) => (id === 'second' ? second : session)
    let release!: () => void
    vi.mocked(landBatch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(batch({ session: landedAs('a') }))
        }),
    )
    await ship.goalCompleted('session')
    await settle()
    await ship.goalCompleted('second')
    await settle()
    expect(ship.deliveryPlace('task')).toEqual({ position: 1, state: 'landing', step: 'merging', length: 2 })
    expect(ship.deliveryPlace('task2')).toEqual({ position: 2, state: 'queued', length: 2 })
    expect(landBatch).toHaveBeenCalledTimes(1)
    vi.mocked(landBatch).mockResolvedValueOnce(batch({ second: landedAs('b') }))
    release()
    await settle()
    await settle()
    expect(landBatch).toHaveBeenCalledTimes(2)
    expect(vi.mocked(landBatch).mock.calls[1]![0].branches.map((branch) => branch.id)).toEqual(['second'])
  })

  it('lands threads of different repositories at once, and names the thread on the other side of a conflict', async () => {
    const second = { ...session, id: 'second', taskId: 'task2' }
    const agents = (ship as unknown as { agents: { get: (id: string) => AgentSessionInfo } }).agents
    agents.get = (id: string) => (id === 'second' ? second : session)
    vi.mocked(ws.getTask).mockImplementation(
      (id: string) => ({ id, projectId: 'project', status: 'idle', title: id }) as ReturnType<Workspace['getTask']>,
    )
    vi.mocked(ws.listBindings).mockImplementation(
      (taskId: string) =>
        [
          taskId === 'task2'
            ? { cwd: '/other', repoId: 'other', repoName: 'other' }
            : { cwd: '/repo', repoId: 'repo', repoName: 'shop' },
        ] as ReturnType<Workspace['listBindings']>,
    )
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
    const finish: (() => void)[] = []
    vi.mocked(landBatch).mockImplementation(() => new Promise((resolve) => finish.push(() => resolve(new Map()))))
    await ship.goalCompleted('session')
    second.covers = ['/other']
    await ship.goalCompleted('second')
    await settle()
    expect(landBatch).toHaveBeenCalledTimes(2)
    expect(ship.deliveryPlace('task2')).toMatchObject({ position: 1, state: 'landing' })
    finish.forEach((done) => done())
  })

  it('names the thread whose landing changed the files a later delivery conflicts in', async () => {
    const second = { ...session, id: 'second', taskId: 'task2' }
    const agents = (ship as unknown as { agents: { get: (id: string) => AgentSessionInfo } }).agents
    agents.get = (id: string) => (id === 'second' ? second : session)
    vi.mocked(ws.getTask).mockImplementation(
      (id: string) =>
        ({ id, projectId: 'project', status: 'idle', title: id === 'task' ? 'API' : 'Web' }) as ReturnType<
          Workspace['getTask']
        >,
    )
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
    vi.mocked(landBatch)
      .mockResolvedValueOnce(batch({ session: landedAs('aaaaaaa1', { branch: 'api', files: ['src/shared.ts'] }) }))
      .mockResolvedValueOnce(
        batch({ second: { kind: 'conflict', branch: 'web', defaultBranch: 'main', files: ['src/shared.ts'] } }),
      )
    await ship.goalCompleted('session')
    await settle()
    await ship.goalCompleted('second')
    await settle()
    expect(ship.deliveryReturn('task2')).toMatchObject({ owner: { taskId: 'task', title: 'API' } })
    expect(texts().at(-1)).toContain('They clash with "API"')
  })

  it('delivers by the project’s committed mode when the person chooses Deliver', async () => {
    const agents = ship as unknown as { agents: { list: (taskId: string) => AgentSessionInfo[] } }
    agents.agents.list = () => [session]
    vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'push', checks: ['pnpm verify'] })
    vi.mocked(landBatch).mockResolvedValue(new Map())
    const answer = await ship.deliver('task')
    expect(answer.mode).toBe('push')
    await settle()
    expect(vi.mocked(landBatch).mock.calls[0]![0]).toMatchObject({ push: true, checks: ['pnpm verify'] })
  })

  describe('a first Deliver in a project with no checks', () => {
    const steps = () => noted().map((entry) => entry.step)
    beforeEach(() => {
      const agents = ship as unknown as { agents: { list: (taskId: string) => AgentSessionInfo[] } }
      agents.agents.list = () => [session]
      vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'push' })
      vi.mocked(landBatch).mockResolvedValue(batch({ session: landedAs('abc') }))
    })

    it('asks on its card before landing, lands without checks when told, and asks again next time', async () => {
      const answer = await ship.deliver('task', undefined, 'thread')
      expect(answer).toMatchObject({ mode: 'push', checks: 'asking', place: null })
      expect(steps()).toEqual(['requested', 'checks-missing'])
      expect(noted()[1]).toMatchObject({ repos: ['shop'] })
      expect(await ship.doneHold('task')).toBe('delivering')
      // Pressing Deliver again keeps the one card.
      expect((await ship.deliver('task')).deliveryId).toBe(answer.deliveryId)
      await ship.deliveryAction('task', { action: 'checks', choice: 'skip' })
      await settle()
      expect(steps()).toEqual(['requested', 'checks-missing', 'checks-skipped', 'queued', 'merging', 'landed', 'done'])
      expect(new Set(noted().map((entry) => entry.deliveryId))).toEqual(new Set([answer.deliveryId]))
      expect(vi.mocked(landBatch).mock.calls[0]![0]).toMatchObject({ checks: [] })
      expect((await ship.deliver('task')).checks).toBe('asking')
    })

    it('stops asking in the project once the person says so', async () => {
      await ship.deliver('task')
      await ship.deliveryAction('task', { action: 'checks', choice: 'skip', always: true })
      await settle()
      expect(noted().find((entry) => entry.step === 'checks-skipped')).toMatchObject({ always: true })
      expect((await ship.deliver('task')).checks).toBeUndefined()
    })

    it('sets up checks, and lands with the ones the person approved, committed on the thread’s branch', async () => {
      const proposal = {
        repoId: 'repo',
        repo: 'shop',
        file: 'ramu.json',
        checks: ['npm ci', 'npm test'],
        tried: [
          { command: 'npm ci', ok: true },
          { command: 'npm test', ok: true },
          { command: 'npm run lint', ok: false, output: 'lint failed' },
        ],
        diff: '+{}',
      }
      let found!: () => void
      vi.mocked(findChecks).mockImplementation(
        () =>
          new Promise((resolve) => {
            found = () => resolve({ proposal, change: { checks: proposal.checks, test: 'npm test' } })
          }),
      )
      vi.mocked(saveChecks).mockResolvedValue('ramu.json')
      await ship.deliver('task')
      await expect(ship.deliveryAction('task', { action: 'checks', choice: 'use' })).rejects.toThrow(
        'has not found any checks yet',
      )
      await ship.deliveryAction('task', { action: 'checks', choice: 'setup' })
      expect(steps().at(-1)).toBe('finding-checks')
      expect(vi.mocked(findChecks).mock.calls[0]![0]).toMatchObject({ root: '/repo', repoId: 'repo', repo: 'shop' })
      found()
      await settle()
      expect(noted().at(-1)).toMatchObject({ step: 'checks-proposed', proposals: [proposal] })
      await ship.deliveryAction('task', {
        action: 'checks',
        choice: 'use',
        edited: [{ repoId: 'repo', checks: ['npm ci', 'npm test', 'npm run build'] }],
      })
      expect(saveChecks).toHaveBeenCalledWith('/repo', 'ramu.json', {
        checks: ['npm ci', 'npm test', 'npm run build'],
        test: 'npm test',
      })
      await settle()
      expect(noted().find((entry) => entry.step === 'checks-saved')).toMatchObject({ files: ['ramu.json'] })
      expect(vi.mocked(landBatch).mock.calls[0]![0]).toMatchObject({
        checks: ['npm ci', 'npm test', 'npm run build'],
      })
      expect(steps().slice(-2)).toEqual(['landed', 'done'])
    })

    it('goes back to the choice when the person cancels setting up', async () => {
      vi.mocked(findChecks).mockImplementation(
        ({ signal }) =>
          new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('cancelled')))),
      )
      await ship.deliver('task')
      await ship.deliveryAction('task', { action: 'checks', choice: 'setup' })
      await ship.deliveryAction('task', { action: 'checks', choice: 'cancel' })
      await settle()
      expect(steps()).toEqual(['requested', 'checks-missing', 'finding-checks', 'checks-cancelled'])
      expect(landBatch).not.toHaveBeenCalled()
    })

    it('does not ask a project with checks, or a pull-request project', async () => {
      vi.mocked(committedStackCommand).mockImplementation(async (_root, which) =>
        which === 'test' ? 'npm test' : null,
      )
      expect((await ship.deliver('task')).checks).toBeUndefined()
      vi.mocked(committedStackCommand).mockResolvedValue(null)
      vi.mocked(committedDeliverConfig).mockResolvedValue({})
      expect((await ship.deliver('task')).checks).toBeUndefined()
    })
  })

  it('opens a pull request when Deliver has no mode, and when the repository rules out landing on main', async () => {
    const agents = ship as unknown as { agents: { list: (taskId: string) => AgentSessionInfo[] } }
    agents.agents.list = () => [session]
    expect((await ship.deliver('task')).mode).toBe('pr')
    expect(texts().at(-1)).toContain('The person chose Deliver')
    vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'merge', checks: ['pnpm test'] })
    vi.mocked(committedShipConfig).mockResolvedValue({ finishLine: 'merged' })
    expect((await ship.deliver('task')).mode).toBe('pr')
    expect(landBatch).not.toHaveBeenCalled()
  })

  describe('one delivery that Deliver, thread_deliver and Ship follow', () => {
    beforeEach(() => {
      vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'push', checks: ['pnpm test'] })
    })

    it('follows ramu.json over the person’s choice, and says so', async () => {
      ship.setProjectFinishLine('project', 'review')
      const status = await ship.projectStatus('project')
      expect(status).toMatchObject({ deliverMode: 'push', finishLine: 'main' })
      expect(status.delivery).toMatchObject({ mode: 'push', source: 'ramu.json', overridden: true })
      expect(status.sources?.overridden.finishLine).toBe(true)
      expect(await ship.deliver('task')).toMatchObject({ mode: 'push' })
    })

    it('follows the person’s choice where ramu.json is silent, for Deliver and everything after it', async () => {
      vi.mocked(committedDeliverConfig).mockResolvedValue({ checks: ['pnpm test'] })
      ship.setProjectFinishLine('project', 'review')
      const status = await ship.projectStatus('project')
      expect(status.delivery).toMatchObject({ mode: 'pr', finishLine: 'review', source: 'you', overridden: false })
      expect(await ship.deliver('task')).toMatchObject({ mode: 'pr', place: null })
      expect(ship.shipping('session')).toBe('review')
      expect(texts().at(-1)).toContain('The person chose Deliver')
      expect(landBatch).not.toHaveBeenCalled()
      expect(await ship.projectDeliveryMode('project')).toBe('pr')
      // Work on its branch is not held from Done as if it waited to land on main.
      expect(await ship.doneHold('task')).toBeNull()
    })

    it('counts the suggestion the person kept as their choice', async () => {
      vi.mocked(committedDeliverConfig).mockResolvedValue({})
      viewer = 'bob'
      ship.setProjectFinishLine('project', null)
      const status = await ship.projectStatus('project')
      expect(status).toMatchObject({ chosen: null, suggested: 'review', finishLine: 'review', deliverMode: 'pr' })
      expect(status.sources?.finishLine).toBe('you')
    })

    it('never lets an agent’s mode change what applies, and lets the person’s own Deliver go another way', async () => {
      vi.mocked(committedDeliverConfig).mockResolvedValue({ checks: ['pnpm test'] })
      ship.setProjectFinishLine('project', 'review')
      expect(await ship.deliver('task', 'push', 'thread')).toMatchObject({
        mode: 'pr',
        held: { asked: 'push', heldBy: 'you' },
      })
      expect(ship.shipping('session')).toBe('review')
      ship.end('session')
      const byPerson = await ship.deliver('task', 'push', 'person')
      expect(byPerson.mode).toBe('push')
      expect(byPerson.held).toBeUndefined()
    })

    it('takes the most careful of what a project’s repositories set', async () => {
      vi.spyOn(ws, 'listRepositories').mockReturnValue([
        { id: 'repo', projectId: 'project', name: 'shop', root: '/repo' },
        { id: 'api', projectId: 'project', name: 'api', root: '/api' },
      ] as ReturnType<Workspace['listRepositories']>)
      vi.mocked(committedDeliverConfig).mockImplementation(async (root) =>
        root === '/api' ? { mode: 'merge' } : { mode: 'push', checks: ['pnpm test'] },
      )
      ship.setDelivery('project', { finishLine: 'main', options: { push: true } })
      const status = await ship.projectStatus('project')
      expect(status.delivery).toMatchObject({ mode: 'merge', overridden: true, chosen: { mode: 'push' } })
      expect(status.options.push).toBe(false)
      expect(status.sources?.options.push).toBe('ramu.json')
      expect(status.sources?.overridden.options).toEqual(['push'])
      expect(status.project?.map((entry) => entry.repoId)).toEqual(['repo', 'api'])
    })

    it('says where every setting comes from, and lists what only ramu.json sets', async () => {
      vi.mocked(committedShipConfig).mockResolvedValue({ maxCiFixes: 2, autoMerge: false })
      vi.mocked(committedDeliverConfig).mockResolvedValue({
        mode: 'push',
        checks: [{ run: 'pnpm check', label: 'Check' }],
        autoFix: true,
        fullSuite: 'ci',
        after: [{ target: 'vercel', env: 'production' }],
      })
      ship.setProjectOptions('project', { archive: true })
      await ship.setPreLandReview('project', true)
      const status = await ship.projectStatus('project')
      // Changing another setting is no choice of finish line: delivery still follows ramu.json.
      expect(status.delivery).toMatchObject({ mode: 'push', source: 'ramu.json' })
      expect(status.sources).toEqual({
        finishLine: 'ramu.json',
        options: {
          autoShip: 'default',
          sendReplies: 'default',
          autoMerge: 'ramu.json',
          push: 'default',
          autoDeploy: 'default',
          archive: 'you',
        },
        limits: { maxCiFixes: 'ramu.json', maxReviewRounds: 'default' },
        fullSuite: 'ramu.json',
        preLandReview: 'you',
        overridden: { finishLine: false, fullSuite: false, options: [] },
      })
      expect(status.repository).toEqual({
        checks: ['Check'],
        checksFrom: 'deliver',
        checksSkipped: false,
        stages: [{ target: 'vercel', env: 'production', approve: true }],
      })
    })
  })

  describe('the Project scope', () => {
    let root: string
    const file = () => join(root, 'ramu.json')
    const edit = { key: 'deliver.mode', value: 'pr' } as const

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'ramu-scope-'))
      vi.spyOn(ws, 'listRepositories').mockReturnValue([
        { id: 'repo', projectId: 'project', name: 'shop', root },
      ] as ReturnType<Workspace['listRepositories']>)
    })
    afterEach(() => rmSync(root, { recursive: true, force: true }))

    it('shows the diff first, then writes only that change to the checkout, never committing it', async () => {
      const before = '{\n  "stack": { "test": "pnpm test" },\n  "deliver": { "mode": "push" }\n}\n'
      writeFileSync(file(), before)
      const preview = await ship.previewProjectEdit('project', 'repo', edit)
      expect(preview).toMatchObject({ file: 'ramu.json', repo: 'shop', before })
      expect(preview.diff).toContain('-  "deliver": { "mode": "push" }')
      expect(preview.diff).toContain('+  "deliver": { "mode": "pr" }')
      expect(readFileSync(file(), 'utf8')).toBe(before)
      const status = await ship.applyProjectEdit('project', 'repo', edit, preview.before)
      expect(readFileSync(file(), 'utf8')).toBe(before.replace('push', 'pr'))
      expect(status.project?.[0]?.values).toEqual({ 'deliver.mode': 'pr' })
      for (const call of vi.mocked(git).mock.calls) expect(['commit', 'push', 'add']).not.toContain(call[1][0])
    })

    it('creates a missing file', async () => {
      const preview = await ship.previewProjectEdit('project', 'repo', edit)
      expect(preview.before).toBeNull()
      await ship.applyProjectEdit('project', 'repo', edit, null)
      expect(JSON.parse(readFileSync(file(), 'utf8'))).toMatchObject({ deliver: { mode: 'pr' } })
    })

    it('never overwrites a file that is not valid JSON, and shows why', async () => {
      writeFileSync(file(), '{ "deliver": ')
      await expect(ship.previewProjectEdit('project', 'repo', edit)).rejects.toThrow('not valid JSON')
      await expect(ship.applyProjectEdit('project', 'repo', edit, '{ "deliver": ')).rejects.toThrow()
      expect(readFileSync(file(), 'utf8')).toBe('{ "deliver": ')
      const [entry] = (await ship.projectStatus('project')).project!
      expect(entry?.error).toContain('not valid JSON')
      expect(entry?.errorDetail).toBeTruthy()
    })

    it('refuses to write once the file changed after the person reviewed the change', async () => {
      writeFileSync(file(), '{}\n')
      const preview = await ship.previewProjectEdit('project', 'repo', edit)
      writeFileSync(file(), '{ "stack": {} }\n')
      await expect(ship.applyProjectEdit('project', 'repo', edit, preview.before)).rejects.toThrow('changed since')
      expect(readFileSync(file(), 'utf8')).toBe('{ "stack": {} }\n')
    })

    it('never writes through a link out of the repository, even one to nothing', async () => {
      const outside = `${root}-outside.json`
      symlinkSync(outside, file())
      await expect(ship.previewProjectEdit('project', 'repo', edit)).rejects.toThrow()
      await expect(ship.applyProjectEdit('project', 'repo', edit, null)).rejects.toThrow()
      expect(existsSync(outside)).toBe(false)
    })

    it('refuses a repository of another project', async () => {
      await expect(ship.previewProjectEdit('project', 'other', edit)).rejects.toThrow('not part of this project')
    })
  })

  it('tells a pull-request project’s thread the steps instead of landing it', async () => {
    ship.setDelivery('project', { finishLine: 'merged', options: { autoShip: true } })
    await ship.goalCompleted('session')
    expect(texts().at(-1)).toContain('this project ships every finished thread')
    expect(ship.shipping('session')).toBe('merged')
    expect(landBatch).not.toHaveBeenCalled()
  })

  it('leaves a thread with nothing to deliver', async () => {
    ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
    vi.mocked(hasWork).mockResolvedValue(false)
    await ship.goalCompleted('session')
    expect(ship.deliveryPlace('task')).toBeNull()
    expect(enqueue).not.toHaveBeenCalled()
  })

  describe('the person managing a delivery', () => {
    type Input = Parameters<typeof landBatch>[0]
    /** A landing that waits until the person stops it, then reports what the lander would. */
    const untilStopped = (before?: (input: Input) => void) =>
      vi.mocked(landBatch).mockImplementationOnce(async (input) => {
        before?.(input)
        await new Promise<void>((resolve) => input.signal!.addEventListener('abort', () => resolve()))
        return batch({ session: { kind: 'stopped' } })
      })
    const host = () => (ship as unknown as { host: { runCheck: unknown } }).host

    beforeEach(() => {
      vi.mocked(git).mockResolvedValue('')
      vi.mocked(headOid).mockResolvedValue('h1')
      vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'merge', checks: ['pnpm test'] })
    })

    it('stops a thread waiting in line, again harmlessly, and delivers it again in the same card', async () => {
      session.state = 'running'
      ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
      await ship.goalCompleted('session')
      expect(ship.deliveryPlace('task')).toMatchObject({ state: 'queued' })
      expect(await ship.deliveryAction('task', { action: 'stop' })).toBeNull()
      expect(await ship.deliveryAction('task', { action: 'stop' })).toBeNull()
      expect(noted().filter((entry) => entry.step === 'stopped')).toHaveLength(1)
      expect(ship.shipping('session')).toBeNull()
      session.state = 'idle'
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: landedAs('abc') }))
      await ship.deliveryAction('task', { action: 'retry' })
      await settle()
      expect(noted().map((entry) => entry.step)).toEqual([
        'requested',
        'queued',
        'stopped',
        'retried',
        'queued',
        'merging',
        'landed',
        'done',
      ])
      expect(new Set(noted().map((entry) => entry.deliveryId)).size).toBe(1)
    })

    it('stops a landing before main moves and leaves the thread out of line, without handing it anything', async () => {
      untilStopped()
      await ship.deliver('task')
      await settle()
      expect(ship.deliveryPlace('task')).toMatchObject({ state: 'landing' })
      await ship.deliveryAction('task', { action: 'stop' })
      await settle()
      expect(ship.deliveryPlace('task')).toBeNull()
      expect(noted().at(-1)).toMatchObject({ step: 'stopped' })
      expect(enqueue).not.toHaveBeenCalled()
      expect(ship.landedWork('task')).toBeNull()
    })

    it('refuses to stop once main is moving', async () => {
      let release!: () => void
      vi.mocked(landBatch).mockImplementationOnce(async (input) => {
        input.onStep?.(['session'], 'landing')
        await new Promise<void>((resolve) => (release = resolve))
        return batch({ session: landedAs('abc') })
      })
      await ship.deliver('task')
      await settle()
      await expect(ship.deliveryAction('task', { action: 'stop' })).rejects.toThrow('can no longer be stopped')
      release()
      await settle()
      expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({ step: 'landed' })
    })

    it('lets a running check be skipped at the person’s risk, and says so in the card and the landing', async () => {
      host().runCheck = (_cwd: string, _command: string, _timeout: number, signal: AbortSignal) =>
        new Promise((resolve) =>
          signal.addEventListener('abort', () => resolve({ ok: false, output: 'killed' }), { once: true }),
        )
      let suite!: Promise<unknown>
      vi.mocked(landBatch).mockImplementationOnce(async (input) => {
        input.onStep?.(['session'], 'checking')
        suite = input.suite('/lander', 'abc', ['pnpm test'], 'base')
        const result = (await suite) as { ok: boolean }
        return batch({ session: result.ok ? landedAs('abc') : { kind: 'checks', command: 'pnpm test', output: '' } })
      })
      await ship.deliver('task')
      await settle()
      await expect(ship.deliveryAction('task', { action: 'skip', skip: 'ci' })).rejects.toThrow('not waiting for CI')
      await ship.deliveryAction('task', { action: 'skip', skip: 'checks' })
      await ship.deliveryAction('task', { action: 'skip', skip: 'checks' })
      await settle()
      expect(noted().filter((entry) => entry.step === 'skipped')).toEqual([expect.objectContaining({ skip: 'checks' })])
      // The cut run is not reported as a failure.
      expect(noted().some((entry) => entry.step === 'check' && !entry.ok)).toBe(false)
      expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({
        step: 'landed',
        skipped: ['checks'],
      })
    })

    describe('CI first', () => {
      let runs: string[]
      beforeEach(() => {
        ship.setFullSuite('project', 'auto')
        vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'push', checks: ['pnpm install', 'pnpm check'] })
        vi.mocked(committedStackCommand).mockImplementation(async (_root, kind) =>
          kind === 'quickCheck' ? 'pnpm typecheck' : null,
        )
        // The repository's CI runs on every push.
        vi.mocked(git).mockImplementation(async (_cwd, args) =>
          args[0] === 'ls-tree' ? '.github/workflows/ci.yml\n' : args[0] === 'show' ? 'on:\n  push:\n' : '',
        )
        vi.mocked(followsCommitChecks).mockResolvedValue(true)
        runs = []
        host().runCheck = async (_cwd: string, command: string) => {
          runs.push(command)
          return { ok: true, output: '' }
        }
        vi.mocked(landBatch).mockImplementationOnce(async (input) => {
          input.onStep?.(['session'], 'checking')
          const result = await input.suite('/lander', 'abc', input.checks, 'base')
          return batch({
            session: result.ok
              ? landedAs('abc1234567', { pushed: true })
              : { kind: 'checks', command: result.command, output: '' },
          })
        })
      })

      it('lands after the installs and the quick check, then hands a failure of CI on main back to the thread', async () => {
        await ship.deliver('task')
        await settle()
        expect(runs).toEqual(['pnpm install', 'pnpm typecheck'])
        expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({ step: 'landed', ciAfter: true })

        vi.mocked(commitChecks).mockResolvedValue([{ name: 'Check (ubuntu)', state: 'pending', url: 'https://ci/1' }])
        await ship.pollNow()
        expect(noted().at(-1)).toMatchObject({ step: 'main-ci', state: 'running', url: 'https://ci/1' })

        vi.mocked(commitChecks).mockResolvedValue([{ name: 'Check (ubuntu)', state: 'failure', url: 'https://ci/1' }])
        vi.mocked(ciJobs).mockResolvedValue({
          host: 'GitHub',
          jobs: [{ name: 'Check (ubuntu)', status: 'completed', conclusion: 'failure', started: true, queuedAt: 0 }],
        })
        vi.mocked(commitChecksFeedback).mockResolvedValue('The failing logs')
        await ship.pollNow()
        await settle()
        expect(noted().at(-1)).toMatchObject({ step: 'main-ci', state: 'failed', command: 'Check (ubuntu)' })
        expect(texts().at(-1)).toContain('The failing logs')
        expect(texts().at(-1)).toContain('CI then ran the full suite on main')
        expect(retryCi).not.toHaveBeenCalled()
      })

      it('runs CI on main again when no runner took its jobs, and says it waits on the host', async () => {
        await ship.deliver('task')
        await settle()
        vi.mocked(commitChecks).mockResolvedValue([{ name: 'Check (macos-15)', state: 'failure', url: null }])
        vi.mocked(ciJobs).mockResolvedValue({
          host: 'GitHub',
          jobs: [{ name: 'Check (macos-15)', status: 'completed', conclusion: 'failure', started: false, queuedAt: 0 }],
        })
        const handed = texts().length
        await ship.pollNow()
        expect(retryCi).toHaveBeenCalledWith('/repo', 'abc1234567')
        expect(noted().at(-1)).toMatchObject({ step: 'main-ci', state: 'outage', host: 'GitHub', attempt: 1 })
        expect(texts()).toHaveLength(handed)
      })
    })

    it('lands when only a flaky test failed and passed on retry, and keeps it in the project’s flaky list', async () => {
      const runs: string[] = []
      host().runCheck = async (_cwd: string, command: string) => {
        runs.push(command)
        return runs.length === 1 ? { ok: false, output: 'ℹ tests 40\nℹ pass 39\nℹ fail 1' } : { ok: true, output: '' }
      }
      vi.mocked(landBatch).mockImplementationOnce(async (input) => {
        input.onStep?.(['session'], 'checking')
        const result = await input.suite('/lander', 'abc', ['pnpm test'], 'base')
        return batch({ session: result.ok ? landedAs('abc') : { kind: 'checks', command: 'pnpm test', output: '' } })
      })
      await ship.deliver('task')
      await settle()
      // No file was named, so the whole command ran once more.
      expect(runs).toEqual(['pnpm test', 'pnpm test'])
      expect(noted()).toContainEqual(
        expect.objectContaining({ step: 'check', command: 'pnpm test', ok: true, flaky: [] }),
      )
      expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({ step: 'landed' })
      expect((await ship.projectStatus('project')).flakyTests).toEqual([
        expect.objectContaining({ name: 'pnpm test', whole: true, count: 1, repo: 'shop' }),
      ])
    })

    it('retries a check outside the heavy line in that line, once the host’s load has settled', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
      try {
        const order: string[] = []
        let busy = 2
        const hooks = (ship as unknown as { host: Record<string, unknown> }).host
        hooks.busy = () => {
          order.push('busy?')
          return busy-- > 0
        }
        hooks.heavy = async (_taskId: string, command: string, work: () => Promise<unknown>) => {
          order.push(`heavy ${command}`)
          return work()
        }
        let calls = 0
        host().runCheck = async (_cwd: string, command: string) => {
          order.push(`run ${command}`)
          return ++calls === 1 ? { ok: false, output: 'ℹ fail 1' } : { ok: true, output: '' }
        }
        vi.mocked(landBatch).mockImplementationOnce(async (input) => {
          // The quick check runs outside the suite's heavy room.
          const result = await input.run('/lander', 'pnpm test')
          return batch({ session: result.ok ? landedAs('abc') : { kind: 'checks', command: 'pnpm test', output: '' } })
        })
        await ship.deliver('task')
        await vi.advanceTimersByTimeAsync(60_000)
        await settle()
        expect(order).toEqual(['run pnpm test', 'heavy pnpm test', 'busy?', 'busy?', 'busy?', 'run pnpm test'])
        expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({ step: 'landed' })
      } finally {
        vi.useRealTimers()
      }
    })

    it('hands back a test that fails again on retry, and a failure that is not a test, without retrying it', async () => {
      const runs: string[] = []
      host().runCheck = async (_cwd: string, command: string) => {
        runs.push(command)
        return { ok: false, output: command === 'pnpm test' ? 'ℹ fail 1' : 'error TS2322' }
      }
      vi.mocked(landBatch).mockImplementationOnce(async (input) => {
        input.onStep?.(['session'], 'checking')
        const result = await input.suite('/lander', 'abc', ['pnpm typecheck'], 'base')
        return batch({ session: result.ok ? landedAs('abc') : { kind: 'checks', command: result.command, output: '' } })
      })
      await ship.deliver('task')
      await settle()
      expect(runs).toEqual(['pnpm typecheck'])
      expect(noted().at(-1)).toMatchObject({ step: 'returned', reason: 'checks' })
      expect((await ship.projectStatus('project')).flakyTests).toEqual([])
    })

    it('lands a thread skipped in line without its checks, noting it in the merge', async () => {
      session.state = 'running'
      ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
      await ship.goalCompleted('session')
      await ship.deliveryAction('task', { action: 'skip', skip: 'checks' })
      session.state = 'idle'
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: landedAs('abc') }))
      ship.observeState('session', 'idle')
      await settle()
      expect(vi.mocked(landBatch).mock.calls[0]![0].branches[0]!.note).toContain('without its checks')
      expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({
        step: 'landed',
        skipped: ['checks'],
      })
    })

    it('runs the checks again when the thread commits after the person skipped them', async () => {
      session.state = 'running'
      ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
      await ship.goalCompleted('session')
      await ship.deliveryAction('task', { action: 'skip', skip: 'checks' })
      vi.mocked(headOid).mockResolvedValue('h2')
      session.state = 'idle'
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: landedAs('abc') }))
      ship.observeState('session', 'idle')
      await settle()
      expect(vi.mocked(landBatch).mock.calls[0]![0].branches[0]!.note).toBeUndefined()
      expect(noted().map((entry) => entry.step)).toContain('unskipped')
      expect(noted().at(-1)).not.toHaveProperty('skipped')
    })

    it('moves a waiting thread to the front of its line', async () => {
      ship.setDelivery('project', { finishLine: 'main', options: { autoShip: true } })
      const second = { ...session, id: 'second', taskId: 'task2' }
      const agents = (ship as unknown as { agents: { get: (id: string) => AgentSessionInfo } }).agents
      agents.get = (id: string) => (id === 'second' ? second : session)
      session.state = 'running'
      second.state = 'running'
      await ship.goalCompleted('session')
      await ship.goalCompleted('second')
      expect(ship.deliveryPlace('task2')).toMatchObject({ position: 2, length: 2 })
      await ship.deliveryAction('task2', { action: 'move', position: 1 })
      expect(ship.deliveryPlace('task2')).toMatchObject({ position: 1 })
      expect(ship.deliveryPlace('task')).toMatchObject({ position: 2 })
      expect(noted().at(-1)).toMatchObject({ step: 'moved', position: 1, sessionId: 'second' })
      expect(ship.deliveryQueues()).toEqual([
        expect.objectContaining({
          repoId: 'repo',
          repo: 'shop',
          items: [expect.objectContaining({ taskId: 'task2' }), expect.objectContaining({ taskId: 'task' })],
        }),
      ])
      // Already there: nothing more is noted.
      const count = noted().length
      await ship.deliveryAction('task2', { action: 'move', position: 1 })
      expect(noted()).toHaveLength(count)
    })

    it('reverts a landing once, with a revert commit pushed like the landing, and opens the thread again', async () => {
      vi.mocked(landBatch).mockResolvedValueOnce(
        batch({ session: landedAs('abc1234', { pushed: true, from: 'abc1234^1', to: 'abc1234' }) }),
      )
      await ship.deliver('task')
      await settle()
      vi.mocked(revertLanding).mockResolvedValue({ kind: 'reverted', branch: 'main', oid: 'feed5678', pushed: true })
      await ship.deliveryAction('task', { action: 'revert' })
      await ship.deliveryAction('task', { action: 'revert' })
      expect(revertLanding).toHaveBeenCalledTimes(1)
      expect(vi.mocked(revertLanding).mock.calls[0]![0]).toMatchObject({
        root: '/repo',
        from: 'abc1234^1',
        to: 'abc1234',
        push: true,
      })
      expect(ship.landedWork('task')).toMatchObject({ reverted: { commit: 'feed5678' } })
      expect(noted().slice(-2)).toMatchObject([{ step: 'reverting' }, { step: 'reverted', commit: 'feed5678' }])
      expect(new Set(noted().map((entry) => entry.deliveryId)).size).toBe(1)
      expect(texts().at(-1)).toContain('reverted this thread’s landing')
    })

    it('waits for Fix with agent when a delivery the person started fails, then fixes it in the same card', async () => {
      vi.mocked(landBatch).mockResolvedValueOnce(
        batch({ session: { kind: 'checks', command: 'pnpm test', output: 'FAIL cart.test.ts' } }),
      )
      await ship.deliver('task')
      await settle()
      expect(enqueue).not.toHaveBeenCalled()
      expect(noted().at(-1)).toMatchObject({ step: 'returned', reason: 'checks', waiting: true })
      expect(ship.deliveryPlace('task')).toBeNull()
      expect(ship.deliveryReturn('task')).toMatchObject({ reason: 'checks', command: 'pnpm test' })

      await ship.deliveryAction('task', { action: 'fix' })
      await ship.deliveryAction('task', { action: 'fix' })
      expect(enqueue).toHaveBeenCalledTimes(1)
      expect(texts()[0]).toContain('The person chose Fix with agent')
      expect(texts()[0]).toContain('FAIL cart.test.ts')
      expect(noted().at(-1)).toMatchObject({ step: 'fixing' })

      // The fixing turn ends: back in line in the same card, and it lands.
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: landedAs('fixed1') }))
      ship.observeState('session', 'running')
      ship.observeState('session', 'idle')
      await settle()
      expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({ step: 'landed', commit: 'fixed1' })
      expect(new Set(noted().map((entry) => entry.deliveryId)).size).toBe(1)
      await expect(ship.deliveryAction('task', { action: 'fix' })).rejects.toThrow('nothing to fix')
    })

    it('hands a failure to the agent by itself once when the repository asks for it, then waits for the person', async () => {
      vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'merge', autoFix: true, checks: ['pnpm test'] })
      const conflict: LandResult = { kind: 'conflict', branch: 'fix', defaultBranch: 'main', files: ['a.ts'] }
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: conflict }))
      await ship.deliver('task')
      await settle()
      expect(texts().at(-1)).toContain('conflicts in shop: a.ts')
      expect(noted().at(-1)).not.toHaveProperty('waiting')
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: conflict }))
      ship.observeState('session', 'running')
      ship.observeState('session', 'idle')
      await settle()
      expect(enqueue).toHaveBeenCalledTimes(1)
      expect(noted().at(-1)).toMatchObject({ step: 'returned', waiting: true })
    })

    it('offers Fix with agent for a landing that could not finish', async () => {
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: { kind: 'blocked', reason: 'push rejected: auth' } }))
      await ship.deliver('task')
      await settle()
      await ship.deliveryAction('task', { action: 'fix' })
      expect(texts().at(-1)).toContain('push rejected: auth')
      expect(texts().at(-1)).toContain('outside them')
    })

    it('says why a revert could not be made, and leaves the landing as it was', async () => {
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: landedAs('abc', { from: 'abc^1', to: 'abc' }) }))
      await ship.deliver('task')
      await settle()
      vi.mocked(revertLanding).mockResolvedValue({ kind: 'blocked', reason: 'Later work changed the same lines' })
      await expect(ship.deliveryAction('task', { action: 'revert' })).rejects.toThrow('Later work')
      expect(ship.landedWork('task')?.reverted).toBeUndefined()
      expect(noted().at(-1)).toMatchObject({ step: 'blocked' })
    })
  })

  describe('a main that takes changes only through a merge queue', () => {
    let runs: string[]
    const host = () => (ship as unknown as { host: { runCheck: unknown } }).host
    beforeEach(() => {
      vi.mocked(committedDeliverConfig).mockResolvedValue({ mode: 'push', checks: ['pnpm install', 'pnpm check'] })
      vi.mocked(committedStackCommand).mockImplementation(async (_root, kind) =>
        kind === 'quickCheck' ? 'pnpm typecheck' : null,
      )
      vi.mocked(git).mockResolvedValue('')
      vi.mocked(requiresMergeQueue).mockResolvedValue(true)
      vi.mocked(enqueuePullRequest).mockResolvedValue()
      vi.mocked(mergeQueueRemoval).mockResolvedValue(null)
      vi.mocked(dequeuePullRequest).mockResolvedValue()
      vi.mocked(publishRemote).mockResolvedValue({ remote: 'origin', remotes: ['origin'] })
      runs = []
      host().runCheck = async (_cwd: string, command: string) => {
        runs.push(command)
        return { ok: true, output: '' }
      }
    })

    /** Delivers the thread and lets it reach the merge queue. */
    const handOff = async () => {
      await ship.deliver('task')
      await settle()
    }

    it('runs only the quick check, reuses the open pull request and queues it instead of pushing main', async () => {
      await handOff()
      expect(runs).toEqual(['pnpm typecheck'])
      expect(landBatch).not.toHaveBeenCalled()
      expect(enqueuePullRequest).toHaveBeenCalledWith('/repo', checkout.url)
      expect(noted().at(-1)).toMatchObject({ step: 'merge-queue', state: 'queued', url: checkout.url, number: 7 })
      expect(ship.deliveryPlace('task')).toMatchObject({ state: 'landing', step: 'merge-queue' })

      vi.mocked(mergeQueueStatus).mockResolvedValue({ state: 'checking', position: 3, group: 'grp1' })
      await ship.pollNow()
      expect(noted().at(-1)).toMatchObject({ step: 'merge-queue', state: 'checking', position: 3 })
      expect(ship.deliveryPlace('task')).toMatchObject({ mergeQueue: { url: checkout.url, position: 3 } })
      // The same state is noted once.
      const count = noted().length
      await ship.pollNow()
      expect(noted()).toHaveLength(count)
    })

    it('marks the thread delivered with the commit the queue merged', async () => {
      await handOff()
      vi.mocked(mergeQueueStatus).mockResolvedValue({ state: 'merged', commit: 'feed1234567' })
      await ship.pollNow()
      await settle()
      expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({
        step: 'landed',
        branch: 'main',
        commit: 'feed1234567',
        queue: { url: checkout.url, number: 7 },
      })
      expect(ship.landedWork('task')).toMatchObject({ branch: 'main', commit: 'feed1234567', pushed: true })
      expect(ship.deliveryPlace('task')).toBeNull()
    })

    it('hands a drop for failing checks back like a failing check', async () => {
      await handOff()
      vi.mocked(mergeQueueStatus).mockResolvedValue({ state: 'checking', position: 1, group: 'grp1' })
      await ship.pollNow()
      vi.mocked(mergeQueueStatus).mockResolvedValue({ state: 'out' })
      vi.mocked(mergeQueueRemoval).mockResolvedValue({ at: Date.now(), reason: 'The required checks failed.' })
      vi.mocked(commitChecksFeedback).mockResolvedValue('The failing logs')
      await ship.pollNow()
      await settle()
      expect(commitChecksFeedback).toHaveBeenCalledWith('/repo', 'grp1', 'main')
      expect(
        noted()
          .map((entry) => entry.step)
          .slice(-2),
      ).toEqual(['merge-queue', 'returned'])
      expect(noted().at(-2)).toMatchObject({ state: 'dropped', reason: 'The required checks failed.' })
      expect(noted().at(-1)).toMatchObject({ reason: 'checks', command: 'CI: merge queue' })
      expect(ship.deliveryReturn('task')).toMatchObject({ reason: 'checks' })
      expect(ship.deliveryPlace('task')).toBeNull()
    })

    it('hands a drop for a conflict back like a conflict', async () => {
      await handOff()
      vi.mocked(mergeQueueStatus).mockResolvedValue({ state: 'out' })
      vi.mocked(mergeQueueRemoval).mockResolvedValue({ at: Date.now(), reason: 'The merge commit has conflicts.' })
      await ship.pollNow()
      await settle()
      expect(noted().at(-1)).toMatchObject({ step: 'returned', reason: 'conflict' })
      expect(ship.deliveryReturn('task')).toMatchObject({ reason: 'conflict' })
    })

    it('takes it out of the queue when the person stops it', async () => {
      await handOff()
      await ship.deliveryAction('task', { action: 'stop' })
      expect(dequeuePullRequest).toHaveBeenCalledWith('/repo', checkout.url)
      expect(noted().at(-1)).toMatchObject({ step: 'stopped' })
      expect(ship.deliveryPlace('task')).toBeNull()
    })

    it('names a missing permission instead of fighting the queue', async () => {
      vi.mocked(enqueuePullRequest).mockRejectedValue(
        new Error('This GitHub account cannot add pull requests to the merge queue of ana/shop: it needs write access'),
      )
      await handOff()
      expect(noted().at(-1)).toMatchObject({ step: 'blocked' })
      expect((noted().at(-1) as { reason: string }).reason).toContain('cannot add pull requests to the merge queue')
      expect(landBatch).not.toHaveBeenCalled()
    })

    it('lands as before where main has no merge queue', async () => {
      vi.mocked(requiresMergeQueue).mockResolvedValue(false)
      vi.mocked(landBatch).mockResolvedValueOnce(batch({ session: landedAs('abc', { pushed: true }) }))
      await handOff()
      expect(enqueuePullRequest).not.toHaveBeenCalled()
      expect(noted().findLast((entry) => entry.step === 'landed')).toMatchObject({ step: 'landed', commit: 'abc' })
    })
  })
})
