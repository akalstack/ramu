// The reads the read pool runs. They need only a connection, so the host's own thread and the pool's workers run the
// same code and cannot answer differently.
import type { DatabaseSync } from 'node:sqlite'
import type { AgentEvent } from '@ramu/shared/types'
import type { ActivityRow } from '@ramu/shared/usageAcrossHosts'
import { readTranscript, type TranscriptJob, type TranscriptRead } from './transcriptQueries'
import { storedActivity, storedCostRows, type StoredCostRow } from './costReport'
import { transcriptOf } from './handoff'
import { threadFiles } from './threadFiles'
import type { ThreadFiles } from '@ramu/shared/chat/workContents'
import { readTrace, type TraceEntry } from '../memory/trace'

export type ReadJob =
  | { kind: 'transcript'; job: TranscriptJob }
  | { kind: 'costRows'; since: number; sessions?: readonly string[] }
  | { kind: 'activity'; since: number }
  /** Every finished turn of one thread, its helpers' included. */
  | { kind: 'threadCostRows'; taskId: string }
  /** Learning's excerpts of events `start`..`end`. */
  | { kind: 'trace'; sessionId: string; start: number; end: number }
  /** What the person added to these threads. */
  | { kind: 'files'; taskIds: readonly string[] }
  /** The visible conversation as `transcriptOf` writes it. */
  | { kind: 'conversation'; sessionId: string }

interface ReadAnswers {
  transcript: TranscriptRead
  costRows: StoredCostRow[]
  threadCostRows: StoredCostRow[]
  activity: ActivityRow[]
  trace: TraceEntry[]
  conversation: string
  files: ThreadFiles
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
    case 'threadCostRows': {
      const sessions = db.prepare('SELECT id FROM agent_sessions WHERE task_id = ?').all(job.taskId) as { id: string }[]
      return sessions.length
        ? storedCostRows(
            db,
            0,
            sessions.map((session) => session.id),
          )
        : []
    }
    case 'trace':
      return readTrace(db, job.sessionId, job.start, job.end)
    case 'files':
      return threadFiles(db, job.taskIds)
    case 'conversation': {
      const rows = db
        .prepare('SELECT event FROM agent_events WHERE session_id = ? ORDER BY seq')
        .all(job.sessionId) as { event: string }[]
      return transcriptOf(rows.map((row) => JSON.parse(row.event) as AgentEvent))
    }
  }
}
