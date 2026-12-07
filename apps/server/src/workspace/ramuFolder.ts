import { existsSync, mkdirSync, realpathSync, rmdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { NO_PROJECT } from '@ramu/shared/types'
import type { Db } from '../db'

/**
 * The host's **Ramu** folder (`~/Ramu`): where Ramu's chat works and threads with no project keep their files. The
 * person drops files here and finds what the chat makes, so it is a visible folder, not one of Ramu's data folders.
 * `RAMU_FOLDER` points it elsewhere; the service sets it for any profile but the installed one (see
 * {@link profileRamuFolder}).
 */
export const ramuFolder = (): string => resolve(process.env.RAMU_FOLDER || join(homedir(), 'Ramu'))

/**
 * The Ramu folder a profile keeps inside itself, or null for the installed profile, which uses `~/Ramu`. A sandbox,
 * test, e2e or development profile must never read or write the person's real Ramu folder, so only the installed
 * profile (and only outside fake-agent and headless e2e runs) gets it; an explicit `RAMU_FOLDER` always wins.
 */
export function profileRamuFolder(userData: string, installed: string, env: NodeJS.ProcessEnv): string | null {
  if (env.RAMU_FOLDER) return null
  const sandbox = env.RAMU_FAKE_AGENT === '1' || env.RAMU_E2E_HEADLESS === '1'
  return sandbox || resolve(userData) !== resolve(installed) ? join(userData, 'Ramu') : null
}

/** The app_state key holding the task id of this host's Ramu chat. */
export const RAMU_CHAT = 'ramu-chat'

/** Where a thread with no project keeps its files, chosen once so a renamed thread keeps its folder. */
export const threadFolderKey = (taskId: string): string => `thread-folder:${taskId}`

const MAX_NAME = 40
// Names Windows refuses for a file or folder whatever the extension; a folder synced or copied there must still open.
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i

/**
 * A thread title as a short folder name every desktop system accepts: no path separators or characters Windows and
 * macOS reject, no leading dot (it would hide the folder), no trailing dot, space or opening bracket, and at most
 * 40 characters, cut at a word where one is near and never inside an emoji or other surrogate pair.
 */
export function threadFolderName(title: string): string {
  const clean = title
    // eslint-disable-next-line no-control-regex -- control characters are invalid in Windows file names
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+/, '')
  const chars = Array.from(clean)
  let name = chars.slice(0, MAX_NAME).join('')
  if (chars.length > MAX_NAME) {
    const space = name.lastIndexOf(' ')
    if (space >= MAX_NAME / 2) name = name.slice(0, space)
  }
  name = name.replace(/[\s.,;([{\-–—]+$/u, '')
  return !name || RESERVED.test(name) ? `Thread${name ? ` ${name}` : ''}` : name
}

/**
 * Creates a new folder for `title` inside `parent`. A name is taken when a folder exists there or another thread has
 * claimed it (its folder may be gone while empty, and comes back at the same place); only then " 2", " 3"… is added.
 */
export function allocateFolder(parent: string, title: string, claimed: ReadonlySet<string> = new Set()): string {
  mkdirSync(parent, { recursive: true })
  const base = threadFolderName(title)
  for (let n = 1; n < 1000; n++) {
    const candidate = join(parent, n === 1 ? base : `${base} ${n}`)
    if (claimed.has(resolve(candidate))) continue
    try {
      mkdirSync(candidate)
      return candidate
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error(`Too many folders named "${base}" in ${parent}. Rename or remove some first.`)
}

/**
 * Removes `folder` only when it is empty, so nothing the thread or the person put there is ever lost; rmdir refuses a
 * folder with any entry in it, which makes the check and the removal one step. Returns whether it was removed.
 */
export function removeIfEmpty(folder: string): boolean {
  try {
    rmdirSync(folder)
    return true
  } catch {
    return false
  }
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
