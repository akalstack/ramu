import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { AgentEvent, AgentSessionInfo, AgentSettings, ProviderCatalog } from '@ramu/shared/types'
import { DEFAULT_AGENT_SETTINGS } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import type { AgentService } from '../src/agent'
import { ThreadService } from '../src/background/threads'
import {
  Delegation,
  FORK_CONTEXT_LIMIT,
  MAX_DELEGATES,
  delegateInput,
  forkFits,
  helpersAtWork,
} from '../src/background/delegation'
import { SUBAGENTS_NOT_ASKED, SubagentGate } from '../src/background/subagentGate'
import type { SubagentMode } from '@ramu/shared/subagents'
import { isHelperThread, isReadOnlyThread } from '../src/agent/readOnlyThreads'
import type { NativeFork } from '../src/agent/sessionStarter'

type Handler = (
  input: Record<string, unknown>,
  extra: { signal: AbortSignal },
) => Promise<{
  isError?: boolean
  content: { text: string }[]
}>

let db: Db, ws: Workspace, threads: Delegation, service: ThreadService
let root: string
let sessions: Map<string, AgentSessionInfo>
let events: Map<string, AgentEvent[]>
let contextUsed: number | null
let calls: string[]
let forks: { taskId: string; fork: NativeFork | null }[]
let interrupted: string[]
let projectId: string

const catalogs = [
  {
    provider: 'claude-code',
    models: [
      { provider: 'claude-code', id: 'opus', name: 'Opus', efforts: ['medium', 'high'], defaultEffort: 'high' },
      { provider: 'claude-code', id: 'sonnet', name: 'Sonnet', efforts: ['medium', 'high'], defaultEffort: 'medium' },
    ],
  },
  {
    provider: 'codex',
    models: [{ provider: 'codex', id: 'gpt-5.5', name: 'GPT-5.5', efforts: ['high'], defaultEffort: 'high' }],
  },
] as ProviderCatalog[]

const session = (id: string, taskId: string, settings: Partial<AgentSettings> = {}): AgentSessionInfo => {
  const merged = { ...DEFAULT_AGENT_SETTINGS, ...settings }
  const info = {
    id,
    taskId,
    provider: merged.provider,
    state: 'running',
    parentId: null,
    providerSessionId: null,
    settings: merged,
    covers: [],
  } as unknown as AgentSessionInfo
  sessions.set(id, info)
  return info
}

beforeEach(async () => {
  db = openDb(':memory:')
  root = mkdtempSync(join(tmpdir(), 'ramu-delegation-'))
  ws = new Workspace(db, join(root, 'data'))
  sessions = new Map()
  events = new Map()
  contextUsed = null
  calls = []
  forks = []
  interrupted = []
  const repo = join(root, 'api')
  mkdirSync(repo)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo })
  git('init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'schema.ts'), 'export const fields = []\n')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init')
  projectId = (await ws.addProjectFromFolder(repo)).project.id
  let started = 0
  const agents = {
    waitingSettings: () => null,
    get: (id: string) => {
      const found = sessions.get(id)
      if (!found) throw new Error(`Unknown session ${id}`)
      return found
    },
    list: (taskId: string) => [...sessions.values()].filter((s) => s.taskId === taskId),
    rowsOfKinds: (id: string, kinds: readonly string[]) =>
      (events.get(id) ?? []).flatMap((event, index) => (kinds.includes(event.kind) ? [{ seq: index + 1, event }] : [])),
    eventsOfKinds: (id: string, kinds: readonly AgentEvent['kind'][]) =>
      (events.get(id) ?? []).filter((event) => kinds.includes(event.kind)),
    context: () => (contextUsed === null ? null : { used: contextUsed, max: 200_000, percent: 0, at: 0 }),
    catalog: async () => catalogs,
    threadsStarted: vi.fn(),
    forkOnStart: (taskId: string, fork: NativeFork | null) => forks.push({ taskId, fork }),
    interrupt: vi.fn(async (id: string) => interrupted.push(id)),
    goalPreferences: () => ({ mode: 'auto' }),
    launchSettings: () => ({ advisor: false }),
    advisorStep: () => null,
  } as unknown as AgentService
  const invoke = async (method: string, args: unknown[]) => {
    calls.push(method)
    if (method === 'tasks.workspaceOptions') return { defaultCheckoutMode: 'current', worktreeUnavailable: null }
    if (method === 'tasks.create') return ws.createTask(args[0] as Parameters<Workspace['createTask']>[0])
    if (method === 'tasks.setup') return ws.setupTask(args[0] as string)
    if (method === 'tasks.rename') return ws.renameTask(args[0] as string, args[1] as string)
    if (method === 'tasks.done') return ws.setDone(args[0] as string, args[1] as boolean)
    if (method === 'agent.start') {
      const [taskId, prompt, settings] = args as [string, string, AgentSettings]
      const info = session(`child-${++started}`, taskId, settings)
      events.set(info.id, [{ kind: 'user', text: prompt } as AgentEvent])
      return info
    }
    throw new Error(`Unexpected ${method}`)
  }
  service = new ThreadService(db, ws, agents, invoke, () => {})
  threads = new Delegation({ db, agents, workspace: ws, threads: service })
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

