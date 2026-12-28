import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { NO_PROJECT } from '@ramu/shared/types'
import type { Db } from '../db'

/**
 * The host's **Ramu** folder (`~/Ramu`): where threads with no project keep their files. The
 * person drops files here and finds what those threads make, so it is a visible folder, not one of Ramu's data folders.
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

const resolved = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

/**
 * The worktrees folder a throwaway profile keeps inside itself, with its scratchpads beside it, or null to use
 * `RAMU_WORKTREES` or the shared `~/.ramu`. A test, screenshot or smoke run (fake agent, headless, or a profile in a
 * temporary folder) must not work in the person's folders even when the script that started it forgot to say so.
 */
export function profileWorktreesRoot(userData: string, env: NodeJS.ProcessEnv): string | null {
  if (env.RAMU_WORKTREES) return null
  // Both as written and with links followed: macOS's temporary folder is reached through `/var` and `/private/var`.
  const profiles = [resolve(userData), resolved(userData)]
  const temps = [tmpdir(), '/tmp'].flatMap((temp) => [resolve(temp), resolved(temp)])
  const throwaway =
    env.RAMU_FAKE_AGENT === '1' ||
    env.RAMU_E2E_HEADLESS === '1' ||
    profiles.some((profile) => temps.some((temp) => profile.startsWith(`${temp}${sep}`)))
  return throwaway ? join(userData, 'worktrees') : null
}

/**
 * Where a thread with no project keeps its files, chosen once so a renamed thread keeps its folder. A chat's folder
 * alone follows the chat's title (see `ChatFolderNames`).
 */
export const threadFolderKey = (taskId: string): string => `thread-folder:${taskId}`

const MAX_NAME = 40
// Names Windows refuses for a file or folder whatever the extension; a folder synced or copied there must still open.
export const RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i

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
  return !name || RESERVED_NAME.test(name) ? `Thread${name ? ` ${name}` : ''}` : name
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
 * What Ramu remembers of a chat's folder beside where it is (`threadFolderKey`). Ramu renames a chat's folder after the
 * chat's title only with this record, so a folder from before it, or anybody else's, keeps its name.
 */
export interface FolderNaming {
  /** The folder Ramu made, so one the person swapped in under the same name is never taken for it. */
  dev?: number
  ino?: number
  /** Made before the chat had a title ("New chat"), so its first real title names it. */
  provisional?: boolean
  /** A new name waits until nothing runs in the folder. */
  pending?: boolean
  /** Failed renames, so one that keeps failing is given up instead of tried forever. */
  attempts?: number
  /** Ramu gave back the empty folder of a finished thread, so nobody misses it: it is made again when needed. */
  emptied?: boolean
  /** Where the folder was before each rename, so paths written then still lead into it. */
  former?: string[]
}
export const folderNamingKey = (taskId: string): string => `thread-folder-name:${taskId}`

/** The folder's identity on disk, or null when nothing is there. */
export function folderIdentity(folder: string): { dev: number; ino: number } | null {
  try {
    const info = statSync(folder)
    return info.isDirectory() ? { dev: info.dev, ino: info.ino } : null
  } catch {
    return null
  }
}

/** Whether `name` is what {@link allocateFolder} gives `title`: its name, or its name with " 2" to " 999" after it. */
export function fitsTitle(name: string, title: string): boolean {
  const base = threadFolderName(title)
  return name === base || (name.startsWith(`${base} `) && /^[1-9]\d{0,2}$/.test(name.slice(base.length + 1)))
}

/**
 * Renames `folder` after `title` in the folder it is in, adding " 2", " 3"… when the name is taken, as
 * {@link allocateFolder} does. Returns the new path, or `folder` when its name already fits the title. An empty folder
 * someone else made under the name is never replaced: the name is claimed first, and only that claim is replaced.
 */
export function renameFolder(folder: string, title: string, claimed: ReadonlySet<string> = new Set()): string {
  if (fitsTitle(basename(folder), title)) return folder
  const parent = dirname(folder)
  const base = threadFolderName(title)
  const own = folderIdentity(folder)
  for (let n = 1; n < 1000; n++) {
    const candidate = join(parent, n === 1 ? base : `${base} ${n}`)
    if (claimed.has(resolve(candidate))) continue
    const there = folderIdentity(candidate)
    // A name that differs only in case is the same folder on a disk that ignores case.
    if (there && own && there.dev === own.dev && there.ino === own.ino) {
      renameSync(folder, candidate)
      return candidate
    }
    if (process.platform === 'win32') {
      // Windows never renames onto a folder that exists.
      if (existsSync(candidate)) continue
      renameSync(folder, candidate)
      return candidate
    }
    try {
      mkdirSync(candidate)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      continue
    }
    try {
      renameSync(folder, candidate)
    } catch (error) {
      removeIfEmpty(candidate)
      throw error
    }
    return candidate
  }
  throw new Error(`Too many folders named "${base}" in ${parent}. Rename or remove some first.`)
}

/** `path` with `from` (the folder or anything in it) moved to `to`; any other path as it is. */
export function swapFolder(path: string, from: string, to: string): string {
  return path === from || path.startsWith(from.endsWith(sep) ? from : from + sep) ? to + path.slice(from.length) : path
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

/** Whether drives attach right under `path`, so a folder missing there is on a drive that is not connected. */
const attachesDrives = (path: string) =>
  ['/Volumes', '/mnt', '/media', '/run/media'].includes(path) || ['/media', '/run/media'].includes(dirname(path))

/**
 * Whether a folder that is not there cannot simply be made again, because the drive it is on is not connected: the
 * nearest folder above it that does exist is where drives attach or takes no new folders, a link on the way leads
 * nowhere, or (on Windows) the drive's letter is gone.
 */
export function driveAway(folder: string): boolean {
  let at = resolve(folder)
  while (!existsSync(at)) {
    try {
      if (lstatSync(at).isSymbolicLink()) return true
    } catch {
      // Nothing by that name, so the folder above it is looked at next.
    }
    if (dirname(at) === at) return true
    at = dirname(at)
  }
  if (attachesDrives(at) && !isMounted(at)) return true
  try {
    accessSync(at, constants.W_OK)
    return false
  } catch {
    return true
  }
}

/** Whether something is attached at `path`: it is on another device than the folder it is in. */
function isMounted(path: string): boolean {
  try {
    return statSync(path).dev !== statSync(dirname(path)).dev
  } catch {
    return false
  }
}

/** Whether the thread has no project (a chore thread), which works in the Ramu folder and may trash files there. */
export function isChoreThread(db: Db, taskId: string): boolean {
  const task = db.prepare('SELECT project_id AS projectId FROM tasks WHERE id = ?').get(taskId) as
    { projectId: string } | undefined
  return task?.projectId === NO_PROJECT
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

/** True when `target` is `root` or inside it. */
export function isInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}
