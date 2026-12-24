import { questionChoices } from '@ramu/shared/chat/inputSummary'
import { questionPreview } from '@ramu/shared/chat/questions'
import type { AgentQuestion, ThreadInputRequest, ThreadInputSummary } from '@ramu/shared/types'
import type { Db } from '../db'

/** One bounded query for list context, independent of transcript size; rebuilds honestly after rewind/restart. */
export function readInputSummaries(db: Db, taskId?: string): Map<string, ThreadInputSummary> {
  const rows = db
    .prepare(
      `WITH pending AS (
    SELECT s.id AS sessionId, e.seq, json_extract(e.event, '$.requestId') AS requestId,
      CASE json_extract(e.event, '$.kind') WHEN 'permission-request' THEN 'approval' WHEN 'question' THEN 'question' WHEN 'secret-request' THEN 'question' ELSE 'connector' END AS kind,
      substr(CASE json_extract(e.event, '$.kind')
        WHEN 'permission-request' THEN COALESCE(NULLIF(json_extract(e.event, '$.title'), ''), json_extract(e.event, '$.toolName'))
        WHEN 'secret-request' THEN json_extract(e.event, '$.label')
        ELSE json_extract(e.event, '$.message') END, 1, 240) AS title,
      CASE WHEN json_extract(e.event, '$.kind') = 'elicitation' THEN substr(NULLIF(json_extract(e.event, '$.serverName'), ''), 1, 100) END AS connectorName,
      CASE WHEN json_extract(e.event, '$.kind') = 'question' THEN json_extract(e.event, '$.questions') END AS questionsJson,
      json_extract(e.event, '$.responseMode') AS responseMode,
      json_extract(e.event, '$.requestSource.sessionId') AS sourceSession,
      json_extract(e.event, '$.requestSource.agentId') AS sourceAgent,
      substr(json_extract(e.event, '$.requestSource.name'), 1, 100) AS sourceName,
      json_extract(e.event, '$.requestSource.requestId') AS sourceRequest
    -- CROSS JOIN keeps sessions first, so each one seeks its requests by kind instead of scanning every event.
    FROM agent_sessions s CROSS JOIN agent_events e ON e.session_id = s.id
    -- A restart leaves threads restored, and the agent's own requests ended with it; Ramu answers a routine step's
    -- approval itself, so those still wait for the person.
    WHERE (s.state IN ('starting','running','needs-input','idle') OR (s.state = 'restored'
        AND json_extract(e.event, '$.kind') = 'question'
        AND json_extract(e.event, '$.routineRunId') IS NOT NULL))
      ${taskId === undefined ? '' : 'AND s.task_id = ?'}
      AND json_extract(e.event, '$.kind') IN ('permission-request','question','elicitation','secret-request')
      AND (json_extract(e.event, '$.agentId') IS NULL OR json_extract(e.event, '$.requestSource') IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM agent_events r WHERE r.session_id = s.id AND r.seq > e.seq
        AND (json_extract(r.event, '$.agentId') IS NULL OR json_extract(r.event, '$.requestSource') IS NOT NULL)
        AND json_extract(r.event, '$.requestId') = json_extract(e.event, '$.requestId')
        AND json_extract(r.event, '$.kind') IN ('request-resolved','permission-request','question','elicitation','secret-request'))
  ), ranked AS (
    SELECT *, COUNT(*) OVER (PARTITION BY sessionId) AS count,
      SUM(kind = 'approval') OVER (PARTITION BY sessionId) AS approvals,
      SUM(kind = 'connector') OVER (PARTITION BY sessionId) AS connectors,
      ROW_NUMBER() OVER (PARTITION BY sessionId ORDER BY kind != 'approval', seq) AS rank
    FROM pending
  ) SELECT * FROM ranked WHERE rank <= 3`,
    )
    .all(...(taskId === undefined ? [] : [taskId])) as unknown as (ThreadInputRequest & {
    count: number
    approvals: number
    connectors: number
    connectorName: string | null
    questionsJson: string | null
    responseMode: string | null
    sourceSession: string | null
    sourceAgent: string | null
    sourceName: string | null
    sourceRequest: string | null
  })[]
  const summaries = new Map<string, ThreadInputSummary>()
  for (const row of rows) {
    const summary = summaries.get(row.sessionId) ?? {
      count: row.count,
      approvals: row.approvals,
      connectors: row.connectors,
      requests: [],
    }
    const questions = row.questionsJson ? (JSON.parse(row.questionsJson) as AgentQuestion[]) : undefined
    const choices = questions ? questionChoices(questions, row.responseMode ?? undefined) : undefined
    const open = questions?.length === 1 ? questions[0]!.open : undefined
    summary.requests.push({
      sessionId: row.sessionId,
      requestId: row.requestId,
      kind: row.kind,
      title: questions ? questionPreview(questions[0]?.question ?? '') : (row.title ?? ''),
      ...(row.connectorName ? { connector: row.connectorName } : {}),
      ...(choices ? { choices } : {}),
      ...(open ? { open } : {}),
      ...(row.sourceSession && row.sourceAgent
        ? {
            source: {
              sessionId: row.sourceSession,
              agentId: row.sourceAgent,
              name: row.sourceName ?? '',
              ...(row.sourceRequest ? { requestId: row.sourceRequest } : {}),
            },
          }
        : {}),
    })
    summaries.set(row.sessionId, summary)
  }
  return summaries
}
