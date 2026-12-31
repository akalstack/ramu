// The reads that can cover a whole transcript. They need only a connection, so the host's own thread and the read
// worker run the same code and cannot answer differently.
import type { DatabaseSync } from 'node:sqlite'
import { withoutToolPictures } from '@ramu/shared/chat/toolPictures'
import { foldEdge, leaveOutWork, WHOLE_ROWS } from '@ramu/shared/chat/earlierWork'
import { latestTasks } from '@ramu/shared/chat/agentTasks'
import { helperActive } from '@ramu/shared/chat/helperPresentation'
import type { PageRequest, TranscriptPage } from '@ramu/shared/transcriptPage'
import type { AgentEvent } from '@ramu/shared/types'
import { STORED_SIZE_SQL } from './eventBodies'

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
  | { kind: 'page'; request: PageRequest }
  | { kind: 'events' }
  /** Rows `from` to `to`, and the results of their calls wherever those are. */
  | { kind: 'work'; from: number; to: number }
)

export interface TranscriptRead {
  /** The newest change and row this read could see. */
  head: { rev: number; seq: number }
  events: TranscriptRow[]
  /** Only what changed since a cursor, rather than a run of rows in order. */
  delta?: boolean
  /** Only some rows of the middle. */
  partial?: boolean
  changes?: { reset: boolean; cursor: number; more?: true; after?: number }
  complete?: boolean
  page?: Pick<TranscriptPage, 'reset' | 'same' | 'cursor' | 'mark' | 'from' | 'complete' | 'apart'>
}

/** The newest page: about this many rows, up to twice as many to begin with a turn. */
const PAGE_ROWS = 300
const PAGE_BYTES = 512 * 1024
/**
 * What a page's rows may take where they are stored, for a client that is sent references in place of pictures and long
 * output: its page is counted as it is sent, and reading it stays quick.
 */
const STORED_PAGE_BYTES = 8 * 1024 * 1024
/** From this size a row may be sent much smaller than it is stored. */
const LARGE_ROW = 8_192
/** Earlier rows come in larger parts, since most of their work is left out of what is sent. */
const EARLIER_ROWS = 600
const EARLIER_BYTES = 1024 * 1024
const WIDE_ROWS = 2_000
/** A message that begins a turn, and neither joined one nor is Ramu's own `/compact`, which the transcript never shows. */
const BEGINS_TURN = `json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.steered') IS NULL
  AND json_extract(event, '$.from.compaction') IS NULL`
/** Past these a client that comes back is given the newest page: it is smaller than what it missed. */
const MISSED_ROWS = 1_000
const MISSED_BYTES = 1024 * 1024

interface StoredRow {
  seq: number
  event: string
  rev: number
}

export function readTranscript(db: DatabaseSync, job: TranscriptJob): TranscriptRead {
  const { sessionId: id } = job
  const head = db
    .prepare(
      // Each its own query: asked for together, neither can be read off the end of its index.
      `SELECT COALESCE((SELECT MAX(rev) FROM agent_events WHERE session_id = ?1), 0) AS rev,
         COALESCE((SELECT MAX(seq) FROM agent_events WHERE session_id = ?1), 0) AS seq`,
    )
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
  if (job.kind === 'tail') return { head, ...readTail(db, job, head.seq, all) }
  if (job.kind === 'work') return { head, partial: true, events: readWork(db, job).map(parse) }
  if (job.kind === 'page') return { head, ...readPage(db, job, head, parse) }
  /** A snapshot's rows with earlier work left out, for a client that reads it when opened. */
  const brief = (rows: TranscriptRow[]) => (job.later ? withoutEarlierWork(db, id, head.seq, rows) : rows)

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
  // A snapshot already begun goes on in its own parts, however much changed since its first.
  if (changed && paged && !snapshotAfter && (changed.more || changed.bytes > maxBytes))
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
      events: brief(page.events),
      changes: {
        reset: snapshotAfter === 0,
        cursor: head.rev,
        ...(page.more ? { more: true, after: page.events.at(-1)!.seq } : {}),
      },
    }
  }
  return { head, events: brief(all()), changes: { reset: true, cursor: head.rev } }
}

