import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { NO_PROJECT } from '@ramu/shared/types'
import type { Db } from '../db'
import { isInAppChat } from './channelThreads'
import {
  folderIdentity,
  folderNamingKey,
  fitsTitle,
  isInside,
  projectRoots,
  ramuFolder,
  renameFolder,
  swapFolder,
  threadFolderKey,
  type FolderNaming,
} from './ramuFolder'
import type { Workspace } from './workspace'

/** Where a folder went, both as saved and with links resolved, so every record of it can follow. */
export interface FolderMove {
  from: string
  to: string
  realFrom: string
  realTo: string
}

export interface ChatFolderDeps {
  /**
   * Carries the thread's agents to the folder's new place: their resting processes close, `move` renames the folder,
   * and their sessions follow. Null, with nothing changed, while one of them is busy.
   */
  followAgents(taskId: string, realFrom: string, move: () => FolderMove | null): Promise<FolderMove | null>
  /** Whether a background command, or a program in one of the thread's shells, is running. */
  commandsRunning(taskId: string): boolean
  /** The thread's terminals and their saved commands follow the folder. */
  followTerminals(taskId: string, move: FolderMove): void
  /** Tells every device, so Explorer, open files and the phone's file browser read the folder again. */
  moved(taskId: string, move: FolderMove): void
}

/** A rename that fails this often (a folder Windows holds open, say) is given up. */
const MAX_ATTEMPTS = 5

/**
 * Names each chat's folder after the chat. A chat needs its folder from its first message, before it has a title, so
 * the folder is made as "New chat" and renamed once the chat is named, or whenever the person renames the chat. Only a
 * folder Ramu made for the chat, still where and what it was, is renamed, and only while nothing runs in it: a turn, a
 * helper, a background command or a program in a terminal. A name taken in the Ramu folder gets " 2", " 3"…. A folder
 * from before Ramu named chats' folders keeps its name until the person renames the chat.
 */
export class ChatFolderNames {
  private running: Promise<void> | null = null

  constructor(
    private readonly db: Db,
    private readonly workspace: Pick<Workspace, 'findTask' | 'getAppState' | 'setAppState'>,
    private readonly deps: ChatFolderDeps,
  ) {}

  /** A thread's title changed. Returns whether its folder now waits for a new name. */
  titled(taskId: string, kind: 'manual' | 'generated'): boolean {
    if (!isInAppChat(this.db, taskId)) return false
    if (!this.workspace.getAppState<string | null>(threadFolderKey(taskId), null)) return false
    const naming = this.naming(taskId)
    // A folder from before chats' folders were named, or one already named, waits for the person's own name.
    if (kind === 'generated' && !naming.provisional) return false
    this.save(taskId, { ...naming, pending: true, attempts: 0 })
    return true
  }

