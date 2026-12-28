import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentEvent,
  AgentModel,
  AgentSessionInfo,
  AgentSettings,
  PullRequestChecksState,
  Task,
  TaskPullRequest,
} from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import { RemoteThreads, type RemoteRequest } from '../src/background/remoteThreads'
import { ThreadService, hostThreadRequest } from '../src/background/threads'
import { WorkSplits } from '../src/background/workSplits'
import { AdmissionQueue } from '../src/background/admission'
import type { ProjectWork } from '../src/workspace/projectWork'
import type { AgentHostService } from '../src/remote/agentHosts'
import type { DeviceInfo } from '../src/remote/devices'
import { crowdedRoom } from './testRoom'

type Handler = (
  input: Record<string, unknown>,
  extra: { signal: AbortSignal },
) => Promise<{ isError?: boolean; content: { text: string }[] }>
type Project = Awaited<ReturnType<Workspace['addProjectFromFolder']>>['project']

let ws: Workspace, service: ThreadService, splits: WorkSplits
// A second linked host, "phone-host", with its own projects, threads and splits; its calls go through the host pairing.
let wsB: Workspace, serviceB: ThreadService, splitsB: WorkSplits, mobileB: Project
let hostCalls: string[]
let comments: { host: 'a' | 'b'; taskId: string; url: string; body: string }[]
let sessions: Map<string, AgentSessionInfo>
let events: Map<string, AgentEvent[]>
let submitted: { id: string; text: string; from?: unknown }[]
/** How each submitted message was to reach its thread, in order. */
let modes: string[]
let shown: { id: string; splitId: string }[]
let startedCards: { id: string; taskIds: string[] }[]
let interrupted: string[]
let analyzed: number
/** What the laptop says of the repositories a project may change itself. */
let projectPlace: ProjectWork['placeFor']
let starts: number
/** The goals given to started threads, by session, on either host. */
let goals: { id: string; goal: string }[]
/** The models signed in on the laptop. */
let models: AgentModel[]
// The fake forge: each thread's pull request and the checks on it.
let pulls: Record<string, TaskPullRequest>
let forgeChecks: Record<string, PullRequestChecksState>
let api: Project, web: Project, mobile: Project
let origins: Record<string, string>

const gitIn = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })

const session = (id: string, taskId: string, settings: Partial<AgentSettings> = {}, state = 'running') => {
  const info = {
    id,
    taskId,
    state,
    parentId: null,
    settings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
    covers: [],
  } as unknown as AgentSessionInfo
  sessions.set(id, info)
  if (!events.has(id)) events.set(id, [])
  return info
}

const tools = (sessionId: string) => {
  const registered: Record<string, Handler> = {}
  service.register(
    { registerTool: (name: string, _def: unknown, handler: Handler) => (registered[name] = handler) } as never,
    sessionId,
  )
  return async (name: string, input: Record<string, unknown>) => {
    const out = await registered[name]!(input, { signal: new AbortController().signal })
    if (out.isError) throw new Error(out.content[0]!.text)
    return JSON.parse(out.content[0]!.text)
  }
}

/** A project with a pushed `main`, as one cloned from a forge. */
/** Each project's first checkout and origin, made once and copied for every test: Git setup is most of a test's time. */
const templates = new Map<string, string>()
let templateRoot: string | undefined
afterAll(() => {
  if (templateRoot) rmSync(templateRoot, { recursive: true, force: true })
})

function template(name: string, files: Record<string, string>): string {
  const key = JSON.stringify([name, files])
  const known = templates.get(key)
  if (known) return known
  templateRoot ??= mkdtempSync(join(tmpdir(), 'ramu-work-splits-template-'))
  const base = join(templateRoot, String(templates.size))
  const dir = join(base, name)
  mkdirSync(dir, { recursive: true })
  gitIn(base, 'init', '-q', '--bare', '-b', 'main', join(base, `${name}.git`))
  gitIn(dir, 'init', '-q', '-b', 'main')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  gitIn(dir, 'add', '.')
  gitIn(dir, 'commit', '-q', '-m', 'init')
  gitIn(dir, 'remote', 'add', 'origin', join(base, `${name}.git`))
  gitIn(dir, 'push', '-q', '-u', 'origin', 'main')
  templates.set(key, base)
  return base
}

async function project(root: string, name: string, files: Record<string, string>, space = ws) {
  const dir = join(root, name)
  const origin = join(root, `${name}.git`)
  const base = template(name, files)
  cpSync(join(base, name), dir, { recursive: true })
  cpSync(join(base, `${name}.git`), origin, { recursive: true })
  gitIn(dir, 'remote', 'set-url', 'origin', origin)
  origins[name] = origin
  return (await space.addProjectFromFolder(dir)).project
}

/** The laptop as the phone host knows it: a paired host that may start threads with up to Full access. */
const laptop = {
  id: 'laptop-device',
  name: 'laptop',
  kind: 'host',
  role: 'owner',
  maxAccess: 'full',
  createdAt: 0,
  lastSeenAt: null,
  expiresAt: null,
} as DeviceInfo

/** What the phone host answers to the laptop's host calls, as its server routes them, over JSON. */
async function onPhoneHost(method: string, args: unknown[], key?: string): Promise<unknown> {
  hostCalls.push(method)
  const answer = await (async () => {
    if (method === 'hostThreads.start') return serviceB.startForHost(laptop, args[0] as RemoteRequest, key)
    if (method === 'hostThreads.status') return serviceB.statusForHost(laptop, args[0] as string)
    if (method === 'hostThreads.projects') return serviceB.projectsForHost(laptop)
    if (method === 'hostThreads.stop') return serviceB.stopForHost(laptop, args[0] as string)
    if (method === 'hostThreads.message')
      return serviceB.messageForHost(laptop, args[0] as string, args[1] as string, args[2] as 'queue')
    if (method === 'hostThreads.part')
      return splitsB.reportForHost(laptop.id, args[0] as string, args[1] as string, args[2] as string[])
    if (method === 'hostThreads.compare') return splitsB.compareForHost(laptop.id, args[0] as string, args[1] as string)
    if (method === 'hostThreads.comment') return splitsB.commentForHost(laptop.id, args[0] as string, args[1] as string)
    throw new Error(`Unknown method ${method}`)
  })()
  return JSON.parse(JSON.stringify(answer ?? null))
}

