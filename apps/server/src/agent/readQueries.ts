// The reads the read pool runs. They need only a connection, so the host's own thread and the pool's workers run the
// same code and cannot answer differently.
import type { DatabaseSync } from 'node:sqlite'
import type { AgentEvent } from '@ramu/shared/types'
import type { ActivityRow } from '@ramu/shared/usageAcrossHosts'
import { readTranscript, type TranscriptJob, type TranscriptRead } from './transcriptQueries'
import { storedActivity, storedCostRows, type StoredCostRow } from './costReport'
import { transcriptOf } from './handoff'
import { readTrace, type TraceEntry } from '../memory/trace'

export type ReadJob =
  | { kind: 'transcript'; job: TranscriptJob }
  | { kind: 'costRows'; since: number; sessions?: readonly string[] }
  | { kind: 'activity'; since: number }
  /** Learning's excerpts of events `start`..`end`. */
  | { kind: 'trace'; sessionId: string; start: number; end: number }
  /** The visible conversation as `transcriptOf` writes it. */
  | { kind: 'conversation'; sessionId: string }

interface ReadAnswers {
  transcript: TranscriptRead
  costRows: StoredCostRow[]
  activity: ActivityRow[]
  trace: TraceEntry[]
  conversation: string
}

export type ReadAnswer<J extends ReadJob> = ReadAnswers[J['kind']]

export function runRead<J extends ReadJob>(db: DatabaseSync, job: J): ReadAnswer<J> {
  return answer(db, job) as ReadAnswer<J>
}

function answer(db: DatabaseSync, job: ReadJob): ReadAnswers[ReadJob['kind']] {
  switch (job.kind) {
    case 'transcript':
      return readTranscript(db, job.job)
    case 'costRows':
      return storedCostRows(db, job.since, job.sessions)
    case 'activity':
      return storedActivity(db, job.since)
    case 'trace':
      return readTrace(db, job.sessionId, job.start, job.end)
    case 'conversation': {
      const rows = db
        .prepare('SELECT event FROM agent_events WHERE session_id = ? ORDER BY seq')
        .all(job.sessionId) as { event: string }[]
      return transcriptOf(rows.map((row) => JSON.parse(row.event) as AgentEvent))
    }
  }
}