  /** Renames every chat folder waiting for its name that nothing runs in now; the rest wait for the next pass. */
  tick(): Promise<void> {
    this.running ??= this.pass().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async pass(): Promise<void> {
    const rows = this.db
      .prepare(
        `SELECT key FROM app_state WHERE key LIKE 'thread-folder-name:%'
         AND json_valid(value) AND json_extract(value, '$.pending') = 1`,
      )
      .all() as { key: string }[]
    for (const { key } of rows) {
      const taskId = key.slice(folderNamingKey('').length)
      try {
        await this.rename(taskId)
      } catch (error) {
        const naming = this.naming(taskId)
        const attempts = (naming.attempts ?? 0) + 1
        this.save(taskId, { ...naming, attempts, pending: attempts < MAX_ATTEMPTS })
        console.error(`Naming the folder of chat ${taskId}:`, error)
      }
    }
  }

  private async rename(taskId: string): Promise<void> {
    const settle = (naming: FolderNaming) => this.save(taskId, { ...naming, pending: false, attempts: 0 })
    const task = this.workspace.findTask(taskId)
    const from = this.workspace.getAppState<string | null>(threadFolderKey(taskId), null)
    if (!task || task.projectId !== NO_PROJECT || !from || !isInAppChat(this.db, taskId))
      return settle(this.naming(taskId))
    const naming = this.naming(taskId)
    if (!this.ours(from, naming) || fitsTitle(basename(from), task.title))
      return settle({ ...naming, provisional: false })
    const realFrom = realpathSync(from)
    const others = this.otherFolders(taskId)
    // A project, or another thread's folder, inside this one would lose its path.
    if (projectRoots(this.db).some((root) => isInside(realFrom, root)) || others.some((path) => isInside(from, path)))
      return settle({ ...naming, provisional: false })
    if (this.deps.commandsRunning(taskId)) return
    const moved = await this.deps.followAgents(taskId, realFrom, () => {
      // Checked again with nothing awaited before the rename, so nothing can start in the folder in between.
      const now = this.naming(taskId)
      const title = this.workspace.findTask(taskId)?.title
      if (!title || !now.pending || this.deps.commandsRunning(taskId) || !this.ours(from, now)) return null
      const to = renameFolder(from, title, new Set(others))
      if (to === from) return null
      this.workspace.setAppState(threadFolderKey(taskId), to)
      this.save(taskId, {
        ...now,
        provisional: false,
        pending: false,
        attempts: 0,
        former: [...(now.former ?? []).filter((path) => path !== to), from],
      })
      return { from, to, realFrom, realTo: realpathSync(to) }
    })
    // Nothing moved: an agent was busy, so the next pass tries again.
    if (!moved) return
    this.deps.followTerminals(taskId, moved)
    this.deps.moved(taskId, moved)
  }

  /**
   * Whether `folder` is still the one Ramu made for the chat: a real folder (no link) right inside the Ramu folder, and,
   * when Ramu remembers which folder it made, that same one. A folder the person renamed or moved is no longer there.
   */
  private ours(folder: string, naming: FolderNaming): boolean {
    try {
      if (!lstatSync(folder).isDirectory()) return false
      if (realpathSync(dirname(folder)) !== realpathSync(ramuFolder())) return false
    } catch {
      return false
    }
    if (naming.ino === undefined) return true
    const now = folderIdentity(folder)
    return !!now && now.ino === naming.ino && now.dev === naming.dev
  }

  /** Every other thread's folder, which no rename may take or contain. */
  private otherFolders(taskId: string): string[] {
    const rows = this.db
      .prepare("SELECT value FROM app_state WHERE key LIKE 'thread-folder:%' AND key != ?")
      .all(threadFolderKey(taskId)) as { value: string }[]
    return rows.flatMap((row) => {
      try {
        const path = JSON.parse(row.value) as unknown
        return typeof path === 'string' ? [resolve(path)] : []
      } catch {
        return []
      }
    })
  }

  private naming(taskId: string): FolderNaming {
    return this.workspace.getAppState<FolderNaming>(folderNamingKey(taskId), {})
  }

  private save(taskId: string, naming: FolderNaming): void {
    this.workspace.setAppState(folderNamingKey(taskId), naming)
  }
}

/**
 * `path` as it is now: one inside a folder the thread's chat folder was renamed from, as a message written then names
 * it, leads into the folder where it is today. Any other path is returned as it is.
 */
export function currentFolderPath(workspace: Pick<Workspace, 'getAppState'>, taskId: string, path: string): string {
  const former = workspace.getAppState<FolderNaming>(folderNamingKey(taskId), {}).former
  const now = former?.length ? workspace.getAppState<string | null>(threadFolderKey(taskId), null) : null
  if (!former || !now) return path
  let real: string
  try {
    real = realpathSync(now)
  } catch {
    return path
  }
  for (const from of former) {
    // As written, or with links resolved as agents see the folder: the Ramu folder it was in, resolved.
    const forms = [from]
    try {
      forms.push(join(realpathSync(dirname(from)), basename(from)))
    } catch {
      // The Ramu folder itself is gone: only the path as written can match.
    }
    for (const form of forms) {
      const moved = swapFolder(path, form, real)
      if (moved !== path) return moved
    }
  }
  return path
}
