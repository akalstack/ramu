import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { NO_PROJECT } from '@ramu/shared/types'
import type { Db } from '../db'

/**
 * The host's **Ramu** folder (`~/Ramu`): where Ramu's chat works and threads with no project keep their files. The
 * person drops files here and finds what the chat makes, so it is a visible folder, not one of Ramu's data folders.
 * `RAMU_FOLDER` points it elsewhere for development profiles and tests.
 */
export const ramuFolder = (): string => resolve(process.env.RAMU_FOLDER || join(homedir(), 'Ramu'))

/** The app_state key holding the task id of this host's Ramu chat. */
export const RAMU_CHAT = 'ramu-chat'

/** Where a thread with no project keeps its files, chosen once so a renamed thread keeps its folder. */
export const threadFolderKey = (taskId: string): string => `thread-folder:${taskId}`

const MAX_NAME = 60
// Names Windows refuses for a file or folder whatever the extension; a folder synced or copied there must still open.
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i

/**
 * A thread title as a folder name every desktop system accepts: no path separators or characters Windows and macOS
 * reject, no leading dot (it would hide the folder), no trailing dot or space, and a bounded length.
 */
export function threadFolderName(title: string): string {
  const name = title
    // eslint-disable-next-line no-control-regex -- control characters are invalid in Windows file names
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+/, '')
    .slice(0, MAX_NAME)
    .replace(/[.\s]+$/, '')
  return !name || RESERVED.test(name) ? `Thread${name ? ` ${name}` : ''}` : name
}

/** Creates a new folder for `title` inside `parent`, adding " 2", " 3"… when the name is taken. */
export function allocateFolder(parent: string, title: string): string {
  mkdirSync(parent, { recursive: true })
  const base = threadFolderName(title)
  for (let n = 1; n < 1000; n++) {
    const candidate = join(parent, n === 1 ? base : `${base} ${n}`)
    try {
      mkdirSync(candidate)
      return candidate
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error(`Too many folders named "${base}" in ${parent}. Rename or remove some first.`)
}

/** Ramu's chat or one of its topics, a thread with no project (a chore thread), or neither. */
export function choreThread(db: Db, taskId: string): 'chat' | 'thread' | null {
  const chat = db.prepare('SELECT value FROM app_state WHERE key = ?').get(RAMU_CHAT) as { value: string } | undefined
  if (chat && JSON.parse(chat.value) === taskId) return 'chat'
  if (db.prepare('SELECT 1 FROM ramu_topics WHERE task_id = ?').get(taskId)) return 'chat'
  const task = db.prepare('SELECT project_id AS projectId FROM tasks WHERE id = ?').get(taskId) as
    { projectId: string } | undefined
  return task?.projectId === NO_PROJECT ? 'thread' : null
}

/** Every project and repository folder on this host, with symbolic links resolved; folders that are gone are left out. */
export function projectRoots(db: Db): string[] {
  const rows = db
    .prepare(
      `SELECT root FROM projects WHERE id != ? AND root IS NOT NULL AND root != ''
       UNION SELECT root FROM repositories WHERE root IS NOT NULL AND root != ''`,
    )
    .all(NO_PROJECT) as { root: string }[]
  return rows.flatMap(({ root }) => {
    try {
      return [realpathSync(root)]
    } catch {
      return []
    }
  })
}

/** A path with symbolic links resolved as far as it exists, so a file not yet written is placed where it will land. */
export function realTarget(path: string): string {
  let existing = resolve(path)
  const rest: string[] = []
  while (!existsSync(existing)) {
    const parent = dirname(existing)
    if (parent === existing) return resolve(path)
    rest.unshift(basename(existing))
    existing = parent
  }
  return join(realpathSync(existing), ...rest)
}

/** True when `target` is `root` or inside it. */
export function isInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}
