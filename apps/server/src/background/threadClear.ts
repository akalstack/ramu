import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'

/** `/clear` on a line of its own, as the person sends it from a thread's message box or a chat app. */
export const isClearCommand = (text: string) => /^\/clear$/i.test(text.split('\n\n<ramu-context>')[0]!.trim())

/**
 * `/clear` in a thread, as in a coding agent's own CLI: the conversation so far moves to an archived thread of its own,
 * where the archive, session_search and session_recall still find it, and the thread starts over with a provider
 * session that has seen nothing. The thread keeps its name, project, checkout, settings and the threads it follows; a
 * running turn stops and queued messages stay.
 */
export class ThreadClear {
  constructor(
    private readonly workspace: Pick<
      Workspace,
      'getTask' | 'createTask' | 'renameTask' | 'setArchived' | 'deleteTask' | 'agentScope'
    >,
    private readonly agents: Pick<AgentService, 'list' | 'eventCount' | 'openIdle' | 'clearInto' | 'get'>,
    /** Told once the archived copy is listed, so clients read the thread list again. */
    private readonly changed: () => void = () => {},
  ) {}

  /** Clears the thread's conversation; false when there was nothing to clear. */
  async clear(
    taskId: string,
    now = new Date(),
  ): Promise<{ cleared: false } | { cleared: true; archiveTaskId: string }> {
    const session = this.agents
      .list(taskId)
      .filter((entry) => !entry.parentId)
      .at(-1)
    if (!session || !this.agents.eventCount(session.id)) return { cleared: false }
    const task = this.workspace.getTask(taskId)
    const title = `${task.title} · cleared ${now.toISOString().slice(0, 10)}`
    const archive = await this.workspace.createTask({ projectId: task.projectId, title, mode: 'current' })
    // In the thread's own folder, so keeping the conversation makes no checkout of its own.
    const kept = this.agents.openIdle(archive.id, this.workspace.agentScope(taskId), session.settings)
    try {
      await this.agents.clearInto(session.id, kept.id)
    } catch (error) {
      await this.workspace.deleteTask(archive.id, false, { remember: false })
      throw error
    }
    // A manual title, so automatic naming keeps it.
    this.workspace.renameTask(archive.id, title)
    this.workspace.setArchived(archive.id, true)
    this.changed()
    return { cleared: true, archiveTaskId: archive.id }
  }

  /**
   * A person's `/clear` sent to a thread: the thread clears and the agent never sees the message. True when the message
   * was that command; a helper follows its parent's session, so it is never cleared on its own.
   */
  command(sessionId: string, text: string, failed: (error: unknown) => void): boolean {
    if (!isClearCommand(text)) return false
    const session = this.agents.get(sessionId)
    if (session.parentId) return false
    void this.clear(session.taskId).catch(failed)
    return true
  }
}
