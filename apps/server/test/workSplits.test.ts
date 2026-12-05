import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AgentEvent,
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
import { ThreadService } from '../src/background/threads'
import { WorkSplits } from '../src/background/workSplits'
import { RAMU_CHAT } from '../src/workspace/ramuFolder'

type Handler = (
  input: Record<string, unknown>,
  extra: { signal: AbortSignal },
) => Promise<{ isError?: boolean; content: { text: string }[] }>
type Project = Awaited<ReturnType<Workspace['addProjectFromFolder']>>['project']

let ws: Workspace, service: ThreadService, splits: WorkSplits
let sessions: Map<string, AgentSessionInfo>
let events: Map<string, AgentEvent[]>
let submitted: { id: string; text: string }[]
let shown: { id: string; splitId: string }[]
let interrupted: string[]
let analyzed: number
let starts: number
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
async function project(root: string, name: string, files: Record<string, string>) {
  const dir = join(root, name)
  const origin = join(root, `${name}.git`)
  mkdirSync(dir)
  gitIn(root, 'init', '-q', '--bare', '-b', 'main', origin)
  gitIn(dir, 'init', '-q', '-b', 'main')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  gitIn(dir, 'add', '.')
  gitIn(dir, 'commit', '-q', '-m', 'init')
  gitIn(dir, 'remote', 'add', 'origin', origin)
  gitIn(dir, 'push', '-q', '-u', 'origin', 'main')
  origins[name] = origin
  return (await ws.addProjectFromFolder(dir)).project
}

beforeEach(async () => {
  const db = openDb(':memory:')
  const root = mkdtempSync(join(tmpdir(), 'ramu-work-splits-'))
  ws = new Workspace(db, join(root, 'data'))
  sessions = new Map()
  events = new Map()
  submitted = []
  shown = []
  interrupted = []
  analyzed = 0
  starts = 0
  pulls = {}
  forgeChecks = {}
  origins = {}
  api = await project(root, 'api', {
    'openapi.yaml': 'paths:\n  /orders/{id}:\n    get: {}\n',
    'src/orders.ts': 'export const order = {}\n',
  })
  web = await project(root, 'web', { 'src/order-page.tsx': 'export const Page = () => null\n' })
  mobile = await project(root, 'mobile', { 'app/Order.swift': 'struct Order {}\n' })
  const agents = {
    get: (id: string) => {
      const found = sessions.get(id)
      if (!found) throw new Error(`Unknown session ${id}`)
      return found
    },
    list: (taskId: string) => [...sessions.values()].filter((entry) => entry.taskId === taskId),
    events: (id: string) => events.get(id) ?? [],
    launchSettings: () => ({ advisor: false }),
    requestPermission: async () => true,
    threadsStarted: () => {},
    workSplitShown: (id: string, splitId: string) => shown.push({ id, splitId }),
    interrupt: vi.fn(async (id: string) => {
      interrupted.push(id)
    }),
    submit: vi.fn(async (id: string, text: string) => {
      submitted.push({ id, text })
    }),
    analyze: vi.fn(async () => {
      analyzed++
      return { message: '{"projectIds":[],"reason":""}' }
    }),
    validateSettings: async () => {},
  } as unknown as AgentService
  const invoke = async (method: string, args: unknown[]) => {
    if (method === 'tasks.workspaceOptions') return { defaultCheckoutMode: 'current', worktreeUnavailable: null }
    if (method === 'tasks.create') return ws.createTask(args[0] as Parameters<Workspace['createTask']>[0])
    if (method === 'tasks.setup') return ws.setupTask(args[0] as string)
    if (method === 'tasks.rename') return ws.renameTask(args[0] as string, args[1] as string)
    if (method === 'agent.start') {
      const [taskId, prompt, settings] = args as [string, string, AgentSettings]
      const info = session(`started-${++starts}`, taskId, settings)
      events.set(info.id, [{ kind: 'user', text: prompt } as AgentEvent])
      return info
    }
    throw new Error(`Unexpected ${method}`)
  }
  service = new ThreadService(db, ws, agents, invoke, () => {})
  splits = new WorkSplits({
    workspace: ws,
    agents,
    threads: service,
    checks: (task: Task) => forgeChecks[task.id] ?? null,
    pullRequest: (task: Task) => pulls[task.id] ?? null,
    changed: () => {},
  })
  service.useSplits(splits)
})

