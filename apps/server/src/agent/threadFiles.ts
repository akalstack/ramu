import type { DatabaseSync } from 'node:sqlite'
import type { ThreadFiles } from '@ramu/shared/chat/workContents'

/** The conversations of these threads. The files added to them are no longer listed; see `ThreadFiles.added`. */
export function threadFiles(db: DatabaseSync, taskIds: readonly string[]): ThreadFiles {
  const marks = taskIds.map(() => '?').join(',')
  const sessions = db
    .prepare(`SELECT id, task_id AS taskId FROM agent_sessions WHERE task_id IN (${marks})`)
    .all(...taskIds) as { id: string; taskId: string }[]
  return { added: [], sessions: Object.fromEntries(sessions.map(({ id, taskId }) => [id, taskId])) }
}
