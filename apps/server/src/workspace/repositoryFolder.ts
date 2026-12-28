import { randomUUID } from 'node:crypto'
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { FolderProblem } from '@ramu/shared/workspace/repositoryRename'
import type { Db } from '../db'
import { swapPathsInText } from '../agent/folderFollow'
import { folderIdentity, isInside, RESERVED_NAME, swapFolder } from './ramuFolder'

/** The rename under way, kept until every record of the folder follows, so one cut short is settled at the next start. */
const JOURNAL = 'repository-rename'
/** Where repositories' folders were before each rename, oldest first. */
export const FORMER_FOLDERS = 'repository-former-folders'
const FORMER_KEPT = 200

/** A folder and its new place, each as saved and with links resolved. */
export type FolderPair = readonly [from: string, to: string]

interface Journal {
  projectId: string
  pairs: FolderPair[]
  dev: number
  ino: number
}

export interface FormerFolder {
  from: string
  to: string
  at: number
}

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code
const realOr = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

/** `path` in its new place, by the first pair it lies in. */
export const swapPairs = (path: string, pairs: readonly FolderPair[]): string => {
  for (const [from, to] of pairs) {
    const moved = swapFolder(path, from, to)
    if (moved !== path) return moved
  }
  return path
}

const because = (text: string, values: Record<string, string>): FolderProblem => ({ text, values })

/** Why `name` cannot name a folder on every system Ramu runs on, or null. */
export function folderNameProblem(name: string): FolderProblem | null {
  if (
    !name ||
    name.length > 100 ||
    // eslint-disable-next-line no-control-regex -- control characters are invalid in Windows file names
    /[\u0000-\u001f\u007f<>:"/\\|?*]/.test(name) ||
    /^[.\s~-]|[.\s]$/.test(name) ||
    RESERVED_NAME.test(name)
  )
    return because(
      '“{name}” is not a safe folder name. Leave out / \\ : * ? " < > | and a dot, dash or space at the start.',
      { name },
    )
  return null
}

/** Why the folder `from` cannot become `to`, or null. `inUse` are folders Ramu itself runs from or keeps data in. */
export function folderRenameProblem(
  db: Db,
  projectId: string,
  from: string,
  to: string,
  inUse: readonly string[],
): FolderProblem | null {
  let own: ReturnType<typeof lstatSync>
  try {
    own = lstatSync(from)
  } catch {
    return because('The folder {from} is not there.', { from })
  }
  if (own.isSymbolicLink()) return because('{from} is a link to another folder. Rename that folder itself.', { from })
  if (!own.isDirectory()) return because('The folder {from} is not there.', { from })
  if (dirname(from) === from || statSync(dirname(from)).dev !== own.dev)
    return because('{from} is a disk of its own, not a folder on one.', { from })
  try {
    if (!lstatSync(join(from, '.git')).isDirectory())
      return because('{from} is a worktree or submodule of another repository, which would lose it.', { from })
  } catch {
    // A folder without Git has no worktrees that point at it.
  }
  const real = realOr(from)
  if (inUse.some((path) => isInside(real, realOr(path))))
    return because('Ramu itself runs from {from} or keeps its data there.', { from })
  const others = db
    .prepare(
      `SELECT p.name AS name, r.root AS root FROM repositories r JOIN projects p ON p.id = r.project_id WHERE p.id != ?
       UNION SELECT name, root FROM projects WHERE id != ? AND root IS NOT NULL AND root != ''`,
    )
    .all(projectId, projectId) as { name: string; root: string }[]
  for (const other of others) {
    const root = realOr(other.root)
    if (isInside(real, root)) return because('{from} also holds the repository “{name}”.', { from, name: other.name })
    if (isInside(root, real)) return because('{from} lies inside the repository “{name}”.', { from, name: other.name })
  }
  try {
    accessSync(dirname(from), constants.W_OK)
    accessSync(from, constants.W_OK)
  } catch {
    return because('Ramu may not change {from}.', { from })
  }
  const there = lstatSync(to, { throwIfNoEntry: false })
  // A name that differs only in its letters' case is the same folder on a disk that ignores case.
  if (there && !(there.dev === own.dev && there.ino === own.ino)) return because('{to} already exists.', { to })
  return null
}

/** Renames in place; a new name is claimed first, since a rename silently takes an empty folder's place. */
function renameInPlace(from: string, to: string): void {
  const own = folderIdentity(from)
  const there = folderIdentity(to)
  const same = !!own && !!there && own.dev === there.dev && own.ino === there.ino
  if (same || process.platform === 'win32') {
    if (!same && existsSync(to)) throw new Error(`${to} already exists.`)
    return renameSync(from, to)
  }
  try {
    mkdirSync(to)
  } catch (error) {
    throw errorCode(error) === 'EEXIST' ? new Error(`${to} already exists.`) : error
  }
  try {
    renameSync(from, to)
  } catch (error) {
    rmdirSync(to)
    throw error
  }
}

function replaceFile(path: string, text: string): void {
  const file = realpathSync(path)
  const temp = `${file}.ramu-${randomUUID()}`
  try {
    writeFileSync(temp, text, { flag: 'wx', mode: statSync(file).mode })
    renameSync(temp, file)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

const readIfThere = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(errorCode(error) ?? '')) return null
    throw error
  }
}

