import { randomUUID } from 'node:crypto'
import {
  DEFAULT_AGENT_SETTINGS,
  NO_PROJECT,
  type TopicChannelBinding,
  type TopicProject,
  type RamuTopic,
  type TopicFolder,
  type TopicLayout,
  type StartedThread,
  type TopicModel,
  type AgentEvent,
  TOPIC_INSTRUCTIONS_MAX,
} from '@ramu/shared/types'
import { isPlaceholderTopicName, suggestTopicEmoji, topicNameFrom } from '@ramu/shared/topicEmoji'
import type { AgentService } from '../agent'
import { transcriptOf } from '../agent/handoff'
import type { Db } from '../db'
import type { Workspace } from '../workspace/workspace'
import { RAMU_CHAT } from '../workspace/ramuFolder'
import type { RamuChat } from './ramuChat'
import { CHAT_SETUP_GUIDE, mainChatGuidance, mainChatSetup } from './chatSetup'
import { TOPIC_SETUP_GUIDE, welcomeKind, type WelcomeKind } from './topicWelcome'

/** The most projects a topic lists; it is about one subject, not a portfolio. */
export const TOPIC_PROJECTS_MAX = 20

interface TopicRow {
  id: string
  task_id: string
  title: string
  projects: string
  created_at: number
  closed_at: number | null
  instructions: string
  icon: string | null
  model: string | null
  carried: string | null
  position: number | null
  folder_id: string | null
  welcomed_at: number | null
}

/** The most of the main chat's conversation Move to a topic carries into the topic's chat. */
export const TOPIC_CARRIED_MAX = 40_000

interface BindingRow {
  channel_id: string
  conversation_id: string
  thread: string
  name: string
  topic_id: string | null
  link: string | null
}

/** Where a chat-app conversation's owner messages go: a topic, or the main chat on purpose. */
export type TopicRoute = { topicId: string | null }

/** The main chat's own setup rules and instructions; null for any other chat. */
function mainChatPrompt(db: Db, taskId: string): string | null {
  const read = <T>(key: string, fallback: T): T => {
    const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
    return row ? (JSON.parse(row.value) as T) : fallback
  }
  if (read<string | null>(RAMU_CHAT, null) !== taskId) return null
  const instructions = mainChatGuidance(mainChatSetup({ getAppState: read }))
  return instructions ? `${CHAT_SETUP_GUIDE}\n${instructions}` : CHAT_SETUP_GUIDE
}

/**
 * The guidance a topic's chat gets beside Ramu's chat guidance: its topic and projects, and that it reports on its own
 * threads only. Null for every other thread.
 */
export function topicGuidance(db: Db, taskId: string): string | null {
  const row = db.prepare('SELECT * FROM ramu_topics WHERE task_id = ?').get(taskId) as TopicRow | undefined
  if (!row) return mainChatPrompt(db, taskId)
  const projects = JSON.parse(row.projects) as TopicProject[]
  const named = (project: TopicProject) => (project.host ? `${project.name} (on ${project.host})` : project.name)
  const listed = projects.length
    ? `Its projects: ${projects.map(named).join(', ')}. Start threads in ${named(projects[0]!)} by default unless the request names another; a thread in another project adds that project to this topic.`
    : 'It has no projects yet; a thread you start in a project adds that project to this topic.'
  const instructions = row.instructions?.trim()
    ? `\nThe person's instructions for this topic:\n<topic-instructions>\n${row.instructions.trim()}\n</topic-instructions>`
    : ''
  const setup = !row.instructions?.trim() || !projects.length ? '\nThis topic is not fully set up yet.' : ''
  const carried = row.carried
    ? `\nThis topic was moved out of Ramu's main chat; the conversation so far:\n<moved-conversation>\n${row.carried}\n</moved-conversation>`
    : ''
  return `This chat is a topic of Ramu's chat, about one subject: "${row.title}". Keep to it. ${listed}
You have every ability of Ramu's chat. When you list threads, check on them or report on them, keep to this topic's own threads: those you started and those moved into it (thread_status shows exactly these). Requests on another topic belong in Ramu's main chat; say so in one line rather than doing them here.
${TOPIC_SETUP_GUIDE}${setup}${instructions}${carried}`
}

