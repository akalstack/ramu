import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type RamuChatCleared, type RamuChatInfo } from '@ramu/shared/types'
import { REUSE_CONTEXT_PERCENT } from '@ramu/shared/threadReuse'
import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'
import { RAMU_CHAT } from '../workspace/ramuFolder'
import { mainChatName, mainChatSetup } from './chatSetup'

const BUSY = ['starting', 'running', 'needs-input']
/** Where the newest clear of a chat put its conversation, for Undo. */
const clearedKey = (taskId: string) => `chat-cleared:${taskId}`

/**
 * Refuses removing, renaming or archiving Ramu's main chat: it is the one chat that sees every topic and
 * thread, so it is always there. Its topics are removed by closing them.
 */
export function guardMainChat(
  workspace: Pick<Workspace, 'getAppState'>,
  taskId: string,
  action: 'delete' | 'rename' | 'archive',
): void {
  if (workspace.getAppState<string | null>(RAMU_CHAT, null) !== taskId) return
  const verb = action === 'delete' ? 'deleted' : action === 'rename' ? 'renamed' : 'archived'
  throw new Error(`Ramu’s main chat cannot be ${verb}.`)
}

/**
 * Ramu's chat: one long-lived thread with no project on each host, working in the Ramu folder itself. Its id is kept in
 * app state, so the same chat opens from every device; a deleted chat is made again the next time it is asked for.
 * Behind the one chat, provider sessions roll over: a session that began on an earlier day, or whose context is as full
 * as a thread Ramu would no longer reuse, is replaced before the next message by a fresh one that carries the last few
 * exchanges.
 */
export class RamuChat {
  private ensuring: Promise<RamuChatInfo> | null = null

  constructor(
    private readonly workspace: Workspace,
    private readonly agents: Pick<
      AgentService,
      | 'list'
      | 'get'
      | 'userMessageSeqs'
      | 'eventsOfKinds'
      | 'context'
      | 'startFresh'
      | 'openIdle'
      | 'eventCount'
      | 'clearInto'
      | 'restoreFrom'
    >,
  ) {}

  /** This host's chat, created on first use. Concurrent first calls share one creation. */
  ensure(): Promise<RamuChatInfo> {
    this.ensuring ??= this.findOrCreate().finally(() => {
      this.ensuring = null
    })
    return this.ensuring
  }

  private async findOrCreate(): Promise<RamuChatInfo> {
    const saved = this.workspace.getAppState<string | null>(RAMU_CHAT, null)
    let taskId = saved && this.exists(saved) ? saved : null
    if (!taskId) {
      taskId = (
        await this.workspace.createTask({ projectId: NO_PROJECT, title: mainChatName(this.workspace), mode: 'current' })
      ).id
      this.workspace.setAppState(RAMU_CHAT, taskId)
    }
    // Named as a manual title, so automatic naming never calls the chat after its first exchange; a chat already renamed
    // that way gets its name back.
    const task = this.workspace.getTask(taskId)
    const title = mainChatName(this.workspace)
    if (task.title !== title || task.titleSource !== 'manual') this.workspace.renameTask(taskId, title)
    // Opened idle, as a topic's chat is, so the app shows Ramu's chat rather than the composer that starts a new thread.
    const scope = this.workspace.agentScope(taskId)
    if (!this.agents.list(taskId).length) this.agents.openIdle(taskId, scope, DEFAULT_AGENT_SETTINGS)
    const custom = mainChatSetup(this.workspace).name?.trim()
    return { taskId, folder: scope.cwd, ...(custom ? { name: custom } : {}) }
  }

  private exists(taskId: string): boolean {
    try {
      this.workspace.getTask(taskId)
      return true
    } catch {
      return false
    }
  }

  /** Begins a new provider session for the chat, or one of its topics, now; the next message carries the last few exchanges to it. */
  async startFresh(topicTaskId?: string): Promise<RamuChatInfo> {
    const chat = await this.ensure()
    if (topicTaskId && this.workspace.getTask(topicTaskId).kind !== 'ramu-chat')
      throw new Error('Only Ramu’s chat and its topics start fresh this way.')
    const session = this.agents.list(topicTaskId ?? chat.taskId).at(-1)
    // Without a session the next message starts a new one anyway.
    if (session) await this.agents.startFresh(session.id)
    return chat
  }

