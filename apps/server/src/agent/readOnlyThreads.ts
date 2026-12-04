import type { Db } from '../db'

/**
 * Threads that may only read, whatever access the person's defaults give: runs of a read-only routine, and later review
 * threads and requests from a channel's **Can ask** senders. Kept on the host, so the rule holds across restarts and
 * every session the thread starts.
 */
const key = (taskId: string) => `read-only-thread:${taskId}`

export function markReadOnly(db: Db, taskId: string): void {
  db.prepare(
    'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  ).run(key(taskId), 'true')
}

export function isReadOnlyThread(db: Db, taskId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(key(taskId)))
}

/** A deleted thread leaves no marker behind. */
export function forgetReadOnly(db: Db, taskId: string): void {
  db.prepare('DELETE FROM app_state WHERE key = ?').run(key(taskId))
}
