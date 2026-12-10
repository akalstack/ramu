import type { DatabaseSync } from 'node:sqlite'
import type { AgentEvent } from '@ramu/shared/types'

/** One step of a thread as learning reads it: bounded excerpts of what was said, called and answered. */
export interface TraceEntry {
  seq: number
  kind: string
  text: string
  isError?: boolean
  tool?: string
}

/**
 * What happened in the thread's events `start`..`end` (by position, as `Array.slice` counts), reading and parsing only
 * those rows.
 */
export function readTrace(db: DatabaseSync, sessionId: string, start: number, end: number): TraceEntry[] {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM agent_events WHERE session_id = ?').get(sessionId) as {
    count: number
  }
  const at = (index: number) => (index < 0 ? Math.max(count + index, 0) : Math.min(index, count))
  const from = at(start)
  const to = at(end)
  if (to <= from) return []
  const rows = db
    .prepare('SELECT event FROM agent_events WHERE session_id = ? ORDER BY seq LIMIT ? OFFSET ?')
    .all(sessionId, to - from, from) as { event: string }[]
  return traceOf(
    rows.map((row) => JSON.parse(row.event) as AgentEvent),
    start,
  )
}

/** The trace of events that were the thread's from position `start` on. */
export function traceOf(events: readonly AgentEvent[], start: number): TraceEntry[] {
  return events.flatMap<TraceEntry>((event, i) => {
    const seq = start + i + 1
    if (event.kind === 'user' || event.kind === 'text')
      return [{ seq, kind: event.kind, text: event.text.slice(0, 5000) }]
    if (event.kind === 'tool-use' || event.kind === 'tool-result')
      return [
        {
          seq,
          kind: event.kind,
          text: event.summary.slice(0, 1000),
          ...(event.kind === 'tool-result' ? { isError: event.isError } : { tool: event.name }),
        },
      ]
    return []
  })
}
