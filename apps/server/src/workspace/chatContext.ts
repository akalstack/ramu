import {
  CHAT_CONTEXT_MAX,
  contextKey,
  type ChatContextEntry,
  type ChatContextItem,
} from '@ramu/shared/chat/chatContext'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import type { Db } from '../db'
import { isInAppChat } from './channelThreads'

/** The repositories and folders the person gave a chat, kept with its thread and removed with it. */
export const chatContextKey = (taskId: string) => `chat-context:${taskId}`

function savedContext(db: Db, taskId: string): ChatContextItem[] {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(chatContextKey(taskId)) as
    { value: string } | undefined
  return row ? (JSON.parse(row.value) as ChatContextItem[]) : []
}

/** The list as it is now: a repository taken out of Ramu since leaves it. */
export function contextEntries(db: Db, taskId: string): ChatContextEntry[] {
  return savedContext(db, taskId).flatMap((item): ChatContextEntry[] => {
    if (item.kind === 'folder') return [{ ...item, name: folderName(item.path) }]
    const project = db.prepare('SELECT name, root FROM projects WHERE id = ?').get(item.id) as
      { name: string; root: string | null } | undefined
    return project ? [{ ...item, name: project.name, path: project.root }] : []
  })
}

/** What the chat's agent is told about its context; undefined without any. */
export function contextBlock(db: Db, taskId: string): string | undefined {
  if (!isInAppChat(db, taskId)) return undefined
  const entries = contextEntries(db, taskId)
  if (!entries.length) return undefined
  const lines = entries.map((entry) => {
    const at = entry.path ? ` at ${JSON.stringify(entry.path)}` : ''
    return entry.kind === 'repository'
      ? `- repository ${JSON.stringify(entry.name)}${at}`
      : `- folder ${JSON.stringify(entry.name)}${at}`
  })
  return `Context the person gave this project, by name and place only:\n${lines.join('\n')}\nWhen a request names no repository, choose from these repositories first; look in these folders before asking where something is. Other repositories stay available when the person asks for them. The threads you start don't see this list, so name in their brief what they need from it. It grants no access beyond this project's access mode.`
}

/** What clients read and change. */
export class ChatContextService {
  constructor(
    private readonly db: Db,
    /** Told once a chat's context changes, so clients read the thread list again. */
    private readonly changed: () => void = () => {},
  ) {}

  view(taskId: string): ChatContextEntry[] {
    return contextEntries(this.db, taskId)
  }

  /** `inspect` checks a folder and answers its real path, within the folders this host lets clients reach. */
  async set(
    taskId: string,
    items: readonly ChatContextItem[],
    inspect: (path: string) => Promise<string>,
  ): Promise<ChatContextEntry[]> {
    if (!isInAppChat(this.db, taskId)) throw new Error('Only a project has context.')
    const before = new Set(savedContext(this.db, taskId).map(contextKey))
    const kept = new Map<string, ChatContextItem>()
    for (const item of items) {
      const next = await this.checked(item, before.has(contextKey(item)), inspect)
      kept.set(contextKey(next), next)
    }
    if (kept.size > CHAT_CONTEXT_MAX)
      throw new Error(`A project can hold up to ${CHAT_CONTEXT_MAX} repositories and folders.`)
    const key = chatContextKey(taskId)
    if (kept.size)
      this.db
        .prepare('INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
        .run(key, JSON.stringify([...kept.values()]))
    else this.db.prepare('DELETE FROM app_state WHERE key = ?').run(key)
    this.changed()
    return this.view(taskId)
  }

  private async checked(
    item: ChatContextItem,
    had: boolean,
    inspect: (path: string) => Promise<string>,
  ): Promise<ChatContextItem> {
    if (item.kind === 'repository') {
      if (!had && !this.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(item.id))
        throw new Error('That repository is no longer in Ramu.')
      return item
    }
    // One already on the list stays while its drive is away, so another change to the list still saves.
    if (had) return item
    const path = await inspect(item.path)
    // A folder Ramu knows as a repository is that repository, where threads can start.
    const known = this.db.prepare('SELECT id FROM projects WHERE root = ?').get(path) as { id: string } | undefined
    return known ? { kind: 'repository', id: known.id } : { kind: 'folder', path }
  }
}
