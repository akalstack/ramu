import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { NO_PROJECT, type AgentEvent, type ChatGoal, type Task } from '@ramu/shared/types'
import { inputSummary } from '@ramu/shared/chat/inputSummary'
import { openDb, type Db } from '../src/db'
import { INSERT_EVENT_SQL } from '../src/agent/eventRevision'
import { SessionStore } from '../src/agent/sessionStore'
import { createDispatcher, type Services } from '../src/ipc'

// The workspace here is a stub whose tasks carry only the fields the test reads, so their full shape is not checked.
beforeAll(() => {
  vi.stubEnv('RAMU_RESULT_CHECKS', '0')
})
afterAll(() => {
  vi.unstubAllEnvs()
})
let db: Db, store: SessionStore, directory: string, file: string
const events = new Map<string, AgentEvent[]>()
const add = (session: string, event: AgentEvent) => {
  const rows = events.get(session) ?? []
  rows.push(event)
  events.set(session, rows)
  db.prepare(INSERT_EVENT_SQL).run(session, session, session, JSON.stringify(event))
}
const approval = (requestId: string): Extract<AgentEvent, { kind: 'permission-request' }> => ({
  kind: 'permission-request',
  requestId,
  title: 'Approve command',
  toolName: 'Bash',
  detail: 'must not be exposed',
})
beforeEach(() => {
  events.clear()
  directory = mkdtempSync(join(tmpdir(), 'ramu-input-summary-'))
  file = join(directory, 'state.sqlite')
  db = openDb(file)
  db.exec(
    "INSERT INTO projects(id,name,created_at) VALUES('p','Project',0); INSERT INTO tasks(id,project_id,title,mode,status,created_at) VALUES('t','p','Thread','current','running',0),('other','p','Other','current','idle',0)",
  )
  for (const [id, task, parent] of [
    ['main', 't', null],
    ['second', 't', null],
    ['child', 't', 'main'],
    ['elsewhere', 'other', null],
  ] as const)
    db.prepare(
      "INSERT INTO agent_sessions(id,task_id,provider,cwd,state,created_at,parent_session_id) VALUES(?,?,'codex','/tmp','running',0,?)",
    ).run(id, task, parent)
  store = new SessionStore({ onEvent() {} }, db)
})
afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})
it('returns bounded identity/origin summaries through agent lists and task RPC without loading transcripts', async () => {
  add('main', {
    ...approval('forwarded'),
    requestSource: { sessionId: 'child', agentId: 'child', name: 'Builder', requestId: 'local' },
  })
  for (let i = 0; i < 6; i++) add('main', { ...approval('a' + i), title: 'x'.repeat(500) })
  add('child', approval('local'))
  add('elsewhere', approval('other'))
  expect(store.list('t')[0]!.inputSummary).toMatchObject({
    count: 7,
    approvals: 7,
    requests: expect.arrayContaining([
      expect.objectContaining({ requestId: 'forwarded', source: expect.objectContaining({ requestId: 'local' }) }),
    ]),
  })
  expect(store.list('t')[0]!.inputSummary?.requests).toHaveLength(3)
  expect(store.all().find((s) => s.id === 'main')?.pendingInput).toBe(true)
  expect(store.all().find((s) => s.id === 'main')?.inputSummary?.requests[1]!.title).toHaveLength(240)
  const dispatcher = createDispatcher({ userData: '/tmp/ramu-input-summary', native: async () => null, send() {} }, {
    workspace: {
      getAppState: (_key: string, fallback: unknown) => fallback,
      listTasks: () => [{ id: 't', title: 'Thread' }],
      writes: () => 0,
      threadBranches: async () => new Map(),
    },
    agents: {
      helperSummaries: () => new Map(),
      list: (task: string) => store.list(task),
      listByTask: () => store.listByTask(),
      providerUses: () => new Map(),
      turnStartedAt: () => null,
      currentStep: () => null,
      goalOf: () => null,
      stoppedByPerson: () => false,
      queuePaused: () => false,
      pausedMessages: () => null,
      queued: () => [],
    },
  } as unknown as Services)
  try {
    const [task] = (await dispatcher.invoke('tasks.list', [])) as {
      inputSummary: { count: number; requests: unknown[] }
    }[]
    if (!task) throw new Error('Task summary missing')
    expect(task.inputSummary.count).toBe(7) // Forwarded child input is counted once, other threads stay isolated.
    expect(task.inputSummary.requests).toHaveLength(3)
    expect(JSON.stringify(task)).not.toContain('must not be exposed')
  } finally {
    dispatcher.close()
  }
})
it('exposes bounded goal context, and nothing of a check an earlier release stored', async () => {
  let goal: ChatGoal = {
    id: 'goal',
    status: 'active',
    objective: 'x'.repeat(500),
    updatedAt: 1,
    turns: 0,
    reason: '',
    claim: { reason: 'private evidence', evidence: { changedFiles: [] }, at: 1, inputState: '' },
    check: {
      command: 'private command',
      ok: false,
      code: 1,
      timedOut: false,
      output: 'private output',
      at: 1,
      delivered: true,
    },
  } as unknown as ChatGoal
  const dispatcher = createDispatcher({ userData: '/tmp/ramu-goal-summary', native: async () => null, send() {} }, {
    workspace: {
      getAppState: (_key: string, fallback: unknown) => fallback,
      listTasks: () => [{ id: 't' }],
      writes: () => 0,
      threadBranches: async () => new Map(),
    },
    agents: {
      helperSummaries: () => new Map(),
      list: (task: string) => store.list(task),
      listByTask: () => store.listByTask(),
      providerUses: () => new Map(),
      turnStartedAt: () => null,
      currentStep: () => null,
      goalOf: () => goal,
      stoppedByPerson: () => false,
      queuePaused: () => false,
      pausedMessages: () => null,
      queued: () => [],
    },
  } as unknown as Services)
  try {
    const [task] = (await dispatcher.invoke('tasks.list', [])) as Task[]
    expect(task?.goalState).toMatchObject({ status: 'active' })
    expect(task?.goalState).not.toHaveProperty('verifying')
    expect(task?.goalState).not.toHaveProperty('verificationFailed')
    expect(task?.goalState?.objective).toHaveLength(300)
    expect(task?.goalState?.sessionId).toBe(store.list('t').at(-1)?.id)
    expect(JSON.stringify(task)).not.toContain('private')
    goal = { ...goal, status: 'completed' }
    expect(((await dispatcher.invoke('tasks.list', [])) as Task[])[0]?.goalState).toBeNull()
  } finally {
    dispatcher.close()
  }
})

