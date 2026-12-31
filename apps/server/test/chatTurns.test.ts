import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, DEFAULT_APP_PREFERENCES, type AgentEvent } from '@ramu/shared/types'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { AgentService } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { INSERT_EVENT_SQL } from '../src/agent/eventRevision'
import { ChatBridge } from '../src/connectors/channels/chatBridge'
import { openDb, type Db } from '../src/db'
import { fakeQuery } from '../src/providers/fakeAgent'
import { markConversationThread } from '../src/workspace/channelThreads'

const until = async (cond: () => boolean, ms = 5000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

let db: Db
let tmp: string
let cwd: string
/** What each turn's runner was handed, in order. */
let prompts: string[]

/** A runner whose reply is the message it got, up to the first note Ramu adds, so `(quiet)` comes back as itself. */
const echo: AgentRunnerFactory = (_scope, _settings, emit) => {
  const turn = (prompt: string) => {
    prompts.push(prompt)
    const text = prompt
      .replace(/^<ramu-session-guidance>[\s\S]*?<\/ramu-session-guidance>\n\n/, '')
      .split('\n\n<ramu-')[0]!
      .trim()
    emit({ kind: 'state', state: 'running' })
    emit({ kind: 'text', text, messageId: `m${prompts.length}` })
    emit({ kind: 'result', text, isError: false, costUsd: null })
  }
  return {
    start: async (prompt) => {
      emit({ kind: 'init', providerSessionId: 'chat-thread', model: 'fake', cwd })
      turn(prompt)
    },
    send: async (prompt) => turn(prompt),
    steer: async () => {},
    interrupt: async () => {},
    stop: async () => {},
    replyPermission: () => {},
    replyQuestion: () => {},
  }
}

const settings = { ...DEFAULT_AGENT_SETTINGS, access: 'full' as const, provider: 'codex' as const }

function service() {
  const svc = new AgentService(db, () => {}, fakeQuery, echo)
  vi.spyOn(svc, 'catalog').mockResolvedValue([])
  svc.toolConnection = () => ({ url: 'http://127.0.0.1:9/mcp', token: 't' })
  return svc
}

const texts = (svc: AgentService, id: string) =>
  svc.events(id).flatMap((event: AgentEvent) => (event.kind === 'text' ? [event.text] : []))
const results = (svc: AgentService, id: string) =>
  svc.events(id).filter((event): event is Extract<AgentEvent, { kind: 'result' }> => event.kind === 'result')

beforeEach(() => {
  db = openDb(':memory:')
  prompts = []
  tmp = mkdtempSync(join(tmpdir(), 'ramu-chat-turns-'))
  cwd = realpathSync(tmp)
  db.exec(`INSERT INTO tasks (id, project_id, title, mode, status, created_at) VALUES
    ('chat', 'no-project', 'Chat', 'current', 'idle', 0), ('t', 'no-project', 'T', 'current', 'idle', 0);`)
  markConversationThread(
    db,
    'chat',
    { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
    { channelId: IN_APP_CHAT_ID, conversationId: 'c1', thread: '' },
    false,
  )
})
afterEach(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

describe('chat turns', () => {
  it('drops a chat’s final (quiet) message and marks its result quiet, and keeps it in other threads', async () => {
    const svc = service()
    const chat = svc.start('chat', { cwd, additionalDirs: [], covers: [cwd] }, 'hello', settings)
    await until(() => results(svc, chat.id).length === 1)
    await svc.send(chat.id, '(quiet)')
    await until(() => results(svc, chat.id).length === 2)
    expect(texts(svc, chat.id)).toEqual(['hello'])
    expect(results(svc, chat.id).at(-1)).toMatchObject({ text: '', quiet: true })

    const thread = svc.start('t', { cwd, additionalDirs: [], covers: [cwd] }, '(quiet)', settings)
    await until(() => results(svc, thread.id).length === 1)
    expect(texts(svc, thread.id)).toEqual(['(quiet)'])
    expect(results(svc, thread.id)[0]).not.toHaveProperty('quiet')
    svc.stopAll()
  })

  it('adds the work note to each chat message, never to a slash command', async () => {
    const svc = service()
    svc.turnNote = (session) => (session.taskId === 'chat' ? '<ramu-work-note>\nwork\n</ramu-work-note>' : null)
    const chat = svc.start('chat', { cwd, additionalDirs: [], covers: [cwd] }, 'first', settings)
    await until(() => results(svc, chat.id).length === 1)
    await svc.send(chat.id, 'second')
    await until(() => results(svc, chat.id).length === 2)
    expect(prompts[0]).toContain('first\n\n<ramu-work-note>')
    expect(prompts[1]).toContain('second\n\n<ramu-work-note>')
    // The note is for the agent: the person's message is kept as they wrote it.
    expect(svc.events(chat.id).flatMap((event) => (event.kind === 'user' ? [event.text] : []))).toEqual([
      'first',
      'second',
    ])
    svc.stopAll()
  })

  it('sends a chat’s changed standing instructions once, marked as replacing the earlier ones', async () => {
    let prefs = { ...DEFAULT_APP_PREFERENCES, threadsStartThreads: true }
    const svc = service()
    svc.preferences = () => prefs
    const chat = svc.start('chat', { cwd, additionalDirs: [], covers: [cwd] }, 'one', settings)
    await until(() => results(svc, chat.id).length === 1)
    await svc.send(chat.id, 'two')
    await until(() => results(svc, chat.id).length === 2)
    expect(prompts[1]).not.toContain('standing instructions for this session changed')

    prefs = { ...prefs, threadsStartThreads: false }
    await svc.send(chat.id, 'three')
    await until(() => results(svc, chat.id).length === 3)
    expect(prompts[2]).toMatch(/^<ramu-session-guidance>\nRamu's standing instructions for this session changed/)
    expect(prompts[2]).not.toContain('You can start, follow and manage this host')

    await svc.send(chat.id, 'four')
    await until(() => results(svc, chat.id).length === 4)
    expect(prompts[3]).not.toContain('<ramu-session-guidance>')
    svc.stopAll()
  })

  it('reads a conversation thread’s finished turns, whatever woke them, for its chat app', async () => {
    const svc = service()
    const unused = null as never
    const bridge = new ChatBridge(db, unused, svc, unused, unused, unused, unused, unused)
    // A chat in the app has no app to send to.
    expect(bridge.conversationThreads()).toEqual([])
    markConversationThread(
      db,
      't',
      { id: 'wa', name: 'WhatsApp' },
      { channelId: 'wa', conversationId: '628', thread: '' },
      true,
    )
    const origin = { kind: 'channel-message' as const, channel: 'WhatsApp', sender: 'Ana', detail: 'hello' }
    const chat = svc.start('t', { cwd, additionalDirs: [], covers: [cwd] }, 'hello', settings, undefined, origin)
    await until(() => results(svc, chat.id).length === 1)
    const [thread] = bridge.conversationThreads()
    expect(thread).toMatchObject({ taskId: 't', sessionId: chat.id, waiting: false })
    expect(bridge.turns(chat.id, 0)).toMatchObject([
      { reply: 'hello', failed: false, quiet: false, messages: [{ from: 'channel-message', details: ['hello'] }] },
    ])

    const report = { kind: 'thread-report' as const, taskId: 't', title: 'T', outcome: 'completed' as const }
    await svc.submit(chat.id, 'The tests pass.', 'queue', [], undefined, false, report)
    await until(() => results(svc, chat.id).length === 2)
    await svc.send(chat.id, '(quiet)')
    await until(() => results(svc, chat.id).length === 3)
    const [first] = bridge.turns(chat.id, 0)
    const woken = bridge.turns(chat.id, first!.seq)
    expect(woken).toMatchObject([
      { reply: 'The tests pass.', quiet: false, messages: [{ from: 'thread-report', details: [] }] },
      { reply: null, quiet: true },
    ])
    expect(bridge.conversationThreads()[0]!.revision).toBeGreaterThanOrEqual(woken.at(-1)!.seq)
    svc.stopAll()
  })

  it('gives what the agent wrote before its first tool as the first line, only while the turn runs', async () => {
    const svc = service()
    const unused = null as never
    const bridge = new ChatBridge(db, unused, svc, unused, unused, unused, unused, unused)
    const session = svc.start('t', { cwd, additionalDirs: [], covers: [cwd] }, 'before', settings).id
    await until(() => results(svc, session).length === 1)
    const before = svc.lastSeq(session)
    const add = (event: AgentEvent) =>
      (
        db.prepare(`${INSERT_EVENT_SQL} RETURNING seq`).get(session, session, session, JSON.stringify(event)) as {
          seq: number
        }
      ).seq
    const said = (detail: string, over = {}): AgentEvent => ({
      kind: 'user',
      text: detail,
      from: { kind: 'channel-message', channel: 'WhatsApp', sender: 'Ana', detail },
      ...over,
    })
    const text = (words: string, over = {}): AgentEvent => ({ kind: 'text', text: words, ...over })
    const tool = (over = {}): AgentEvent => ({ kind: 'tool-use', toolUseId: 'x', name: 'Bash', summary: '', ...over })
    const result = (over = {}): AgentEvent => ({ kind: 'result', isError: false, text: '', ...over }) as AgentEvent

    const line = (detail?: string, after = before) => bridge.firstLine(session, after, detail)
    // A report's turn, with the person's message waiting for the next one.
    add({
      kind: 'user',
      text: 'report',
      from: { kind: 'thread-report', taskId: 't', title: 'T', outcome: 'completed' },
    })
    add(text('The report is in.'))
    add(tool())
    expect(line('one')).toBeNull()
    expect(line()).toBeNull()
    add(result())
    add(said('one'))
    add(text('A helper talks.', { agentId: 'h' }))
    add(tool({ agentId: 'h' }))
    const first = add(text(' I’ll look first. '))
    expect(line('one')).toBeNull()
    add(tool({ agentId: 'h' }))
    expect(line('one')).toBeNull()
    add(tool())
    expect(line('one')).toEqual({ seq: first, text: 'I’ll look first.' })
    expect(line()).toEqual({ seq: first, text: 'I’ll look first.' })
    add(text('Halfway.'))
    // Steered in after the first words: the turn has had its line.
    add(said('two', { steered: true }))
    add(text('That too.'))
    add(tool())
    expect(line('one')).toMatchObject({ seq: first })
    expect(line('two')).toBeNull()
    add(result())
    expect(line('one')).toBeNull()

    // A limit ended the turn before it said anything; the turn that carries it on says it.
    add(said('three'))
    add(result({ isError: true, text: 'limit' }))
    add(text('Starting.'))
    add(tool())
    expect(line('three')).toMatchObject({ text: 'Starting.' })
    // Answered without a word, so what a later turn says is not about it.
    add(said('four'))
    add(result())
    add(text('Something else.'))
    add(tool())
    expect(line('four')).toBeNull()
    svc.stopAll()
  })

  it('offers a thread’s one open question to its chat app, also after the turn ended', async () => {
    const svc = service()
    const unused = null as never
    const bridge = new ChatBridge(db, unused, svc, unused, unused, unused, unused, unused)
    markConversationThread(
      db,
      't',
      { id: 'wa', name: 'WhatsApp' },
      { channelId: 'wa', conversationId: '628', thread: '' },
      true,
    )
    const chat = svc.start('t', { cwd, additionalDirs: [], covers: [cwd] }, 'hello', settings)
    await until(() => results(svc, chat.id).length === 1)
    const option = (label: string, description = '') => ({ label, description })
    const question = { header: 'Branch', question: 'Which branch?', multiSelect: false }
    const state = (now: string) => db.prepare('UPDATE agent_sessions SET state = ? WHERE id = ?').run(now, chat.id)
    // Asked without waiting for the answer, in a turn that has ended since.
    state('running')
    const { request } = await svc.askQuestion(chat.id, {
      questions: [{ ...question, options: [option('main'), option('beta')] }],
    })
    const { requestId } = request
    state('idle')
    expect(bridge.conversationThreads()[0]!.waiting).toBe(true)
    expect(bridge.actionRequest(chat.id)).toEqual({
      requestId,
      task: 'Which branch?',
      key: expect.any(String),
      options: ['main', 'beta'],
    })
    svc.closeQuestion(chat.id, requestId, 'dismissed')
    expect(bridge.conversationThreads()[0]!.waiting).toBe(false)
    expect(bridge.actionRequest(chat.id)).toBeNull()
    svc.stopAll()
  })

  it('does not count a turn held at a usage limit as work going on, so no chat app shows typing for it', () => {
    const svc = service()
    const unused = null as never
    const workspace = { getTask: () => ({ id: 't', title: 'Chat', status: 'active' }) } as never
    const bridge = new ChatBridge(db, workspace, svc, unused, unused, unused, unused, unused)
    const session = svc.start('t', { cwd, additionalDirs: [], covers: [cwd] }, 'hello', settings)
    vi.spyOn(svc, 'get').mockReturnValue({ ...svc.get(session.id), state: 'running' })
    expect(bridge.progress(session.id, 0).working).toBe(true)

    vi.spyOn(svc, 'providerWait').mockReturnValue({ kind: 'provider-wait', retryAt: Date.now() + 3_600_000 } as never)
    vi.spyOn(svc, 'autoResumeOf').mockReturnValue(true)
    expect(bridge.progress(session.id, 0)).toMatchObject({ status: 'running', working: false })
    svc.stopAll()
  })
})
