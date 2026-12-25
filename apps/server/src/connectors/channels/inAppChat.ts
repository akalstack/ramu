import { translate, type Language } from '@ramu/shared/i18n'
import { NO_PROJECT } from '@ramu/shared/types'
import type { Db } from '../../db'
import type { Workspace } from '../../workspace/workspace'
import { markInAppChat, openInAppChats } from '../../workspace/channelThreads'

/**
 * Chat in Ramu, on unless the person turns it off: the person's chats with Ramu inside the app. Each is a conversation's long-lived thread with no project,
 * made as a chat app's conversation is, so it orchestrates the same way: it starts threads, hears back from them after a
 * restart too, takes no agent slot and is left alone by cleanup. Nothing is sent anywhere; its replies are its transcript.
 */
export class InAppChat {
  /** The chat being made, so two starts at once share it. */
  private making: Promise<string> | null = null
  private on: boolean

  constructor(
    private readonly db: Db,
    private readonly workspace: Pick<Workspace, 'createTask' | 'setArchived'>,
    enabled: boolean,
    private readonly language: () => Language,
    /** Told once a chat is made or archived, so clients read the thread list again. */
    private readonly changed: () => void = () => {},
  ) {
    this.on = enabled
  }

  /**
   * Follows the setting. Turning it off archives the open chats, where the archive still finds them and the person can
   * bring one back; turning it on makes nothing, since a chat is made when the person starts one.
   */
  settingsChanged(enabled: boolean): void {
    if (enabled === this.on) return
    this.on = enabled
    if (enabled) return
    const open = openInAppChats(this.db)
    for (const taskId of open) this.workspace.setArchived(taskId, true, { kind: 'ramu' })
    if (open.length) this.changed()
  }

  /**
   * A chat to start: one the person opened and never wrote in, so starting again does not pile up empty chats, or a new
   * one beside the others. Its first message starts its agent. One arriving from another host has a link before its
   * agent, and is never handed out.
   */
  start(): Promise<string> {
    const unused = openInAppChats(this.db).find(
      (taskId) =>
        !this.db
          .prepare(
            'SELECT 1 FROM agent_sessions WHERE task_id = ? UNION SELECT 1 FROM thread_links WHERE target_task_id = ? LIMIT 1',
          )
          .get(taskId, taskId),
    )
    if (unused) return Promise.resolve(unused)
    this.making ??= this.create().finally(() => {
      this.making = null
    })
    return this.making
  }

  /** A new chat; its title follows its first message, as a thread's does. */
  private async create(): Promise<string> {
    const task = await this.workspace.createTask({
      projectId: NO_PROJECT,
      title: translate(this.language(), 'New project'),
      mode: 'current',
    })
    markInAppChat(this.db, task.id, translate(this.language(), 'Project'))
    this.changed()
    return task.id
  }
}