/** Git settings that hold a path of this machine. A remote's address is never one of them. */
const PATH_SETTING = /^(\s*(?:hooksPath|worktree|excludesFile|attributesFile)\s*=\s*)(.*)$/gim

/**
 * Points a repository's worktrees and the repository at each other again after its folder went from the first to the
 * second place of `pairs`: what `git worktree repair` does, but whole, in one go, and the same way back.
 */
export function repointWorktrees(root: string, pairs: readonly FolderPair[]): void {
  const gitDir = join(root, '.git')
  const rewrite = (path: string, change: (text: string) => string) => {
    const text = readIfThere(path)
    if (text === null) return
    const next = change(text)
    if (next !== text) replaceFile(path, next)
  }
  const settings = (text: string) =>
    text.replace(
      PATH_SETTING,
      (_line, name: string, value: string) =>
        name + pairs.reduce((path, [from, to]) => (path === value ? swapPathsInText(path, from, to) : path), value),
    )
  for (const file of ['config', 'config.worktree']) rewrite(join(gitDir, file), settings)
  let names: string[]
  try {
    names = readdirSync(join(gitDir, 'worktrees'))
  } catch {
    return
  }
  for (const name of names) {
    const admin = join(gitDir, 'worktrees', name)
    rewrite(join(admin, 'config.worktree'), settings)
    const back = readIfThere(join(admin, 'gitdir'))?.trim()
    if (!back) continue
    // A relative path stays right: the folder kept its place among its neighbours, only its own name changed.
    const link = isAbsolute(back) ? swapPairs(back, pairs) : resolve(realpathSync(admin), back)
    if (isAbsolute(back) && link !== back) replaceFile(join(admin, 'gitdir'), `${link}\n`)
    rewrite(link, (text) => {
      const written = /^gitdir:\s*(.+?)\s*$/.exec(text)?.[1]
      if (!written) return text
      const at = isAbsolute(written) ? written : resolve(dirname(link), written)
      const now = swapPairs(at, pairs)
      if (now === at) return text
      return `gitdir: ${isAbsolute(written) ? now : relative(dirname(link), now)}\n`
    })
  }
}

const readState = <T>(db: Db, key: string, fallback: T): T => {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
  return row ? (JSON.parse(row.value) as T) : fallback
}
const writeState = (db: Db, key: string, value: unknown): void => {
  if (value === null) db.prepare('DELETE FROM app_state WHERE key = ?').run(key)
  else
    db.prepare(
      'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run(key, JSON.stringify(value))
}

/** Every string and key in `value` that is a path in the renamed folder, in its new place. */
function swapValue(value: unknown, pairs: readonly FolderPair[]): unknown {
  if (typeof value === 'string') return swapPairs(value, pairs)
  if (Array.isArray(value)) return value.map((item) => swapValue(item, pairs))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [swapPairs(key, pairs), swapValue(item, pairs)]),
    )
  return value
}

/** Every record of the host that holds a path in the folder; run inside a transaction. */
function moveRecords(db: Db, pairs: readonly FolderPair[]): void {
  // As JSON writes them, so a Windows path is found too.
  const written = pairs.map(([from]) => JSON.stringify(from).slice(1, -1))
  const holding = (column: string) => written.map(() => `instr(${column}, ?) > 0`).join(' OR ')
  const json = (table: string, key: string, column: string, skip: readonly string[] = []) => {
    const rows = db
      .prepare(`SELECT ${key} AS id, ${column} AS value FROM ${table} WHERE ${holding(column)}`)
      .all(...written) as { id: string; value: string }[]
    const save = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${key} = ?`)
    for (const row of rows) {
      if (skip.includes(row.id)) continue
      const next = JSON.stringify(swapValue(JSON.parse(row.value), pairs))
      if (next !== row.value) save.run(next, row.id)
    }
  }
  const plain = (table: string, key: string, column: string) => {
    const rows = db
      .prepare(`SELECT ${key} AS id, ${column} AS value FROM ${table} WHERE ${column} IS NOT NULL`)
      .all() as { id: string | number; value: string }[]
    const save = db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${key} = ?`)
    for (const row of rows) {
      const next = swapPairs(row.value, pairs)
      if (next !== row.value) save.run(next, row.id)
    }
  }
  plain('projects', 'id', 'root')
  plain('repositories', 'id', 'root')
  plain('bindings', 'rowid', 'cwd')
  plain('agent_sessions', 'id', 'cwd')
  json('agent_sessions', 'id', 'additional_dirs')
  json('agent_sessions', 'id', 'covers')
  plain('installed_skill_revisions', 'id', 'path')
  json('background_terminals', 'id', 'data')
  json('routines', 'id', 'data')
  json('app_state', 'key', 'value', [JOURNAL, FORMER_FOLDERS])
  // Only a review's folders: its whole record can be megabytes of changes. Saving one drops its summary, so that is kept.
  const reviews = db
    .prepare(
      `SELECT r.id, json_extract(r.data, '$.roots') AS roots, s.summary FROM change_reviews r
       LEFT JOIN change_review_summaries s ON s.id = r.id WHERE ${holding('r.data')}`,
    )
    .all(...written) as { id: string; roots: string | null; summary: string | null }[]
  const saveReview = db.prepare("UPDATE change_reviews SET data = json_set(data, '$.roots', json(?)) WHERE id = ?")
  const saveSummary = db.prepare('INSERT OR REPLACE INTO change_review_summaries (id, summary) VALUES (?, ?)')
  for (const row of reviews) {
    if (!row.roots) continue
    const roots = JSON.stringify(swapValue(JSON.parse(row.roots), pairs))
    if (roots === row.roots) continue
    saveReview.run(roots, row.id)
    if (row.summary) saveSummary.run(row.id, JSON.stringify(swapValue(JSON.parse(row.summary), pairs)))
  }
}

