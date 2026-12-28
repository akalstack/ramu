import { homedir, tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { AgentService } from '../src/agent'
import { openDb, type Db } from '../src/db'
import { registerQuestionTools } from '../src/agent/questionTools'
import { AskedPages } from '../src/browser/askedPages'
import { DesktopBrowserBroker } from '../src/browser/desktopBroker'
import type { BrowserBridgeCommand } from '@ramu/shared/browserBridge'
import { readInputSummaries } from '../src/agent/inputSummaries'
import { questionKey } from '@ramu/shared/chat/questions'
import { inputSummary } from '@ramu/shared/chat/inputSummary'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES, type AgentEvent } from '@ramu/shared/types'

let db: Db, agents: AgentService, server: McpServer, client: Client, sessionId: string
let emitEvent: (event: AgentEvent) => void
/** What the host pushes to its clients. */
let pushed: (event: AgentEvent, seq: number | undefined) => void = () => {}
beforeEach(async () => {
  db = openDb(':memory:')
  db.exec(
    "INSERT INTO projects (id,name,created_at) VALUES ('p','P',0); INSERT INTO tasks (id,project_id,title,mode,status,created_at) VALUES ('t','p','T','current','idle',0)",
  )
  pushed = () => {}
  agents = new AgentService(
    db,
    (_session, event, seq) => pushed(event, seq),
    () => {
      throw new Error('Unused Claude adapter')
    },
    (_scope, _settings, emit) => ({
      start: async () => {
        emitEvent = emit
        emit({ kind: 'state', state: 'running' })
      },
      send: async () => {},
      steer: async () => {},
      stop: async () => {},
      interrupt: async () => {},
      replyPermission: () => {},
      replyQuestion: () => {},
    }),
  )
  sessionId = agents.start('t', { cwd: tmpdir(), additionalDirs: [], covers: ['/workspace'] }, 'Do the work', {
    ...DEFAULT_AGENT_SETTINGS,
    provider: 'codex',
    access: 'full',
  }).id
  server = new McpServer({ name: 'question-test', version: '1' })
  registerQuestionTools(server, agents, sessionId)
  client = new Client({ name: 'question-test', version: '1' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
})
afterEach(async () => {
  await client.close()
  await server.close()
  await agents.stopAndWait(sessionId)
  db.close()
})
const dataOf = (result: Awaited<ReturnType<Client['callTool']>>) =>
  JSON.parse((result.content as { text: string }[])[0]!.text)

it('exposes grouped questions through MCP without leaking unsent drafts or partial related answers', async () => {
  const tools = await client.listTools()
  expect(tools.tools.map((tool) => tool.name)).toEqual([
    'request_action',
    'ask_user',
    'question_status',
    'close_question',
  ])
  const asked = dataOf(
    await client.callTool({
      name: 'ask_user',
      arguments: {
        dependsOn: 'Database setup',
        questions: [
          { id: 'db', question: 'Database?' },
          { id: 'region', question: 'Region?' },
        ],
      },
    }),
  )
  const requestId = asked.request.requestId
  expect(asked.request).toMatchObject({ grouping: 'together', responseMode: 'message' })
  agents.saveQuestionDraft(sessionId, requestId, { db: 'Private unfinished choice' })
  const status = dataOf(await client.callTool({ name: 'question_status', arguments: { requestId } }))
  expect(status.answers).toEqual({})
  expect(status).not.toHaveProperty('drafts')
  expect(JSON.stringify(status)).not.toContain('Private unfinished choice')
  expect(() => agents.replyQuestion(sessionId, requestId, { db: 'SQLite' })).toThrow('together')
  const closed = await client.callTool({
    name: 'close_question',
    arguments: { requestId, reason: 'The database is no longer in scope.' },
  })
  expect(closed.isError).not.toBe(true)
  expect(dataOf(await client.callTool({ name: 'question_status', arguments: { requestId } }))).toMatchObject({
    outcome: 'obsolete',
    reason: 'The database is no longer in scope.',
    answers: {},
  })
})

it('rejects a request from another thread and waits for the complete related group over MCP', async () => {
  const missing = await client.callTool({ name: 'question_status', arguments: { requestId: 'another-chats-request' } })
  expect(missing.isError).toBe(true)
  const asked = dataOf(
    await client.callTool({
      name: 'ask_user',
      arguments: {
        questions: [
          { id: 'constructor', question: 'Choice?' },
          { id: '__proto__', question: 'Choice?' },
        ],
      },
    }),
  )
  const requestId = asked.request.requestId
  const waiting = client.callTool({ name: 'question_status', arguments: { requestId, wait: true } })
  for (let attempt = 0; agents.get(sessionId).state !== 'needs-input' && attempt < 50; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  expect(agents.get(sessionId).state).toBe('needs-input')
  agents.replyQuestion(
    sessionId,
    requestId,
    Object.fromEntries([
      ['constructor', 'A'],
      ['__proto__', 'B'],
    ]),
  )
  const reply = dataOf(await waiting)
  expect(reply.outcome).toBe('answered')
  expect(Object.entries(reply.answers)).toEqual([
    ['constructor', 'A'],
    ['__proto__', 'B'],
  ])
  expect(reply).not.toHaveProperty('drafts')
  expect(agents.queued(sessionId)).toHaveLength(0)
})

/** A view's copy of the transcript as of now, which after `follow` changes only by what the host pushes to it. */
function staleView() {
  const rows = new Map(agents.tail(sessionId).events.map((row) => [row.seq, row.event]))
  return {
    follow: () => (pushed = (event, seq) => void (seq !== undefined && rows.set(seq, event))),
    waiting: () => {
      const events = [...rows].sort(([a], [b]) => a - b).map(([, event]) => event)
      return inputSummary(events, sessionId)?.count ?? 0
    },
  }
}

it('takes a closed question off a view that missed it closing, however the view acts on it', async () => {
  const { request } = await agents.askQuestion(sessionId, {
    questions: [{ question: 'Merge?', header: 'Merge', multiSelect: false, options: [] }],
  })
  const views = [staleView(), staleView()]
  agents.replyQuestion(sessionId, request.requestId, { '0': 'Yes' })
  for (const [index, view] of views.entries()) {
    expect(view.waiting()).toBe(1)
    view.follow()
    if (index === 0) agents.closeQuestion(sessionId, request.requestId, 'dismissed')
    else expect(() => agents.replyQuestion(sessionId, request.requestId, { '0': 'Yes' })).toThrow('already closed')
    expect(view.waiting()).toBe(0)
  }
})

it('dismisses a card whose question the thread no longer holds', async () => {
  const view = staleView()
  view.follow()
  expect(() => agents.closeQuestion(sessionId, 'trimmed-away', 'dismissed')).not.toThrow()
  expect(agents.tail(sessionId).events.map((row) => row.event)).toContainEqual(
    expect.objectContaining({ kind: 'request-resolved', requestId: 'trimmed-away', outcome: 'dismissed' }),
  )
})

it('cancels a blocking question whose tool call is aborted rather than accepting an undeliverable late reply', async () => {
  const controller = new AbortController()
  const waiting = agents.askQuestion(
    sessionId,
    {
      blocking: true,
      questions: [{ id: 'db', question: 'Database?', header: 'Database', multiSelect: false, options: [] }],
    },
    controller.signal,
  )
  const request = agents.events(sessionId).findLast((event) => event.kind === 'question')!
  const rejected = expect(waiting).rejects.toThrow('cancelled')
  controller.abort()
  await rejected
  expect(agents.questionStatus(sessionId, request.requestId).outcome).toBe('cancelled')
  expect(() => agents.replyQuestion(sessionId, request.requestId, { db: 'SQLite' })).toThrow('closed')
})

const toolNames = async (id: string) => {
  const probe = new McpServer({ name: 'question-test-probe', version: '1' })
  registerQuestionTools(probe, agents, id)
  const probeClient = new Client({ name: 'question-test-probe', version: '1' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await probe.connect(serverTransport)
  await probeClient.connect(clientTransport)
  try {
    return (await probeClient.listTools()).tools.map((tool) => tool.name)
  } finally {
    await probeClient.close()
    await probe.close()
  }
}
const startPinned = async (asyncQuestions: boolean, cwd: string) => {
  agents.preferences = () => ({ ...DEFAULT_APP_PREFERENCES, asyncQuestions })
  agents.toolConnection = () => ({ url: 'http://127.0.0.1:9/mcp', token: 't' })
  const id = agents.start('t', { cwd, additionalDirs: [], covers: [cwd] }, 'Do the work', {
    ...DEFAULT_AGENT_SETTINGS,
    provider: 'codex',
    access: 'full',
  }).id
  await new Promise((resolve) => setTimeout(resolve, 0))
  return id
}

it('keeps the question tools a chat launched with when the async setting changes later', async () => {
  const asyncChat = await startPinned(true, tmpdir())
  agents.preferences = () => ({ ...DEFAULT_APP_PREFERENCES, asyncQuestions: false })
  expect(await toolNames(asyncChat)).toEqual(['request_action', 'ask_user', 'question_status', 'close_question'])
  const blockingChat = await startPinned(false, homedir())
  agents.preferences = () => ({ ...DEFAULT_APP_PREFERENCES, asyncQuestions: true })
  expect(await toolNames(blockingChat)).toEqual(['request_action', 'ask_user'])
  await agents.stopAndWait(asyncChat)
  await agents.stopAndWait(blockingChat)
})

it.each([undefined, []])('waits for an explicit typed answer when options are %j', async (options) => {
  const waiting = client.callTool({
    name: 'ask_user',
    arguments: {
      blocking: true,
      dependsOn: 'The user’s description of the problem',
      questions: [
        { id: 'details', question: 'What happened, and what did you expect?', ...(options ? { options } : {}) },
      ],
    },
  })
  for (let attempt = 0; agents.get(sessionId).state !== 'needs-input' && attempt < 50; attempt++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  expect(agents.get(sessionId).state).toBe('needs-input')
  const request = agents.events(sessionId).findLast((event) => event.kind === 'question')!
  expect(request.questions[0]!.options).toEqual([])
  const requestId = request.requestId
  agents.saveQuestionDraft(sessionId, requestId, { details: 'Unsubmitted details' })
  expect(() => agents.replyQuestion(sessionId, requestId, {})).toThrow('Answer an unanswered question')
  expect(() => agents.replyQuestion(sessionId, requestId, { details: ' \n ' })).toThrow('Answer an unanswered question')
  const pending = agents.questionStatus(sessionId, requestId)
  expect(pending.answers).toEqual({})
  expect(pending.outcome).toBeUndefined()
  expect(pending.waiting).toBe(true)
  expect(agents.get(sessionId).state).toBe('needs-input')
  agents.replyQuestion(sessionId, requestId, { details: '  The app closed instead of saving.  ' })
  const result = dataOf(await waiting)
  expect(result).toMatchObject({ outcome: 'answered', answers: { details: 'The app closed instead of saving.' } })
  expect(result).not.toHaveProperty('drafts')
})

it('asks the person to act in a place Ramu opens, waits as needs-input and tells the agent to check after Done', async () => {
  const call = client.callTool({
    name: 'request_action',
    arguments: {
      task: 'Sign in to the bank on the browser tab',
      why: 'The statement page needs your login.',
      open: { kind: 'browser', tabId: 'tab-1' },
      label: 'Sign in',
    },
  })
  await expect.poll(() => agents.events(sessionId).some((event) => event.kind === 'question')).toBe(true)
  const request = agents.events(sessionId).findLast((event) => event.kind === 'question')!
  expect(request.questions[0]).toMatchObject({
    question: 'Sign in to the bank on the browser tab',
    detail: 'The statement page needs your login.',
    options: [{ label: 'Done' }, { label: "I can't" }],
    open: { kind: 'browser', tabId: 'tab-1', label: 'Sign in' },
  })
  expect(agents.get(sessionId).state).toBe('needs-input')
  expect(readInputSummaries(db, 't').get(sessionId)?.requests[0]).toMatchObject({
    choices: { options: ['Done', "I can't"] },
    open: { kind: 'browser', label: 'Sign in' },
  })
  agents.replyQuestion(sessionId, request.requestId, { [questionKey(request.questions[0]!)]: 'Done' })
  const result = dataOf(await call)
  expect(result.note).toContain('Check the result')
})

it('refuses a link that is not https', async () => {
  const result = await client.callTool({
    name: 'request_action',
    arguments: { task: 'Approve the login', open: { kind: 'url', url: 'http://example.com/approve' } },
  })
  expect(result.isError).toBe(true)
  expect(agents.events(sessionId).some((event) => event.kind === 'question')).toBe(false)
})

const askToAct = (open: Record<string, string>) =>
  client.callTool({ name: 'request_action', arguments: { task: 'Tap Get started on the device', open } })
const openCard = async () => {
  await expect.poll(() => agents.openQuestions(sessionId).length).toBe(1)
  return agents.openQuestions(sessionId)[0]!
}
const outcomeOf = (requestId: string) => {
  const event = agents
    .events(sessionId)
    .findLast((entry) => entry.kind === 'request-resolved' && entry.requestId === requestId)
  return event?.kind === 'request-resolved' ? event.outcome : undefined
}

it('ends an action card whose device was closed, and the waiting call returns cancelled', async () => {
  const call = askToAct({ kind: 'device' })
  const card = await openCard()
  // A browser tab closing says nothing about a device card.
  agents.endActions(sessionId, 'The browser tab was closed.', (place) => place.kind === 'browser')
  expect(agents.openQuestions(sessionId)).toHaveLength(1)
  agents.endActions(sessionId, 'The test device was closed.', (place) => place.kind === 'device')
  expect((await call).isError).toBe(true)
  expect(outcomeOf(card.requestId)).toBe('cancelled')
  expect(agents.openQuestions(sessionId)).toEqual([])
  expect(agents.get(sessionId).state).toBe('running')
  expect(readInputSummaries(db, 't').get(sessionId)?.requests ?? []).toEqual([])
})

it("ends the card once the agent's own call returns, as when its client gave up waiting", async () => {
  void askToAct({ kind: 'browser', tabId: 'tab-1' }).catch(() => {})
  emitEvent({ kind: 'tool-use', toolUseId: 'u1', name: 'mcp__ramu__request_action', summary: '' })
  const card = await openCard()
  // Another tool finishing leaves it open.
  emitEvent({ kind: 'tool-use', toolUseId: 'u2', name: 'Bash', summary: '' })
  emitEvent({ kind: 'tool-result', toolUseId: 'u2', isError: false, summary: '' })
  await Promise.resolve()
  expect(agents.openQuestions(sessionId)).toHaveLength(1)
  emitEvent({ kind: 'tool-result', toolUseId: 'u1', isError: true, summary: 'sent no response or progress for 300s' })
  await expect.poll(() => outcomeOf(card.requestId)).toBe('cancelled')
  expect(agents.openQuestions(sessionId)).toEqual([])
})

it('ends an action card when the turn ends', async () => {
  void askToAct({ kind: 'computer' }).catch(() => {})
  const card = await openCard()
  emitEvent({ kind: 'result', isError: false, text: 'Done for now.', costUsd: null })
  await expect.poll(() => outcomeOf(card.requestId)).toBe('cancelled')
  const reason = agents
    .events(sessionId)
    .findLast((event) => event.kind === 'question-state' && event.requestId === card.requestId && 'reason' in event)
  expect(reason).toMatchObject({ reason: 'The turn ended before this was done.' })
})

it.each([
  ['Done, from any device', (id: string) => agents.replyQuestion(sessionId, id, { 0: 'Done' }), true],
  ["I can't", (id: string) => agents.replyQuestion(sessionId, id, { 0: "I can't" }), false],
  ['a dismissal', (id: string) => agents.closeQuestion(sessionId, id, 'dismissed'), false],
  ['the turn’s end', () => emitEvent({ kind: 'result', isError: false, text: 'Later.', costUsd: null }), false],
])('keeps the tab it asks about for the person until %s', async (_name, end, done) => {
  const told: BrowserBridgeCommand[] = []
  const broker = new DesktopBrowserBroker((_client, message) => !!told.push(message.command))
  broker.ready('desktop', broker.attach('desktop').token)
  const pages = new AskedPages(
    broker,
    (id, requestId) => agents.questionStatus(id, requestId),
    (id) => agents.get(id).taskId,
  )
  pushed = (event) => pages.observe(sessionId, event)
  const call = client
    .callTool({
      name: 'request_action',
      arguments: { task: 'Sign in', open: { kind: 'browser', tabId: 'tab-1' } },
    })
    .catch(() => null)
  await expect.poll(() => told.length).toBe(1)
  const ask = { id: expect.any(String), threadId: 't', runId: sessionId, tabId: 'tab-1' }
  expect(told).toEqual([{ kind: 'asked', asks: [ask] }])
  // A desktop app that comes back while the person still signs in is told again.
  broker.detach('desktop')
  broker.ready('desktop', broker.attach('desktop').token)
  expect(told).toHaveLength(2)
  const request = agents.events(sessionId).findLast((event) => event.kind === 'question')!
  await end(request.requestId)
  await expect.poll(() => told.length).toBe(3)
  expect(told[2]).toEqual({ kind: 'asked', asks: [], ...(done ? { done: ask } : {}) })
  broker.detach('desktop')
  await call
})