function withoutEarlierWork(db: DatabaseSync, id: string, head: number, rows: TranscriptRow[]) {
  if (head <= WHOLE_ROWS) return rows
  const edge = foldEdge(head, turnStart(db, id, head - WHOLE_ROWS + 1))
  return edge > 0 && (rows[0]?.seq ?? Infinity) <= edge ? leaveOutWork(rows, edge, helperCalls(db, id)) : rows
}

/**
 * Names the rows up to `seq`: how many there are, and when the last was written. Rows removed from among them, or
 * removed and written anew under the same numbers (an edited message, a restored database), give another name.
 */
function markAt(db: DatabaseSync, id: string, seq: number): string {
  const { count } = db
    .prepare('SELECT COUNT(*) AS count FROM agent_events WHERE session_id = ? AND seq <= ?')
    .get(id, seq) as { count: number }
  const last = db
    .prepare(
      "SELECT json_extract(event, '$.kind') AS kind, json_extract(event, '$.at') AS at FROM agent_events WHERE session_id = ? AND seq = ?",
    )
    .get(id, seq) as { kind: string; at: number | null } | undefined
  return [seq, count, last?.kind ?? '', last?.at ?? ''].join('.')
}

function readPage(
  db: DatabaseSync,
  { sessionId: id, later, request: { held, before } }: Extract<TranscriptJob, { kind: 'page' }>,
  head: { rev: number; seq: number },
  parse: (row: StoredRow) => TranscriptRow,
): Pick<TranscriptRead, 'events' | 'delta' | 'partial' | 'page'> {
  const same = !!held && held.cursor <= head.rev && markAt(db, id, Number.parseInt(held.mark, 10) || 0) === held.mark
  const position = { cursor: head.rev, mark: markAt(db, id, head.seq) }
  const { seq: first } = db.prepare('SELECT MIN(seq) AS seq FROM agent_events WHERE session_id = ?').get(id) as {
    seq: number | null
  }
  const startOf = (last: number, rows: number, bytes: number) =>
    pageStart(db, id, last, rows, bytes, later ? parse : undefined)
  const around = (from: number) => ({
    from,
    complete: first === null || from <= first,
    apart: apart(db, id, from, parse),
  })
  if (same && before) {
    const wide = before === 'wide'
    const from = startOf(held.from - 1, wide ? WIDE_ROWS : EARLIER_ROWS, wide ? MAX_CHANGE_BYTES : EARLIER_BYTES)
    const rows = db
      .prepare('SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND seq >= ? AND seq < ? ORDER BY seq')
      .all(id, from, held.from) as unknown as StoredRow[]
    return {
      partial: true,
      events: withoutEarlierWork(db, id, head.seq, rows.map(parse)),
      page: { reset: false, cursor: held.cursor, mark: held.mark, ...around(from) },
    }
  }
  if (same) {
    const events: TranscriptRow[] = []
    let bytes = 0
    const changed = db
      .prepare('SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND rev > ? ORDER BY rev LIMIT ?')
      .iterate(id, held.cursor, MISSED_ROWS + 1) as Iterable<unknown> as Iterable<StoredRow>
    for (const row of changed) {
      const parsed = parse(row)
      bytes += JSON.stringify(parsed.event).length
      events.push(parsed)
      if (events.length > MISSED_ROWS || bytes > MISSED_BYTES) break
    }
    if (events.length <= MISSED_ROWS && bytes <= MISSED_BYTES)
      return { delta: true, events, page: { reset: false, ...position, ...around(held.from) } }
  }
  const from = startOf(head.seq, PAGE_ROWS, PAGE_BYTES)
  const rows = db
    .prepare('SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND seq >= ? ORDER BY seq')
    .all(id, from) as unknown as StoredRow[]
  return {
    events: withoutEarlierWork(db, id, head.seq, rows.map(parse)),
    page: { reset: true, ...(same ? { same } : {}), ...position, ...around(from) },
  }
}

