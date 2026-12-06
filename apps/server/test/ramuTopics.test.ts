import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_PROJECT, type AgentEvent, type AgentSessionInfo, type StartedThread } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { choreThread } from '../src/workspace/ramuFolder'
import { RamuChat } from '../src/background/ramuChat'
import { RamuTopics, topicGuidance } from '../src/background/ramuTopics'

let tmp: string, db: Db, ws: Workspace
const saved = process.env.RAMU_FOLDER
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ramu-topic-test-'))
  process.env.RAMU_FOLDER = join(tmp, 'Ramu')
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'data', 'worktrees'))
})
afterEach(() => {
  process.env.RAMU_FOLDER = saved
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

/** Sessions and the events the topics record in them, without a provider. */
function fakeAgents() {
  const sessions: AgentSessionInfo[] = []
  const cards: { sessionId: string; threads: StartedThread[] }[] = []
  const closed: { sessionId: string; note: Omit<Extract<AgentEvent, { kind: 'topic-closed' }>, 'kind'> }[] = []
  const agents = {
    list: (taskId: string) => sessions.filter((session) => session.taskId === taskId),
    openIdle: (taskId: string) => {
      const session = { id: `s-${sessions.length + 1}`, taskId, state: 'idle', createdAt: Date.now() }
      sessions.push(session as AgentSessionInfo)
      return session as AgentSessionInfo
    },
    threadsStarted: (sessionId: string, threads: StartedThread[]) => void cards.push({ sessionId, threads }),
    topicClosed: (sessionId: string, note: (typeof closed)[number]['note']) => void closed.push({ sessionId, note }),
  }
  return { agents, sessions, cards, closed }
}

async function setup() {
  const fake = fakeAgents()
  const chat = new RamuChat(ws, fake.agents as unknown as ConstructorParameters<typeof RamuChat>[1])
  const main = await chat.ensure()
  fake.agents.openIdle(main.taskId)
  const topics = new RamuTopics(db, ws, fake.agents, chat, () => {})
  db.exec(`INSERT INTO projects (id, name, created_at) VALUES ('billing', 'Billing', 0), ('shop', 'Shop', 0);
    INSERT INTO repositories VALUES ('rb', 'billing', 'billing', '${tmp}'), ('rs', 'shop', 'shop', '${tmp}');`)
  const billing = { id: 'billing' }
  const shop = { id: 'shop' }
  return { ...fake, chat, main, topics, billing, shop }
}

describe('topics', () => {
  it('adds its tables to a profile from before topics, once', () => {
    const path = join(tmp, 'ramu.db')
    // The profile as the release before topics left it: without topics and the migrations after them.
    openDb(path).close()
    const raw = new DatabaseSync(path)
    raw.exec('DROP TABLE ramu_topic_channels; DROP TABLE ramu_topic_threads; DROP TABLE ramu_topics;')
    const version = (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    raw.exec(`PRAGMA user_version = ${version - 2}`)
    raw.close()
    const upgraded = openDb(path)
    expect(upgraded.prepare('PRAGMA user_version').get()).toEqual({ user_version: version })
    upgraded
      .prepare('INSERT INTO ramu_topics (id, task_id, title, created_at) VALUES (?, ?, ?, ?)')
      .run('f', 't', 'Billing revamp', 1)
    expect(upgraded.prepare('SELECT title, projects, closed_at FROM ramu_topics').get()).toEqual({
      title: 'Billing revamp',
      projects: '[]',
      closed_at: null,
    })
    upgraded.close()
  })

  it('is a chat made like Ramu’s chat, with its topic, projects and moved threads stored', async () => {
    const { topics, billing, cards, sessions } = await setup()
    const invoice = await ws.createTask({ projectId: billing.id, title: 'Invoice PDFs', mode: 'current' })
    const other = await ws.createTask({ projectId: NO_PROJECT, title: 'Sort photos', mode: 'current' })
    const topic = await topics.create({ title: 'Billing revamp', threadIds: [invoice.id] })

    expect(topics.list()).toEqual([topic])
    expect(topic).toMatchObject({ title: 'Billing revamp', threadIds: [invoice.id], closedAt: null })
    // A moved thread's project joins the topic.
    expect(topic.projects).toEqual([{ id: billing.id, name: 'Billing' }])
    const chat = ws.getTask(topic.taskId)
    expect(chat).toMatchObject({ kind: 'ramu-chat', title: 'Billing revamp', titleSource: 'manual' })
    expect(chat.topic).toEqual({ id: topic.id, title: 'Billing revamp' })
    expect(choreThread(db, topic.taskId)).toBe('chat')
    expect(ws.agentScope(topic.taskId).cwd).toBe(ws.agentScope((await setupMain()).taskId).cwd)
    // Its cards show in its own chat, which has a session before its first message.
    const own = sessions.find((session) => session.taskId === topic.taskId)!
    expect(cards).toEqual([
      { sessionId: own.id, threads: [{ taskId: invoice.id, title: 'Invoice PDFs', projectName: 'Billing' }] },
    ])
    expect(ws.getTask(invoice.id).topic).toEqual({ id: topic.id, title: 'Billing revamp' })
    expect(ws.getTask(other.id).topic).toBeUndefined()

    const guidance = topicGuidance(db, topic.taskId)!
    expect(guidance).toContain('"Billing revamp"')
    expect(guidance).toContain('Billing')
    expect(topicGuidance(db, other.id)).toBeNull()
    await expect(topics.create({ title: 'billing REVAMP' })).rejects.toThrow('already open')
  })

  it('owns the threads it starts, adding their projects, and edits its project list', async () => {
    const { topics, billing, shop } = await setup()
    const topic = await topics.create({ title: 'Billing revamp', projectIds: [billing.id] })
    const started = await ws.createTask({ projectId: shop.id, title: 'Checkout total', mode: 'current' })
    topics.threadStarted(topic.taskId, started.id, { id: shop.id })
    expect(topics.get(topic.id).threadIds).toEqual([started.id])
    expect(topics.get(topic.id).projects.map((project) => project.name)).toEqual(['Billing', 'Shop'])
    // A thread on a linked host adds that host's project by name.
    topics.threadStarted(topic.taskId, '', { id: '', name: 'api', host: 'Studio' })
    expect(topics.get(topic.id).projects.at(-1)).toEqual({ id: '', name: 'api', host: 'Studio' })
    // The main chat's threads stay its own.
    const fromMain = await ws.createTask({ projectId: billing.id, title: 'Refunds', mode: 'current' })
    topics.threadStarted(null, fromMain.id, { id: billing.id })
    expect(topics.topicOf(fromMain.id)).toBeNull()

    const edited = topics.update(topic.id, { title: 'Billing', projectIds: [shop.id] })
    expect(edited.projects).toEqual([{ id: shop.id, name: 'Shop' }])
    expect(ws.getTask(topic.taskId).title).toBe('Billing')
    expect(() => topics.update(topic.id, { projectIds: ['nope'] })).toThrow('not on this host')
    // Back to the main chat.
    topics.move([started.id], null)
    expect(topics.get(topic.id).threadIds).toEqual([])
  })

  it('closes into one line in the main chat, built from its threads, with its threads kept', async () => {
    const { topics, billing, closed, main, sessions } = await setup()
    const invoice = await ws.createTask({ projectId: billing.id, title: 'Invoice PDFs', mode: 'current' })
    const topic = await topics.create({ title: 'Billing revamp', threadIds: [invoice.id] })
    const done = await topics.close(topic.id, 1234)
    expect(done.closedAt).toBe(1234)
    expect(topics.list()).toEqual([])
    expect(topics.list(true).map((entry) => entry.id)).toEqual([topic.id])
    expect(ws.getTask(topic.taskId).status).toBe('archived')
    const mainSession = sessions.find((session) => session.taskId === main.taskId)!
    expect(closed).toEqual([
      {
        sessionId: mainSession.id,
        note: { title: 'Billing revamp', threads: [{ title: 'Invoice PDFs', status: 'idle' }] },
      },
    ])
    expect(ws.getTask(invoice.id).status).not.toBe('archived')
    expect(topics.topicOf(invoice.id)).toBe(topic.id)
    // A closed topic takes no more threads and gives its name back.
    expect(() => topics.move([invoice.id], topic.id)).toThrow('closed')
    expect(topics.named('Billing revamp')).toBeNull()
  })

  it('gives a group its own topic once, and keeps a group sent to the main chat there', async () => {
    const { topics } = await setup()
    let announced = 0
    topics.created = () => void announced++
    const first = await topics.groupTopic('c1', { id: 'g1', name: 'Team' })
    expect(await topics.groupTopic('c1', { id: 'g1', name: 'Team' })).toBe(first)
    expect(topics.get(first!).title).toBe('Team')
    expect(topics.get(first!).channels).toEqual([{ channelId: 'c1', conversationId: 'g1', thread: '', name: 'Team' }])
    // A group's topic opens no thread in a chat app.
    expect(announced).toBe(0)
    // Another group with the same name gets its own.
    const second = await topics.groupTopic('c1', { id: 'g2', name: 'Team' })
    expect(topics.get(second!).title).toBe('Team 2')
    // Send this group to another topic, then to the main chat, which is remembered.
    topics.rebind({ channelId: 'c1', conversationId: 'g2', thread: '' }, first)
    expect(topics.bound('c1', 'g2')).toEqual({ topicId: first })
    topics.rebind({ channelId: 'c1', conversationId: 'g1', thread: '' }, null)
    expect(await topics.groupTopic('c1', { id: 'g1', name: 'Team' })).toBeNull()
    expect(() => topics.rebind({ channelId: 'c1', conversationId: 'nope', thread: '' }, null)).toThrow('not bound')
  })
})

async function setupMain() {
  return new RamuChat(ws, fakeAgents().agents as unknown as ConstructorParameters<typeof RamuChat>[1]).ensure()
}
