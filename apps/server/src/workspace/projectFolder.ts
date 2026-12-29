import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { lstat, readdir, rm, rmdir } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'
import type { FolderKept } from '@ramu/shared/projectFolder'
import type { Db } from '../db'
import { chatContextKey } from './chatContext'
import { driveAway, isInside, ramuFolder, threadFolderKey } from './ramuFolder'

/** Something that keeps a folder of the Ramu folder where it is. */
export interface FolderClaim {
  path: string
  why: FolderKept
  by?: string
  /** The thread it is about, whose own claims do not keep its own folder. */
  taskId?: string
}

/** Finder's own file says nothing about whether a folder is used. */
const isNoise = (name: string) => name === '.DS_Store'

const real = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

const parsed = <T>(text: string, otherwise: T): T => {
  try {
    return JSON.parse(text) as T
  } catch {
    return otherwise
  }
}

/**
 * Every folder something still needs: repositories, folders in a project's Context, worktrees, threads' own folders,
 * where threads work and where commands run. `finished` also counts where archived and done threads worked.
 */
export function folderClaims(
  db: Db,
  running: readonly { taskId: string; cwd: string; what: string }[],
  finished = false,
): FolderClaim[] {
  const claims: FolderClaim[] = []
  const roots = db
    .prepare(
      `SELECT name, root FROM repositories WHERE root IS NOT NULL AND root != ''
       UNION SELECT name, root FROM projects WHERE root IS NOT NULL AND root != ''`,
    )
    .all() as { name: string; root: string }[]
  for (const { name, root } of roots) claims.push({ path: root, why: 'repository', by: name })
  const titles = new Map(
    (db.prepare('SELECT id, title FROM tasks').all() as { id: string; title: string }[]).map((row) => [
      row.id,
      row.title,
    ]),
  )
  const saved = (prefix: string) =>
    db
      .prepare("SELECT substr(key, ?) AS id, value FROM app_state WHERE key LIKE ? || '%'")
      .all(prefix.length + 1, prefix) as {
      id: string
      value: string
    }[]
  for (const { id, value } of saved(chatContextKey('')))
    for (const item of parsed<ChatContextItem[]>(value, []))
      if (item.kind === 'folder') claims.push({ path: item.path, why: 'context', by: titles.get(id) })
  for (const { id, value } of saved(threadFolderKey(''))) {
    const path = parsed<unknown>(value, null)
    if (typeof path === 'string') claims.push({ path, why: 'thread', by: titles.get(id), taskId: id })
  }
  const trees = db.prepare("SELECT cwd FROM bindings WHERE mode = 'worktree'").all() as { cwd: string }[]
  for (const { cwd } of trees) claims.push({ path: cwd, why: 'thread' })
  const sessions = db
    .prepare(
      `SELECT DISTINCT s.task_id AS taskId, s.cwd, s.additional_dirs AS more FROM agent_sessions s
       JOIN tasks t ON t.id = s.task_id ${finished ? '' : "WHERE t.status != 'archived' AND t.done_at IS NULL"}`,
    )
    .all() as { taskId: string; cwd: string; more: string }[]
  for (const { taskId, cwd, more } of sessions)
    for (const path of [cwd, ...parsed<string[]>(more, [])])
      claims.push({ path, why: 'thread', by: titles.get(taskId), taskId })
  for (const { taskId, cwd, what } of running) claims.push({ path: cwd, why: 'command', by: what, taskId })
  return claims
}

/** The first claim on `folder` or anything in it, leaving out what is the thread's own. */
export function claimOn(folder: string, claims: readonly FolderClaim[], ownTask?: string): FolderClaim | undefined {
  const forms = [...new Set([resolve(folder), real(folder)])]
  return claims.find(
    (claim) =>
      !(ownTask && claim.taskId === ownTask) &&
      forms.some((form) => isInside(form, resolve(claim.path)) || isInside(form, real(claim.path))),
  )
}

