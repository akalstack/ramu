import {
  NO_PROJECT,
  type ActionPlace,
  type AgentEvent,
  type AgentSessionInfo,
  type MessageOrigin,
} from '@ramu/shared/types'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { LiveCard } from '@ramu/shared/types/deploy'
import { latestSurfaces, type InlineSurface, type InlineUiActionEvent } from '@ramu/shared/chat/inlineUi'
import type { AgentService } from '../../agent'
import type { Db } from '../../db'
import type { Workspace } from '../../workspace/workspace'
import type { RamuChat } from '../../background/ramuChat'
import type { RamuTopics } from '../../background/ramuTopics'
import { markReadOnly } from '../../agent/readOnlyThreads'
import { readInputSummaries } from '../../agent/inputSummaries'
import { markChannelThread } from '../../workspace/channelThreads'
import { threadOutcome, type ThreadOutcome } from '../../background/threadOutcome'

type Invoke = (method: string, args: unknown[]) => Promise<unknown>

/**
 * Topics as a channel routes to them, by stored bindings only: a thread or forum topic Ramu opened for a topic, a group
 * with its own topic, or a group sent back to the main chat.
 */
export type ChannelTopics = Pick<RamuTopics, 'bound' | 'groupTopic' | 'bind' | 'open' | 'named'>

/** What a channel needs from the rest of the host: Ramu's chat, read-only threads, costs and Needs you. */
export interface ChannelHost {
  /** Sends a message to Ramu's chat, or to one of its topics; its answer is that chat's latest reply after `after`. */
  toChat(text: string, origin: MessageOrigin, topicId?: string): Promise<{ sessionId: string; after: number }>
  /**
   * Starts a read-only thread with no project, as a Can ask sender's request runs, listed under its channel in Work and,
   * from a group with its own topic, under that topic.
   */
  readOnlyThread(
    title: string,
    brief: string,
    channel: { id: string; name: string },
    topicId?: string,
  ): Promise<{ taskId: string; sessionId: string }>
  /** Topics owner messages may go to; absent on a host without them. */
  topics?: ChannelTopics
  /** Sends a message on to a thread already working, such as an edit of its request; its answer comes after `after`. */
  toThread(sessionId: string, text: string, origin: MessageOrigin): Promise<{ after: number }>
  /** Takes back a channel message still waiting in a thread's queue, found by what the sender wrote; false once sent. */
  withdraw(sessionId: string, detail: string): boolean
  /** Stops a thread's turn, as **Stop** in the app does. */
  stop(sessionId: string): Promise<void>
  /** Threads on this host that a turn of this thread started after `after`. */
  startedThreads(sessionId: string, after: number): { sessionId: string; title: string }[]
  /**
   * Whether the message reached the thread and how its turn came out, with its latest reply since then and the cards it
   * showed, which the channel writes out from the same data the app draws them from.
   */
  progress(
    sessionId: string,
    after: number,
  ): {
    delivered: boolean
    status: ThreadOutcome
    reply: string | null
    cards?: LiveCard[]
    /** Inline cards the turn showed or changed, at their newest version. */
    surfaces?: InlineSurface[]
  }
  /** The thread's waiting `request_action` question, which a chat app can answer with Done or I can't. */
  actionRequest?(sessionId: string): ChannelActionRequest | null
  /** Answers that question as the app's Done or I can't does. */
  answerAction?(sessionId: string, requestId: string, answers: Record<string, string>): void
  /** A button or row the owner pressed on an inline card in a chat app, sent to the thread as a press in the app is. */
  pressCard(sessionId: string, action: InlineUiActionEvent): Promise<{ after: number }>
  /** What those threads used since `since`, in US dollars at API prices. */
  spentUsd(sessionIds: string[], since: number): number
  /** Puts an item in Needs you; without a thread it opens Ramu's chat. */
  needsOwner(item: { id: string; taskId?: string; title: string; body: string }): Promise<void>
  resolved(id: string): void
  /** A thread's title, for a notice about it in the owner's direct messages. */
  threadTitle?(taskId: string): string | null
  /** **Fix it** on a notice: whether the notice under this id has a fix, and starting it. */
  canFix?(noticeId: string): boolean
  fix?(noticeId: string): Promise<void>
}

/** What a thread asks the person to do outside the chat app, with the one-tap answers it takes. */
export interface ChannelActionRequest {
  requestId: string
  task: string
  key: string
  open: ActionPlace
  options: string[]
}

/** The host side of channels, through the same services a person's messages and threads use. */
export class ChatBridge implements ChannelHost {
  /** **Fix it** on notices, set once the host's fixes exist. */
  fixes: { can(id: string): boolean; fix(id: string): Promise<unknown> } | null = null

  constructor(
    private readonly db: Db,
    private readonly workspace: Workspace,
    private readonly agents: AgentService,
    private readonly chat: RamuChat,
    private readonly invoke: Invoke,
    private readonly notices: { raise(notice: NeedsYouNotice): void; dismiss(id: string): void },
    private readonly meter: (sessions: string[], since: number) => number,
    readonly topics?: RamuTopics,
  ) {}

