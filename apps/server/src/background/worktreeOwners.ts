import { execFile } from 'node:child_process'
import { readdir, readlink, realpath } from 'node:fs/promises'
import { basename, dirname, resolve, sep } from 'node:path'
import { setImmediate as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { Db } from '../db'

const run = promisify(execFile)

/** A mention older than this no longer says a thread still uses the folder. */
const RECENT_MS = 7 * 24 * 3_600_000
/** Rows of a transcript read at a time, so a long one never holds the host up. */
const ROWS = 2000

const within = (path: string, folder: string) => path === folder || path.startsWith(folder + sep)

/** A worktree of no thread, with when it was made. */
export interface LooseFolder {
  path: string
  madeAt: number
}

/**
 * The thread that made each worktree, for those one can be told for: one whose agent worked in it, or whose agent ran
 * `git worktree add` with its path. Only threads that ran while it was made are read. `known` keeps the answers, which
 * never change.
 */
export async function worktreeMakers(
  db: Db,
  folders: readonly LooseFolder[],
  known: Map<string, string | null>,
): Promise<Map<string, string>> {
  const asked = folders.filter(({ path, madeAt }) => !known.has(`${path}:${madeAt}`))
  const sessions = db.prepare(
    `SELECT s.id, s.task_id AS taskId, s.cwd || ' ' || s.additional_dirs AS places,
      (SELECT MAX(seq) FROM agent_events WHERE session_id = s.id) AS last,
      (SELECT json_extract(event, '$.at') FROM agent_events WHERE session_id = s.id ORDER BY seq LIMIT 1) AS since,
      (SELECT json_extract(event, '$.at') FROM agent_events WHERE session_id = s.id ORDER BY seq DESC LIMIT 1) AS until
      FROM agent_sessions s`,
  )
  const adding = db.prepare(
    `SELECT event FROM agent_events WHERE session_id = ? AND seq > ? AND seq <= ? AND event LIKE '%worktree add%'`,
  )
  if (asked.length) {
    const found = new Map<string, string>()
    const all = sessions.all() as {
      id: string
      taskId: string
      places: string
      last: number | null
      since: number | null
      until: number | null
    }[]
    for (const session of all) {
      const left = asked.filter(({ path }) => !found.has(path))
      if (!left.length) break
      for (const { path } of left) if (names(session.places, path)) found.set(path, session.taskId)
      const then = left.filter(
        ({ path, madeAt }) =>
          !found.has(path) &&
          session.since !== null &&
          session.until !== null &&
          madeAt >= session.since - 60_000 &&
          madeAt <= session.until + 3_600_000,
      )
      if (!then.length) continue
      for (let from = 0; from < (session.last ?? 0); from += ROWS) {
        for (const { event } of adding.all(session.id, from, from + ROWS) as { event: string }[])
          for (const { path } of then)
            // The whole path, or its last two folders where the command went into the first ones.
            if (names(event, path) || names(event, `${basename(dirname(path))}/${basename(path)}`))
              found.set(path, session.taskId)
        await pause()
      }
    }
    for (const { path, madeAt } of asked) known.set(`${path}:${madeAt}`, found.get(path) ?? null)
  }
  return new Map(
    folders.flatMap(({ path, madeAt }) => {
      const taskId = known.get(`${path}:${madeAt}`)
      return taskId ? [[path, taskId] as const] : []
    }),
  )
}

/** Whether a text names a folder, or something in it, and not a longer name that starts the same. */
export function names(text: string, path: string): boolean {
  for (let at = text.indexOf(path); at >= 0; at = text.indexOf(path, at + 1))
    if (!/[\w.-]/.test(text[at + path.length] ?? '')) return true
  return false
}

/** The folders open threads use, each with the first such thread's title: one it works in, or one a message names. */
export async function worktreeUses(
  db: Db,
  paths: readonly string[],
  threads: readonly { taskId: string; title: string }[],
  now: number,
): Promise<Map<string, string>> {
  const uses = new Map<string, string>()
  if (!paths.length) return uses
  const places = db.prepare(`SELECT id, cwd || ' ' || additional_dirs AS text FROM agent_sessions WHERE task_id = ?`)
  const messages = db.prepare(
    `SELECT event AS text FROM agent_events INDEXED BY agent_events_activity WHERE session_id = ?
      AND json_extract(event, '$.at') >= ? AND json_extract(event, '$.kind') IN ('user', 'result')
      AND json_extract(event, '$.steered') IS NULL AND json_extract(event, '$.agentId') IS NULL`,
  )
  for (const { taskId, title } of threads) {
    const collect = ({ text }: { text: string }) => {
      for (const path of paths) if (!uses.has(path) && names(text, path)) uses.set(path, title)
    }
    for (const session of places.all(taskId) as { id: string; text: string }[]) {
      collect(session)
      for (const message of messages.all(session.id, now - RECENT_MS) as { text: string }[]) collect(message)
    }
    await pause()
  }
  return uses
}

/** `lsof -Fn`: the working folder of each process, on lines that start with `n`. */
export const parseWorkingFolders = (stdout: string): string[] =>
  stdout.split('\n').flatMap((line) => (line.startsWith('n/') ? [line.slice(1)] : []))

/** The folders running programs work in; null where the system does not say. */
async function workingFolders(): Promise<string[] | null> {
  if (process.platform === 'linux') {
    const pids = (await readdir('/proc').catch(() => [] as string[])).filter((name) => /^\d+$/.test(name))
    const folders = await Promise.all(pids.map((pid) => readlink(`/proc/${pid}/cwd`).catch(() => '')))
    return folders.filter(Boolean)
  }
  if (process.platform !== 'darwin') return null
  try {
    // `-b` and `-w` keep it from waiting on a network drive that does not answer.
    const { stdout } = await run('/usr/sbin/lsof', ['-b', '-w', '-a', '-d', 'cwd', '-Fn'], {
      timeout: 15_000,
      maxBuffer: 16_000_000,
    })
    return parseWorkingFolders(stdout)
  } catch (error) {
    // It exits with 1 when some process may not be read, and still lists the rest.
    const out = (error as { stdout?: string }).stdout
    return out ? parseWorkingFolders(out) : null
  }
}

/** The programs' own command lines, which name a folder they were started from or were given. */
async function commandLines(): Promise<string | null> {
  if (process.platform === 'win32') return null
  return run('ps', ['-axww', '-o', 'command='], { timeout: 15_000, maxBuffer: 32_000_000 }).then(
    // The programs that measure a folder name it too, and use nothing.
    ({ stdout }) => stdout.replace(/^(?:\S*\/)?(?:du|nice|ps|lsof) .*$/gm, ''),
    () => null,
  )
}

/** Which of these folders a running program works in or was started with; null where that cannot be told. */
export async function foldersInUse(paths: readonly string[]): Promise<Set<string> | null> {
  if (!paths.length) return new Set()
  const [folders, commands] = await Promise.all([workingFolders(), commandLines()])
  if (!folders || commands === null) return null
  const used = new Set<string>()
  for (const path of paths) {
    const real = await realpath(path).catch(() => resolve(path))
    const lines = commands.split('\n')
    if (
      folders.some((folder) => within(folder, path) || within(folder, real)) ||
      lines.some((line) => names(line, path) || names(line, real))
    )
      used.add(path)
  }
  return used
}
