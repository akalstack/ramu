import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_AGENT_SETTINGS,
  NO_PROJECT,
  type AgentEvent,
  type AgentSessionInfo,
  type AgentSettings,
  type StartedThread,
} from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { choreThread } from '../src/workspace/ramuFolder'
import { RamuChat, guardMainChat } from '../src/background/ramuChat'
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
  const moved: { sessionId: string; note: Omit<Extract<AgentEvent, { kind: 'topic-moved' }>, 'kind'> }[] = []
  const configured: { sessionId: string; settings: AgentSettings }[] = []
  const agents = {
    get: (sessionId: string) => {
      const session = sessions.find((entry) => entry.id === sessionId)
      if (!session) throw new Error('No such session')
      return session
    },
    list: (taskId: string) => sessions.filter((session) => session.taskId === taskId),
    openIdle: (taskId: string, _scope?: unknown, settings: AgentSettings = DEFAULT_AGENT_SETTINGS) => {
      const session = { id: `s-${sessions.length + 1}`, taskId, state: 'idle', createdAt: Date.now(), settings }
      sessions.push(session as AgentSessionInfo)
      return session as AgentSessionInfo
    },
    threadsStarted: (sessionId: string, threads: StartedThread[]) => void cards.push({ sessionId, threads }),
    topicClosed: (sessionId: string, note: (typeof closed)[number]['note']) => void closed.push({ sessionId, note }),
    topicMoved: (sessionId: string, note: (typeof moved)[number]['note']) => void moved.push({ sessionId, note }),
    configure: async (sessionId: string, settings: AgentSettings) => {
      configured.push({ sessionId, settings })
      const session = sessions.find((entry) => entry.id === sessionId)!
      session.settings = settings
      return session
    },
  }
  return { agents, sessions, cards, closed, moved, configured }
}