beforeEach(async () => {
  const db = openDb(':memory:')
  const root = mkdtempSync(join(tmpdir(), 'ramu-work-splits-'))
  ws = new Workspace(db, join(root, 'data'))
  sessions = new Map()
  events = new Map()
  submitted = []
  modes = []
  shown = []
  startedCards = []
  interrupted = []
  analyzed = 0
  starts = 0
  goals = []
  models = []
  pulls = {}
  forgeChecks = {}
  origins = {}
  hostCalls = []
  comments = []
  api = await project(root, 'api', {
    'openapi.yaml': 'paths:\n  /orders/{id}:\n    get: {}\n',
    'src/orders.ts': 'export const order = {}\n',
  })
  web = await project(root, 'web', { 'src/order-page.tsx': 'export const Page = () => null\n' })
  mobile = await project(root, 'mobile', { 'app/Order.swift': 'struct Order {}\n' })
  const agents = {
    waitingSettings: () => null,
    get: (id: string) => {
      const found = sessions.get(id)
      if (!found) throw new Error(`Unknown session ${id}`)
      return found
    },
    list: (taskId: string) => [...sessions.values()].filter((entry) => entry.taskId === taskId),
    events: (id: string) => events.get(id) ?? [],
    hasMain: (taskId: string) => [...sessions.values()].some((entry) => entry.taskId === taskId && !entry.parentId),
    eventsOfKinds: (id: string, kinds: readonly AgentEvent['kind'][]) =>
      (events.get(id) ?? []).filter((event) => kinds.includes(event.kind)),
    openQuestions: () => [],
    threadQuestionShown: () => {},
    checkTrail: (id: string) =>
      (events.get(id) ?? []).filter((event) => event.kind === 'tool-use' || event.kind === 'tool-result'),
    pausedMessages: () => null,
    queued: () => [],
    personMessageThisTurn: () => null,
    launchSettings: () => ({ advisor: false }),
    isRecoveryPending: () => false,
    requestPermission: async () => true,
    catalog: async () => (models.length ? [{ provider: models[0]!.provider, models }] : []),
    goalPreferences: () => ({ mode: 'auto' }),
    setGoal: (id: string, goal: string) => goals.push({ id, goal }),
    threadsStarted: (id: string, threads: { taskId: string }[]) =>
      startedCards.push({ id, taskIds: threads.map((thread) => thread.taskId) }),
    workSplitShown: (id: string, splitId: string) => shown.push({ id, splitId }),
    interrupt: vi.fn(async (id: string) => {
      interrupted.push(id)
    }),
    takesMessages: () => true,
    submit: vi.fn(async (id: string, text: string, ...rest: unknown[]) => {
      const from = rest[4]
      modes.push(rest[0] as string)
      submitted.push({ id, text, ...(from ? { from } : {}) })
    }),
    analyze: vi.fn(async () => {
      analyzed++
      return { message: '{"projectIds":[],"reason":""}' }
    }),
    validateSettings: async () => {},
  } as unknown as AgentService
  const invokeOn = (space: Workspace) => async (method: string, args: unknown[]) => {
    if (method === 'tasks.workspaceOptions') return { defaultCheckoutMode: 'current', worktreeUnavailable: null }
    if (method === 'tasks.create') return space.createTask(args[0] as Parameters<Workspace['createTask']>[0])
    if (method === 'tasks.setup') return space.setupTask(args[0] as string)
    if (method === 'tasks.rename') return space.renameTask(args[0] as string, args[1] as string)
    if (method === 'tasks.list') return space.listTasks()
    if (method === 'agent.start') {
      const [taskId, prompt, settings] = args as [string, string, AgentSettings]
      const info = session(`started-${++starts}`, taskId, settings)
      events.set(info.id, [{ kind: 'user', text: prompt } as AgentEvent])
      return info
    }
    throw new Error(`Unexpected ${method}`)
  }
  const forge = {
    checks: (task: Task) => forgeChecks[task.id] ?? null,
    pullRequest: (task: Task) => pulls[task.id] ?? null,
    changed: () => {},
  }
  const dbB = openDb(':memory:')
  wsB = new Workspace(dbB, join(root, 'data-b'))
  mkdirSync(join(root, 'b'))
  mobileB = await project(join(root, 'b'), 'mobile', { 'app/Order.swift': 'struct Order {}\n' }, wsB)
  serviceB = new ThreadService(dbB, wsB, agents, invokeOn(wsB), () => {})
  projectPlace = () => undefined
  splitsB = new WorkSplits({
    workspace: wsB,
    agents,
    threads: serviceB,
    ...forge,
    comment: async (taskId, url, body) => {
      comments.push({ host: 'b', taskId, url, body })
    },
    owns: (deviceId, taskId) => serviceB.ownedByHost(deviceId, taskId),
    projectPlace: () => undefined,
  })
  const phoneHost = {
    id: 'phone',
    name: 'phone-host',
    address: 'http://phone',
    deviceId: 'd',
    expiresAt: null,
    addedAt: 1,
  }
  const hosts = {
    list: () => [phoneHost],
    find: (named: string) => (named === phoneHost.name ? phoneHost : null),
    resolve: async (named: string) => hosts.find(named),
    renew: async () => {},
    invoke: (_id: string, method: string, args: unknown[], key?: string) => onPhoneHost(method, args, key),
  } as unknown as AgentHostService
  const remote = new RemoteThreads(db, agents, hosts, () => {})
  service = new ThreadService(db, ws, agents, invokeOn(ws), () => {}, remote)
  splits = new WorkSplits({
    workspace: ws,
    agents,
    threads: service,
    remote: {
      start: (...args) => remote.start(...args),
      whereIs: (threadId) => remote.whereIs(threadId),
      invoke: (id, method, args) => hosts.invoke(id, method, args),
    },
    ...forge,
    comment: async (taskId, url, body) => {
      comments.push({ host: 'a', taskId, url, body })
    },
    owns: (deviceId, taskId) => service.ownedByHost(deviceId, taskId),
    projectPlace: (...args) => projectPlace(...args),
  })
  service.useSplits(splits)
  // Three Git projects per test: on a busy machine (the full suite in parallel) this takes longer than the 10s default.
}, 30_000)

const ramuChat = async () => {
  const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
  session('chat', chat.id, { access: 'full' }, 'idle')
  return chat
}

const etaRequest = {
  request: 'Show the delivery ETA on the order page, web and app, open PRs',
  threads: [
    {
      id: 'api',
      title: 'Add deliveryEta to orders',
      prompt: 'Add a deliveryEta field to GET /orders/{id}.',
      repository: 'api',
    },
    {
      id: 'web',
      title: 'Show the ETA on the order page',
      prompt: 'Show deliveryEta on the order page.',
      repository: 'web',
      needs: ['api'],
    },
    {
      id: 'mobile',
      title: 'Show the ETA in the app',
      prompt: 'Show deliveryEta on the order screen.',
      repository: 'mobile',
      needs: ['api'],
    },
  ],
}

/** The thread's checkout, on whichever host runs it: where its agent would edit, commit and push. */
const checkoutOf = (taskId: string) =>
  (ws.listTasks().some((task) => task.id === taskId) ? ws : wsB).listBindings(taskId)[0]!.cwd

/** What a thread's agent does: edits, commits and pushes its branch. */
function commitAndPush(taskId: string, files: Record<string, string>, push = true) {
  const cwd = checkoutOf(taskId)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(cwd, path, '..'), { recursive: true })
    writeFileSync(join(cwd, path), text)
  }
  gitIn(cwd, 'add', '.')
  gitIn(cwd, 'commit', '-q', '-m', 'work')
  if (push) gitIn(cwd, 'push', '-q', '-u', 'origin', 'HEAD')
}

/** A check the thread ran, with its exit status as the host saw it. */
function ran(sessionId: string, command: string, failed = false) {
  const toolUseId = `t${events.get(sessionId)!.length}`
  events.get(sessionId)!.push(
    { kind: 'tool-use', toolUseId, name: 'Bash', summary: '', input: JSON.stringify({ command }) } as AgentEvent,
    {
      kind: 'tool-result',
      toolUseId,
      isError: failed,
      summary: '',
      content: [{ type: 'text', text: 'Tests: 12 passed' }],
    } as AgentEvent,
  )
}

const pull = (number: number, project: Project, space = ws): TaskPullRequest => ({
  repoId: space.listRepositories(project.id)[0]!.id,
  number,
  title: `PR ${number}`,
  url: `https://forge.test/${project.name}/pull/${number}`,
  state: 'open',
  draft: false,
  stage: 'review-required',
})

const idle = (sessionId: string) =>
  sessions.set(sessionId, { ...sessions.get(sessionId)!, state: 'idle' } as AgentSessionInfo)
/** A thread's agent session, on whichever host runs it. */
const sessionOf = (taskId: string) => [...sessions.values()].filter((entry) => entry.taskId === taskId).at(-1)!.id

const partOf = (splitId: string, id: string) => splits.read(splitId).parts.find((part) => part.id === id)!
const briefOf = (taskId: string) => {
  const first = [...sessions.values()].find((entry) => entry.taskId === taskId)!
  return (events.get(first.id)![0] as { text: string }).text
}