/** Whether `folder` is a real folder right inside the Ramu folder, where Ramu makes them; never a link or a hidden one. */
export function inRamuFolder(folder: string): boolean {
  try {
    return (
      lstatSync(folder).isDirectory() &&
      !basename(folder).startsWith('.') &&
      realpathSync(dirname(folder)) === realpathSync(ramuFolder())
    )
  } catch {
    return false
  }
}

/** Counting stops at this many files or this long, so a huge folder or a slow drive holds nobody up. */
const COUNT_FILES = 5000
const COUNT_MS = 400

/** How many files `folder` holds and their size, as far as it got. */
export async function measureFolder(folder: string, stopAt = COUNT_FILES, forMs = COUNT_MS) {
  const until = Date.now() + forMs
  const found = { files: 0, bytes: 0, more: false }
  const waiting = [folder]
  while (waiting.length) {
    const at = waiting.pop()!
    for (const entry of await readdir(at, { withFileTypes: true })) {
      if (isNoise(entry.name)) continue
      const path = join(at, entry.name)
      if (entry.isDirectory()) {
        waiting.push(path)
        continue
      }
      if (found.files >= stopAt || Date.now() > until) return { ...found, more: true }
      found.files++
      found.bytes += (await lstat(path).catch(() => null))?.size ?? 0
    }
    if (waiting.length && Date.now() > until) return { ...found, more: true }
  }
  return found
}

/** Removes a folder that holds no file, and the empty folders in it. A file that appears meanwhile stops it. */
export async function removeEmptyTree(folder: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true }))
    if (entry.isDirectory()) await removeEmptyTree(join(folder, entry.name))
    else if (isNoise(entry.name)) await rm(join(folder, entry.name), { force: true })
  await rmdir(folder)
}

/** A folder counts as left over once nothing right inside it changed for this long. */
const UNLINKED_AFTER_MS = 7 * 86_400_000

export interface UnlinkedFolder {
  path: string
  name: string
  empty: boolean
}

/** Whether nothing needs `folder` and nothing in it changed lately. */
async function isUnlinked(folder: string, claims: readonly FolderClaim[], now: number): Promise<boolean> {
  if (!inRamuFolder(folder) || claimOn(folder, claims)) return false
  // Inside a repository or a folder the person added, it is part of that.
  if (claims.some(({ path, why }) => (why === 'repository' || why === 'context') && isInside(real(path), real(folder))))
    return false
  const names = await readdir(folder).catch(() => null)
  if (!names) return false
  for (const path of [folder, ...names.filter((name) => !isNoise(name)).map((name) => join(folder, name))]) {
    const info = await lstat(path).catch(() => null)
    if (!info || now - info.mtimeMs < UNLINKED_AFTER_MS) return false
  }
  return true
}

const isEmpty = async (folder: string) => {
  const { files, more } = await measureFolder(folder, 1)
  return !files && !more
}

/**
 * Folders in the Ramu folder that no project or thread is linked to: left by projects deleted before their folder went
 * along, kept when a project was deleted, or put there by the person, which looks the same.
 */
export async function unlinkedFolders(claims: readonly FolderClaim[], now: number): Promise<UnlinkedFolder[]> {
  const root = ramuFolder()
  if (!existsSync(root) || driveAway(root)) return []
  const found: UnlinkedFolder[] = []
  for (const name of await readdir(root).catch(() => [] as string[])) {
    const path = join(root, name)
    if (await isUnlinked(path, claims, now)) found.push({ path, name, empty: await isEmpty(path) })
  }
  return found
}

/** Why a folder offered as left over stays after all; null when it may go. */
export async function unlinkedStays(
  folder: UnlinkedFolder,
  claims: readonly FolderClaim[],
  now: number,
): Promise<string | null> {
  if (!existsSync(folder.path)) return 'It is no longer there; measure again.'
  if (!(await isUnlinked(folder.path, claims, now))) return 'Something uses it again; measure again.'
  return folder.empty && !(await isEmpty(folder.path)) ? 'It holds files now; measure again.' : null
}