/**
 * Where a page ending with row `last` starts: `rows` rows back, fewer when they are large, and at the start of the turn
 * it falls in when that is not much further. Inside a longer turn it starts at the next one when that keeps most of the
 * page, or else within it: a short message after a long turn would be the whole page, without the answer before it.
 * `sent` makes a row as the client is given it, when that is smaller than it is stored.
 */
function pageStart(
  db: DatabaseSync,
  id: string,
  last: number,
  rows: number,
  bytes: number,
  sent?: (row: StoredRow) => TranscriptRow,
): number {
  const sizes = db
    .prepare(
      `SELECT seq, ${STORED_SIZE_SQL} AS size FROM agent_events WHERE session_id = ? AND seq <= ? ORDER BY seq DESC LIMIT ?`,
    )
    .all(id, last, rows * 2) as { seq: number; size: number }[]
  const whole = db.prepare('SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND seq = ?')
  let from = sizes[0]?.seq ?? 0
  let furthest = from
  let stored = 0
  let total = 0
  for (const [at, row] of sizes.entries()) {
    stored += row.size
    if (at && stored > (sent ? STORED_PAGE_BYTES : bytes) * 2) break
    total +=
      sent && row.size >= LARGE_ROW
        ? JSON.stringify(sent(whole.get(id, row.seq) as unknown as StoredRow).event).length
        : row.size
    if (total > bytes * 2 && at) break
    furthest = row.seq
    if (at < rows && ((total <= bytes && (!sent || stored <= STORED_PAGE_BYTES)) || !at)) from = row.seq
  }
  const turn = turnStart(db, id, from)
  if (turn === undefined || turn >= furthest) return turn ?? furthest
  return nextTurn(db, id, from, last) ?? from
}

/** The first turn to begin after `from`, unless starting there leaves out more than half of the rows up to `last`. */
function nextTurn(db: DatabaseSync, id: string, from: number, last: number): number | undefined {
  const row = db
    .prepare(
      `SELECT seq FROM agent_events WHERE session_id = ? AND ${BEGINS_TURN} AND seq >= ? AND seq <= ? ORDER BY seq LIMIT 1`,
    )
    .get(id, from, from + Math.floor((last - from) / 2)) as { seq: number } | undefined
  return row?.seq
}

/** The rows before `from` that count now, wherever in the thread they are: see `TranscriptPage`. */
function apart(db: DatabaseSync, id: string, from: number, parse: (row: StoredRow) => TranscriptRow): TranscriptRow[] {
  const ofKind = db.prepare(
    "SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = ? ORDER BY seq",
  )
  const read = (kind: AgentEvent['kind']) => (ofKind.all(id, kind) as unknown as StoredRow[]).map(parse)
  const older = ({ seq }: TranscriptRow) => seq < from
  const rows: TranscriptRow[] = []
  const requests = (['question', 'permission-request', 'elicitation', 'secret-request'] as const)
    .flatMap(read)
    .filter(older)
  if (requests.length) {
    const ended = new Map<string, number>()
    for (const { seq, event } of read('request-resolved'))
      if (event.kind === 'request-resolved') ended.set(event.requestId, seq)
    const open = requests.filter(({ seq, event }) => 'requestId' in event && !((ended.get(event.requestId) ?? 0) > seq))
    const ids = new Set(open.map(({ event }) => 'requestId' in event && event.requestId))
    rows.push(
      ...open,
      ...read('question-state').filter((row) => older(row) && 'requestId' in row.event && ids.has(row.event.requestId)),
    )
  }
  const helpers = read('agent')
  if (helpers.some(older)) {
    const active = new Set(
      latestTasks(helpers.map(({ event }) => event))
        .filter(helperActive)
        .map((task) => task.agentId),
    )
    rows.push(...helpers.filter((row) => older(row) && row.event.kind === 'agent' && active.has(row.event.agentId)))
  }
  const newest = db.prepare(
    "SELECT seq, event, rev FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = ? ORDER BY seq DESC LIMIT 1",
  )
  for (const kind of ['queue', 'context', 'usage']) {
    const row = newest.get(id, kind) as unknown as StoredRow | undefined
    if (row && row.seq < from) rows.push(parse(row))
  }
  // A plan still being worked through; one that is done says nothing about the thread now.
  const plan = read('plan').findLast(({ event }) => !('agentId' in event && event.agentId))
  if (plan && older(plan) && plan.event.kind === 'plan' && plan.event.entries.some((e) => e.status !== 'completed'))
    rows.push(plan)
  return rows.sort((a, b) => a.seq - b.seq)
}