/** The thread that delegates: a Claude Code thread on Sonnet in the project's own checkout. */
const caller = async (settings: Partial<AgentSettings> = {}) => {
  const task = await ws.createTask({ projectId, title: 'Add the dueDate field', mode: 'current' })
  const info = session('caller', task.id, { provider: 'claude-code', model: 'sonnet', effort: 'medium', ...settings })
  events.set('caller', [{ kind: 'user', text: 'Add dueDate to the API' } as AgentEvent])
  return { task, session: info }
}

const tools = (sessionId: string) => {
  const registered: Record<string, Handler> = {}
  const server = { registerTool: (name: string, _def: unknown, handler: Handler) => (registered[name] = handler) }
  threads.register(server as never, sessionId)
  const call = async (name: string, input: Record<string, unknown>) => {
    const handler = registered[name]
    if (!handler) throw new Error(`${name} is not registered`)
    const out = await handler(input, { signal: new AbortController().signal })
    if (out.isError) throw new Error(out.content[0]!.text)
    return JSON.parse(out.content[0]!.text)
  }
  return { registered, call }
}

describe('delegate input', () => {
  const schema = z.object(delegateInput)

  it('takes a complete brief and refuses an empty one, a leftover placeholder or unbounded fields', () => {
    expect(schema.safeParse({ task: 'Find every caller of parseDate and list them' }).success).toBe(true)
    expect(schema.safeParse({ task: '' }).success).toBe(false)
    expect(schema.safeParse({ task: 'Fix {{file}} for the release' }).success).toBe(false)
    expect(schema.safeParse({ task: 'x'.repeat(100_001) }).success).toBe(false)
    expect(schema.safeParse({ task: 'Look', title: 'x'.repeat(201) }).success).toBe(false)
    expect(schema.safeParse({ task: 'Look', model: 'x'.repeat(81) }).success).toBe(false)
    expect(schema.safeParse({ task: 'Look', effort: 'enormous' }).success).toBe(false)
  })
})

