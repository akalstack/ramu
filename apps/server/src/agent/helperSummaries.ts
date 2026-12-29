import type { ThreadHelperSummary } from '@ramu/shared/types'
import type { Db } from '../db'

/**
 * Helpers that are independently running for each thread, from one bounded query over its main sessions. Background
 * shell commands (a development server, for instance) are not unfinished work for the user's task, and activity
 * restored from provider history has no process behind it, so neither counts. A command the agent said it is waiting
 * on does count: the agent continues when it ends.
 */
const HOLDS_THREAD = `(COALESCE(json_extract(e.event, '$.taskType'), '') != 'local_bash'
          OR (json_extract(e.event, '$.taskType') = 'local_bash' AND json_extract(e.event, '$.awaited') = 1))`

const MAX_COMMAND_NAMES = 3

function summary(row: {
  active: number
  waiting: number | null
  commands: number | null
  names: string
}): ThreadHelperSummary {
  const names = (JSON.parse(row.names) as (string | null)[]).filter((name): name is string => !!name)
  return {
    active: row.active,
    waiting: row.waiting ?? 0,
    commands: row.commands ?? 0,
    ...(names.length ? { commandNames: [...new Set(names)].slice(0, MAX_COMMAND_NAMES) } : {}),
  }
}

export function readHelperSummaries(db: Db, taskId?: string): Map<string, ThreadHelperSummary> {
  const rows = db
    .prepare(
      `SELECT s.task_id AS taskId, COUNT(*) AS active,
        SUM(json_extract(e.event, '$.waitingFor') IS NOT NULL AND json_extract(e.event, '$.waitingFor') != '') AS waiting,
        SUM(COALESCE(json_extract(e.event, '$.taskType'), '') = 'local_bash') AS commands,
        json_group_array(CASE WHEN json_extract(e.event, '$.taskType') = 'local_bash' THEN json_extract(e.event, '$.name') END) AS names
      FROM agent_sessions s JOIN agent_events e INDEXED BY agent_events_running ON e.session_id = s.id
      WHERE s.parent_session_id IS NULL ${taskId === undefined ? '' : 'AND s.task_id = ?'}
        AND json_extract(e.event, '$.kind') = 'agent'
        AND json_extract(e.event, '$.status') = 'running'
        AND ${HOLDS_THREAD}
        AND COALESCE(json_extract(e.event, '$.recovered'), 0) = 0
      GROUP BY s.task_id`,
    )
    .all(...(taskId === undefined ? [] : [taskId])) as {
    taskId: string
    active: number
    waiting: number | null
    commands: number | null
    names: string
  }[]
  return new Map(rows.map((row) => [row.taskId, summary(row)]))
}

/** The same count for one session, for the status a task derives from its sessions. */
export function readSessionHelperSummary(db: Db, sessionId: string): ThreadHelperSummary {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS active,
        SUM(json_extract(e.event, '$.waitingFor') IS NOT NULL AND json_extract(e.event, '$.waitingFor') != '') AS waiting,
        SUM(COALESCE(json_extract(e.event, '$.taskType'), '') = 'local_bash') AS commands,
        json_group_array(CASE WHEN json_extract(e.event, '$.taskType') = 'local_bash' THEN json_extract(e.event, '$.name') END) AS names
      FROM agent_events e INDEXED BY agent_events_running
      WHERE e.session_id = ?
        AND json_extract(e.event, '$.kind') = 'agent'
        AND json_extract(e.event, '$.status') = 'running'
        AND ${HOLDS_THREAD}
        AND COALESCE(json_extract(e.event, '$.recovered'), 0) = 0`,
    )
    .get(sessionId) as { active: number; waiting: number | null; commands: number | null; names: string }
  return summary(row)
}