it('matches the event fold for reused IDs, resolutions and unrelated helper events', () => {
  add('main', approval('reused'))
  add('main', { kind: 'request-resolved', requestId: 'reused', outcome: 'allowed' })
  expect(store.list('t')[0]!.inputSummary).toBeNull()
  add('main', approval('reused'))
  add('main', { ...approval('hidden'), agentId: 'helper' })
  add('main', {
    kind: 'question',
    requestId: 'q',
    questions: [{ question: 'Next branch?', header: '', multiSelect: false, options: [] }],
  })
  add('main', {
    kind: 'elicitation',
    requestId: 'e',
    serverName: 'service',
    message: 'Choose an account',
    mode: 'form',
    fields: [],
  })
  expect(store.list('t')[0]!.inputSummary).toEqual(inputSummary(events.get('main')!, 'main'))
})
it('replaces discarded input on rewind and clears stale prompts from stopped or failed sessions', () => {
  add('main', approval('old'))
  expect(store.list('t')[0]!.inputSummary?.count).toBe(1)
  db.prepare('DELETE FROM agent_events WHERE session_id=?').run('main')
  expect(store.list('t')[0]!.inputSummary).toBeNull()
  add('main', approval('new'))
  for (const state of ['stopped', 'failed']) {
    db.prepare('UPDATE agent_sessions SET state=? WHERE id=?').run(state, 'main')
    expect(store.list('t')[0]!.inputSummary).toBeNull()
    expect(store.all().find((s) => s.id === 'main')?.pendingInput).toBe(false)
  }
})