describe('delegate', () => {
  it("hands work on the caller's own provider and settings to its own sub-agent tool, starting nothing", async () => {
    await caller()
    const { call } = tools('caller')
    const read = await call('delegate', { task: 'List the callers of parseDate' })
    expect(read).toMatchObject({
      subagent: { model: 'sonnet', prompt: 'List the callers of parseDate', writes: false },
      next: expect.stringContaining('own sub-agent tool'),
    })
    expect(read.next).toContain('only reads')
    // Naming its own model and effort is still its own settings.
    const writer = await call('delegate', {
      task: 'Rename parseDate to parseDay',
      model: 'sonnet',
      effort: 'medium',
      writes: true,
    })
    expect(writer.subagent.writes).toBe(true)
    expect(writer.next).toContain('may change files')
    expect(calls).not.toContain('tasks.create')
  })

  it("starts a read-only helper on the caller's checkout for another provider's model, reporting to the caller", async () => {
    const { task } = await caller({ access: 'edits' })
    const out = await tools('caller').call('delegate', { task: 'Review the dueDate migration', model: 'gpt-5.5' })
    expect(out).toMatchObject({ context: 'brief', checkout: 'shared', writes: false })
    const child = ws.getTask(out.threadId)
    expect(child.workspaceId).toBe(task.workspaceId)
    expect(isHelperThread(db, child.id)).toBe(true)
    expect(isReadOnlyThread(db, child.id)).toBe(true)
    // It never has more access than the thread that delegated it.
    expect(sessions.get('child-1')!.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5', access: 'edits' })
    const link = db
      .prepare('SELECT source_task_id, source_session_id, target_session_id FROM thread_links WHERE target_task_id = ?')
      .get(child.id)
    expect(link).toEqual({ source_task_id: task.id, source_session_id: 'caller', target_session_id: 'child-1' })
    expect(calls).not.toContain('tasks.setup')
  })

  it('lets one helper change files in the shared checkout at a time, and gives a worktree only when asked', async () => {
    const { task } = await caller()
    const { call } = tools('caller')
    const writer = await call('delegate', { task: 'Write the dueDate migration', model: 'gpt-5.5', writes: true })
    expect(writer).toMatchObject({ checkout: 'shared', writes: true })
    expect(isReadOnlyThread(db, writer.threadId)).toBe(false)
    expect(ws.getTask(writer.threadId).workspaceId).toBe(task.workspaceId)
    expect((events.get('child-1')![0] as { text: string }).text).toContain('You may change files in this checkout')
    await expect(call('delegate', { task: 'Write the index', model: 'gpt-5.5', writes: true })).rejects.toThrow(
      /A helper already changes files/,
    )
    // Its own worktree, even on the caller's own settings, which its sub-agent tool cannot give.
    const own = await call('delegate', { task: 'Write the index', worktree: true })
    expect(own).toMatchObject({ checkout: 'worktree', writes: true })
    expect(ws.getTask(own.threadId).mode).toBe('worktree')
    expect(calls).toContain('tasks.setup')
  })

  it('refuses a model the person does not allow for started threads', async () => {
    await caller()
    ws.setAppState('app-preferences', { startedThreads: { providers: ['claude-code'] } })
    await expect(tools('caller').call('delegate', { task: 'Review it', model: 'gpt-5.5' })).rejects.toThrow(
      /not allowed/,
    )
  })

  it('runs at most five helpers at once', async () => {
    await caller()
    const { call } = tools('caller')
    for (let index = 0; index < MAX_DELEGATES; index++)
      await call('delegate', { task: `Read area ${index}`, model: 'gpt-5.5' })
    await expect(call('delegate', { task: 'Read one more area', model: 'gpt-5.5' })).rejects.toThrow(
      /already has 5 helpers/,
    )
    // One that finished makes room.
    sessions.get('child-1')!.state = 'idle'
    expect((await call('delegate', { task: 'Read one more area', model: 'gpt-5.5' })).threadId).toBeTruthy()
  })
})

describe('forking for helpers', () => {
  const conversation = (callerSession: AgentSessionInfo) => {
    callerSession.providerSessionId = 'claude-session'
    events.set('caller', [
      { kind: 'init', provider: 'claude-code', providerSessionId: 'claude-session' } as AgentEvent,
      { kind: 'user', text: 'Add dueDate to the API' } as AgentEvent,
      { kind: 'text', text: 'I read the schema; dueDate goes in fields.', messageId: 'claude:reply-1:0' } as AgentEvent,
    ])
  }

  it('forks the caller’s own session while its conversation is short, and briefs the helper once it is long', async () => {
    const { session: info } = await caller()
    conversation(info)
    contextUsed = 12_000
    const short = await tools('caller').call('delegate', { task: 'Check the migration on Opus', model: 'opus' })
    expect(short.context).toBe('forked')
    const forked = forks.find((entry) => entry.taskId === short.threadId && entry.fork)!.fork!
    expect(forked).toMatchObject({ provider: 'claude-code', providerSessionId: 'claude-session', at: 'reply-1' })
    expect(forked.prompt).toContain('forked from the conversation above')
    expect(forked.prompt).toContain('Check the migration on Opus')

    contextUsed = FORK_CONTEXT_LIMIT + 1
    const long = await tools('caller').call('delegate', { task: 'Check the index on Opus', model: 'opus' })
    expect(long.context).toBe('brief')
    expect(forks.some((entry) => entry.taskId === long.threadId && entry.fork)).toBe(false)
  })

  it('briefs a helper on another provider, in its own worktree, or when the size is unknown', async () => {
    const { session: info } = await caller()
    conversation(info)
    contextUsed = 1_000
    expect((await tools('caller').call('delegate', { task: 'Review', model: 'gpt-5.5' })).context).toBe('brief')
    expect((await tools('caller').call('delegate', { task: 'Patch', model: 'opus', worktree: true })).context).toBe(
      'brief',
    )
    contextUsed = null
    expect((await tools('caller').call('delegate', { task: 'Look', model: 'opus' })).context).toBe('brief')
  })

  it('forks only a conversation known to fit', () => {
    expect(forkFits(FORK_CONTEXT_LIMIT)).toBe(true)
    expect(forkFits(0)).toBe(true)
    expect(forkFits(FORK_CONTEXT_LIMIT + 1)).toBe(false)
    expect(forkFits(null)).toBe(false)
    expect(forkFits(undefined)).toBe(false)
  })
})

describe('helpers start no agents', () => {
  it('gives a helper neither delegate nor thread_start, and refuses a call that reaches the server anyway', async () => {
    await caller()
    const out = await tools('caller').call('delegate', { task: 'Review it', model: 'gpt-5.5' })
    const child = sessions.get('child-1')!
    expect(child.taskId).toBe(out.threadId)
    expect(Object.keys(tools(child.id).registered)).toEqual([])
    const own: string[] = []
    service.register({ registerTool: (name: string) => own.push(name) } as never, child.id)
    for (const name of [
      'thread_start',
      'advisor',
      'branches_combine',
      'repository_create',
      'review_before_pull_request',
    ])
      expect(own).not.toContain(name)
    expect(own).toContain('thread_list')
    await expect(threads.delegate(child.id, { task: 'Split this further' })).rejects.toThrow(/You are a helper/)
    await expect(service.advise(child.id, 'Is this right?', 'gpt-5.5')).rejects.toThrow(/You are a helper/)
  })
})

describe('stopping helpers', () => {
  it('stops a delegated helper by its id, and only one this thread delegated', async () => {
    await caller()
    const { call } = tools('caller')
    const out = await call('delegate', { task: 'Review it', model: 'gpt-5.5' })
    await expect(call('delegate_cancel', { threadId: 'nope' })).rejects.toThrow(/No helper nope/)
    expect(await call('delegate_cancel', { threadId: out.threadId })).toEqual({ stopped: true })
    expect(interrupted).toEqual(['child-1'])
    expect(ws.getTask(out.threadId).doneAt).toBeTruthy()
    // Another thread cannot stop it.
    const other = await ws.createTask({ projectId, title: 'Other', mode: 'current' })
    session('other', other.id)
    await expect(tools('other').call('delegate_cancel', { threadId: out.threadId })).rejects.toThrow(/No helper/)
  })

  it('stops the helpers of a turn the person stops, and leaves the threads it started running', async () => {
    const { task } = await caller()
    const helper = await tools('caller').call('delegate', { task: 'Review it', model: 'gpt-5.5' })
    const thread = await ws.createTask({ projectId, title: 'Separate work', mode: 'current' })
    db.prepare(
      'INSERT INTO thread_links (id, group_id, source_task_id, source_session_id, target_task_id, depth, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run('l2', 'g2', task.id, 'caller', thread.id, 1, Date.now())
    session('separate', thread.id)
    expect(await service.stopHelpers(task.id)).toEqual({ stopped: 1 })
    expect(interrupted).toEqual(['child-1'])
    expect(ws.getTask(helper.threadId).doneAt).toBeFalsy()
  })
})

/**
 * The delegation eval: six requests an agent typically makes, and the route each must take. Each row is one rule of the
 * delegation guidance; a change that moves a request to another route fails here.
 */
describe('delegation eval', () => {
  const cases: {
    name: string
    input: Record<string, unknown>
    route: 'native read' | 'native write' | 'helper read' | 'helper write' | 'worktree' | 'refused'
  }[] = [
    { name: 'a lookup on its own model', input: { task: 'List the callers of parseDate' }, route: 'native read' },
    {
      name: 'an edit on its own model',
      input: { task: 'Rename parseDate to parseDay', writes: true },
      route: 'native write',
    },
    {
      name: 'a review by another provider',
      input: { task: 'Review the dueDate migration', model: 'gpt-5.5' },
      route: 'helper read',
    },
    {
      name: 'an edit by another provider',
      input: { task: 'Write the dueDate migration', model: 'gpt-5.5', writes: true },
      route: 'helper write',
    },
    { name: 'an edit kept apart', input: { task: 'Try the other index', worktree: true }, route: 'worktree' },
    {
      name: 'a model the person does not allow',
      input: { task: 'Review it', model: 'gpt-5.5', disallowed: true },
      route: 'refused',
    },
  ]

  it.each(cases)('routes $name to $route', async ({ input, route }) => {
    const { task } = await caller()
    const { disallowed, ...request } = input
    if (disallowed) ws.setAppState('app-preferences', { startedThreads: { providers: ['claude-code'] } })
    const { call } = tools('caller')
    if (route === 'refused') {
      await expect(call('delegate', request)).rejects.toThrow(/not allowed/)
      expect(calls).not.toContain('tasks.create')
      return
    }
    const out = await call('delegate', request)
    if (route === 'native read' || route === 'native write') {
      expect(out.subagent.writes).toBe(route === 'native write')
      expect(calls).not.toContain('tasks.create')
      return
    }
    expect(isHelperThread(db, out.threadId)).toBe(true)
    if (route === 'worktree') {
      expect(out).toMatchObject({ checkout: 'worktree', writes: true })
      expect(ws.getTask(out.threadId).mode).toBe('worktree')
      return
    }
    expect(out).toMatchObject({ checkout: 'shared', writes: route === 'helper write' })
    expect(ws.getTask(out.threadId).workspaceId).toBe(task.workspaceId)
    expect(isReadOnlyThread(db, out.threadId)).toBe(route === 'helper read')
  })
})

describe('Subagents setting and shortage', () => {
  let mode: SubagentMode
  let asked: boolean
  let lowMemory: boolean
  let plan: number
  const held = vi.fn()
  beforeEach(() => {
    mode = 'auto'
    asked = lowMemory = false
    plan = 0
    held.mockClear()
    const agents = { list: (taskId: string) => [...sessions.values()].filter((s) => s.taskId === taskId) } as never
    const gate = new SubagentGate({
      mode: () => mode,
      asked: () => asked,
      native: () => [],
      helpers: (taskId) => helpersAtWork(db, agents, taskId).length,
      lowMemory: () => lowMemory,
      planUsed: () => plan,
      busy: () => false,
      held,
    })
    service.subagents = gate
    threads = new Delegation({ ...threads['host'], subagents: gate })
  })
  const other = { task: 'Review the migration', model: 'gpt-5.5' }

  it('does not offer delegate when off, and refuses it unasked on Only when I ask', async () => {
    await caller()
    mode = 'off'
    expect(tools('caller').registered).not.toHaveProperty('delegate')
    mode = 'asked'
    const { call } = tools('caller')
    await expect(call('delegate', other)).rejects.toThrow(SUBAGENTS_NOT_ASKED)
    await expect(call('delegate', { task: 'List the callers' })).rejects.toThrow(SUBAGENTS_NOT_ASKED)
    asked = true
    expect(await call('delegate', other)).toHaveProperty('threadId')
  })

  it.each(['memory', 'plan'] as const)('starts one helper while short of %s, and the next once done', async (why) => {
    await caller()
    if (why === 'memory') lowMemory = true
    else plan = 95
    const { call } = tools('caller')
    const first = await call('delegate', other)
    await expect(call('delegate', other)).rejects.toThrow(/one is already working/)
    expect(held).toHaveBeenCalledExactlyOnceWith('caller', why)
    const working = [...sessions.values()].find((s) => s.taskId === first.threadId)!
    sessions.set(working.id, { ...working, state: 'idle' } as AgentSessionInfo)
    expect(await call('delegate', other)).toHaveProperty('threadId')
  })

  it('lets one of two helpers asked for in the same moment through while memory is low', async () => {
    await caller()
    lowMemory = true
    const { call } = tools('caller')
    const results = await Promise.allSettled([call('delegate', other), call('delegate', other)])
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
  })
})