async function setup() {
  const fake = fakeAgents()
  const chat = new RamuChat(ws, fake.agents as unknown as ConstructorParameters<typeof RamuChat>[1])
  // The main chat opens its own idle session, as the app finds it.
  const main = await chat.ensure()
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
    raw.exec(`PRAGMA user_version = ${version - 7}`)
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

  it('adds folders to a profile from before them, keeping its topics in the order they were made', () => {
    const path = join(tmp, 'ramu.db')
    openDb(path).close()
    const raw = new DatabaseSync(path)
    raw.exec(
      'ALTER TABLE ramu_topics DROP COLUMN folder_id; ALTER TABLE ramu_topics DROP COLUMN position; DROP TABLE ramu_topic_folders;',
    )
    raw.exec(
      "INSERT INTO ramu_topics (id, task_id, title, created_at) VALUES ('b', 'tb', 'Second', 2), ('a', 'ta', 'First', 1)",
    )
    const version = (raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    raw.exec(`PRAGMA user_version = ${version - 4}`)
    raw.close()
    const upgraded = openDb(path)
    expect(upgraded.prepare('SELECT id, position, folder_id FROM ramu_topics ORDER BY created_at').all()).toEqual([
      { id: 'a', position: null, folder_id: null },
      { id: 'b', position: null, folder_id: null },
    ])
    expect(upgraded.prepare('SELECT COUNT(*) AS n FROM ramu_topic_folders').get()).toEqual({ n: 0 })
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

  it('puts a thread the person started in its chat with no card, and moves it between chats', async () => {
    const { topics, cards, billing, shop } = await setup()
    const topic = await topics.create({ title: 'Billing revamp', projectIds: [billing.id] })
    const other = await topics.create({ title: 'Docs' })
    const task = await ws.createTask({ projectId: shop.id, title: 'Checkout total', mode: 'current' })
    // With no link it is the main chat's.
    expect(topics.topicOf(task.id)).toBeNull()
    topics.link(task.id, topic.id)
    expect(topics.topicOf(task.id)).toBe(topic.id)
    expect(topics.get(topic.id).threadIds).toEqual([task.id])
    expect(topics.get(topic.id).projects.map((project) => project.name)).toEqual(['Billing', 'Shop'])
    // Only the link: no card in the topic's chat, which only follows threads it acts on.
    expect(cards).toEqual([])
    topics.link(task.id, other.id)
    expect(topics.get(topic.id).threadIds).toEqual([])
    expect(topics.topicOf(task.id)).toBe(other.id)
    topics.link(task.id, null)
    expect(topics.topicOf(task.id)).toBeNull()
    await topics.close(other.id)
    expect(() => topics.link(task.id, other.id)).toThrow('closed')
    expect(() => topics.link(topic.taskId, null)).toThrow('not in a topic')
  })

  it('gives a thread started by another thread that thread’s chat', async () => {
    const { topics, billing } = await setup()
    const topic = await topics.create({ title: 'Billing revamp' })
    const parent = await ws.createTask({ projectId: billing.id, title: 'Invoices', mode: 'current' })
    topics.link(parent.id, topic.id)
    const child = await ws.createTask({ projectId: billing.id, title: 'Invoice tests', mode: 'current' })
    topics.threadStarted(parent.id, child.id, { id: billing.id })
    expect(topics.topicOf(child.id)).toBe(topic.id)
    // One started by a main-chat thread stays the main chat's.
    const loose = await ws.createTask({ projectId: billing.id, title: 'Refunds', mode: 'current' })
    const grandchild = await ws.createTask({ projectId: billing.id, title: 'Refund tests', mode: 'current' })
    topics.threadStarted(loose.id, grandchild.id, { id: billing.id })
    expect(topics.topicOf(grandchild.id)).toBeNull()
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
    // Its threads belong to the main chat while it is closed.
    expect(topics.topicOf(invoice.id)).toBeNull()
    expect(ws.getTask(invoice.id).topic).toBeUndefined()
    // A closed topic takes no more threads and gives its name back.
    expect(() => topics.move([invoice.id], topic.id)).toThrow('closed')
    expect(topics.named('Billing revamp')).toBeNull()
  })

  it('takes its emoji, and its name while it still has the one + New topic gave, from its first message', async () => {
    const { topics, sessions } = await setup()
    const topic = await topics.create({ title: 'New topic' })
    const session = sessions.find((entry) => entry.taskId === topic.taskId)!
    const user = (text: string): AgentEvent => ({ kind: 'user', text, at: 0 })
    topics.observe(session.id, user('Fix the crash on the release build\nIt happens on launch'))
    expect(topics.get(topic.id)).toMatchObject({ title: 'Fix the crash on the release build', icon: '🐛' })
    expect(ws.getTask(topic.taskId).title).toBe('Fix the crash on the release build')
    // Later messages, and an emoji or name the person chose, are kept.
    topics.update(topic.id, { icon: '🎯', title: 'Crash' })
    topics.observe(session.id, user('Now the docs'))
    expect(topics.get(topic.id)).toMatchObject({ title: 'Crash', icon: '🎯' })
  })

  it('leaves a named topic its name, and gives one with no emoji a speech bubble when nothing stands out', async () => {
    const { topics, sessions } = await setup()
    const topic = await topics.create({ title: 'Garden' })
    const session = sessions.find((entry) => entry.taskId === topic.taskId)!
    topics.observe(session.id, { kind: 'user', text: 'hello there', seq: 1, at: 0 } as AgentEvent)
    expect(topics.get(topic.id)).toMatchObject({ title: 'Garden', icon: '💬' })
  })

  it('reopens a closed topic as it was, for Undo', async () => {
    const { topics, billing } = await setup()
    const invoice = await ws.createTask({ projectId: billing.id, title: 'Invoice PDFs', mode: 'current' })
    const topic = await topics.create({ title: 'Billing revamp', threadIds: [invoice.id] })
    await topics.close(topic.id, 1234)
    const back = topics.reopen(topic.id)
    expect(back).toMatchObject({ id: topic.id, closedAt: null, threadIds: [invoice.id] })
    expect(topics.list().map((entry) => entry.id)).toEqual([topic.id])
    expect(ws.getTask(topic.taskId).status).not.toBe('archived')
    expect(topics.named('Billing revamp')?.id).toBe(topic.id)
    expect(topics.topicOf(invoice.id)).toBe(topic.id)
    expect(ws.getTask(invoice.id).topic?.id).toBe(topic.id)
    // Reopening an open topic changes nothing.
    expect(topics.reopen(topic.id).closedAt).toBeNull()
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

describe('topic folders', () => {
  it('lists topics in the order the person dragged them, with new ones after, and folders in their order', async () => {
    const { topics } = await setup()
    const first = await topics.create({ title: 'First' })
    const second = await topics.create({ title: 'Second' })
    const work = topics.createFolder('  Work  ')
    const later = topics.createFolder('Later')
    expect(topics.folders()).toEqual([work, later])
    expect(work.title).toBe('Work')

    topics.arrange({
      folderIds: [later.id, work.id],
      topics: [
        { id: second.id, folderId: work.id },
        { id: first.id, folderId: null },
      ],
    })
    const third = await topics.create({ title: 'Third' })
    expect(topics.list().map((topic) => [topic.title, topic.folderId])).toEqual([
      ['Second', work.id],
      ['First', undefined],
      ['Third', undefined],
    ])
    expect(topics.folders().map((folder) => folder.title)).toEqual(['Later', 'Work'])
    expect(third.folderId).toBeUndefined()
  })

  it('makes a folder holding the topics named, and renames it', async () => {
    const { topics } = await setup()
    const billing = await topics.create({ title: 'Billing' })
    const folder = topics.createFolder('Clients', [billing.id])
    expect(topics.get(billing.id).folderId).toBe(folder.id)
    expect(topics.renameFolder(folder.id, 'Customers')).toEqual({ id: folder.id, title: 'Customers' })
    expect(topics.folders()).toEqual([{ id: folder.id, title: 'Customers' }])
  })

  it('moves a deleted folder’s topics back to the top level, still open', async () => {
    const { topics } = await setup()
    const billing = await topics.create({ title: 'Billing' })
    const folder = topics.createFolder('Clients', [billing.id])
    topics.deleteFolder(folder.id)
    expect(topics.folders()).toEqual([])
    expect(topics.open(billing.id)?.folderId).toBeUndefined()
  })

  it('changes nothing when a dragged layout names a folder or topic that is gone', async () => {
    const { topics } = await setup()
    const first = await topics.create({ title: 'First' })
    const second = await topics.create({ title: 'Second' })
    expect(() =>
      topics.arrange({
        folderIds: [],
        topics: [
          { id: second.id, folderId: null },
          { id: first.id, folderId: 'gone' },
        ],
      }),
    ).toThrow('That folder is not on this host.')
    expect(topics.list().map((topic) => topic.title)).toEqual(['First', 'Second'])
  })
})

describe('topics as chats of their own', () => {
  it('stores and checks its instructions, icon, default project and model, and tells its chat', async () => {
    const { topics, billing, shop } = await setup()
    const topic = await topics.create({ title: 'Phone release', projectIds: [billing.id, shop.id] })
    const edited = topics.update(topic.id, {
      instructions: '  This is about the phone release.  ',
      icon: '📱',
      projectIds: [shop.id, billing.id],
      model: { provider: 'codex', model: 'gpt-5.5' },
    })
    expect(edited).toMatchObject({
      instructions: 'This is about the phone release.',
      icon: '📱',
      model: { provider: 'codex', model: 'gpt-5.5' },
    })
    expect(edited.projects[0]).toEqual({ id: shop.id, name: 'Shop' })
    const guidance = topicGuidance(db, topic.taskId)!
    expect(guidance).toContain('This is about the phone release.')
    expect(guidance).toContain('Start threads in Shop by default')
    // Cleared settings read as unset again.
    expect(topics.update(topic.id, { icon: null, instructions: '', model: null })).not.toHaveProperty('icon')
    expect(topics.get(topic.id)).not.toHaveProperty('instructions')
    expect(topics.get(topic.id)).not.toHaveProperty('model')
    expect(() => topics.update(topic.id, { instructions: 'x'.repeat(5000) })).toThrow('too long')
  })

  it('puts its chat on its own model, and back on the main chat’s', async () => {
    const { topics, configured } = await setup()
    const topic = await topics.create({ title: 'Phone release' })
    await topics.applyModel(topics.update(topic.id, { model: { provider: 'codex', model: 'gpt-5.5' } }))
    expect(configured.at(-1)?.settings).toMatchObject({ provider: 'codex', model: 'gpt-5.5' })
    await topics.applyModel(topics.update(topic.id, { model: null }))
    expect(configured.at(-1)?.settings).toMatchObject({
      provider: DEFAULT_AGENT_SETTINGS.provider,
      model: DEFAULT_AGENT_SETTINGS.model,
    })
  })

  it('moves the main chat’s conversation from a message into a new topic, with a line left behind', async () => {
    const { topics, main, sessions, moved } = await setup()
    const session = sessions.find((entry) => entry.taskId === main.taskId)!
    db.prepare(
      "INSERT INTO agent_sessions (id, task_id, provider, cwd, state, created_at) VALUES (?, ?, 'claude-code', '/', 'idle', 1)",
    ).run(session.id, main.taskId)
    const events: AgentEvent[] = [
      { kind: 'user', text: 'What is for lunch?' },
      { kind: 'text', text: 'Soup.' },
      { kind: 'user', text: 'Plan the phone release' },
      { kind: 'text', text: 'Here is a plan.' },
    ]
    events.forEach((event, index) =>
      db
        .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?, ?, ?)')
        .run(session.id, index + 1, JSON.stringify(event)),
    )
    const topic = await topics.fromMessage(session.id, 3, 'Phone release')
    expect(moved).toEqual([{ sessionId: session.id, note: { topicId: topic.id, title: 'Phone release' } }])
    const guidance = topicGuidance(db, topic.taskId)!
    expect(guidance).toContain('Plan the phone release')
    expect(guidance).toContain('Here is a plan.')
    expect(guidance).not.toContain('lunch')
    // Only Everything's own messages move, and only ones it has.
    await expect(topics.fromMessage('s-other', 1, 'Other')).rejects.toThrow('main chat')
    await expect(topics.fromMessage(session.id, 99, 'Nothing')).rejects.toThrow('not in this chat')
  })

  it('never lets Everything, the main chat, be deleted, renamed or archived', async () => {
    const { topics, main } = await setup()
    for (const action of ['delete', 'rename', 'archive'] as const)
      expect(() => guardMainChat(ws, main.taskId, action)).toThrow('main chat')
    // Its topics and other threads are not guarded: a topic closes, and threads come and go.
    const topic = await topics.create({ title: 'Phone release' })
    expect(() => guardMainChat(ws, topic.taskId, 'archive')).not.toThrow()
  })

  it('gives a topic’s chat the same tools as the main chat', async () => {
    const { topics, main } = await setup()
    const topic = await topics.create({ title: 'Phone release' })
    // Tool registration keys on these: Ramu's chat tools on `choreThread === 'chat'`, chat abilities on the task kind.
    expect(choreThread(db, topic.taskId)).toBe(choreThread(db, main.taskId))
    expect(choreThread(db, main.taskId)).toBe('chat')
    expect(ws.getTask(topic.taskId).kind).toBe(ws.getTask(main.taskId).kind)
    expect(ws.getTask(main.taskId).kind).toBe('ramu-chat')
  })
})

async function setupMain() {
  return new RamuChat(ws, fakeAgents().agents as unknown as ConstructorParameters<typeof RamuChat>[1]).ensure()
}