it('reconstructs unresolved identity and origin after a database reopen, without a parallel cache', () => {
  add('main', {
    ...approval('forwarded'),
    requestSource: { sessionId: 'child', agentId: 'child', name: 'Builder', requestId: 'local' },
  })
  const before = store.list('t')[0]!.inputSummary
  db.close()
  db = openDb(file)
  store = new SessionStore({ onEvent() {} }, db)
  expect(store.list('t')[0]!.inputSummary).toEqual(before)
  add('main', { kind: 'request-resolved', requestId: 'forwarded', outcome: 'denied' })
  expect(store.list('t')[0]!.inputSummary).toBeNull()
})
it('keeps Ramu-answered questions from a restored thread and drops the agent’s own ones', () => {
  db.prepare("UPDATE agent_sessions SET state='restored' WHERE id IN ('main','second')").run()
  const question = (requestId: string, extra: object = {}): AgentEvent => ({
    kind: 'question',
    requestId,
    questions: [{ id: 'q', question: 'Run the reviewer?', header: 'Reviewer', multiSelect: false, options: [] }],
    ...extra,
  })
  add('main', question('step', { routineRunId: 'run' }))
  add('main', question('agent'))
  add('second', approval('stale'))
  const requests = store.list('t').flatMap((s) => s.inputSummary?.requests.map((r) => r.requestId) ?? [])
  expect(requests.sort()).toEqual(['step'])
})

it("reads a working thread's current step from its main agent's newest tool calls alone", () => {
  const use = (id: string, summary: string, agentId?: string) =>
    ({ kind: 'tool-use', toolUseId: id, name: 'Bash', summary, ...(agentId ? { agentId } : {}) }) as AgentEvent
  add('main', { kind: 'user', text: 'Go' } as AgentEvent)
  add('main', use('a', 'pnpm build'))
  add('main', { kind: 'tool-result', toolUseId: 'a' } as AgentEvent)
  add('main', use('b', 'pnpm test'))
  for (let i = 0; i < 50; i++) add('main', { kind: 'text', text: 'x' } as AgentEvent)
  add('main', use('c', 'ls', 'helper'))
  expect(store.currentStep('main', 'running')).toMatchObject({ detail: 'pnpm test' })
  add('main', { kind: 'tool-result', toolUseId: 'b' } as AgentEvent)
  expect(store.currentStep('main', 'running')).toEqual({ label: 'Working' })
  add('main', use('d', 'pnpm build'))
  expect(store.currentStep('main', 'running')).toMatchObject({ detail: 'pnpm build' })
  expect(store.currentStep('main', 'starting')).toEqual({ label: 'Starting…' })
  expect(store.currentStep('elsewhere', 'running')).toEqual({ label: 'Working' })
})

it("sends a chat's latest message with the list, read from its newest messages alone, and none for a thread", async () => {
  add('second', { kind: 'user', text: 'What changed?' } as AgentEvent)
  add('second', { kind: 'text', text: 'I **fixed** the build [memory:abc123def].' } as AgentEvent)
  add('second', { kind: 'text', text: 'helper notes', agentId: 'h' } as AgentEvent)
  add('second', { kind: 'tool-use', toolUseId: 'a', name: 'Bash', summary: 'ls' } as AgentEvent)
  expect(store.lastMessagePreview('second')).toEqual({ by: 'agent', text: 'I fixed the build.' })
  expect(store.lastMessagePreview('elsewhere')).toBeNull()
  const listed = [
    { id: 't', title: 'Chat', projectId: NO_PROJECT, channel: { id: 'in-app', name: 'Chat', inApp: true } },
    { id: 'other', title: 'Thread', projectId: 'p' },
  ]
  const dispatcher = createDispatcher({ userData: '/tmp/ramu-chat-preview', native: async () => null, send() {} }, {
    workspace: {
      getAppState: (_key: string, fallback: unknown) => fallback,
      listTasks: () => listed,
      writes: () => 0,
      threadBranches: async () => new Map(),
    },
    agents: {
      helperSummaries: () => new Map(),
      list: (task: string) => store.list(task),
      listByTask: () => store.listByTask(),
      providerUses: () => new Map(),
      turnStartedAt: () => null,
      currentStep: () => null,
      lastMessagePreview: (id: string) => store.lastMessagePreview(id),
      goalOf: () => null,
      stoppedByPerson: () => false,
      queuePaused: () => false,
      pausedMessages: () => null,
      queued: () => [],
    },
  } as unknown as Services)
  try {
    const tasks = (await dispatcher.invoke('tasks.list', [])) as Task[]
    expect(tasks.find((task) => task.id === 't')?.lastMessagePreview).toEqual({
      by: 'agent',
      text: 'I fixed the build.',
    })
    expect(tasks.find((task) => task.id === 'other')).not.toHaveProperty('lastMessagePreview')
  } finally {
    dispatcher.close()
  }
})