const ramuChat = async () => {
  const chat = await ws.createTask({ projectId: NO_PROJECT, title: 'Ramu', mode: 'current' })
  ws.setAppState(RAMU_CHAT, chat.id)
  session('chat', chat.id, { access: 'full' }, 'idle')
  return chat
}

const etaRequest = {
  request: 'Show the delivery ETA on the order page, web and app, open PRs',
  parts: [
    {
      id: 'api',
      title: 'Add deliveryEta to orders',
      prompt: 'Add a deliveryEta field to GET /orders/{id}.',
      project: 'api',
    },
    {
      id: 'web',
      title: 'Show the ETA on the order page',
      prompt: 'Show deliveryEta on the order page.',
      project: 'web',
      needs: ['api'],
    },
    {
      id: 'mobile',
      title: 'Show the ETA in the app',
      prompt: 'Show deliveryEta on the order screen.',
      project: 'mobile',
      needs: ['api'],
    },
  ],
}

/** The thread's checkout: where its agent would edit, commit and push. */
const checkoutOf = (taskId: string) => ws.listBindings(taskId)[0]!.cwd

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

const pull = (number: number, project: Project): TaskPullRequest => ({
  repoId: ws.listRepositories(project.id)[0]!.id,
  number,
  title: `PR ${number}`,
  url: `https://forge.test/${project.name}/pull/${number}`,
  state: 'open',
  draft: false,
  stage: 'review-required',
})

const partOf = (splitId: string, id: string) => splits.read(splitId).parts.find((part) => part.id === id)!
const briefOf = (taskId: string) => {
  const first = [...sessions.values()].find((entry) => entry.taskId === taskId)!
  return (events.get(first.id)![0] as { text: string }).text
}

