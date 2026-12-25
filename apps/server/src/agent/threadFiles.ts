import type { DatabaseSync } from 'node:sqlite'
import type { AddedFile, ThreadFiles } from '@ramu/shared/chat/workContents'
import type { Attachment } from '@ramu/shared/types'

/**
 * The files the person added to these threads, newest first, read by the kind index. What another thread sent is not
 * theirs, and a message kept short holds only its files here, never its text.
 */
export function threadFiles(db: DatabaseSync, taskIds: readonly string[], limit = 300): ThreadFiles {
  const marks = taskIds.map(() => '?').join(',')
  const sessions = db
    .prepare(`SELECT id, task_id AS taskId FROM agent_sessions WHERE task_id IN (${marks})`)
    .all(...taskIds) as { id: string; taskId: string }[]
  const read = db.prepare(
    `SELECT json_extract(event, '$.attachments') AS files, COALESCE(json_extract(event, '$.at'), 0) AS at
     FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user'
       AND json_extract(event, '$.attachments') IS NOT NULL AND json_extract(event, '$.from') IS NULL
     ORDER BY seq DESC LIMIT ?`,
  )
  const added = new Map<string, AddedFile>()
  for (const { id, taskId } of sessions)
    for (const row of read.all(id, limit) as { files: string; at: number }[])
      for (const file of JSON.parse(row.files) as Attachment[])
        if (!added.has(file.id)) added.set(file.id, { ...file, taskId, at: row.at })
  return {
    added: [...added.values()].sort((a, b) => b.at - a.at).slice(0, limit),
    sessions: Object.fromEntries(sessions.map(({ id, taskId }) => [id, taskId])),
  }
}