  async toChat(text: string, origin: MessageOrigin, topicId?: string) {
    const topic = topicId ? this.topics?.open(topicId) : null
    const taskId = topic ? topic.taskId : (await this.chat.ensure()).taskId
    this.workspace.setDone(taskId, false)
    const session = this.agents.list(taskId).at(-1)
    if (!session) {
      const started = (await this.invoke('agent.start', [taskId, text])) as AgentSessionInfo
      return { sessionId: started.id, after: 0 }
    }
    await this.chat.rollIfDue(session.id)
    const after = this.revision(session.id)
    // The owner's own request: it may start a turn like a message typed in the app, but keeps where it came from.
    await this.agents.submit(session.id, text, 'queue', [], undefined, true, origin)
    return { sessionId: session.id, after }
  }

  async readOnlyThread(title: string, brief: string, channel: { id: string; name: string }, topicId?: string) {
    const task = await this.workspace.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
    markReadOnly(this.db, task.id)
    markChannelThread(this.db, task.id, channel)
    if (topicId) this.topics?.adopt(task.id, topicId)
    const session = (await this.invoke('agent.start', [task.id, brief])) as AgentSessionInfo
    return { taskId: task.id, sessionId: session.id }
  }

  async toThread(sessionId: string, text: string, origin: MessageOrigin) {
    const after = this.revision(sessionId)
    await this.agents.submit(sessionId, text, 'queue', [], undefined, false, origin)
    return { after }
  }

  withdraw(sessionId: string, detail: string): boolean {
    const waiting = this.agents
      .queued(sessionId)
      .find((message) => message.from?.kind === 'channel-message' && message.from.detail === detail)
    if (!waiting) return false
    try {
      this.agents.removeQueued(sessionId, waiting.id)
      return true
    } catch {
      // It was sent to the agent meanwhile.
      return false
    }
  }

  async stop(sessionId: string) {
    await this.invoke('agent.interrupt', [sessionId])
  }

  startedThreads(sessionId: string, after: number) {
    const rows = this.db
      .prepare(
        "SELECT event FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'threads-started' ORDER BY seq",
      )
      .all(sessionId, after) as { event: string }[]
    return rows.flatMap((row) => {
      const event = JSON.parse(row.event) as Extract<AgentEvent, { kind: 'threads-started' }>
      return event.threads.flatMap((thread) => {
        const session = thread.host || thread.error ? undefined : this.agents.list(thread.taskId).at(-1)
        return session ? [{ sessionId: session.id, title: thread.title }] : []
      })
    })
  }

  progress(sessionId: string, after: number) {
    const delivered = Boolean(
      this.db
        .prepare(
          "SELECT 1 FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'user' LIMIT 1",
        )
        .get(sessionId, after),
    )
    const row = this.db
      .prepare(
        "SELECT json_extract(event, '$.text') AS text FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'text' AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId, after) as { text: string | null } | undefined
    const cards = (
      this.db
        .prepare(
          "SELECT json_extract(event, '$.card') AS card FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'live' ORDER BY seq",
        )
        .all(sessionId, after) as { card: string }[]
    ).map((entry) => JSON.parse(entry.card) as LiveCard)
    const surfaces = [
      ...latestSurfaces(
        (
          this.db
            .prepare(
              "SELECT event FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'inline-ui' ORDER BY seq",
            )
            .all(sessionId, after) as { event: string }[]
        ).map((entry) => JSON.parse(entry.event) as AgentEvent),
      ).values(),
    ].filter((surface) => !surface.deleted)
    return {
      delivered,
      status: threadOutcome(this.db, this.agents, sessionId).status,
      reply: row?.text?.trim() || null,
      ...(cards.length ? { cards } : {}),
      ...(surfaces.length ? { surfaces } : {}),
    }
  }

  actionRequest(sessionId: string): ChannelActionRequest | null {
    const summary = readInputSummaries(this.db, this.agents.get(sessionId).taskId).get(sessionId)
    const request = summary?.requests.find((entry) => entry.open && entry.choices)
    if (!request?.open || !request.choices) return null
    return {
      requestId: request.requestId,
      task: request.title,
      key: request.choices.key,
      open: request.open,
      options: request.choices.options,
    }
  }

  answerAction(sessionId: string, requestId: string, answers: Record<string, string>) {
    this.agents.replyQuestion(sessionId, requestId, answers)
  }

  async pressCard(sessionId: string, action: InlineUiActionEvent) {
    const after = this.revision(sessionId)
    this.workspace.setDone(this.agents.get(sessionId).taskId, false)
    await this.agents.inlineUiAction(sessionId, action)
    return { after }
  }

  spentUsd(sessionIds: string[], since: number) {
    return sessionIds.length ? this.meter(sessionIds, since) : 0
  }

  async needsOwner(item: { id: string; taskId?: string; title: string; body: string }) {
    const taskId = item.taskId ?? (await this.chat.ensure()).taskId
    const sessionId = this.agents.list(taskId).at(-1)?.id ?? ''
    this.notices.raise({
      id: item.id,
      taskId,
      sessionId,
      kind: 'input',
      title: item.title,
      body: item.body,
      at: Date.now(),
    })
  }

  resolved(id: string) {
    this.notices.dismiss(id)
  }

  threadTitle(taskId: string): string | null {
    try {
      return this.workspace.getTask(taskId).title
    } catch {
      return null
    }
  }

  canFix(noticeId: string): boolean {
    return this.fixes?.can(noticeId) ?? false
  }

  async fix(noticeId: string): Promise<void> {
    if (!this.fixes) throw new Error('Fix it is not ready yet.')
    await this.fixes.fix(noticeId)
  }

  private revision(sessionId: string): number {
    const row = this.db.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?').get(sessionId) as
      { seq: number | null } | undefined
    return row?.seq ?? 0
  }
}
