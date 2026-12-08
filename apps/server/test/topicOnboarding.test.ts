import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { DEFAULT_AGENT_SETTINGS, type AgentSessionInfo, type AgentSettings, type RamuTopic } from '@ramu/shared/types'
import { autonomyTier } from '@ramu/shared/autonomy'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { RamuChat } from '../src/background/ramuChat'
import { RamuTopics, topicGuidance } from '../src/background/ramuTopics'
import { TopicChanges, topicTarget } from '../src/background/topicChanges'
import { registerTopicTools } from '../src/background/topicTools'
import { startWelcome, suggestProjects, welcomeKind, welcomePrompt } from '../src/background/topicWelcome'

let tmp: string, db: Db, ws: Workspace
const saved = process.env.RAMU_FOLDER
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-topic-onboarding-'))
  process.env.RAMU_FOLDER = join(tmp, 'Ramu')
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'data', 'worktrees'))
})
afterEach(() => {
  process.env.RAMU_FOLDER = saved
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

function fakeAgents() {
  const sessions: AgentSessionInfo[] = []
  const shown: { sessionId: string; cardId: string }[] = []
  const agents = {
    get: (sessionId: string) => sessions.find((entry) => entry.id === sessionId)!,
    list: (taskId: string) => sessions.filter((session) => session.taskId === taskId),
    events: () => [],
    threadOffered: () => {},
    openIdle: (taskId: string, _scope?: unknown, settings: AgentSettings = DEFAULT_AGENT_SETTINGS) => {
      const session = { id: `s-${sessions.length + 1}`, taskId, state: 'idle', createdAt: Date.now(), settings }
      sessions.push(session as AgentSessionInfo)
      return session as AgentSessionInfo
    },
    threadsStarted: () => {},
    topicClosed: () => {},
    topicMoved: () => {},
    configure: async (sessionId: string, settings: AgentSettings) => {
      const session = sessions.find((entry) => entry.id === sessionId)!
      session.settings = settings
      return session
    },
  }
  return { agents, sessions, shown }
}

async function setup() {
  const fake = fakeAgents()
  const chat = new RamuChat(ws, fake.agents as unknown as ConstructorParameters<typeof RamuChat>[1])
  const main = await chat.ensure()
  const topics = new RamuTopics(db, ws, fake.agents as never, chat, () => {})
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('billing', 'Billing', 0), ('shop', 'Shop', 0);
    INSERT INTO repositories VALUES ('rb', 'billing', 'billing', '${tmp}'), ('rs', 'shop', 'shop', '${tmp}');`)
  const welcomed: { topic: RamuTopic; kind: string }[] = []
  topics.welcome = (topic, kind) => void welcomed.push({ topic, kind })
  const changes = new TopicChanges(
    ws,
    topicTarget(topics),
    (sessionId, cardId) => void fake.shown.push({ sessionId, cardId }),
    () => {},
  )
  return { ...fake, chat, main, topics, welcomed, changes }
}

type Handler = (
  input: Record<string, unknown>,
  extra: { signal: AbortSignal },
) => Promise<{
  isError?: boolean
  content: { text: string }[]
}>

/** The topic tools of one chat, with what the person answers to each confirmation. */
function toolsOf(
  env: Awaited<ReturnType<typeof setup>>,
  chatTaskId: string,
  answer = true,
): { call: (name: string, input: Record<string, unknown>) => ReturnType<Handler>; asked: string[] } {
  const handlers = new Map<string, Handler>()
  const asked: string[] = []
  const server = { registerTool: (name: string, _: unknown, handler: Handler) => handlers.set(name, handler) }
  registerTopicTools(server as unknown as McpServer, {
    sessionId: env.agents.list(chatTaskId).at(-1)!.id,
    taskId: chatTaskId,
    topics: env.topics,
    changes: env.changes,
    confirm: async (title) => {
      asked.push(title)
      return answer
    },
    agents: env.agents as never,
    workspace: ws,
    offer: false,
  })
  return {
    call: (name, input) => handlers.get(name)!(input, { signal: new AbortController().signal }),
    asked,
  }
}

describe('topic first message', () => {
  it('starts once when a topic is made, and not on reopen or a second claim', async () => {
    const env = await setup()
    const topic = await env.topics.create({ title: 'Billing revamp' })
    expect(env.welcomed).toEqual([{ topic: expect.objectContaining({ id: topic.id }), kind: 'full' }])
    env.topics.close(topic.id)
    env.topics.reopen(topic.id)
    env.topics.update(topic.id, { title: 'Billing' })
    expect(env.welcomed).toHaveLength(1)
    const row = db.prepare('SELECT welcomed_at FROM ramu_topics WHERE id = ?').get(topic.id) as { welcomed_at: number }
    expect(row.welcomed_at).toBeGreaterThan(0)
  })

  it('is light for a topic made with its instructions, and none for one moved out of the main chat', async () => {
    const env = await setup()
    await env.topics.create({ title: 'Support', instructions: 'Reply in Indonesian.' })
    await env.topics.create({ title: 'Moved', carried: 'person: hi' })
    expect(env.welcomed.map((entry) => [entry.topic.title, entry.kind])).toEqual([['Support', 'light']])
    expect(welcomeKind({ instructions: '', threadIds: ['t'] }, false)).toBe('light')
    expect(welcomeKind({ instructions: '', threadIds: [] }, true)).toBeNull()
  })

  it('skips topics made without being announced, such as a chat group’s own', async () => {
    const env = await setup()
    await env.topics.create({ title: 'Group' }, null, false)
    expect(env.welcomed).toEqual([])
  })

  it('sends one turn as Ramu, in the person’s language, suggesting projects by name', async () => {
    const env = await setup()
    const topic = await env.topics.create({ title: 'Billing revamp' })
    const sent: { sessionId: string; text: string; title: string }[] = []
    const ok = await startWelcome(
      {
        sessionOf: (taskId) => env.agents.list(taskId).at(-1)?.id ?? null,
        send: async (sessionId, text, from) => void sent.push({ sessionId, text, title: from.title }),
        projects: () => ws.listProjects(),
        language: () => 'id',
      },
      topic,
      'full',
    )
    expect(ok).toBe(true)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.title).toBe('Ramu opened this topic')
    expect(sent[0]!.text).toContain('“kamu”')
    expect(sent[0]!.text).toContain('Billing')
    expect(sent[0]!.text).toContain('“Atur instruksi”')
    expect(sent[0]!.text).toContain('do not call topic_update')
  })

  it('suggests projects only by a shared word, never for a placeholder name', () => {
    const projects = [
      { id: 'a', name: 'billing-api' },
      { id: 'b', name: 'Shop' },
    ]
    expect(suggestProjects('Billing revamp', projects)).toEqual(['billing-api'])
    expect(suggestProjects('New topic', projects)).toEqual([])
    expect(
      welcomePrompt({ topic: { title: 'X', instructions: 'Be brief', projects: [] }, kind: 'light', suggested: [] }),
    ).toContain('do not repeat the instructions back')
  })

  it('tells an unfinished topic’s chat how to set it up', async () => {
    const env = await setup()
    const topic = await env.topics.create({ title: 'Billing revamp' })
    expect(topicGuidance(db, topic.taskId)).toContain('Never invent instructions')
    expect(topicGuidance(db, topic.taskId)).toContain('not fully set up yet')
  })
})

describe('topic_status and topic_update', () => {
  it('reads the setup, sets it with a card, and Undo puts it back', async () => {
    const env = await setup()
    const topic = await env.topics.create({ title: 'Billing revamp' })
    const tools = toolsOf(env, topic.taskId)
    const status = JSON.parse((await tools.call('topic_status', {})).content[0]!.text)
    expect(status).toMatchObject({ title: 'Billing revamp', missing: ['instructions', 'default project'] })
    expect(status.suggestedProjects).toEqual(['Billing'])

    const set = await tools.call('topic_update', {
      emoji: '💳',
      instructions: 'Keep answers short.',
      defaultProject: 'Billing',
    })
    expect(set.isError).toBeFalsy()
    // Nothing to confirm: the topic had no instructions and no model changed.
    expect(tools.asked).toEqual([])
    const after = env.topics.get(topic.id)
    expect(after).toMatchObject({ icon: '💳', instructions: 'Keep answers short.' })
    expect(after.projects[0]?.name).toBe('Billing')
    expect(env.shown).toHaveLength(1)
    const card = env.changes.get(env.shown[0]!.cardId)!
    expect(card.rows.map((row) => row.field).sort()).toEqual(['icon', 'instructions', 'projects'])

    await env.changes.undo(card.id)
    const undone = env.topics.get(topic.id)
    expect(undone.icon ?? null).toBeNull()
    expect(undone.instructions ?? '').toBe('')
    expect(undone.projects).toEqual([])
    expect(env.changes.get(card.id)!.state).toBe('undone')
  })

  it('refuses Undo once the person changed a field since', async () => {
    const env = await setup()
    const topic = await env.topics.create({ title: 'Billing revamp' })
    const tools = toolsOf(env, topic.taskId)
    await tools.call('topic_update', { title: 'Billing' })
    const cardId = env.shown[0]!.cardId
    env.topics.update(topic.id, { title: 'Payments' })
    await expect(env.changes.undo(cardId)).rejects.toThrow(/changed this topic since/)
    expect(env.topics.get(topic.id).title).toBe('Payments')
    expect(env.changes.get(cardId)!.error).toMatch(/changed this topic since/)
  })

  it('asks before replacing instructions or changing the model, and keeps them when declined', async () => {
    const env = await setup()
    const topic = await env.topics.create({ title: 'Support', instructions: 'Reply in Indonesian.' })
    const declined = toolsOf(env, topic.taskId, false)
    const replace = await declined.call('topic_update', { instructions: 'Reply in English.' })
    expect(replace.isError).toBe(true)
    const model = await declined.call('topic_update', { model: { provider: 'codex', model: 'gpt-5' } })
    expect(model.isError).toBe(true)
    expect(declined.asked).toEqual(['Replace this topic’s instructions?', 'Change this topic’s model?'])
    expect(env.topics.get(topic.id).instructions).toBe('Reply in Indonesian.')
    expect(env.shown).toEqual([])

    const agreed = toolsOf(env, topic.taskId, true)
    expect((await agreed.call('topic_update', { instructions: 'Reply in English.' })).isError).toBeFalsy()
    expect(env.topics.get(topic.id).instructions).toBe('Reply in English.')
  })

  it('keeps a topic’s chat to its own topic, and lets the main chat name one', async () => {
    const env = await setup()
    const billing = await env.topics.create({ title: 'Billing revamp' })
    await env.topics.create({ title: 'Shop' })
    const own = toolsOf(env, billing.taskId)
    const other = await own.call('topic_update', { topic: 'Shop', title: 'Store' })
    expect(other.isError).toBe(true)
    expect(other.content[0]!.text).toMatch(/only its own topic/)

    const main = toolsOf(env, env.main.taskId)
    expect((await main.call('topic_update', { title: 'Store' })).isError).toBe(true)
    expect((await main.call('topic_update', { topic: 'Shop', title: 'Store' })).isError).toBeFalsy()
    const listed = JSON.parse((await main.call('topic_status', {})).content[0]!.text) as { title: string }[]
    expect(listed.map((entry) => entry.title).sort()).toEqual(['Billing revamp', 'Store'])
  })

  it('says when nothing would change, and records no card', async () => {
    const env = await setup()
    const topic = await env.topics.create({ title: 'Billing revamp' })
    const tools = toolsOf(env, topic.taskId)
    expect((await tools.call('topic_update', { title: 'Billing revamp' })).isError).toBe(true)
    expect(env.shown).toEqual([])
  })

  it('reads a topic without asking, and sets one with Undo', () => {
    expect(autonomyTier('topic_status')).toBe('automatic')
    expect(autonomyTier('topic_update')).toBe('undo')
  })
})
