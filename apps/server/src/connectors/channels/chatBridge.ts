import { NO_PROJECT, type AgentSessionInfo, type MessageOrigin } from '@ramu/shared/types'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { LiveCard } from '@ramu/shared/types/deploy'
import type { AgentService } from '../../agent'
import type { Db } from '../../db'
import type { Workspace } from '../../workspace/workspace'
import type { RamuChat } from '../../background/ramuChat'
import { markReadOnly } from '../../agent/readOnlyThreads'
import { threadOutcome, type ThreadOutcome } from '../../background/threadOutcome'

type Invoke = (method: string, args: unknown[]) => Promise<unknown>

/** What a channel needs from the rest of the host: Ramu's chat, read-only threads, costs and Needs you. */
export interface ChannelHost {
  /** Sends a message to Ramu's chat; its answer is the chat's latest reply after `after`. */
  toChat(text: string, origin: MessageOrigin): Promise<{ sessionId: string; after: number }>
  /** Starts a read-only thread with no project, as a Can ask sender's request runs. */
  readOnlyThread(title: string, brief: string): Promise<{ taskId: string; sessionId: string }>
  /**
   * Whether the message reached the thread and how its turn came out, with its latest reply since then and the cards it
   * showed, which the channel writes out from the same data the app draws them from.
   */
  progress(
    sessionId: string,
    after: number,
  ): { delivered: boolean; status: ThreadOutcome; reply: string | null; cards?: LiveCard[] }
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
  ) {}

  async toChat(text: string, origin: MessageOrigin) {
    const { taskId } = await this.chat.ensure()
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

  async readOnlyThread(title: string, brief: string) {
    const task = await this.workspace.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
    markReadOnly(this.db, task.id)
    const session = (await this.invoke('agent.start', [task.id, brief])) as AgentSessionInfo
    return { taskId: task.id, sessionId: session.id }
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
    return {
      delivered,
      status: threadOutcome(this.db, this.agents, sessionId).status,
      reply: row?.text?.trim() || null,
      ...(cards.length ? { cards } : {}),
    }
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
