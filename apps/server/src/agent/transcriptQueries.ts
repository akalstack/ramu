// The reads that can cover a whole transcript. They need only a connection, so the host's own thread and the read
// worker run the same code and cannot answer differently.
import type { DatabaseSync } from 'node:sqlite'
import { withoutToolPictures } from '@ramu/shared/chat/toolPictures'
import type { AgentEvent } from '@ramu/shared/types'

/** The most serialized transcript rows `changes` replays before it sends a snapshot instead. */
export const MAX_CHANGE_BYTES = 4_000_000

export interface TranscriptRow {
  seq: number
  event: AgentEvent
}

export type TranscriptJob = { sessionId: string; /** Leave out what `toolPictures` does. */ later?: boolean } & (
  | {
      kind: 'changes'
      cursor: number
      knownLastSeq: number
      limit?: number
      maxBytes?: number
      paged?: boolean
      snapshotAfter?: number
    }
  | { kind: 'tail'; maxRows?: number; maxBytes?: number }
  | { kind: 'events' }
)

export interface TranscriptRead {
  /** The newest change and row this read could see. */
  head: { rev: number; seq: number }
  events: TranscriptRow[]
  /** Only what changed since a cursor, rather than a run of rows in order. */
  delta?: boolean
  changes?: { reset: boolean; cursor: number; more?: true; after?: number }
  complete?: boolean
}

interface StoredRow {
  seq: number
  event: string
  rev: number
}

export function readTranscript(db: DatabaseSync, job: TranscriptJob): TranscriptRead {
  const { sessionId: id } = job
  const head = db
    .prepare('SELECT COALESCE(MAX(rev), 0) AS rev, COALESCE(MAX(seq), 0) AS seq FROM agent_events WHERE session_id = ?')
    .get(id) as { rev: number; seq: number }
  const parse = ({ seq, event }: { seq: number; event: string }): TranscriptRow => {
    const parsed = JSON.parse(event) as AgentEvent
    return { seq, event: job.later ? withoutToolPictures(id, seq, parsed) : parsed }
  }
  const all = (after = 0) =>
    (
      db
        .prepare('SELECT seq, event FROM agent_events WHERE session_id = ? AND seq > ? ORDER BY seq')
        .all(id, after) as unknown as StoredRow[]
    ).map(parse)
  if (job.kind === 'events') return { head, events: all() }
  if (job.kind === 'tail') return { head, ...readTail(db, job, all) }

  const { cursor, knownLastSeq, limit = 2000, maxBytes = MAX_CHANGE_BYTES, paged = false, snapshotAfter } = job
  /**
   * As many rows as fit the bounds, and always one, so a single oversized row cannot stall the catch-up. Rows are read
   * one at a time, and counted as they will be sent, so nothing past the bound is read and a picture left out takes none.
   */
  const take = (sql: string, from: number) => {
    const events: TranscriptRow[] = []
    let bytes = 0
    let last = 0
    for (const row of db.prepare(sql).iterate(id, from) as Iterable<unknown> as Iterable<StoredRow>) {
      if (events.length === limit) return { events, bytes, last, more: true }
      const parsed = parse(row)
      const size = job.later ? JSON.stringify(parsed.event).length : row.event.length
      if (events.length && bytes + size > maxBytes) return { events, bytes: bytes + size, last, more: true }
      bytes += size
      last = row.rev
      events.push(parsed)
    }
    return { events, bytes, last, more: false }
  }
  const usable = cursor > 0 && cursor <= head.rev && knownLastSeq <= head.seq
  const changed = usable
    ? take('SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND rev > ? ORDER BY rev', cursor)
    : null
  // A replay is bounded by rows and by serialized size; past either, the client gets the authoritative snapshot.
  if (changed && !changed.more && changed.bytes <= maxBytes && !(paged && snapshotAfter))
    return { head, events: changed.events, delta: true, changes: { reset: false, cursor: head.rev } }
  if (changed && paged && (changed.more || changed.bytes > maxBytes))
    return {
      head,
      events: changed.events,
      delta: true,
      changes: { reset: false, cursor: changed.last, more: true },
    }
  if (paged && snapshotAfter !== undefined) {
    const page = take(
      'SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND seq > ? ORDER BY seq',
      snapshotAfter,
    )
    return {
      head,
      events: page.events,
      changes: {
        reset: snapshotAfter === 0,
        cursor: head.rev,
        ...(page.more ? { more: true, after: page.events.at(-1)!.seq } : {}),
      },
    }
  }
  return { head, events: all(), changes: { reset: true, cursor: head.rev } }
}

function readTail(
  db: DatabaseSync,
  { sessionId: id, maxRows = 300, maxBytes = 512 * 1024 }: Extract<TranscriptJob, { kind: 'tail' }>,
  rowsAfter: (seq: number) => TranscriptRow[],
): { complete: boolean; events: TranscriptRow[] } {
  const sizes = db
    .prepare(
      'SELECT seq, length(CAST(event AS BLOB)) AS size FROM agent_events WHERE session_id = ? ORDER BY seq DESC LIMIT ?',
    )
    .all(id, maxRows) as { seq: number; size: number }[]
  let from = sizes[0]?.seq ?? 0
  let bytes = 0
  for (const row of sizes) {
    if ((bytes += row.size) > maxBytes && row !== sizes[0]) break
    from = row.seq
  }
  const first = db.prepare('SELECT MIN(seq) AS seq FROM agent_events WHERE session_id = ?').get(id) as {
    seq: number | null
  }
  const complete = first.seq === null || from <= first.seq
  const turn = complete
    ? undefined
    : (
        db
          .prepare(
            "SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' AND seq >= ? ORDER BY seq LIMIT 1",
          )
          .get(id, from) as { seq: number } | undefined
      )?.seq
  return { complete, events: rowsAfter((turn ?? from) - 1) }
}

/** A `changes` read as clients are given it. `revision` is the live event count it was read at. */
export const changesOf = (
  { head, events, changes }: TranscriptRead,
  revision: number,
): {
  reset: boolean
  cursor: number
  lastSeq: number
  revision: number
  events: TranscriptRow[]
  more?: boolean
  after?: number
} => ({ ...changes!, lastSeq: head.seq, revision, events })

export const tailOf = ({ complete, events }: TranscriptRead) => ({ complete: complete === true, events })

/**
 * A read made elsewhere, with what has been written since. Those rows were already announced to clients, so without
 * this an older answer arriving after them would put back what they replaced, or drop what they added.
 */
export function withNewer(read: TranscriptRead, newer: TranscriptRow[], after = 0): TranscriptRead {
  if (!newer.length) return read
  const latest = new Map(newer.map((row) => [row.seq, row]))
  const events = read.events.map((row) => {
    const found = latest.get(row.seq)
    latest.delete(row.seq)
    return found ?? row
  })
  // A part with more to come leaves the rest to the next one. A run of rows takes only what follows it.
  const last = Math.max(after, read.events.at(-1)?.seq ?? 0)
  if (!read.changes?.more) for (const row of latest.values()) if (read.delta || row.seq > last) events.push(row)
  return { ...read, events, head: { ...read.head, seq: Math.max(read.head.seq, ...newer.map((row) => row.seq)) } }
}
