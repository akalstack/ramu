import { basename } from 'node:path'
import { setImmediate as pause } from 'node:timers/promises'
import type { Db } from '../db'

/** A mention older than this no longer says the thread still uses the folder. */
const RECENT_MS = 7 * 24 * 3_600_000

/**
 * The scratchpads that open threads use besides their own, each with the first such thread's title: one it works in, or
 * one a message of the last week names. Threads often hand a picture or a script on by its path.
 */
export async function scratchpadUses(
  db: Db,
  root: string,
  threads: readonly { taskId: string; title: string }[],
  now: number,
): Promise<Map<string, string>> {
  const uses = new Map<string, string>()
  const named = new RegExp(`${basename(root).replace(/[^\w-]/g, '\\$&')}/([\\w-]{36})(?![\\w-])`, 'g')
  const places = db.prepare(`SELECT id, cwd || ' ' || additional_dirs AS text FROM agent_sessions WHERE task_id = ?`)
  const messages = db.prepare(
    `SELECT event AS text FROM agent_events INDEXED BY agent_events_activity WHERE session_id = ?
      AND json_extract(event, '$.at') >= ? AND json_extract(event, '$.kind') IN ('user', 'result')
      AND json_extract(event, '$.steered') IS NULL AND json_extract(event, '$.agentId') IS NULL`,
  )
  for (const { taskId, title } of threads) {
    const collect = ({ text }: { text: string }) => {
      for (const [, id] of text.matchAll(named)) if (id !== taskId && !uses.has(id!)) uses.set(id!, title)
    }
    for (const session of places.all(taskId) as { id: string; text: string }[]) {
      collect(session)
      for (const message of messages.all(session.id, now - RECENT_MS) as { text: string }[]) collect(message)
    }
    await pause()
  }
  return uses
}