describe('requests across projects', () => {
  it('shows one card for the api, web and mobile request and starts nothing before Start all', async () => {
    await ramuChat()
    const out = await tools('chat')('threads_split', etaRequest)
    expect(out.parts).toEqual([
      { id: 'api', project: 'api', needs: [] },
      { id: 'web', project: 'web', needs: ['api'] },
      { id: 'mobile', project: 'mobile', needs: ['api'] },
    ])
    expect(shown).toEqual([{ id: 'chat', splitId: out.splitId }])
    const card = splits.read(out.splitId)
    expect(card).toMatchObject({
      state: 'proposed',
      request: etaRequest.request,
      mergeOrder: null,
      parts: [
        { id: 'api', state: 'proposed', project: { id: api.id, name: 'api' }, taskId: null },
        { id: 'web', state: 'proposed', project: { id: web.id, name: 'web' }, needs: ['api'] },
        { id: 'mobile', state: 'proposed', project: { id: mobile.id, name: 'mobile' }, needs: ['api'] },
      ],
    })
    expect(starts).toBe(0)
  })

  it('refuses parts that need each other in a circle or an unknown part', async () => {
    await ramuChat()
    const call = tools('chat')
    await expect(
      call('threads_split', {
        request: 'x',
        parts: [
          { id: 'a', prompt: 'A', project: 'api', needs: ['b'] },
          { id: 'b', prompt: 'B', project: 'web', needs: ['a'] },
        ],
      }),
    ).rejects.toThrow(/circle/)
    await expect(
      call('threads_split', {
        request: 'x',
        parts: [
          { id: 'a', prompt: 'A', project: 'api', needs: ['c'] },
          { id: 'b', prompt: 'B', project: 'web' },
        ],
      }),
    ).rejects.toThrow(/not one of the parts/)
    expect(shown).toEqual([])
  })

  it('starts web and mobile with no Ramu turn once the api branch is pushed with passing checks, briefed with its diff', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('threads_split', etaRequest)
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

  it('waits for failing forge checks even when the thread’s own checks passed', async () => {
    await ramuChat()
    const { splitId } = await tools('chat')('threads_split', etaRequest)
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
    const { splitId } = await tools('chat')('threads_split', {
      ...etaRequest,
      // Listed out of order: the merge order still puts the api first.
      parts: [etaRequest.parts[1], etaRequest.parts[0], etaRequest.parts[2]],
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
    const { splitId } = await tools('chat')('threads_split', etaRequest)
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
    const { splitId } = await tools('chat')('threads_split', etaRequest)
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
    const { splitId } = await tools('chat')('threads_split', {
      request: 'Restyle the order page header and footer',
      parts: [
        { id: 'header', prompt: 'Restyle the header.', project: 'web' },
        { id: 'footer', prompt: 'Restyle the footer.', project: 'web' },
        { id: 'icons', prompt: 'Add order icons.', project: 'web' },
      ],
    })
    await splits.act(splitId, { kind: 'start' })
    const [header, footer, icons] = splits.read(splitId).parts
    commitAndPush(header!.taskId!, { 'src/order-page.tsx': 'export const Page = () => "header"\n' }, false)
    commitAndPush(footer!.taskId!, { 'src/order-page.tsx': 'export const Page = () => "footer"\n' }, false)
    commitAndPush(icons!.taskId!, { 'src/icons.tsx': 'export const Icon = () => null\n' }, false)
    await splits.tick()
    const card = splits.read(splitId)
    expect(card.conflicts).toEqual([{ parts: ['header', 'footer'], project: 'web', files: ['src/order-page.tsx'] }])
    expect(card.clean).toEqual([])

    // The footer moves its change to another file: every branch now merges.
    gitIn(checkoutOf(footer!.taskId!), 'reset', '-q', '--hard', 'HEAD~1')
    commitAndPush(footer!.taskId!, { 'src/footer.tsx': 'export const Footer = () => null\n' }, false)
    await splits.tick()
    expect(splits.read(splitId)).toMatchObject({ conflicts: [], clean: ['web'] })
  })

  it('offers Reply to a running thread doing the same work, and starts nothing until Start anyway', async () => {
    await ramuChat()
    const running = await ws.createTask({ projectId: api.id, title: 'Add deliveryEta to orders', mode: 'current' })
    session('busy', running.id)
    events.set('busy', [
      { kind: 'user', text: 'Add a deliveryEta field to GET /orders/{id} in the API.' } as AgentEvent,
    ])
    const out = await tools('chat')('thread_start', {
      threads: [{ prompt: 'Add a deliveryEta field to the GET /orders/{id} response.', project: 'api' }],
    })
    expect(out).toMatchObject({ started: [], matched: [{ runningThread: 'Add deliveryEta to orders' }] })
    expect(starts).toBe(0)
    const { splitId } = shown.at(-1)!
    expect(splits.read(splitId).parts).toMatchObject([
      { state: 'proposed', match: { taskId: running.id, job: 'Add deliveryEta to orders' } },
    ])
    await expect(splits.act(splitId, { kind: 'start' })).rejects.toThrow(/Reply or Start anyway/)

    await splits.act(splitId, { kind: 'reply', partId: 'part-1' })
    expect(submitted).toEqual([{ id: 'busy', text: 'Add a deliveryEta field to the GET /orders/{id} response.' }])
    expect(splits.read(splitId)).toMatchObject({ state: 'done', parts: [{ state: 'replied' }] })
    expect(starts).toBe(0)

    // Asked again, the person chooses Start anyway this time.
    await tools('chat')('thread_start', {
      threads: [{ prompt: 'Add a deliveryEta field to the GET /orders/{id} response.', project: 'api' }],
    })
    const again = shown.at(-1)!.splitId
    await splits.act(again, { kind: 'start-anyway', partId: 'part-1' })
    expect(starts).toBe(1)
    expect(partOf(again, 'part-1').state).toBe('running')
    expect(ws.listTasks(api.id).map((task) => task.id)).toContain(partOf(again, 'part-1').taskId)
  })

  it('starts unrelated work at once, as before', async () => {
    await ramuChat()
    const running = await ws.createTask({ projectId: api.id, title: 'Add deliveryEta to orders', mode: 'current' })
    session('busy', running.id)
    events.set('busy', [{ kind: 'user', text: 'Add a deliveryEta field to GET /orders/{id}.' } as AgentEvent])
    const out = await tools('chat')('thread_start', {
      threads: [{ prompt: 'Upgrade the logging library and fix the deprecation warnings.', project: 'api' }],
    })
    expect(out.started).toHaveLength(1)
    expect(out.matched).toBeUndefined()
    expect(shown).toEqual([])
  })
})