it('sends the threads a thread waits on with their titles and where they stand, and none for a thread waiting on none', async () => {
  const listed = [
    {
      id: 'lead',
      title: 'Lead',
      projectId: 'p',
      status: 'idle',
    },
    { id: 'asks', title: 'Plugins index', projectId: 'p', status: 'needs-input' },
    { id: 'works', title: 'Docs', projectId: 'p', status: 'running' },
    { id: 'done', title: 'Reported', projectId: 'p', status: 'running' },
    // Done while the thread they started still works.
    { id: 'closed', title: 'Closed', projectId: 'p', status: 'idle', doneAt: 1 },
    { id: 'pushed', title: 'Pushed', projectId: 'p', status: 'idle' },
  ]
  const dispatcher = createDispatcher({ userData: '/tmp/ramu-waited-threads', native: async () => null, send() {} }, {
    workspace: {
      getAppState: (_key: string, fallback: unknown) => fallback,
      listTasks: () => listed,
      writes: () => 0,
      threadBranches: async () => new Map(),
    },
    agents: {
      helperSummaries: () => new Map(),
      list: () => [],
      listByTask: () => new Map(),
      providerUses: () => new Map(),
      turnStartedAt: () => null,
      currentStep: () => null,
      lastMessagePreview: () => null,
      goalOf: () => null,
      stoppedByPerson: () => false,
      queuePaused: () => false,
      pausedMessages: () => null,
      queued: () => [],
    },
    threads: {
      waitsOn: (taskId: string) => (taskId === 'lead' ? { threadId: 'asks' } : null),
      // `lead` started the other two as well; one of them has reported.
      waitedOn: () =>
        new Map([
          [
            'lead',
            [
              { threadId: 'works', reported: false },
              { threadId: 'done', reported: true },
            ],
          ],
          ['closed', [{ threadId: 'works', reported: false }]],
          ['pushed', [{ threadId: 'works', reported: false }]],
        ]),
      awaitsApproval: () => false,
      startStopped: () => false,
      pendingStart: () => null,
      parked: () => null,
    },
    lifecycleFacts: {
      refresh: () => {},
      read: (taskId: string) => (taskId === 'pushed' ? { delivered: { via: 'pushed', branch: 'main' } } : undefined),
    },
  } as unknown as Services)
  try {
    const tasks = (await dispatcher.invoke('tasks.list', [])) as Task[]
    const lead = tasks.find((task) => task.id === 'lead')
    expect(lead?.waitingOn).toEqual([
      { threadId: 'asks', title: 'Plugins index', state: 'needs-you' },
      { threadId: 'works', title: 'Docs', state: 'working' },
    ])
    expect(lead?.lifecycle?.waiting).toMatchObject({ on: 'thread' })
    // Always sent, so a list read later clears the words of an earlier one.
    expect(tasks.find((task) => task.id === 'works')?.waitingOn).toEqual([])
    for (const id of ['closed', 'pushed']) {
      const settled = tasks.find((task) => task.id === id)
      expect(settled?.waitingOn).toEqual([])
      expect(settled?.lifecycle?.state).not.toBe('waiting')
    }
  } finally {
    dispatcher.close()
  }
})