/** The first row of the turn that row `seq` is part of: the newest message from the person at or before it. */
function turnStart(db: DatabaseSync, id: string, seq: number): number | undefined {
  const row = db
    .prepare(
      `SELECT seq FROM agent_events WHERE session_id = ? AND seq <= ? AND ${BEGINS_TURN} ORDER BY seq DESC LIMIT 1`,
    )
    .get(id, seq) as { seq: number } | undefined
  return row?.seq
}

/** The calls that started helpers: a helper's place in the thread is its call's. */
function helperCalls(db: DatabaseSync, id: string): Set<string> {
  const rows = db
    .prepare(
      "SELECT DISTINCT json_extract(event, '$.toolUseId') AS call FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent'",
    )
    .all(id) as { call: string | null }[]
  return new Set(rows.flatMap(({ call }) => (call ? [call] : [])))
}

function readWork(
  db: DatabaseSync,
  { sessionId: id, from, to }: Extract<TranscriptJob, { kind: 'work' }>,
): { seq: number; event: string }[] {
  const rows = db
    .prepare('SELECT seq, event FROM agent_events WHERE session_id = ? AND seq BETWEEN ? AND ? ORDER BY seq')
    .all(id, from, to) as { seq: number; event: string }[]
  const open = new Set<string>()
  for (const row of rows) {
    const event = JSON.parse(row.event) as AgentEvent
    if (event.kind === 'tool-use') open.add(event.toolUseId)
    else if (event.kind === 'tool-result') open.delete(event.toolUseId)
  }
  // Calls made together are answered together, so a result can follow the next thing the agent said.
  const resultOf = db.prepare(
    "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'tool-result' AND seq > ? AND json_extract(event, '$.toolUseId') = ? ORDER BY +seq LIMIT 1",
  )
  for (const call of open) {
    const row = resultOf.get(id, to, call) as { seq: number; event: string } | undefined
    if (row) rows.push(row)
  }
  return rows
}

function readTail(
  db: DatabaseSync,
  { sessionId: id, maxRows = 300, maxBytes = 512 * 1024 }: Extract<TranscriptJob, { kind: 'tail' }>,
  head: number,
  rowsAfter: (seq: number) => TranscriptRow[],
): { complete: boolean; events: TranscriptRow[] } {
  const sizes = db
    .prepare(`SELECT seq, ${STORED_SIZE_SQL} AS size FROM agent_events WHERE session_id = ? ORDER BY seq DESC LIMIT ?`)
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
  const turn = complete ? undefined : nextTurn(db, id, from, head)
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

/** A `page` read as clients are given it; `revision` as in `changesOf`. */
export const pageOf = ({ head, events, page }: TranscriptRead, revision: number): TranscriptPage => ({
  ...page!,
  lastSeq: head.seq,
  revision,
  events,
})

export const tailOf = ({ complete, events }: TranscriptRead) => ({ complete: complete === true, events })

/**
 * A read made elsewhere, with what has been written since. Those rows were already announced to clients, so without
 * this an older answer arriving after them would put back what they replaced, or drop what they added.
 */
export function withNewer(read: TranscriptRead, newer: TranscriptRow[]): TranscriptRead {
  if (!newer.length) return read
  const latest = new Map(newer.map((row) => [row.seq, row]))
  const events = read.events.map((row) => {
    const found = latest.get(row.seq)
    latest.delete(row.seq)
    return found ?? row
  })
  // A part with more to come leaves the rest to the next one, and a run of earlier work adds nothing after it. Any
  // other run of rows reached the newest there was, so only what follows that is added.
  if (!read.changes?.more && !read.partial)
    for (const row of latest.values()) if (read.delta || row.seq > read.head.seq) events.push(row)
  return { ...read, events, head: { ...read.head, seq: Math.max(read.head.seq, ...newer.map((row) => row.seq)) } }
}
