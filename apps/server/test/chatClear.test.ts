import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS, type AgentSettings, type ProviderCatalog } from '@ramu/shared/types'
import { AgentService, type QueryFn } from '../src/agent'
import type { AgentRunnerFactory } from '../src/agent/agentRunner'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { RamuChat } from '../src/background/ramuChat'
import { MessageDispatcher, type MessageDispatcherHost } from '../src/agent/messageDispatcher'

/** Clear and its Undo on Ramu's main chat, end to end: what the chat shows, what the next provider session is told, and where the old conversation stays. */
let db: Db
let tmp: string
let ws: Workspace
let svc: AgentService
let prompts: { prompt: string; resume: string | null }[]
const saved = process.env.RAMU_FOLDER

const codex: AgentSettings = {
  ...DEFAULT_AGENT_SETTINGS,
  provider: 'codex',
  model: 'codex-m',
  access: 'full',
  autoFallback: false,
}
const catalog: ProviderCatalog[] = [
  {
    provider: 'codex',
    models: [
      { provider: 'codex', id: 'codex-m', name: 'codex', efforts: ['low'], defaultEffort: 'low', isDefault: true },
    ],
  },
]
const factory: AgentRunnerFactory = (_scope, settings, emit) => {
  const run = async (prompt: string, resume: string | null) => {
    prompts.push({ prompt, resume })
    emit({ kind: 'init', providerSessionId: `native-${prompts.length}`, model: 'fake', cwd: tmp })
    emit({ kind: 'state', state: 'running' })
    emit({ kind: 'text', text: `answer ${prompts.length}`, messageId: `m${prompts.length}` })
    emit({ kind: 'result', text: 'done', isError: false, costUsd: null })
  }
  return {
    planSettingsTransition: () => ({ type: 'restart-and-resume' }),
    start: run,
    send: (prompt) => run(prompt, null),
    steer: async () => {},
    interrupt: async () => {},
    stop: async () => {},
    replyPermission: () => {},
    replyQuestion: () => {},
  }
}
const noClaude: QueryFn = () => {
  throw new Error('unused')
}
const until = async (cond: () => boolean, ms = 6000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const say = async (id: string, text: string) => {
  const before = prompts.length
  await svc.send(id, text)
  await until(() => prompts.length > before && svc.get(id).state === 'idle')
  return prompts.at(-1)!
}
const said = (id: string) =>
  svc
    .events(id)
    .filter((e) => e.kind === 'user')
    .map((e) => (e.kind === 'user' ? e.text : ''))

/** The main chat with one exchange on codex. */
async function chatWithHistory() {
  const chat = new RamuChat(ws, svc)
  const { taskId } = await chat.ensure()
  const session = svc.list(taskId)[0]!
  await svc.configure(session.id, codex)
  await say(session.id, 'ALPHA remember the plum')
  return { chat, taskId, sessionId: session.id }
}

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-chat-clear-'))
  process.env.RAMU_FOLDER = join(tmp, 'Ramu')
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'worktrees'))
  prompts = []
  svc = new AgentService(db, () => {}, noClaude, factory)
  vi.spyOn(svc, 'catalog').mockResolvedValue(catalog)
})
afterEach(() => {
  svc.stopAll()
  process.env.RAMU_FOLDER = saved
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

describe('clearing the main chat', () => {
  it('starts over with a provider session that saw nothing, keeping the old conversation in an archived thread', async () => {
    const { chat, taskId, sessionId } = await chatWithHistory()
    const rewound: number[] = []
    svc.onRewound = (_id, seq) => void rewound.push(seq)
    const result = await chat.clear()
    expect(result.cleared).toBe(true)
    if (!result.cleared) return
    // The chat is the same thread and session, now empty; its name stays.
    expect(svc.list(taskId).map((s) => s.id)).toEqual([sessionId])
    expect(svc.events(sessionId)).toEqual([])
    expect(rewound).toEqual([1])
    expect(ws.getTask(taskId)).toMatchObject({ kind: 'ramu-chat', title: 'Main chat' })
    // The old conversation is an archived thread that session_search still finds.
    expect(ws.getTask(result.archiveTaskId)).toMatchObject({ status: 'archived' })
    const kept = svc.list(result.archiveTaskId)[0]!
    expect(said(kept.id)).toEqual(['ALPHA remember the plum'])
    const found = db
      .prepare("SELECT session_id AS sessionId FROM session_search_fts WHERE session_search_fts MATCH 'plum'")
      .all() as { sessionId: string }[]
    expect(found.map((row) => row.sessionId)).toContain(kept.id)

    const next = await say(sessionId, 'BRAVO what fruit?')
    expect(next.resume).toBeNull()
    expect(next.prompt).not.toContain('ALPHA')
    expect(next.prompt).not.toContain('<ramu-handoff>')
  })

  it('does nothing to a chat with no conversation yet', async () => {
    const chat = new RamuChat(ws, svc)
    const { taskId } = await chat.ensure()
    expect(await chat.clear()).toEqual({ cleared: false })
    expect(ws.listTasks().filter((task) => task.id !== taskId)).toEqual([])
  })
})

describe('Undo after a clear', () => {
  it('brings the conversation back before what was said since, and hands all of it to the next session', async () => {
    const { chat, taskId, sessionId } = await chatWithHistory()
    const before = svc.changes(sessionId, 0, 0).cursor
    const cleared = await chat.clear()
    await say(sessionId, 'BRAVO a new start')
    await chat.undoClear()
    expect(said(sessionId)).toEqual(['ALPHA remember the plum', 'BRAVO a new start'])
    const rows = svc.changes(sessionId, 0, 0).events
    expect(rows.map((row) => row.seq)).toEqual(rows.map((_, i) => i + 1))
    // A client that read the chat before the clear catches up to every row again.
    expect(svc.changes(sessionId, before, 0).events.length).toBe(rows.length)
    // The thread that held it is gone, without a deleted-thread record of its own.
    expect(cleared.cleared && ws.listTasks().some((task) => task.id === cleared.archiveTaskId)).toBe(false)
    expect(db.prepare('SELECT COUNT(*) AS n FROM deleted_threads').get()).toEqual({ n: 0 })
    expect(ws.getTask(taskId).kind).toBe('ramu-chat')

    const next = await say(sessionId, 'CHARLIE what fruit?')
    expect(next.resume).toBeNull()
    expect(next.prompt).toContain('ALPHA remember the plum')
    expect(next.prompt).toContain('BRAVO a new start')
    // Only the newest clear can be undone, once.
    await expect(chat.undoClear()).rejects.toThrow('no cleared conversation')
  })
})

describe('/clear sent as a message', () => {
  it('clears Ramu’s chat instead of reaching the agent, and is an ordinary message in other threads', async () => {
    const { chat, sessionId } = await chatWithHistory()
    const failed = vi.fn()
    expect(chat.command(sessionId, 'hello', failed)).toBe(false)
    expect(chat.command(sessionId, ' /clear \n\n<ramu-context>\nhost\n</ramu-context>', failed)).toBe(true)
    await until(() => svc.events(sessionId).length === 0)
    expect(failed).not.toHaveBeenCalled()

    const other = await ws.createTask({ projectId: 'no-project', title: 'Other', mode: 'current' })
    const thread = svc.openIdle(other.id, ws.agentScope(other.id), codex)
    expect(chat.command(thread.id, '/clear', failed)).toBe(false)
  })

  it('is taken by the dispatcher only when the person sent it', async () => {
    const chatCommand = vi.fn(() => true)
    const dispatcher = new MessageDispatcher({
      chatCommand,
      transitioning: new Set(),
      get: () => {
        throw new Error('reached the agent')
      },
    } as unknown as MessageDispatcherHost)
    expect(await dispatcher.submit('s', '/clear', 'queue', [], undefined, true)).toBe('started')
    expect(chatCommand).toHaveBeenCalledWith('s', '/clear')
    await expect(
      dispatcher.submit('s', '/clear', 'queue', [], undefined, true, { kind: 'host', hostId: 'h', name: 'H' } as never),
    ).rejects.toThrow('reached the agent')
  })
})
