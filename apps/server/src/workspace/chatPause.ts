import type { PausedBy, StillRunning } from '@ramu/shared/chat/chatPause'
import type { Db } from '../db'
import { isInAppChat } from './channelThreads'

/**
 * Pause holds work rather than cancelling it: everything that would start a turn asks `heldByPause` and waits. The mark
 * sits on the thread that was paused (a chat, or a thread a paired host's chat started here) and covers what it started.
 */
export const pauseKey = (taskId: string) => `pause:${taskId}`
/**
 * A thread the person wrote in while paused, which runs until the next pause. Holds the times of those pauses. On the
 * paused project itself it lets only the person's own messages through (see `answersWhilePaused`).
 */
export const pauseExemptKey = (taskId: string) => `pause-exempt:${taskId}`

export interface PauseRecord {
  at: number
  /** Who paused a project; absent on a thread a paired host paused and in records from before it was kept. */
  by?: PausedBy
  /** Sessions whose turn the pause stopped, which Resume tells to go on. */
  stopped: string[]
  /** Sessions whose goal the pause paused, which Resume resumes. */
  goals: string[]
  /** Threads on linked hosts that were paused there, which Resume resumes there. */
  remote: { hostId: string; taskId: string }[]
  running: StillRunning[]
}

function read<T>(db: Db, key: string): T | null {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined
  return row ? (JSON.parse(row.value) as T) : null
}

export const pauseRecord = (db: Db, taskId: string) => read<PauseRecord>(db, pauseKey(taskId))

const anyPause = (db: Db) =>
  !!db.prepare("SELECT 1 FROM app_state WHERE key >= 'pause:' AND key < 'pause;' LIMIT 1").get()

/** Starting threads is bounded in depth, so this many links up always reaches the chat. */
const MOST_LINKS = 16

/** The paused thread that holds `taskId` back, or null when it may run. */
export function heldByPause(db: Db, taskId: string): string | null {
  if (!anyPause(db)) return null
  const parent = db.prepare('SELECT source_task_id AS id FROM thread_links WHERE target_task_id = ?')
  const exempt = read<number[]>(db, pauseExemptKey(taskId)) ?? []
  let current: string | null | undefined = taskId
  for (let links = 0; current && links < MOST_LINKS; links++) {
    const record = pauseRecord(db, current)
    // A project is paused as a whole: writing in it is answered, and it stays paused.
    if (record && (!exempt.includes(record.at) || (current === taskId && isInAppChat(db, taskId)))) return current
    current = (parent.get(current) as { id: string | null } | undefined)?.id
  }
  return null
}

/** `root` and the threads it started, and theirs. */
export function pauseMembers(db: Db, root: string): string[] {
  const children = db.prepare('SELECT target_task_id AS id FROM thread_links WHERE source_task_id = ?')
  const found = new Set([root])
  for (const id of found) for (const child of children.all(id) as { id: string }[]) found.add(child.id)
  return [...found]
}

/** Every held thread, for thread lists; nothing is read beyond one row while nothing is paused. */
export function heldTasks(db: Db): Set<string> {
  if (!anyPause(db)) return new Set()
  const roots = db.prepare("SELECT key FROM app_state WHERE key >= 'pause:' AND key < 'pause;'").all() as {
    key: string
  }[]
  const members = roots.flatMap(({ key }) => pauseMembers(db, key.slice('pause:'.length)))
  return new Set(members.filter((id) => heldByPause(db, id)))
}

/**
 * Whether a paused project answers the person: they wrote in it since the pause, so their own messages there take their
 * turns, and whatever else would start one waits for Resume.
 */
export function answersWhilePaused(db: Db, taskId: string): boolean {
  const record = pauseRecord(db, taskId)
  return !!record && isInAppChat(db, taskId) && !!read<number[]>(db, pauseExemptKey(taskId))?.includes(record.at)
}

/** The person wrote in a held thread, so it runs; a paused project answers them and stays paused. */
export function exemptFromPause(db: Db, taskId: string): void {
  // A thread held through two pauses up its chain is let go of each.
  for (let root = heldByPause(db, taskId); root; root = heldByPause(db, taskId)) {
    letThrough(db, taskId, root)
    if (root === taskId && isInAppChat(db, taskId)) return
  }
}

/**
 * What a paused project does for the person's message runs too: a thread it starts or writes to in its answer. So does
 * one started by a thread that already runs that way.
 */
export function exemptForAnswer(db: Db, source: string, taskId: string, started = false): void {
  const root = heldByPause(db, taskId)
  if (!root) return
  if (root === source ? answersWhilePaused(db, source) : started && !heldByPause(db, source))
    letThrough(db, taskId, root)
}

function letThrough(db: Db, taskId: string, root: string): void {
  db.prepare(
    'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  ).run(
    pauseExemptKey(taskId),
    JSON.stringify([...(read<number[]>(db, pauseExemptKey(taskId)) ?? []), pauseRecord(db, root)!.at]),
  )
}