  /**
   * Clears the main chat, or a topic's chat: its conversation moves to an archived thread of its own, where
   * session_search and the archive still find it, and the chat starts over with a provider session that has seen
   * nothing. Its name, settings, memory, topics and the threads it follows stay. A running turn stops. Only the newest
   * clear can be undone.
   */
  async clear(topicTaskId?: string): Promise<RamuChatCleared> {
    const chat = await this.ensure()
    const taskId = this.chatTask(chat, topicTaskId)
    const session = this.mainSession(taskId)
    if (!session || !this.agents.eventCount(session.id)) return { cleared: false }
    const task = this.workspace.getTask(taskId)
    const day = new Date().toISOString().slice(0, 10)
    const archive = await this.workspace.createTask({
      projectId: NO_PROJECT,
      title: `${task.title} · cleared ${day}`,
      mode: 'current',
    })
    // In the chat's own folder, so keeping the conversation makes no folder of its own.
    const kept = this.agents.openIdle(archive.id, this.workspace.agentScope(taskId), session.settings)
    try {
      await this.agents.clearInto(session.id, kept.id)
    } catch (error) {
      await this.workspace.deleteTask(archive.id, false, { remember: false })
      throw error
    }
    this.workspace.renameTask(archive.id, archive.title)
    this.workspace.setArchived(archive.id, true)
    this.workspace.setAppState(clearedKey(taskId), { archiveTaskId: archive.id, sessionId: kept.id })
    return { cleared: true, archiveTaskId: archive.id }
  }

  /**
   * `/clear` sent as a message to Ramu's chat or a topic's chat, from any device or an older app: the chat clears and the
   * agent never sees it. True when the message was that command.
   */
  command(sessionId: string, text: string, failed: (error: unknown) => void): boolean {
    if (!/^\/clear$/i.test(text.split('\n\n<ramu-context>')[0]!.trim())) return false
    const session = this.agents.get(sessionId)
    if (session.parentId || this.workspace.getTask(session.taskId).kind !== 'ramu-chat') return false
    void this.clear(session.taskId).catch(failed)
    return true
  }

  /** Brings back the conversation the newest clear of this chat put away, with anything said since after it. */
  async undoClear(topicTaskId?: string): Promise<void> {
    const chat = await this.ensure()
    const taskId = this.chatTask(chat, topicTaskId)
    const saved = this.workspace.getAppState<{ archiveTaskId: string; sessionId: string } | null>(
      clearedKey(taskId),
      null,
    )
    const session = this.mainSession(taskId)
    if (!saved || !session || !this.exists(saved.archiveTaskId))
      throw new Error('There is no cleared conversation to bring back.')
    await this.agents.restoreFrom(session.id, saved.sessionId)
    this.workspace.setAppState(clearedKey(taskId), null)
    await this.workspace.deleteTask(saved.archiveTaskId, false, { remember: false })
  }

  private chatTask(chat: RamuChatInfo, topicTaskId?: string): string {
    if (topicTaskId && this.workspace.getTask(topicTaskId).kind !== 'ramu-chat')
      throw new Error('Only Ramu’s chat and its topics are cleared this way.')
    return topicTaskId ?? chat.taskId
  }

  private mainSession(taskId: string) {
    return this.agents
      .list(taskId)
      .filter((session) => !session.parentId)
      .at(-1)
  }

  /** Before a message to the chat or a topic: starts a fresh session when the current one is from an earlier day or too full. */
  async rollIfDue(sessionId: string, now = Date.now()): Promise<boolean> {
    const session = this.agents.get(sessionId)
    // Ramu's chat and its topics are long-lived chats; every other thread keeps its session.
    if (session.parentId || this.workspace.getTask(session.taskId).kind !== 'ramu-chat') return false
    if (BUSY.includes(session.state)) return false
    // Read by kind: the chat's transcript is long, and reading it whole would hold up every message sent to it.
    if (!this.agents.userMessageSeqs(sessionId).length) return false
    const fresh = this.agents
      .eventsOfKinds(sessionId, ['settings'])
      .findLast((e) => e.kind === 'settings' && e.handoffInfo?.cause === 'fresh')
    // A fresh session already waits for this message.
    if (fresh?.kind === 'settings' && fresh.handoffInfo?.toSeq === undefined) return false
    const began = fresh?.at ?? session.createdAt
    const earlierDay = new Date(began).toDateString() !== new Date(now).toDateString()
    const full = (this.agents.context(sessionId)?.percent ?? 0) >= REUSE_CONTEXT_PERCENT
    if (!earlierDay && !full) return false
    await this.agents.startFresh(sessionId)
    return true
  }
}