describe('requests across projects', () => {
  it('shows one card for the api, web and mobile request and starts nothing before Start all', async () => {
    await ramuChat()
    const out = await tools('chat')('thread_start', etaRequest)
    expect(out.parts).toEqual([
      { id: 'api', repository: 'api', needs: [] },
      { id: 'web', repository: 'web', needs: ['api'] },
      { id: 'mobile', repository: 'mobile', needs: ['api'] },
    ])
    expect(shown).toEqual([{ id: 'chat', splitId: out.splitId }])
    const card = splits.read(out.splitId)
    expect(card).toMatchObject({
      state: 'proposed',
      request: etaRequest.request,
      mergeOrder: null,
      parts: [
        { id: 'api', state: 'proposed', project: { id: api.id, name: 'api' }, host: null, taskId: null },
        { id: 'web', state: 'proposed', project: { id: web.id, name: 'web' }, needs: ['api'] },
        { id: 'mobile', state: 'proposed', project: { id: mobile.id, name: 'mobile' }, needs: ['api'] },
      ],
    })
    expect(starts).toBe(0)
  })

  it('lets the chat change its pending card in place with card_update: request, a part’s brief and goal, added and removed parts', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    const cards = shown.length
    const out = await tools('chat')('card_update', {
      cardId: splitId,
      request: 'Show the delivery ETA on the web order page',
      parts: [
        { id: 'web', prompt: 'Show deliveryEta under the order total.', goal: 'The ETA shows on the order page' },
        {
          id: 'docs',
          title: 'Document the ETA',
          prompt: 'Document deliveryEta in the API guide.',
          repository: 'api',
          needs: ['api'],
        },
      ],
      remove: ['mobile'],
    })
    expect(out.parts.map((part: { id: string }) => part.id)).toEqual(['api', 'web', 'docs'])
    expect(shown).toHaveLength(cards)
    const card = splits.read(splitId)
    expect(card).toMatchObject({
      request: 'Show the delivery ETA on the web order page',
      state: 'proposed',
      withdrawn: null,
    })
    expect(card.parts).toMatchObject([
      { id: 'api' },
      { id: 'web', prompt: 'Show deliveryEta under the order total.', needs: ['api'] },
      { id: 'docs', job: 'Document the ETA', project: { id: api.id }, needs: ['api'] },
    ])
    await expect(tools('chat')('card_update', { cardId: splitId, remove: ['api', 'web', 'docs'] })).rejects.toThrow(
      /card_cancel/,
    )
    // Only the chat that put the card up may change it.
    await expect(splits.revise('another-thread', splitId, { request: 'x' })).rejects.toThrow(
      /Only the thread that put this card up/,
    )

    // Once the person starts it, the card stays as it is.
    await splits.act(splitId, { kind: 'start' })
    await expect(tools('chat')('card_update', { cardId: splitId, request: 'Too late' })).rejects.toThrow(
      /already acted/,
    )
  })

  it('suggests work without starting it: each starts in its own thread, is done here, or is dismissed', async () => {
    const chat = (await ramuChat()).id
    const call = tools('chat')
    const out = await call('thread_start', {
      suggest: true,
      threads: [
        {
          title: 'Add request ids',
          why: 'Errors cannot be traced.',
          prompt: 'Add an id to each request.',
          repository: 'api',
        },
        { title: 'Plan the launch', why: 'It is next week.', prompt: 'Write a launch plan.' },
        { title: 'Tidy the docs', why: 'They name old paths.', prompt: 'Fix the paths.', repository: 'web' },
      ],
    })
    expect(out.suggested).toEqual([
      { title: 'Add request ids', repository: 'api' },
      { title: 'Plan the launch', repository: null },
      { title: 'Tidy the docs', repository: 'web' },
    ])
    expect(starts).toBe(0)
    const id = shown.at(-1)!.splitId
    const card = splits.read(id)
    expect(card).toMatchObject({ suggested: true, state: 'proposed' })
    expect(card.parts[0]).toMatchObject({ state: 'proposed', why: 'Errors cannot be traced.' })

    const afterStart = await splits.act(id, { kind: 'start-part', partId: 'suggestion-1' })
    expect(afterStart.state).toBe('proposed')
    const started = afterStart.parts[0]!.taskId!
    expect(ws.getTask(started).startedFrom).toMatchObject({ taskId: chat })
    expect(startedCards).toEqual([{ id: 'chat', taskIds: [started] }])
    await expect(splits.act(id, { kind: 'start-part', partId: 'suggestion-1' })).rejects.toThrow('already started')

    await splits.act(id, { kind: 'do-here', partId: 'suggestion-2' })
    expect(submitted.at(-1)).toMatchObject({ id: 'chat', text: 'Plan the launch\n\nWrite a launch plan.' })
    expect(submitted.at(-1)!.from).toBeUndefined()
    await expect(splits.act(id, { kind: 'do-here', partId: 'suggestion-2' })).rejects.toThrow('no longer on the card')

    const over = await splits.act(id, { kind: 'dismiss', partId: 'suggestion-3' })
    expect(over.state).toBe('stopped')
    expect(over.parts.map((part) => part.id)).toEqual(['suggestion-1'])
  })

  it('lets a project do a suggestion in a repository it may change, naming its folder, and never in a busy one', async () => {
    const chat = (await ramuChat()).id
    // Its Context holds api; web counts only when the person names it, and mobile is another identity's.
    projectPlace = (_, projectId, named) =>
      projectId === api.id || (projectId === web.id && named) ? { name: 'api', root: '/code/api' } : null
    events.set('chat', [
      { kind: 'user', text: 'Look at the web, please' },
      { kind: 'user', text: 'A report about mobile', from: { taskId: 't', title: 'Other' } } as unknown as AgentEvent,
    ])
    await tools('chat')('thread_start', {
      suggest: true,
      threads: [
        { title: 'Fix a typo', why: 'It is wrong.', prompt: 'Fix it.', repository: 'api' },
        { title: 'Name the page', why: 'It has none.', prompt: 'Name it.', repository: 'web' },
        { title: 'Tidy mobile', why: 'It is old.', prompt: 'Tidy it.', repository: 'mobile' },
        { title: 'Plan the launch', why: 'It is next week.', prompt: 'Write a plan.' },
        { title: 'Fix every test', why: 'They fail.', prompt: 'Fix them.', repository: 'api', goal: 'All tests pass' },
      ],
    })
    const id = shown.at(-1)!.splitId
    expect(splits.read(id).parts.map((part) => part.here)).toEqual([true, true, false, true, false])

    // A thread starts in api's own folder after the card was drawn: the press changes nothing and keeps the card.
    const other = await ws.createTask({ projectId: api.id, title: 'Rename orders', mode: 'current' })
    session('busy', other.id)
    expect(splits.read(id).parts[0]).toMatchObject({ here: false, busyHere: 'Rename orders' })
    await expect(splits.act(id, { kind: 'do-here', partId: 'suggestion-1' })).rejects.toThrow(
      '"Rename orders" is working in that repository',
    )
    await expect(splits.act(id, { kind: 'do-here', partId: 'suggestion-3' })).rejects.toThrow('cannot do that itself')
    expect(submitted.filter((sent) => sent.id === 'chat')).toEqual([])
    expect(splits.read(id).parts).toHaveLength(5)

    session('busy', other.id, {}, 'idle')
    await splits.act(id, { kind: 'do-here', partId: 'suggestion-1' })
    expect(submitted.at(-1)).toMatchObject({
      id: 'chat',
      text: 'Fix a typo\n\nFix it.\n\nRepository: api, in /code/api',
    })
    expect(ws.getTask(chat).projectId).toBe(NO_PROJECT)
  })

  it('starts every suggestion left with Start all, and asks for a title and a reason', async () => {
    await ramuChat()
    const call = tools('chat')
    await expect(call('thread_start', { suggest: true, threads: [{ prompt: 'Do it.' }] })).rejects.toThrow(
      'a title and why',
    )
    await call('thread_start', {
      suggest: true,
      threads: ['api', 'web'].map((name) => ({
        title: `Check ${name}`,
        why: 'It is old.',
        prompt: 'Check it.',
        repository: name,
      })),
    })
    const id = shown.at(-1)!.splitId
    const card = await splits.act(id, { kind: 'start' })
    expect(card.parts.every((part) => part.taskId)).toBe(true)
    expect(startedCards).toHaveLength(2)
  })

  it('withdraws a pending card with card_cancel: it says why, and nothing on it starts', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    await tools('chat')('card_cancel', { cardId: splitId, reason: 'The person wants the API change alone first.' })
    expect(splits.read(splitId)).toMatchObject({
      state: 'stopped',
      withdrawn: 'The person wants the API change alone first.',
      parts: [{ state: 'stopped' }, { state: 'stopped' }, { state: 'stopped' }],
    })
    await expect(splits.act(splitId, { kind: 'start' })).rejects.toThrow()
    expect(starts).toBe(0)
    await expect(tools('chat')('card_cancel', { cardId: splitId, reason: 'again' })).rejects.toThrow(/already acted/)
  })

  it('refuses card tools in a thread that did not put the card up', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    const other = await ws.createTask({ projectId: api.id, title: 'Other', mode: 'current' })
    session('other', other.id)
    await expect(tools('other')('card_cancel', { cardId: splitId, reason: 'no' })).rejects.toThrow(
      /Only the thread that put this card up/,
    )
  })

  it('starts a thread after another on that thread’s branch, waiting while it still works, then from its latest commit', async () => {
    await ramuChat()
    const first = await tools('chat')('thread_start', {
      threads: [{ title: 'Header', prompt: 'Restyle the order page header.', repository: 'web', checkout: 'worktree' }],
    })
    const header = first.started[0].threadId as string
    commitAndPush(header, { 'src/header.tsx': 'export const Header = () => null\n' }, false)

    const out = await tools('chat')('thread_start', {
      threads: [{ title: 'Footer', prompt: 'Add a footer below the header.', repository: 'web', after: header }],
    })
    const footer = out.started[0].threadId as string
    expect(out.started[0].note).toMatch(/waits for the thread it starts after/)
    expect(starts).toBe(1)

    // The header thread commits once more, then stops: the footer starts on that commit.
    commitAndPush(header, { 'src/header.css': '.header {}\n' }, false)
    sessions.get('started-1')!.state = 'idle'
    await service.tick()
    await vi.waitFor(() => expect(starts).toBe(2))
    expect(gitIn(checkoutOf(footer), 'rev-parse', 'HEAD')).toBe(gitIn(checkoutOf(header), 'rev-parse', 'HEAD'))
    expect(gitIn(checkoutOf(footer), 'rev-parse', '--abbrev-ref', 'HEAD')).not.toBe(
      gitIn(checkoutOf(header), 'rev-parse', '--abbrev-ref', 'HEAD'),
    )
  })

  it('waits until the earlier thread is delivered, not only stopped, and says so', async () => {
    const delivered = new Set<string>()
    service.deliveries = { delivered: (taskId) => delivered.has(taskId) }
    await ramuChat()
    const first = await tools('chat')('thread_start', {
      threads: [{ title: 'Header', prompt: 'Restyle the order page header.', repository: 'web', checkout: 'worktree' }],
    })
    const header = first.started[0].threadId as string
    commitAndPush(header, { 'src/header.tsx': 'export const Header = () => null\n' }, false)
    const out = await tools('chat')('thread_start', {
      threads: [{ title: 'Footer', prompt: 'Add a footer below the header.', repository: 'web', after: header }],
    })
    const footer = out.started[0].threadId as string
    sessions.get('started-1')!.state = 'idle'
    await service.tick()
    expect(starts).toBe(1)
    expect(service.waitsOn(footer)).toEqual({ threadId: header, title: 'Header' })

    delivered.add(header)
    await service.tick()
    await vi.waitFor(() => expect(starts).toBe(2))
    expect(service.waitsOn(footer)).toBeNull()
    expect(gitIn(checkoutOf(footer), 'rev-parse', 'HEAD')).toBe(gitIn(checkoutOf(header), 'rev-parse', 'HEAD'))
  })

  it('holds a message until the thread it waits for is delivered, then moves the receiving branch up to that work', async () => {
    const delivered = new Set<string>()
    service.deliveries = { delivered: (taskId) => delivered.has(taskId) }
    await ramuChat()
    const started = await tools('chat')('thread_start', {
      threads: [
        { title: 'Header', prompt: 'Restyle the order page header.', repository: 'web', checkout: 'worktree' },
        { title: 'Footer', prompt: 'Add a footer.', repository: 'web', checkout: 'worktree' },
      ],
    })
    const [header, footer] = started.started.map((entry: { threadId: string }) => entry.threadId) as [string, string]
    commitAndPush(header, { 'src/header.tsx': 'export const Header = () => null\n' }, false)
    const sent = await tools('chat')('thread_message', {
      threadId: footer,
      text: 'Use the header’s new spacing.',
      after: header,
    })
    expect(sent).toMatchObject({ held: true })
    expect(service.waitsOn(footer)).toEqual({ threadId: header, title: 'Header' })
    const before = submitted.length
    sessions.get('started-1')!.state = 'idle'
    await service.tick()
    expect(submitted.length).toBe(before)

    delivered.add(header)
    await service.tick()
    const message = submitted.at(-1)!
    expect(message.text).toContain('Use the header’s new spacing.')
    expect(message.text).toContain('Ramu moved your branch up to it')
    expect(gitIn(checkoutOf(footer), 'rev-parse', 'HEAD')).toBe(gitIn(checkoutOf(header), 'rev-parse', 'HEAD'))
    expect(service.waitsOn(footer)).toBeNull()
  })

  it('shows one project’s threads as a board with scope and branch', async () => {
    await ramuChat()
    const out = await tools('chat')('thread_start', {
      threads: [
        {
          title: 'Header',
          prompt: 'Restyle the header.',
          repository: 'web',
          checkout: 'worktree',
          scope: ['src/header/**'],
        },
        { title: 'Docs', prompt: 'Document the ETA.', repository: 'api' },
      ],
    })
    const header = out.started[0].threadId as string
    const board = await tools('chat')('thread_board', { repository: 'web' })
    expect(Object.keys(board.columns)).toEqual(['queued', 'running', 'waiting', 'verified', 'delivered'])
    expect(Object.values(board.columns).flat()).toEqual([
      expect.objectContaining({ threadId: header, title: 'Header', repository: 'web', scope: ['src/header/**'] }),
    ])
    await expect(tools('chat')('thread_board', { repository: 'nope' })).rejects.toThrow(/No repository named/)
  })

  it('lets threads of one project message each other, labelled with the sender, and keeps a started thread to those', async () => {
    await ramuChat()
    const started = await tools('chat')('thread_start', {
      threads: [
        { title: 'Header', prompt: 'Restyle the header.', repository: 'web' },
        { title: 'Footer', prompt: 'Add a footer.', repository: 'web' },
        { title: 'Docs', prompt: 'Document the ETA.', repository: 'api' },
      ],
    })
    const [, footer, docs] = started.started.map((entry: { threadId: string }) => entry.threadId) as string[]
    await tools('started-1')('thread_message', { threadId: footer, text: 'I renamed --gap to --space.' })
    expect(submitted.at(-1)).toMatchObject({
      text: expect.stringContaining('Message from the thread "Header"'),
      from: { kind: 'thread-message', title: 'Header' },
    })
    // A thread another thread started reaches another project's threads through the thread that started it.
    await expect(tools('started-1')('thread_message', { threadId: docs, text: 'hi' })).rejects.toThrow(/not related/)
  })

  it('takes a message for a thread still waiting to start, and gives it with the brief when it starts', async () => {
    await ramuChat()
    const first = await tools('chat')('thread_start', {
      threads: [{ title: 'Header', prompt: 'Restyle the order page header.', repository: 'web', checkout: 'worktree' }],
    })
    const header = first.started[0].threadId as string
    const out = await tools('chat')('thread_start', {
      threads: [{ title: 'Footer', prompt: 'Add a footer below the header.', repository: 'web', after: header }],
    })
    const footer = out.started[0].threadId as string
    const sent = await tools('chat')('thread_message', { threadId: footer, text: 'Use the new spacing tokens too.' })
    expect(sent).toMatchObject({ sent: true, queued: true })
    expect(starts).toBe(1)

    sessions.get('started-1')!.state = 'idle'
    await service.tick()
    await vi.waitFor(() => expect(starts).toBe(2))
    const brief = (events.get('started-2')![0] as { text: string }).text
    expect(brief).toContain('Add a footer below the header.')
    // The message that waited follows as its sender's own, rather than folded into the first message.
    await vi.waitFor(() =>
      expect(submitted.find((entry) => entry.id === 'started-2')).toMatchObject({
        text: expect.stringContaining('Use the new spacing tokens too.'),
        from: { kind: 'thread-message', title: 'Ramu' },
      }),
    )
    // It comes from the thread that started this one, so it reads as more of the brief.
    expect(submitted.find((entry) => entry.id === 'started-2')!.text).toContain('More of your brief')
  })

  it('adds a message for a part of a pending card to that part’s brief', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    await tools('chat')('thread_message', { threadId: `card:${splitId}:web`, text: 'Show it in the header as well.' })
    expect(partOf(splitId, 'web').prompt).toBe('Show deliveryEta on the order page.\n\nShow it in the header as well.')
    await splits.act(splitId, { kind: 'start' })
    await expect(
      tools('chat')('thread_message', { threadId: `card:${splitId}:web`, text: 'Too late.' }),
    ).rejects.toThrow(/already acted/)
  })

  it('lists cards nobody started, why waiting threads wait, and each checkout’s head, push state and changed files', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    const first = await tools('chat')('thread_start', {
      threads: [{ title: 'Header', prompt: 'Restyle the order page header.', repository: 'web', checkout: 'worktree' }],
    })
    const header = first.started[0].threadId as string
    commitAndPush(header, { 'src/header.tsx': 'export const Header = () => null\n' }, false)
    writeFileSync(join(checkoutOf(header), 'src/draft.css'), '.draft {}\n')
    const after = await tools('chat')('thread_start', {
      threads: [{ title: 'Footer', prompt: 'Add a footer below the header.', repository: 'web', after: header }],
    })
    const footer = after.started[0].threadId as string

    const { threads } = await tools('chat')('thread_list', {})
    expect(threads.slice(0, 3)).toMatchObject([
      { threadId: `card:${splitId}:api`, state: 'not started', waiting: { reason: 'held-card' } },
      { threadId: `card:${splitId}:web`, waiting: { reason: 'held-card' } },
      { threadId: `card:${splitId}:mobile`, waiting: { reason: 'held-card' } },
    ])
    const byId = (id: string) => threads.find((row: { threadId: string }) => row.threadId === id)
    expect(byId(footer)).toMatchObject({
      state: 'not started',
      waiting: { reason: 'after-thread', detail: expect.stringContaining('"Header"') },
    })
    expect(byId(header)).toMatchObject({
      head: gitIn(checkoutOf(header), 'rev-parse', '--short=12', 'HEAD').trim(),
      pushed: false,
      files: ['src/header.tsx', 'src/draft.css'],
    })
    expect(byId(header).waiting).toBeUndefined()

    gitIn(checkoutOf(header), 'push', '-q', '-u', 'origin', 'HEAD')
    rmSync(join(checkoutOf(header), 'src/draft.css'))
    const again = await tools('chat')('thread_list', {})
    expect(again.threads.find((row: { threadId: string }) => row.threadId === header)).toMatchObject({
      pushed: true,
      files: ['src/header.tsx'],
    })
  })

  it('starts after a thread that already stopped at once, and refuses one in another project', async () => {
    await ramuChat()
    const first = await tools('chat')('thread_start', {
      threads: [{ title: 'Header', prompt: 'Restyle the order page header.', repository: 'web', checkout: 'worktree' }],
    })
    const header = first.started[0].threadId as string
    commitAndPush(header, { 'src/header.tsx': 'export const Header = () => null\n' }, false)
    sessions.get('started-1')!.state = 'idle'
    const out = await tools('chat')('thread_start', {
      threads: [{ title: 'Footer', prompt: 'Add a footer below the header.', repository: 'web', after: header }],
    })
    expect(out.started[0].note).toBeUndefined()
    expect(starts).toBe(2)
    expect(gitIn(checkoutOf(out.started[0].threadId), 'rev-parse', 'HEAD')).toBe(
      gitIn(checkoutOf(header), 'rev-parse', 'HEAD'),
    )
    await expect(
      tools('chat')('thread_start', {
        threads: [{ prompt: 'Show the header ETA in the API docs.', repository: 'api', after: header }],
      }),
    ).rejects.toThrow(/same repository/)
  })

  it('combines stopped threads’ branches in order in one new thread that does not push unless asked', async () => {
    const chat = await ramuChat()
    const start = async (title: string) =>
      (
        await tools('chat')('thread_start', {
          threads: [{ title, prompt: `${title} on the order page.`, repository: 'web', checkout: 'worktree' }],
        })
      ).started[0].threadId as string
    const header = await start('Header')
    const footer = await start('Footer')
    commitAndPush(header, { 'src/header.tsx': 'export const Header = () => null\n' }, false)
    commitAndPush(footer, { 'src/footer.tsx': 'export const Footer = () => null\n' }, false)
    await expect(tools('chat')('branches_combine', { threadIds: [header, footer] })).rejects.toThrow(/still working/)
    sessions.get('started-1')!.state = 'idle'
    sessions.get('started-2')!.state = 'idle'
    const out = await tools('chat')('branches_combine', { threadIds: [footer, header] })
    expect(starts).toBe(3)
    const branch = (id: string) => gitIn(checkoutOf(id), 'rev-parse', '--abbrev-ref', 'HEAD').trim()
    expect(out.branches).toMatchObject([
      { threadId: footer, branches: [{ branch: branch(footer) }] },
      { threadId: header, branches: [{ branch: branch(header) }] },
    ])
    const combined = out.started[0].threadId as string
    expect(branch(combined)).not.toMatch(new RegExp(`^(${branch(header)}|${branch(footer)})$`))
    const brief = (events.get('started-3')![0] as { text: string }).text
    expect(brief.indexOf(branch(footer))).toBeLessThan(brief.indexOf(branch(header)))
    expect(brief).toContain('Do not push and do not open a pull request')
    await expect(tools('chat')('branches_combine', { threadIds: [header, chat.id] })).rejects.toThrow(/one repository/)
  })

  it('gives each part its goal when its thread starts, by Start all or later by itself, and shows it on its row', async () => {
    await ramuChat()
    const out = await tools('chat')('thread_start', {
      ...etaRequest,
      threads: [
        { ...etaRequest.threads[0], goal: 'GET /orders/{id} returns deliveryEta and the API tests pass' },
        { ...etaRequest.threads[1], goal: 'The order page shows the ETA' },
        etaRequest.threads[2],
      ],
    })
    expect(out.parts[0]).toMatchObject({
      id: 'api',
      goal: 'GET /orders/{id} returns deliveryEta and the API tests pass',
    })
    const { splitId } = out
    expect(splits.read(splitId).parts.map((part) => part.goal)).toEqual([
      'GET /orders/{id} returns deliveryEta and the API tests pass',
      'The order page shows the ETA',
      null,
    ])
    expect(goals).toEqual([])

    await splits.act(splitId, { kind: 'start' })
    const apiPart = partOf(splitId, 'api')
    expect(goals).toEqual([
      { id: apiPart.sessionId, goal: 'GET /orders/{id} returns deliveryEta and the API tests pass' },
    ])
    expect(briefOf(apiPart.taskId!)).toContain('This thread already has its Ramu goal')

    // The web part starts by itself once the api part reached its checkpoint, with its own goal.
    commitAndPush(apiPart.taskId!, { 'openapi.yaml': 'paths:\n  /orders/{id}:\n    get:\n      deliveryEta: string\n' })
    ran(apiPart.sessionId!, 'pnpm test')
    await splits.tick()
    const webPart = partOf(splitId, 'web')
    expect(webPart.state).toBe('running')
    expect(goals).toContainEqual({ id: webPart.sessionId, goal: 'The order page shows the ETA' })
    // A part with no goal gets none.
    expect(goals.map((entry) => entry.id)).not.toContain(partOf(splitId, 'mobile').sessionId)
    expect(briefOf(partOf(splitId, 'mobile').taskId!)).not.toContain('Ramu goal')
  })

  it('sends a part’s goal and access to the linked host it runs on', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', {
      ...etaRequest,
      threads: [
        etaRequest.threads[0],
        {
          ...etaRequest.threads[2],
          host: 'phone-host',
          needs: [],
          goal: 'The order screen shows the ETA',
          access: 'edits',
        },
      ],
    })
    expect(partOf(splitId, 'mobile')).toMatchObject({ goal: 'The order screen shows the ETA', access: 'edits' })
    await splits.act(splitId, { kind: 'start' })
    const onPhone = partOf(splitId, 'mobile').taskId!
    const started = sessions.get(sessionOf(onPhone))!
    expect(started.settings.access).toBe('edits')
    expect(goals).toContainEqual({ id: started.id, goal: 'The order screen shows the ETA' })
    // A host on an earlier release drops the goal field, so the brief says it too.
    expect(briefOf(onPhone)).toContain('The finish line for this part: The order screen shows the ETA')
    // The phone host keeps the goal when it checks what the laptop sent, and drops what an older laptop also asks.
    const sent = { prompt: 'x', project: 'mobile', goal: 'Done' }
    expect(
      hostThreadRequest.parse({
        thread: { ...sent, checkWith: 'test', quickCheck: false },
        depth: 1,
        access: 'edits',
        settings: DEFAULT_AGENT_SETTINGS,
        from: { host: 'laptop', thread: 'Ramu', request: '' },
      }).thread,
    ).toEqual(sent)
  })

  it('honours a part’s own access, model and effort over the call’s, and refuses what it cannot run', async () => {
    await ramuChat()
    models = [
      {
        provider: 'claude-code',
        id: 'claude-small',
        name: 'Small',
        efforts: ['low', 'high'],
        defaultEffort: 'low',
        isDefault: false,
      },
    ]
    const start = tools('chat')
    const out = await start('thread_start', {
      ...etaRequest,
      access: 'auto',
      threads: [
        { ...etaRequest.threads[0], access: 'edits', model: 'small', effort: 'high' },
        { ...etaRequest.threads[1], needs: [] },
        { ...etaRequest.threads[2], needs: [], model: 'small' },
      ],
    })
    expect(out.parts.map((part: Record<string, unknown>) => [part.access, part.model, part.effort])).toEqual([
      ['edits', 'small', 'high'],
      ['auto', undefined, undefined],
      ['auto', 'small', undefined],
    ])
    const { splitId } = out
    expect(partOf(splitId, 'api')).toMatchObject({ access: 'edits', model: 'small', effort: 'high' })
    expect(partOf(splitId, 'web')).toMatchObject({ access: 'auto', model: null, effort: null })
    await splits.act(splitId, { kind: 'start' })
    const settingsOf = (id: string) => sessions.get(partOf(splitId, id).sessionId!)!.settings
    expect(settingsOf('api')).toMatchObject({ access: 'edits', model: 'claude-small', effort: 'high' })
    // The call's access with this thread's model.
    expect(settingsOf('web')).toMatchObject({ access: 'auto', model: DEFAULT_AGENT_SETTINGS.model })
    expect(settingsOf('mobile')).toMatchObject({ access: 'auto', model: 'claude-small', effort: 'low' })

    // Nothing is dropped without a word: a model or effort this host lacks, and more access than this thread has.
    const part = (extra: Record<string, unknown>) => ({
      ...etaRequest,
      threads: [{ ...etaRequest.threads[0], ...extra }, etaRequest.threads[1]],
    })
    await expect(start('thread_start', part({ model: 'huge' }))).rejects.toThrow(/Name a model from: small/)
    await expect(start('thread_start', part({ model: 'small', effort: 'max' }))).rejects.toThrow(/Effort max/)
    const chat = sessions.get('chat')!
    sessions.set('chat', { ...chat, settings: { ...chat.settings, access: 'edits' } } as AgentSessionInfo)
    await expect(start('thread_start', part({ access: 'full' }))).rejects.toThrow(
      /The part "api" cannot have more access than this thread/,
    )
    await expect(start('thread_start', { ...etaRequest, access: 'auto' })).rejects.toThrow(
      /more access than this thread/,
    )
    // Outside parts, a thread's own access, model or effort is refused, not ignored.
    await expect(
      start('thread_start', { threads: [{ prompt: 'Fix the order page.', repository: 'web', access: 'edits' }] }),
    ).rejects.toThrow(/access on one thread is only for parts with ids/)
  })

  it('refuses only the keys that replace a part’s own worktree, naming them, and a host for the whole call', async () => {
    await ramuChat()
    const start = tools('chat')
    const part = (extra: Record<string, unknown>) => ({
      ...etaRequest,
      threads: [{ ...etaRequest.threads[0], goal: 'The API tests pass', ...extra }, etaRequest.threads[1]],
    })
    for (const [key, value] of Object.entries({
      checkout: 'current',
      branch: 'eta',
      bringChanges: true,
      readOnly: true,
      subject: 'pr:491',
    })) {
      const refusal = await start('thread_start', part({ [key]: value })).then(
        () => '',
        (error: Error) => error.message,
      )
      expect(refusal).toContain(`leave out ${key} for the part "api"`)
      expect(refusal).toContain('new worktree and branch of its own')
      expect(refusal).not.toMatch(/goal/)
    }
    // A worktree is what every part gets, so asking for one is no conflict.
    await expect(start('thread_start', part({ checkout: 'worktree', subject: 'pr:491' }))).rejects.toThrow(
      /leave out subject for the part "api"/,
    )

    await expect(start('thread_start', { ...etaRequest, host: 'phone-host' })).rejects.toThrow(
      /give a part its host instead/,
    )
    expect(shown).toEqual([])
    expect((await start('thread_start', part({ checkout: 'worktree' }))).parts[0]).toMatchObject({ id: 'api' })
  })

  it('names a part by its title when it has no id, and starts it in the calling thread’s project', async () => {
    const chat = await ws.createTask({ projectId: api.id, title: 'Plan', mode: 'current' })
    session('planner', chat.id, { access: 'full' }, 'idle')
    const out = await tools('planner')('thread_start', {
      request: 'Orders API: the ETA field and its docs',
      threads: [
        { id: 'api', title: 'Add deliveryEta to orders', prompt: 'Add a deliveryEta field to GET /orders/{id}.' },
        { title: 'Document the ETA field', prompt: 'Document deliveryEta in openapi.yaml.', needs: ['api'] },
      ],
    })
    expect(out.parts).toMatchObject([
      { id: 'api', repository: 'api' },
      { id: 'document-the-eta-field', repository: 'api', needs: ['api'] },
    ])
    // A chat with no project still has to name one, and is told which part.
    await ramuChat()
    await expect(
      tools('chat')('thread_start', {
        request: 'Two parts',
        threads: [
          { id: 'one', prompt: 'Do the first thing.', repository: 'api' },
          { title: 'Second', prompt: 'Do the second thing.' },
        ],
      }),
    ).rejects.toThrow(/Name the repository for the part "second"/)
  })

  it('refuses parts that need each other in a circle or an unknown part', async () => {
    await ramuChat()
    const call = tools('chat')
    await expect(
      call('thread_start', {
        request: 'x',
        threads: [
          { id: 'a', prompt: 'A', repository: 'api', needs: ['b'] },
          { id: 'b', prompt: 'B', repository: 'web', needs: ['a'] },
        ],
      }),
    ).rejects.toThrow(/circle/)
    await expect(
      call('thread_start', {
        request: 'x',
        threads: [
          { id: 'a', prompt: 'A', repository: 'api', needs: ['c'] },
          { id: 'b', prompt: 'B', repository: 'web' },
        ],
      }),
    ).rejects.toThrow(/not one of the parts/)
    expect(shown).toEqual([])
  })

  it('starts web and mobile with no Ramu turn once the api branch is pushed with passing checks, briefed with its diff', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    await splits.act(splitId, { kind: 'start' })
    const apiPart = partOf(splitId, 'api')
    expect(apiPart.state).toBe('running')
    expect(partOf(splitId, 'web').state).toBe('waiting')
    expect(partOf(splitId, 'mobile').state).toBe('waiting')
    expect(starts).toBe(1)
    // Its own branch, so the work never lands in the project's checkout.
    expect(ws.listBindings(apiPart.taskId!)[0]).toMatchObject({ mode: 'worktree' })
    expect(briefOf(apiPart.taskId!)).toContain('Push your branch')

    // Committed but not pushed: nothing else starts.
    commitAndPush(
      apiPart.taskId!,
      {
        'openapi.yaml': 'paths:\n  /orders/{id}:\n    get:\n      deliveryEta: string\n',
        'src/orders.ts': 'export const order = { deliveryEta: null }\n',
      },
      false,
    )
    ran(apiPart.sessionId!, 'pnpm test')
    await splits.tick()
    expect(starts).toBe(1)

    // Pushed, but its test exit status was hidden: still not a checkpoint.
    gitIn(checkoutOf(apiPart.taskId!), 'push', '-q', '-u', 'origin', 'HEAD')
    events.get(apiPart.sessionId!)!.length = 1
    ran(apiPart.sessionId!, 'pnpm test || true')
    await splits.tick()
    expect(starts).toBe(1)
    expect(partOf(splitId, 'api')).toMatchObject({ state: 'running', branch: expect.stringMatching(/^ramu\//) })

    ran(apiPart.sessionId!, 'pnpm test')
    sessions.set(apiPart.sessionId!, { ...sessions.get(apiPart.sessionId!)!, state: 'idle' } as AgentSessionInfo)
    await splits.tick()
    expect(partOf(splitId, 'api').state).toBe('checkpoint')
    expect(starts).toBe(3)
    for (const id of ['web', 'mobile']) {
      const part = partOf(splitId, id)
      expect(part.state).toBe('running')
      const brief = briefOf(part.taskId!)
      expect(brief).toContain(id === 'web' ? 'Show deliveryEta on the order page.' : 'on the order screen')
      // The api's diff of the shared file, not of its other files.
      expect(brief).toContain('+      deliveryEta: string')
      expect(brief).not.toContain('src/orders.ts')
    }
    // No Ramu turn: the chat was never sent a message, and no model routed anything.
    expect(submitted).toEqual([])
    expect(analyzed).toBe(0)
    // A later tick starts nothing twice.
    await splits.tick()
    expect(starts).toBe(3)
  })

  it('starts the parts the person starts at once, and holds parts that follow while the host has no room', async () => {
    const room = crowdedRoom()
    const admission = new AdmissionQueue({ room })
    service.admission = admission
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    // Start all is the person's: the api part starts although the host is low on memory.
    await splits.act(splitId, { kind: 'start' })
    expect(starts).toBe(1)
    const apiPart = partOf(splitId, 'api')
    commitAndPush(apiPart.taskId!, { 'openapi.yaml': 'paths:\n  /orders/{id}:\n    get:\n      deliveryEta: string\n' })
    ran(apiPart.sessionId!, 'pnpm test')
    sessions.set(apiPart.sessionId!, { ...sessions.get(apiPart.sessionId!)!, state: 'idle' } as AgentSessionInfo)
    await splits.tick()
    // Web and mobile follow by themselves, so they wait for room, each with its thread made and its place in line.
    expect(starts).toBe(1)
    expect(admission.queued()).toHaveLength(2)
    await splits.tick()
    expect(starts).toBe(1)
    room.now = null
    admission.pump()
    await vi.waitFor(() => expect(starts).toBe(3))
    expect(admission.queued()).toEqual([])
    admission.stop()
  })

  it('waits for failing forge checks even when the thread’s own checks passed', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    await splits.act(splitId, { kind: 'start' })
    const apiPart = partOf(splitId, 'api')
    commitAndPush(apiPart.taskId!, { 'openapi.yaml': 'paths: {}\n' })
    ran(apiPart.sessionId!, 'pnpm test')
    forgeChecks[apiPart.taskId!] = 'failure'
    await splits.tick()
    expect(starts).toBe(1)
    forgeChecks[apiPart.taskId!] = 'success'
    await splits.tick()
    expect(starts).toBe(3)
  })

  it('ends with the three pull requests and the merge order the needs give', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', {
      ...etaRequest,
      // Listed out of order: the merge order still puts the api first.
      threads: [etaRequest.threads[1], etaRequest.threads[0], etaRequest.threads[2]],
    })
    await splits.act(splitId, { kind: 'start' })
    const apiPart = partOf(splitId, 'api')
    commitAndPush(apiPart.taskId!, { 'openapi.yaml': 'paths: {}\n' })
    forgeChecks[apiPart.taskId!] = 'success'
    await splits.tick()
    expect(splits.read(splitId).mergeOrder).toBeNull()
    pulls[apiPart.taskId!] = pull(1, api)
    pulls[partOf(splitId, 'web').taskId!] = pull(2, web)
    for (const id of [apiPart.sessionId!, partOf(splitId, 'web').sessionId!])
      sessions.set(id, { ...sessions.get(id)!, state: 'idle' } as AgentSessionInfo)
    expect(splits.read(splitId).mergeOrder).toBeNull()
    const mobilePart = partOf(splitId, 'mobile')
    pulls[mobilePart.taskId!] = pull(3, mobile)
    sessions.set(mobilePart.sessionId!, { ...sessions.get(mobilePart.sessionId!)!, state: 'idle' } as AgentSessionInfo)
    const card = splits.read(splitId)
    expect(card.state).toBe('done')
    expect(card.mergeOrder).toEqual(['api', 'web', 'mobile'])
    expect(card.parts.map((part) => part.pullRequest?.url)).toEqual([
      'https://forge.test/web/pull/2',
      'https://forge.test/api/pull/1',
      'https://forge.test/mobile/pull/3',
    ])
  })

  it('edits a part’s project and job, and removing a part drops it from the others’ needs', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    await splits.act(splitId, { kind: 'edit', partId: 'mobile', projectId: web.id, job: 'Show the ETA in the PWA' })
    expect(partOf(splitId, 'mobile')).toMatchObject({ project: { id: web.id }, job: 'Show the ETA in the PWA' })
    await splits.act(splitId, { kind: 'remove', partId: 'api' })
    const card = splits.read(splitId)
    expect(card.parts.map((part) => [part.id, part.needs])).toEqual([
      ['web', []],
      ['mobile', []],
    ])
    await splits.act(splitId, { kind: 'start' })
    expect(starts).toBe(2)
    await expect(splits.act(splitId, { kind: 'remove', partId: 'web' })).rejects.toThrow(/already started/)
  })

  it('stops every part with Stop, and a waiting part never starts', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', etaRequest)
    await splits.act(splitId, { kind: 'start' })
    const apiPart = partOf(splitId, 'api')
    await splits.act(splitId, { kind: 'stop' })
    expect(interrupted).toEqual([apiPart.sessionId])
    expect(splits.read(splitId).state).toBe('stopped')
    commitAndPush(apiPart.taskId!, { 'openapi.yaml': 'paths: {}\n' })
    forgeChecks[apiPart.taskId!] = 'success'
    await splits.tick()
    expect(starts).toBe(1)
    expect(partOf(splitId, 'web').state).toBe('stopped')
  })

  it('shows a conflict between parallel parts in one project, and says so when they merge cleanly', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', {
      request: 'Restyle the order page header and footer',
      threads: [
        { id: 'header', prompt: 'Restyle the header.', repository: 'web' },
        { id: 'footer', prompt: 'Restyle the footer.', repository: 'web' },
        { id: 'icons', prompt: 'Add order icons.', repository: 'web' },
      ],
    })
    await splits.act(splitId, { kind: 'start' })
    const [header, footer, icons] = splits.read(splitId).parts
    commitAndPush(header!.taskId!, { 'src/order-page.tsx': 'export const Page = () => "header"\n' }, false)
    commitAndPush(footer!.taskId!, { 'src/order-page.tsx': 'export const Page = () => "footer"\n' }, false)
    commitAndPush(icons!.taskId!, { 'src/icons.tsx': 'export const Icon = () => null\n' }, false)
    await splits.tick()
    const card = splits.read(splitId)
    expect(card.conflicts).toEqual([
      { parts: ['header', 'footer'], project: 'web', files: ['src/order-page.tsx'], choice: null },
    ])
    expect(card.clean).toEqual([])
    // One turn of the chat names the conflict; a later tick finding it again spends none.
    expect(submitted).toEqual([
      expect.objectContaining({ id: 'chat', text: expect.stringContaining('src/order-page.tsx') }),
    ])
    await splits.tick()
    expect(submitted).toHaveLength(1)
    await splits.act(splitId, { kind: 'keep-both', parts: ['header', 'footer'] })
    expect(splits.read(splitId).conflicts[0]!.choice).toBe('keep-both')
    expect(submitted).toHaveLength(1)
    await expect(splits.act(splitId, { kind: 'rebase', parts: ['header', 'footer'] })).rejects.toThrow(/settled/)

    // The footer moves its change to another file: every branch now merges.
    gitIn(checkoutOf(footer!.taskId!), 'reset', '-q', '--hard', 'HEAD~1')
    commitAndPush(footer!.taskId!, { 'src/footer.tsx': 'export const Footer = () => null\n' }, false)
    await splits.tick()
    expect(splits.read(splitId)).toMatchObject({ conflicts: [], clean: ['web'] })
  })

  /** A running thread in the API project that declared it changes the orders code. */
  const runningOrders = async () => {
    const running = await ws.createTask({ projectId: api.id, title: 'Add deliveryEta to orders', mode: 'current' })
    session('busy', running.id)
    events.set('busy', [
      { kind: 'user', text: 'Add a deliveryEta field to GET /orders/{id} in the API.' } as AgentEvent,
    ])
    ws.setAppState(`thread-scope:${running.id}`, ['src/orders/**', 'openapi.yaml'])
    return running
  }

  it('holds an overlapping thread on a card only when the agent asks, and starts nothing until the person chooses', async () => {
    await ramuChat()
    const running = await runningOrders()
    const out = await tools('chat')('thread_start', {
      threads: [
        {
          prompt: 'Add a deliveryEta field to the GET /orders/{id} response.',
          repository: 'api',
          scope: ['src/orders/eta.ts'],
          askPerson: true,
        },
      ],
    })
    expect(out).toMatchObject({
      started: [],
      matched: { cardId: shown.at(-1)!.splitId, threads: [{ runningThread: 'Add deliveryEta to orders' }] },
    })
    expect(starts).toBe(0)
    const { splitId } = shown.at(-1)!
    expect(splits.read(splitId).parts).toMatchObject([
      {
        state: 'proposed',
        match: { taskId: running.id, job: 'Add deliveryEta to orders', files: ['src/orders/eta.ts'] },
      },
    ])
    await expect(splits.act(splitId, { kind: 'start' })).rejects.toThrow(/Start anyway or Wait for it/)

    // An older client's Reply still sends the brief to the running thread, as the card's thread's message.
    await splits.act(splitId, { kind: 'reply', partId: 'part-1' })
    expect(submitted).toEqual([
      {
        id: 'busy',
        text: expect.stringMatching(
          /^Message from the thread "Ramu"[\s\S]*Add a deliveryEta field[\s\S]*not from the person/,
        ),
        from: expect.objectContaining({
          kind: 'thread-message',
          detail: 'Add a deliveryEta field to the GET /orders/{id} response.',
        }),
      },
    ])
    // Reply follows thread_message's auto rule: it reaches the running thread's current turn.
    expect(modes).toEqual(['steer'])
    expect(splits.read(splitId)).toMatchObject({ state: 'done', parts: [{ state: 'replied' }] })
    expect(starts).toBe(0)

    // Asked again, the person chooses Start anyway this time.
    await tools('chat')('thread_start', {
      threads: [
        {
          prompt: 'Add a deliveryEta field to the GET /orders/{id} response.',
          repository: 'api',
          scope: ['src/orders/eta.ts'],
          askPerson: true,
        },
      ],
    })
    const again = shown.at(-1)!.splitId
    await splits.act(again, { kind: 'start-anyway', partId: 'part-1' })
    expect(starts).toBe(1)
    expect(partOf(again, 'part-1').state).toBe('running')
    expect(ws.listTasks(api.id).map((task) => task.id)).toContain(partOf(again, 'part-1').taskId)
    await expect(splits.act(again, { kind: 'wait-for', partId: 'part-1' })).rejects.toThrow()
  })

  it('starts a thread whose scope names a file a running thread’s scope has, naming that thread and the file', async () => {
    await ramuChat()
    const running = await runningOrders()
    const out = await tools('chat')('thread_start', {
      threads: [
        {
          prompt: 'Add a deliveryEta field to the GET /orders/{id} response.',
          repository: 'api',
          scope: ['src/orders/*.ts', 'openapi.yaml'],
        },
      ],
    })
    expect(out.started).toMatchObject([
      {
        overlap: {
          threadId: running.id,
          title: 'Add deliveryEta to orders',
          brief: 'Add a deliveryEta field to GET /orders/{id} in the API.',
          // Both scopes also list a broad glob over src/orders, which alone says nothing about shared work.
          files: ['openapi.yaml'],
        },
      },
    ])
    expect(out.note).toMatch(/thread_message/)
    // Only the caller learns of the overlap: nothing is sent to the running thread or the new one.
    expect(submitted).toEqual([])
    expect(out.matched).toBeUndefined()
    expect(shown).toEqual([])
    expect(starts).toBe(1)
    // The new thread's scope is kept, so the next start is compared with it too.
    expect(ws.getAppState(`thread-scope:${out.started[0].threadId}`, [])).toEqual(['src/orders/*.ts', 'openapi.yaml'])
  })

  it('names no overlap for a running thread the agent found to be other work', async () => {
    await ramuChat()
    const running = await runningOrders()
    const out = await tools('chat')('thread_start', {
      threads: [
        {
          prompt: 'Add a deliveryEta field to the GET /orders/{id} response.',
          repository: 'api',
          scope: ['src/orders/eta.ts'],
          notDuplicateOf: running.id,
        },
      ],
    })
    expect(out.started).toHaveLength(1)
    expect(out.started[0].overlap).toBeUndefined()
    expect(shown).toEqual([])
    expect(starts).toBe(1)
  })

  it('finds no overlap across projects, or with files another thread does not change', async () => {
    await ramuChat()
    await runningOrders()
    const out = await tools('chat')('thread_start', {
      threads: [
        { prompt: 'Show the ETA on the order page.', repository: 'web', scope: ['src/orders/**'] },
        { prompt: 'Upgrade the logging library.', repository: 'api', scope: ['src/logging/**', 'package.json'] },
      ],
    })
    expect(out.started.map((entry: { overlap?: unknown }) => entry.overlap)).toEqual([undefined, undefined])
  })

  it('never warns from similar titles or briefs alone: without a declared scope nothing is compared', async () => {
    await ramuChat()
    const running = await ws.createTask({
      projectId: web.id,
      title: 'Navigation: sidebar keeps the origin context',
      mode: 'current',
    })
    session('busy', running.id)
    events.set('busy', [
      {
        kind: 'user',
        text: 'When a thread opens from another thread, the sidebar keeps showing the origin context: the project and the thread it came from stay selected. Pull the latest origin/main first, check it visually in light and dark themes, run typecheck, lint and tests.',
      } as AgentEvent,
    ])
    ws.setAppState(`thread-scope:${running.id}`, ['src/sidebar/**'])
    const out = await tools('chat')('thread_start', {
      threads: [
        {
          title: 'Navigation: sidebar keeps the origin context on the phone',
          prompt:
            'When a thread opens from another thread on the phone, the sidebar keeps showing the origin context. Pull the latest origin/main first, check it visually in light and dark themes, run typecheck, lint and tests.',
          repository: 'web',
        },
        {
          title: 'Sidebar: Work list',
          prompt: 'One thread list in the sidebar.',
          repository: 'web',
          scope: ['src/work/**'],
        },
      ],
    })
    expect(out.started).toHaveLength(2)
    expect(out.started.map((entry: { overlap?: unknown }) => entry.overlap)).toEqual([undefined, undefined])
    expect(shown).toEqual([])
  })

  it('runs mobile on the phone host: it starts there with the api diff, reports back, and the pull requests link each other', async () => {
    await ramuChat()
    const out = await tools('chat')('thread_start', {
      ...etaRequest,
      threads: [etaRequest.threads[0], etaRequest.threads[1], { ...etaRequest.threads[2], host: 'phone-host' }],
    })
    expect(out.parts[2]).toEqual({ id: 'mobile', repository: 'mobile', host: 'phone-host', needs: ['api'] })
    const { splitId } = out
    expect(partOf(splitId, 'mobile')).toMatchObject({ host: 'phone-host', project: { id: mobileB.id, name: 'mobile' } })
    await splits.act(splitId, { kind: 'start' })
    expect(partOf(splitId, 'mobile').state).toBe('waiting')
    expect(hostCalls).toEqual(['hostThreads.projects'])

    const apiPart = partOf(splitId, 'api')
    commitAndPush(apiPart.taskId!, { 'openapi.yaml': 'paths:\n  /orders/{id}:\n    get:\n      deliveryEta: string\n' })
    ran(apiPart.sessionId!, 'pnpm test')
    await splits.tick()
    const mobilePart = partOf(splitId, 'mobile')
    expect(mobilePart.state).toBe('running')
    // It runs on the phone host, in that host's project and on its own branch there.
    const onPhone = mobilePart.taskId!
    expect(wsB.getTask(onPhone).projectId).toBe(mobileB.id)
    expect(wsB.listBindings(onPhone)[0]).toMatchObject({ mode: 'worktree' })
    expect(briefOf(onPhone)).toContain('Show deliveryEta on the order screen.')
    expect(briefOf(onPhone)).toContain('+      deliveryEta: string')
    expect(partOf(splitId, 'web').state).toBe('running')

    // The phone host reports its branch and checks back; no Ramu turn anywhere.
    commitAndPush(onPhone, { 'app/Order.swift': 'struct Order { let deliveryEta: String? }\n' })
    ran(sessionOf(onPhone), 'swift test')
    await splits.tick()
    expect(partOf(splitId, 'mobile')).toMatchObject({ state: 'checkpoint', branch: expect.stringMatching(/^ramu\//) })
    expect(submitted).toEqual([])
    expect(analyzed).toBe(0)

    pulls[apiPart.taskId!] = pull(1, api)
    pulls[partOf(splitId, 'web').taskId!] = pull(2, web)
    pulls[onPhone] = pull(3, mobileB, wsB)
    for (const taskId of [apiPart.taskId!, partOf(splitId, 'web').taskId!, onPhone]) idle(sessionOf(taskId))
    await splits.tick()
    const card = splits.read(splitId)
    expect(card).toMatchObject({ state: 'done', mergeOrder: ['api', 'web', 'mobile'] })
    expect(card.parts[2]!.pullRequest?.url).toBe('https://forge.test/mobile/pull/3')
    // Each pull request links the others, in merge order; the phone host posts on its own.
    expect(comments.map((entry) => [entry.host, entry.url])).toEqual([
      ['a', 'https://forge.test/api/pull/1'],
      ['a', 'https://forge.test/web/pull/2'],
      ['b', 'https://forge.test/mobile/pull/3'],
    ])
    expect(comments[2]!.body).toContain(
      '1. api #1: https://forge.test/api/pull/1\n2. web #2: https://forge.test/web/pull/2\n3. mobile #3: https://forge.test/mobile/pull/3 (this one)',
    )
    await splits.tick()
    expect(comments).toHaveLength(3)
  })

  it('compares parallel parts on the phone host there, and Rebase on the other asks the later part there', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('thread_start', {
      request: 'Restyle the order screen and add its map',
      threads: [
        { id: 'style', prompt: 'Restyle the order screen.', repository: 'mobile', host: 'phone-host' },
        { id: 'map', prompt: 'Add a map to the order screen.', repository: 'mobile', host: 'phone-host' },
      ],
    })
    await splits.act(splitId, { kind: 'start' })
    const [style, map] = splits.read(splitId).parts
    commitAndPush(style!.taskId!, { 'app/Order.swift': 'struct Order { let color = 1 }\n' })
    commitAndPush(map!.taskId!, { 'app/Order.swift': 'struct Order { let map = 1 }\n' })
    await splits.tick()
    expect(splits.read(splitId).conflicts).toEqual([
      { parts: ['style', 'map'], project: 'mobile', files: ['app/Order.swift'], choice: null },
    ])
    expect(hostCalls).toContain('hostThreads.compare')
    expect(submitted).toEqual([
      expect.objectContaining({ id: 'chat', text: expect.stringContaining('app/Order.swift') }),
    ])

    await splits.act(splitId, { kind: 'rebase', parts: ['style', 'map'] })
    expect(splits.read(splitId).conflicts[0]!.choice).toBe('rebase')
    expect(submitted.at(-1)).toMatchObject({
      id: sessionOf(map!.taskId!),
      text: expect.stringContaining(`Rebase this branch on ${partOf(splitId, 'style').branch}`),
      from: { kind: 'thread-message', host: 'laptop', title: 'Ramu' },
    })
  })

  it('refuses a part on a linked host that has no such project, and a host’s calls on threads it did not start', async () => {
    await ramuChat()
    await expect(
      tools('chat')('thread_start', {
        request: 'x',
        threads: [
          { id: 'a', prompt: 'A', repository: 'api' },
          { id: 'b', prompt: 'B', repository: 'desktop', host: 'phone-host', needs: ['a'] },
        ],
      }),
    ).rejects.toThrow(/phone-host has no repository named "desktop"/)
    const own = await wsB.createTask({ projectId: mobileB.id, title: 'Mine', mode: 'current' })
    await expect(splitsB.reportForHost(laptop.id, own.id, 'x', [])).rejects.toThrow(/not started by this host/)
    await expect(splitsB.commentForHost(laptop.id, own.id, 'hi')).rejects.toThrow(/not started by this host/)
  })
})