/**
 * Topics of Ramu's chat on this host: each is its own chat, made like Ramu's chat, about one topic and any number of
 * projects. Threads it starts, and threads moved into it, are its own; Needs you still collects everything. Closing a
 * topic archives its chat and leaves one line in the main chat; its threads keep running.
 */
export class RamuTopics {
  /** Told about each new topic and the chat session that asked for it, so a linked chat app can open a thread for it. */
  created: ((topic: RamuTopic, sourceSessionId: string | null) => void) | null = null
  /**
   * Told about each new topic that gets a first message from its chat, once: the host starts that turn. Absent, topics
   * open empty as before.
   */
  welcome: ((topic: RamuTopic, kind: WelcomeKind) => void) | null = null

  constructor(
    private readonly db: Db,
    private readonly workspace: Pick<
      Workspace,
      'createTask' | 'getTask' | 'agentScope' | 'setArchived' | 'renameTask' | 'listProjects'
    >,
    private readonly agents: Pick<
      AgentService,
      'get' | 'list' | 'openIdle' | 'threadsStarted' | 'topicClosed' | 'topicMoved' | 'configure'
    >,
    private readonly chat: Pick<RamuChat, 'ensure'>,
    private readonly changed: () => void,
  ) {}

  list(includeClosed = false): RamuTopic[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ramu_topics ${includeClosed ? '' : 'WHERE closed_at IS NULL'} ORDER BY position IS NULL, position, created_at, rowid`,
      )
      .all() as unknown as TopicRow[]
    return rows.map((row) => this.toTopic(row))
  }

  get(id: string): RamuTopic {
    return this.toTopic(this.row(id))
  }

  /** The folders of Ramu's list, in the person's order. */
  folders(): TopicFolder[] {
    return (
      this.db.prepare('SELECT id, title FROM ramu_topic_folders ORDER BY position, created_at').all() as unknown as {
        id: string
        title: string
      }[]
    ).map((row) => ({ id: row.id, title: row.title }))
  }

  /** Makes a folder at the end of the list, and puts the topics named in it. */
  createFolder(title: string, topicIds: string[] = []): TopicFolder {
    const name = title.trim()
    if (!name) throw new Error('Name the folder.')
    const id = randomUUID()
    const last = this.db.prepare('SELECT MAX(position) AS last FROM ramu_topic_folders').get() as {
      last: number | null
    }
    this.db
      .prepare('INSERT INTO ramu_topic_folders (id, title, position, created_at) VALUES (?, ?, ?, ?)')
      .run(id, name, (last.last ?? -1) + 1, Date.now())
    for (const topicId of topicIds) {
      this.row(topicId)
      this.db.prepare('UPDATE ramu_topics SET folder_id = ? WHERE id = ?').run(id, topicId)
    }
    this.changed()
    return { id, title: name }
  }

  renameFolder(id: string, title: string): TopicFolder {
    const name = title.trim()
    if (!name) throw new Error('Name the folder.')
    this.folderRow(id)
    this.db.prepare('UPDATE ramu_topic_folders SET title = ? WHERE id = ?').run(name, id)
    this.changed()
    return { id, title: name }
  }

  /** Removes a folder; its topics stay open and move back to the top level, where they were in the list. */
  deleteFolder(id: string): void {
    this.folderRow(id)
    this.db.prepare('UPDATE ramu_topics SET folder_id = NULL WHERE folder_id = ?').run(id)
    this.db.prepare('DELETE FROM ramu_topic_folders WHERE id = ?').run(id)
    this.changed()
  }

  /**
   * Saves how the person arranged the list by dragging: the folders' order, and each named topic's order and folder.
   * Every id is checked first, so a stale layout changes nothing.
   */
  arrange(layout: TopicLayout): void {
    for (const id of layout.folderIds) this.folderRow(id)
    for (const topic of layout.topics) {
      this.row(topic.id)
      if (topic.folderId) this.folderRow(topic.folderId)
    }
    layout.folderIds.forEach((id, position) =>
      this.db.prepare('UPDATE ramu_topic_folders SET position = ? WHERE id = ?').run(position, id),
    )
    layout.topics.forEach((topic, position) =>
      this.db
        .prepare('UPDATE ramu_topics SET position = ?, folder_id = ? WHERE id = ?')
        .run(position, topic.folderId, topic.id),
    )
    this.changed()
  }

  /** The open topic with this title, compared without case, for a `<topic>:` prefix in a chat app. */
  named(title: string): RamuTopic | null {
    const row = this.db
      .prepare('SELECT * FROM ramu_topics WHERE closed_at IS NULL AND lower(title) = lower(?) ORDER BY created_at')
      .get(title.trim()) as TopicRow | undefined
    return row ? this.toTopic(row) : null
  }

  /** An open topic by id, or null once it is closed or gone. */
  open(id: string): RamuTopic | null {
    const row = this.db.prepare('SELECT * FROM ramu_topics WHERE id = ? AND closed_at IS NULL').get(id) as
      TopicRow | undefined
    return row ? this.toTopic(row) : null
  }

  /**
   * The chat a thread belongs to: the open topic it was started in, linked to or moved into, or null for the main chat.
   * Every thread belongs to one; one with no topic, or whose topic was closed or deleted, is the main chat's.
   */
  topicOf(taskId: string): string | null {
    const row = this.db
      .prepare(
        'SELECT m.topic_id FROM ramu_topic_threads m JOIN ramu_topics f ON f.id = m.topic_id WHERE m.task_id = ? AND f.closed_at IS NULL',
      )
      .get(taskId) as { topic_id: string } | undefined
    return row?.topic_id ?? null
  }

  /**
   * Puts a thread the person started in its chat: a topic (whose projects gain the thread's), or the main chat with
   * null. Only the link: no card shows in the chat and its reports do not go there, until the chat's agent acts on it.
   */
  link(taskId: string, topicId: string | null): void {
    const task = this.workspace.getTask(taskId)
    if (task.kind === 'ramu-chat') throw new Error('Ramu’s chat and its topics are not in a topic.')
    if (!topicId) {
      this.db.prepare('DELETE FROM ramu_topic_threads WHERE task_id = ?').run(taskId)
      this.changed()
      return
    }
    if (!this.open(topicId)) throw new Error('That topic is closed or gone.')
    this.db
      .prepare(
        'INSERT INTO ramu_topic_threads (task_id, topic_id, moved_at) VALUES (?, ?, ?) ON CONFLICT(task_id) DO UPDATE SET topic_id=excluded.topic_id, moved_at=excluded.moved_at',
      )
      .run(taskId, topicId, Date.now())
    if (task.projectId !== NO_PROJECT) this.addProjects(topicId, [task.projectId])
    this.changed()
  }

  /**
   * A topic's first message gives it an emoji when the person has chosen none, and a name when it still has the one
   * + New topic gave it. Either can be changed afterwards.
   */
  observe(sessionId: string, event: AgentEvent): void {
    // Ramu's own first message is not the person naming the subject.
    if (event.kind !== 'user' || event.agentId || !event.text.trim() || event.from?.kind === 'ramu') return
    let taskId: string
    try {
      taskId = this.agents.get(sessionId).taskId
    } catch {
      return
    }
    const topic = this.byChat(taskId)
    if (!topic || topic.closedAt) return
    const change: { icon?: string; title?: string } = {}
    if (!topic.icon) change.icon = suggestTopicEmoji(event.text)
    if (isPlaceholderTopicName(topic.title)) {
      const title = topicNameFrom(event.text)
      if (title && !this.named(title)) change.title = title
    }
    if (change.icon || change.title) this.update(topic.id, change)
  }

  /** The topic whose own chat this is. */
  byChat(taskId: string): RamuTopic | null {
    const row = this.db.prepare('SELECT * FROM ramu_topics WHERE task_id = ?').get(taskId) as TopicRow | undefined
    return row ? this.toTopic(row) : null
  }

  /**
   * Makes a topic: its own chat with no project, working in the Ramu folder like Ramu's chat, on the model the main chat
   * runs on. Threads named in `threadIds` move into it, and their cards show there.
   */
  async create(
    input: {
      title: string
      projectIds?: string[]
      projects?: TopicProject[]
      threadIds?: string[]
      /** The main chat's conversation Move to a topic carries into this topic's chat. */
      carried?: string
      /** What its chat is told about the subject from the start. */
      instructions?: string
    },
    sourceSessionId: string | null = null,
    /** Off for a group's own topic, which needs no thread opened for it in a chat app. */
    announce = true,
  ): Promise<RamuTopic> {
    const title = input.title.trim()
    if (!title) throw new Error('Name the topic.')
    const instructions = input.instructions?.trim() ?? ''
    if (instructions.length > TOPIC_INSTRUCTIONS_MAX) throw new Error('Those instructions are too long.')
    if (this.named(title)) throw new Error(`A topic named “${title}” is already open.`)
    const projects = this.projectsOf(input.projectIds ?? [], input.projects ?? [])
    const task = await this.workspace.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
    // A manual title: automatic titling never renames a topic after its first message.
    this.workspace.renameTask(task.id, title)
    const id = randomUUID()
    this.db
      .prepare(
        'INSERT INTO ramu_topics (id, task_id, title, projects, created_at, carried, instructions) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        task.id,
        title,
        JSON.stringify(projects),
        Date.now(),
        input.carried ? input.carried.slice(-TOPIC_CARRIED_MAX) : null,
        instructions,
      )
    const main = await this.chat.ensure()
    const settings = this.agents.list(main.taskId).at(-1)?.settings ?? DEFAULT_AGENT_SETTINGS
    this.agents.openIdle(task.id, this.workspace.agentScope(task.id), settings)
    if (input.threadIds?.length) this.move(input.threadIds, id)
    const topic = this.get(id)
    this.changed()
    if (announce) this.created?.(topic, sourceSessionId)
    // Only here, at creation, and marked first: reopening, syncing or restoring a topic never makes a second one.
    const kind = announce && this.welcome ? welcomeKind(topic, !!input.carried) : null
    if (kind && this.markWelcomed(id)) this.welcome?.(topic, kind)
    return topic
  }

  /** Claims a topic's first message; false when it was already started. */
  private markWelcomed(id: string): boolean {
    return (
      this.db.prepare('UPDATE ramu_topics SET welcomed_at = ? WHERE id = ? AND welcomed_at IS NULL').run(Date.now(), id)
        .changes > 0
    )
  }

  /**
   * Moves threads into a topic, or back to the main chat with null. Their cards show in the topic they move to; the
   * main chat keeps a line saying where each went.
   */
  move(taskIds: string[], topicId: string | null): RamuTopic | null {
    const topic = topicId ? this.open(topicId) : null
    if (topicId && !topic) throw new Error('That topic is closed or gone.')
    const moved: StartedThread[] = []
    const projectIds: string[] = []
    for (const taskId of new Set(taskIds)) {
      const task = this.workspace.getTask(taskId)
      if (task.kind === 'ramu-chat') throw new Error('Ramu’s chat and its topics cannot move into a topic.')
      if (!topicId) {
        this.db.prepare('DELETE FROM ramu_topic_threads WHERE task_id = ?').run(taskId)
        continue
      }
      if (this.topicOf(taskId) === topicId) continue
      this.db
        .prepare(
          'INSERT INTO ramu_topic_threads (task_id, topic_id, moved_at) VALUES (?, ?, ?) ON CONFLICT(task_id) DO UPDATE SET topic_id=excluded.topic_id, moved_at=excluded.moved_at',
        )
        .run(taskId, topicId, Date.now())
      const project = this.workspace.listProjects().find((entry) => entry.id === task.projectId)
      moved.push({ taskId, title: task.title, projectName: project?.name ?? '' })
      if (task.projectId !== NO_PROJECT) projectIds.push(task.projectId)
    }
    if (topic && moved.length) {
      const session = this.agents.list(topic.taskId).at(-1)
      if (session) this.agents.threadsStarted(session.id, moved)
      this.addProjects(topic.id, projectIds)
    }
    this.changed()
    return topicId ? this.get(topicId) : null
  }

  /**
   * A thread a topic's chat started is the topic's own, and its project joins the topic's projects. A thread started by
   * another thread belongs to that thread's chat.
   */
  threadStarted(sourceTaskId: string | null, taskId: string, project: { id: string; name?: string; host?: string }) {
    if (!sourceTaskId) return
    const inherited = this.byChat(sourceTaskId) ? null : this.topicOf(sourceTaskId)
    const topic = this.byChat(sourceTaskId) ?? (inherited ? this.get(inherited) : null)
    if (!topic || topic.closedAt) return
    if (!project.host)
      this.db
        .prepare('INSERT OR IGNORE INTO ramu_topic_threads (task_id, topic_id, moved_at) VALUES (?, ?, ?)')
        .run(taskId, topic.id, Date.now())
    if (project.host) this.addRemoteProject(topic.id, { id: project.id, name: project.name ?? '', host: project.host })
    else if (project.id !== NO_PROJECT) this.addProjects(topic.id, [project.id])
    this.changed()
  }

  /**
   * Changes a topic's settings: its name (its chat is renamed with it), projects (the first is its default),
   * instructions, icon, or model (null: the main chat's again); `applyModel` then puts its chat on that model.
   */
  update(
    id: string,
    change: {
      title?: string
      projectIds?: string[]
      projects?: TopicProject[]
      instructions?: string
      icon?: string | null
      model?: TopicModel | null
    },
  ): RamuTopic {
    const topic = this.get(id)
    if (change.title !== undefined) {
      const title = change.title.trim()
      if (!title) throw new Error('Name the topic.')
      const same = this.named(title)
      if (same && same.id !== id) throw new Error(`A topic named “${title}” is already open.`)
      this.db.prepare('UPDATE ramu_topics SET title = ? WHERE id = ?').run(title, id)
      this.workspace.renameTask(topic.taskId, title)
    }
    if (change.projectIds !== undefined || change.projects !== undefined) {
      const projects = this.projectsOf(change.projectIds ?? [], change.projects ?? [])
      this.db.prepare('UPDATE ramu_topics SET projects = ? WHERE id = ?').run(JSON.stringify(projects), id)
    }
    if (change.instructions !== undefined) {
      if (change.instructions.length > TOPIC_INSTRUCTIONS_MAX) throw new Error('Those instructions are too long.')
      this.db.prepare('UPDATE ramu_topics SET instructions = ? WHERE id = ?').run(change.instructions.trim(), id)
    }
    if (change.icon !== undefined)
      this.db.prepare('UPDATE ramu_topics SET icon = ? WHERE id = ?').run(change.icon?.trim() || null, id)
    if (change.model !== undefined) {
      this.db
        .prepare('UPDATE ramu_topics SET model = ? WHERE id = ?')
        .run(change.model ? JSON.stringify(change.model) : null, id)
    }
    this.changed()
    return this.get(id)
  }

  /**
   * **Move to a topic** from a message in Ramu's main chat: a new topic whose chat is given the conversation from that
   * message on, and a line in the main chat that links to it.
   */
  async fromMessage(sessionId: string, seq: number, title: string): Promise<RamuTopic> {
    const main = await this.chat.ensure()
    const session = this.agents.list(main.taskId).find((entry) => entry.id === sessionId)
    if (!session) throw new Error('Only a message in Ramu’s main chat moves to a topic.')
    const events = (
      this.db
        .prepare('SELECT event FROM agent_events WHERE session_id = ? AND seq >= ? ORDER BY seq')
        .all(sessionId, seq) as { event: string }[]
    ).map((row) => JSON.parse(row.event) as AgentEvent)
    if (!events.some((event) => event.kind === 'user' || event.kind === 'text'))
      throw new Error('That message is not in this chat.')
    const topic = await this.create({ title, carried: transcriptOf(events) }, sessionId)
    this.agents.topicMoved(sessionId, { topicId: topic.id, title: topic.title })
    return topic
  }

  /** Puts a topic's chat on its own model, or on the main chat's when it has none. */
  async applyModel(topic: RamuTopic): Promise<void> {
    const session = this.agents.list(topic.taskId).at(-1)
    if (!session) return
    const main = await this.chat.ensure()
    const base = this.agents.list(main.taskId).at(-1)?.settings ?? DEFAULT_AGENT_SETTINGS
    const model = topic.model ?? { provider: base.provider, model: base.model }
    if (session.settings.provider === model.provider && session.settings.model === model.model) return
    await this.agents.configure(session.id, {
      ...session.settings,
      provider: model.provider,
      model: model.model,
      ...(model.provider === session.settings.provider ? {} : { accountId: undefined }),
    })
  }

  /**
   * Closes a topic: its chat is archived and the main chat gets one line built from the topic's threads, with no turn of
   * the chat. Its threads keep running and belong to the main chat while it is closed (`topicOf`); reopening it brings
   * them back.
   */
  async close(id: string, now = Date.now()): Promise<RamuTopic> {
    const topic = this.get(id)
    if (topic.closedAt) return topic
    this.db.prepare('UPDATE ramu_topics SET closed_at = ? WHERE id = ?').run(now, id)
    this.workspace.setArchived(topic.taskId, true)
    const main = await this.chat.ensure()
    const session = this.agents.list(main.taskId).at(-1)
    if (session)
      this.agents.topicClosed(session.id, {
        title: topic.title,
        threads: topic.threadIds.flatMap((taskId) => {
          try {
            const task = this.workspace.getTask(taskId)
            return [{ title: task.title, status: task.status }]
          } catch {
            return []
          }
        }),
      })
    this.changed()
    return this.get(id)
  }

  /** Undoes `close`: the topic lists again with its chat, its threads and its place as they were. */
  reopen(id: string): RamuTopic {
    const topic = this.get(id)
    if (!topic.closedAt) return topic
    this.db.prepare('UPDATE ramu_topics SET closed_at = NULL WHERE id = ?').run(id)
    this.workspace.setArchived(topic.taskId, false)
    this.changed()
    return this.get(id)
  }

  /** The threads a topic lists and reports on: those it started and those moved into it. */
  threadIds(topicId: string): string[] {
    return (
      this.db
        .prepare('SELECT task_id FROM ramu_topic_threads WHERE topic_id = ? ORDER BY moved_at, rowid')
        .all(topicId) as { task_id: string }[]
    ).map((row) => row.task_id)
  }

  /** Where a chat-app conversation was bound: to a topic, to the main chat on purpose (null), or nowhere (undefined). */
  bound(channelId: string, conversationId: string, thread = ''): TopicRoute | undefined {
    const row = this.db
      .prepare('SELECT topic_id FROM ramu_topic_channels WHERE channel_id = ? AND conversation_id = ? AND thread = ?')
      .get(channelId, conversationId, thread) as { topic_id: string | null } | undefined
    return row ? { topicId: row.topic_id } : undefined
  }

  /**
   * Binds a chat-app thread, topic or group to a topic, or to the main chat with null, which is kept so a group sent to
   * the main chat does not get a topic again.
   */
  bind(binding: TopicChannelBinding, topicId: string | null): void {
    if (topicId) this.get(topicId)
    this.db
      .prepare(
        `INSERT INTO ramu_topic_channels (channel_id, conversation_id, thread, name, topic_id, link, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(channel_id, conversation_id, thread) DO UPDATE SET topic_id=excluded.topic_id, name=excluded.name, link=COALESCE(excluded.link, link)`,
      )
      .run(
        binding.channelId,
        binding.conversationId,
        binding.thread,
        binding.name,
        topicId,
        binding.link ?? null,
        Date.now(),
      )
    this.changed()
  }

  /**
   * **Send this group to…** another topic, so several groups share one, or **Send to main chat** with null; only a
   * conversation already bound can be sent elsewhere.
   */
  rebind(key: { channelId: string; conversationId: string; thread: string }, topicId: string | null): void {
    const row = this.db
      .prepare('SELECT name FROM ramu_topic_channels WHERE channel_id = ? AND conversation_id = ? AND thread = ?')
      .get(key.channelId, key.conversationId, key.thread) as { name: string } | undefined
    if (!row) throw new Error('That conversation is not bound to a topic.')
    if (topicId && !this.open(topicId)) throw new Error('That topic is closed or gone.')
    this.bind({ ...key, name: row.name }, topicId)
  }

  /** A group's own topic, made and bound the first time its owner writes there, named after the group. */
  async groupTopic(channelId: string, conversation: { id: string; name: string }): Promise<string | null> {
    const route = this.bound(channelId, conversation.id)
    if (route) return route.topicId && this.open(route.topicId) ? route.topicId : null
    const title = this.freeTitle(conversation.name || 'Group')
    const topic = await this.create({ title }, null, false)
    this.bind({ channelId, conversationId: conversation.id, thread: '', name: conversation.name }, topic.id)
    return topic.id
  }

  /** A thread a Can ask sender started in a group with its own topic is listed under that topic for the owner. */
  adopt(taskId: string, topicId: string): void {
    if (!this.open(topicId)) return
    this.db
      .prepare('INSERT OR IGNORE INTO ramu_topic_threads (task_id, topic_id, moved_at) VALUES (?, ?, ?)')
      .run(taskId, topicId, Date.now())
    this.changed()
  }

  private freeTitle(base: string): string {
    let title = base.trim().slice(0, 80) || 'Group'
    for (let n = 2; this.named(title); n++) title = `${base} ${n}`
    return title
  }

  private addProjects(topicId: string, projectIds: string[]) {
    const topic = this.get(topicId)
    const fresh = projectIds.filter((id) => !topic.projects.some((project) => !project.host && project.id === id))
    if (!fresh.length) return
    const projects = [...topic.projects, ...this.projectsOf(fresh, [])].slice(0, TOPIC_PROJECTS_MAX)
    this.db.prepare('UPDATE ramu_topics SET projects = ? WHERE id = ?').run(JSON.stringify(projects), topicId)
  }

  private addRemoteProject(topicId: string, project: TopicProject) {
    const topic = this.get(topicId)
    if (topic.projects.some((entry) => entry.host === project.host && entry.name === project.name)) return
    const projects = [...topic.projects, project].slice(0, TOPIC_PROJECTS_MAX)
    this.db.prepare('UPDATE ramu_topics SET projects = ? WHERE id = ?').run(JSON.stringify(projects), topicId)
  }

  /** This host's projects by id, checked, with projects on linked hosts as given. */
  private projectsOf(ids: string[], remote: TopicProject[]): TopicProject[] {
    const known = this.workspace.listProjects()
    const local = [...new Set(ids)].map((id) => {
      const project = known.find((entry) => entry.id === id)
      if (!project || id === NO_PROJECT) throw new Error('That project is not on this host.')
      return { id, name: project.name }
    })
    return [...local, ...remote.filter((project) => project.host)].slice(0, TOPIC_PROJECTS_MAX)
  }

  private row(id: string): TopicRow {
    const row = this.db.prepare('SELECT * FROM ramu_topics WHERE id = ?').get(id) as TopicRow | undefined
    if (!row) throw new Error('That topic is not on this host.')
    return row
  }

  private folderRow(id: string): void {
    if (!this.db.prepare('SELECT 1 FROM ramu_topic_folders WHERE id = ?').get(id))
      throw new Error('That folder is not on this host.')
  }

  private toTopic(row: TopicRow): RamuTopic {
    const channels = this.db
      .prepare('SELECT * FROM ramu_topic_channels WHERE topic_id = ? ORDER BY created_at')
      .all(row.id) as unknown as BindingRow[]
    return {
      id: row.id,
      taskId: row.task_id,
      title: row.title,
      projects: JSON.parse(row.projects) as TopicProject[],
      createdAt: row.created_at,
      closedAt: row.closed_at,
      ...(row.instructions ? { instructions: row.instructions } : {}),
      ...(row.icon ? { icon: row.icon } : {}),
      ...(row.model ? { model: JSON.parse(row.model) as TopicModel } : {}),
      ...(row.folder_id ? { folderId: row.folder_id } : {}),
      threadIds: this.threadIds(row.id),
      channels: channels.map((binding) => ({
        channelId: binding.channel_id,
        conversationId: binding.conversation_id,
        thread: binding.thread,
        name: binding.name,
        ...(binding.link ? { link: binding.link } : {}),
      })),
    }
  }
}