/** The folder's old and new place as records hold them: as saved, and with links in the path to it resolved. */
export function folderPairs(from: string, to: string): FolderPair[] {
  const real = join(realOr(dirname(from)), basename(from))
  return real === from
    ? [[from, to]]
    : [
        [from, to],
        [real, join(dirname(real), basename(to))],
      ]
}

/**
 * Renames a repository's folder and every record of it, as one step with nothing awaited in it: the folder, its
 * worktrees' links both ways and the host's records all follow, or all are as they were. What is under way is written
 * down first, so a stop halfway is settled at the next start (see {@link recoverRepositoryRename}).
 */
export function renameRepositoryFolder(
  db: Db,
  projectId: string,
  name: string,
  from: string,
  to: string,
): FolderPair[] {
  const pairs = folderPairs(from, to)
  const back = pairs.map(([a, b]) => [b, a] as const)
  const identity = folderIdentity(from)
  if (!identity) throw new Error(`The folder ${from} is not there.`)
  writeState(db, JOURNAL, { projectId, pairs, ...identity } satisfies Journal)
  let renamed = false
  try {
    renameInPlace(from, to)
    renamed = true
    repointWorktrees(to, pairs)
    db.exec('BEGIN IMMEDIATE')
    try {
      moveRecords(db, pairs)
      db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, projectId)
      db.prepare('UPDATE repositories SET name = ? WHERE project_id = ? AND root = ? AND name = ?').run(
        basename(to),
        projectId,
        to,
        basename(from),
      )
      writeState(db, FORMER_FOLDERS, [...formerFolders(db), { from, to, at: Date.now() }].slice(-FORMER_KEPT))
      writeState(db, JOURNAL, null)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  } catch (error) {
    if (renamed) {
      renameInPlace(to, from)
      repointWorktrees(from, back)
    }
    writeState(db, JOURNAL, null)
    throw error
  }
  return pairs
}

/**
 * Puts back a rename the host stopped in the middle of. The records change last and all at once, together with the
 * note of what is under way, so while that note is there they still name the old folder.
 */
export function recoverRepositoryRename(db: Db): void {
  const journal = readState<Journal | null>(db, JOURNAL, null)
  const pair = journal?.pairs[0]
  if (!journal || !pair) return
  const [from, to] = pair
  const is = (path: string) => {
    const there = folderIdentity(path)
    return !!there && there.dev === journal.dev && there.ino === journal.ino
  }
  try {
    if (is(to)) renameInPlace(to, from)
    else if (folderIdentity(to) && is(from) && !readdirSync(to).length) rmdirSync(to)
    if (is(from))
      repointWorktrees(
        from,
        journal.pairs.map(([a, b]) => [b, a] as const),
      )
    writeState(db, JOURNAL, null)
  } catch (error) {
    // Kept for the next start: the folder may be on a disk that is not there yet.
    console.error(`Putting back the folder ${from}, whose rename was cut short:`, error)
  }
}

export const formerFolders = (db: Db): FormerFolder[] => readState<FormerFolder[]>(db, FORMER_FOLDERS, [])

/** `path` as it is now, when it was written before its repository's folder was renamed and nothing is there any more. */
export function currentRepositoryPath(former: readonly FormerFolder[], path: string): string {
  const gone = !existsSync(path)
  return former.reduce(
    // A disk that ignores case still finds the old name when only its case changed.
    (at, { from, to }) => (gone || from.toLowerCase() === to.toLowerCase() ? swapPairs(at, folderPairs(from, to)) : at),
    path,
  )
}

/** What an agent of a session from before a rename is told, since its conversation may still hold the old path. */
export function renamedFoldersNote(db: Db, folders: readonly string[], since: number): string | undefined {
  const former = formerFolders(db)
  const notes = new Map<string, string>()
  for (const { from, at } of former) {
    if (at < since) continue
    const now = currentRepositoryPath(former, from)
    if (now !== from && folders.some((folder) => isInside(realOr(now), realOr(folder)))) notes.set(from, now)
  }
  if (!notes.size) return undefined
  return [...notes]
    .map(
      ([from, now]) =>
        `The repository folder ${from} was renamed to ${now}. Use the new path wherever this conversation, a note or a file names the old one; never make the old folder again.`,
    )
    .join('\n')
}
