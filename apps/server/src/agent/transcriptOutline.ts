import type { DatabaseSync } from 'node:sqlite'
import type { AgentEvent } from '@ramu/shared/types'
import { KEPT_CHARS } from './eventBodies'

/**
 * A row without the long parts of it a reader of the whole conversation has no use for: what tools were given and
 * returned, which is nearly all of a long thread, and the agent's thinking. Every row is still there, so an event's
 * place in the list is its place in the thread.
 */
const OUTLINE_SQL = `SELECT seq, CASE json_extract(event, '$.kind')
    WHEN 'tool-use' THEN json_remove(event, '$.input', '$.content')
    WHEN 'tool-result' THEN json_remove(event, '$.content')
    WHEN 'thinking' THEN json_object('kind', 'thinking')
    ELSE event END AS outline,
  json_extract(event, '$.ramuBody') IS NOT NULL AND length(json_extract(event, '$.summary')) >= ${KEPT_CHARS} AS cut
  FROM agent_events WHERE session_id = ? ORDER BY seq`

/**
 * A thread's events in order, one at a time, without their long parts. A thread of 50,000 events read whole takes close
 * to a gigabyte, which the system does not get back for a long time after.
 */
export function* transcriptOutline(db: DatabaseSync, sessionId: string): Generator<AgentEvent> {
  const whole = db.prepare('SELECT event FROM agent_events WHERE session_id = ? AND seq = ?')
  const rows = db.prepare(OUTLINE_SQL).iterate(sessionId) as Iterable<unknown> as Iterable<{
    seq: number
    outline: string
    cut: number
  }>
  for (const row of rows) {
    const event = JSON.parse(row.outline) as AgentEvent
    // The row of a large event keeps only the start of each long text in it.
    if (row.cut && 'summary' in event) {
      const { event: text } = whole.get(sessionId, row.seq) as { event: string }
      event.summary = (JSON.parse(text) as typeof event).summary
    }
    yield event
  }
}