it('lists a thread whose agent has not started with what it starts on, never the default provider', async () => {
  const starts = {
    provider: 'antigravity' as const,
    model: 'claude-sonnet-5-5',
    effort: 'high' as const,
    access: 'full' as const,
    autoFallback: true,
  }
  const on = { ...starts, accountId: 'default' }
  const limit = { on, until: 99 }
  const dispatcher = createDispatcher({ userData: '/tmp/ramu-parked-settings', native: async () => null, send() {} }, {
    workspace: {
      getAppState: (_key: string, fallback: unknown) => fallback,
      writes: () => 0,
      listTasks: () => [
        { id: 'parked', title: 'Waits for room', projectId: 'p', status: 'idle' },
        { id: 'plain', title: 'Never waited', projectId: 'p', status: 'idle' },
      ],
      threadBranches: async () => new Map(),
    },
    agents: {
      helperSummaries: () => new Map(),
      list: () => [],
      listByTask: () => new Map(),
      providerUses: () => new Map(),
      turnStartedAt: () => null,
      currentStep: () => null,
      lastMessagePreview: () => null,
      goalOf: () => null,
      stoppedByPerson: () => false,
      queuePaused: () => false,
      pausedMessages: () => null,
      queued: () => [],
      startLimit: (_settings: unknown, _taskId: string, asked: { prefer?: string }) => ({
        ...limit,
        moveTo: { ...on, accountId: asked.prefer },
      }),
    },
    threads: {
      starterLogin: () => 'work',
      waitsOn: () => null,
      waitedOn: () => new Map(),
      awaitsApproval: () => false,
      startStopped: () => false,
      pendingStart: () => null,
      parked: (taskId: string) =>
        taskId === 'parked'
          ? { prompt: 'Fix it', settings: starts, messages: [], waiting: { kind: 'room', position: 1 } }
          : null,
    },
    lifecycleFacts: { refresh: () => {}, read: () => undefined },
  } as unknown as Services)
  try {
    const tasks = (await dispatcher.invoke('tasks.list', [])) as Task[]
    const parked = tasks.find((task) => task.id === 'parked')
    expect(parked?.startSettings).toEqual(starts)
    expect(parked?.providers).toEqual(['antigravity'])
    const plain = tasks.find((task) => task.id === 'plain')
    expect(plain?.startSettings).toBeUndefined()
    expect(plain?.providers).toEqual([])
    // What holds it at a usage limit comes along, offering the login its starter is on.
    expect(parked?.startLimit).toEqual({ ...limit, moveTo: { ...on, accountId: 'work' } })
    expect(plain?.startLimit).toBeUndefined()
  } finally {
    dispatcher.close()
  }
})

it('lists a secret an agent asks for until it is given, so the waiting thread can say why', () => {
  add('main', { kind: 'secret-request', requestId: 'secret', label: 'Vercel token' } as AgentEvent)
  expect(store.list('t').find(({ id }) => id === 'main')!.inputSummary).toMatchObject({
    count: 1,
    requests: [{ requestId: 'secret', kind: 'question', title: 'Vercel token' }],
  })
  add('main', { kind: 'request-resolved', requestId: 'secret' } as AgentEvent)
  expect(store.list('t').find(({ id }) => id === 'main')!.inputSummary?.count ?? 0).toBe(0)
})

it('says in one line why a session stopped, from its last word only', () => {
  expect(store.failureReason('main')).toBeNull()
  add('main', { kind: 'error', message: 'Out of credit\nat provider.ts:1' } as AgentEvent)
  expect(store.failureReason('main')).toBe('Out of credit')
  add('main', { kind: 'result', isError: true, text: 'y'.repeat(500) } as AgentEvent)
  expect(store.failureReason('main')!.length).toBeLessThanOrEqual(161)
  add('main', { kind: 'result', isError: false, text: 'Done' } as AgentEvent)
  expect(store.failureReason('main')).toBeNull()
})
