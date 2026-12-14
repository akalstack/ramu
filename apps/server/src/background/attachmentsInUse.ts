import { setImmediate as pause } from 'node:timers/promises'
import type { Db } from '../db'

const UUID = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/g

/**
 * Every attachment id the given threads' histories name, and every one saved state names (drafts and queued messages),
 * so cleanup never deletes a file something still shows or is about to send. Reads one session at a time, pausing
 * between them, so a long history never stalls the service.
 */
export async function attachmentsInUse(db: Db, taskIds: readonly string[]): Promise<Set<string>> {
  const ids = new Set<string>()
  const collect = (text: unknown) => {
    for (const [id] of String(text).matchAll(UUID)) ids.add(id)
  }
  const sessions = db.prepare('SELECT id FROM agent_sessions WHERE task_id = ?')
  const events = db.prepare('SELECT event FROM agent_events WHERE session_id = ?')
  for (const taskId of taskIds)
    for (const { id } of sessions.all(taskId) as { id: string }[]) {
      for (const row of events.all(id) as { event: string }[]) collect(row.event)
      await pause()
    }
  for (const row of db.prepare('SELECT value FROM app_state').all() as { value: string }[]) collect(row.value)
  for (const row of db.prepare('SELECT * FROM agent_sessions').all()) collect(JSON.stringify(row))
  return ids
}
