// A long-lived thread or chat keeps every tool call, its output and the model's thinking for as long as it lives, and
// a chat keeps every message. Most of that is never read again, so the cleanup sweep thins it out: tool details and
// thinking after `toolDetailsDays` in every thread, and whole older turns after `chatHistoryDays` in chats. Only what
// the agent already summarized (before its latest compaction) and learning already read is ever touched, so neither
// the agent nor learning loses anything it has not taken in, and what the person may still act on always stays.
import type { DatabaseSync } from 'node:sqlite'
import { TRIM_MARKER_TITLE } from '@ramu/shared/chat/messageJump'
import type { AgentEvent } from '@ramu/shared/types'
import { bodiesOf } from './eventBodies'
import { UPDATE_EVENT_SQL } from './eventRevision'

/** Rows one transaction changes at most, so the host's thread is never held long. */
export const TRIM_BATCH = 500
/** A chat's newest messages, kept whatever their age. */
export const KEPT_MESSAGES = 50
const DAY = 86_400_000
const STATE_KEY = 'history-trimmed'

/** The kinds whose details go first. */
const DETAIL_KINDS = ['tool-use', 'tool-result', 'thinking']
/** Rows that wait on the person until they are answered. */
const REQUEST_KINDS = ['permission-request', 'question', 'elicitation', 'secret-request']
/**
 * Cards the person may still act on (and the current goal and routine, read from their latest row), kept with the
 * messages around them gone.
 */
const KEPT_KINDS = [
  'goal',
  'routine',
  'inline-ui',
  'settings-change',
  'tool-suggestion',
  'pull-request-writes',
  'review-draft',
  'test-device-wait',
  'compaction',
]

export interface HistoryTrimHost {
  /** The thread is a chat (in the app or a chat app's conversation), whose older messages go too. */
  isConversation(taskId: string): boolean
  /** A thread a card started is still open, so its card keeps showing how it goes. */
  threadOpen(taskId: string): boolean
  /** Learning is turned off, so nothing waits to be learned from. */
  learningOff(): boolean
  /** Deletes an attachment no message uses any more. */
  removeAttachment(id: string): void
  /** Called before a chat's old messages are deleted, to keep what only they record. */
  removingMessages(sessionId: string): void
  /** A chat's messages up to `seq` were deleted, and the note that says so has that number now. */
  messagesRemoved(sessionId: string, seq: number): void
  /** Rows of a session were deleted or cut down, so readers and devices read it again. */
  rewound(sessionId: string): void
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
}

export interface TrimLimits {
  /** Days before a tool call's details and thinking are cleared; 0 keeps them. */
  toolDetailsDays: number
  /** Days a chat keeps its messages; 0 keeps them. */
  chatHistoryDays: number
}

interface Row {
  seq: number
  event: string
}

/** What was cleared on one pass. */
export interface TrimResult {
  slimmed: number
  deleted: number
}

const pause = () => new Promise<void>((resolve) => setImmediate(resolve))

/** Each kept field of a tool row; its input, output and content go. */
function slim(event: AgentEvent & { kind: 'tool-use' | 'tool-result' }, days: number): AgentEvent {
  const { at, agentId, toolKind, status, title } = event
  const shared = {
    toolUseId: event.toolUseId,
    summary: event.summary,
    cleared: days,
    ...(at !== undefined ? { at } : {}),
    ...(agentId !== undefined ? { agentId } : {}),
    ...(toolKind !== undefined ? { toolKind } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(title !== undefined ? { title } : {}),
  }
  return event.kind === 'tool-use'
    ? { kind: 'tool-use', name: event.name, ...shared }
    : { kind: 'tool-result', isError: event.isError, ...shared }
}

/** A row as stored, without the marks a long tool event's short form carries. */
function parse(stored: string): AgentEvent {
  const { ramuBody: _body, ramuSize: _size, ...event } = JSON.parse(stored) as Record<string, unknown>
  return event as AgentEvent
}

export class HistoryTrim {
  /** Statements that read rows as stored: a long tool event's body is never read only to be cleared. */
  private readonly prepare: DatabaseSync['prepare']

  constructor(
    private readonly db: DatabaseSync,
    private readonly host: HistoryTrimHost,
    private readonly batch = TRIM_BATCH,
  ) {
    this.prepare = bodiesOf(db)?.raw ?? db.prepare.bind(db)
  }

  async run(limits: TrimLimits, now = Date.now()): Promise<TrimResult> {
    const total: TrimResult = { slimmed: 0, deleted: 0 }
    if (!limits.toolDetailsDays && !limits.chatHistoryDays) return total
    const sessions = this.prepare('SELECT id, task_id FROM agent_sessions WHERE parent_session_id IS NULL').all() as {
      id: string
      task_id: string
    }[]
    const done = this.host.getState<Record<string, number>>(STATE_KEY, {})
    const kept: Record<string, number> = {}
    for (const { id, task_id: taskId } of sessions) {
      const limit = this.limit(id)
      // A cleared or rewound conversation numbers its events from lower again, so what was looked at is not these rows.
      if (done[id] !== undefined && done[id] <= this.last(id)) kept[id] = done[id]
      if (limit <= 1) continue
      let changed = false
      if (limits.toolDetailsDays) {
        const before = Math.min(limit, this.olderThan(id, now - limits.toolDetailsDays * DAY))
        const from = kept[id] ?? 0
        if (before > from) {
          const count = await this.slimDetails(id, from, before, limits.toolDetailsDays)
          total.slimmed += count
          changed ||= count > 0
          kept[id] = before
        }
      }
      if (limits.chatHistoryDays && this.host.isConversation(taskId)) {
        const count = await this.deleteMessages(id, limit, now - limits.chatHistoryDays * DAY, limits.chatHistoryDays)
        total.deleted += count
        changed ||= count > 0
      }
      if (changed) this.host.rewound(id)
      await pause()
    }
    this.host.setState(STATE_KEY, kept)
    return total
  }

  private last(sessionId: string): number {
    const row = this.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?').get(sessionId)
    return (row as { seq: number | null }).seq ?? 0
  }

  /**
   * The first row that has to stay: rows before it were summarized by the agent's latest compaction and read by
   * learning, and none belongs to the current turn. 0 when nothing may be cleared yet.
   */
  private limit(sessionId: string): number {
    const latest = (kind: string, where = '') =>
      (
        this.prepare(
          `SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = ? ${where}`,
        ).get(sessionId, kind) as { seq: number | null }
      ).seq ?? 0
    const compacted = latest('compaction', "AND json_extract(event, '$.state') = 'completed'")
    const turn = latest('user', "AND json_extract(event, '$.steered') IS NULL")
    return Math.min(compacted, turn, this.learned(sessionId))
  }

  /** How far learning has read the thread; everything when learning is off. */
  private learned(sessionId: string): number {
    if (this.host.learningOff()) return Number.MAX_SAFE_INTEGER
    const jobs = this.prepare(
      "SELECT seq, json_extract(data, '$.status') AS status FROM learning_jobs WHERE session_id = ? ORDER BY seq",
    ).all(sessionId) as { seq: number; status: string }[]
    const checkpoint = this.prepare(
      "SELECT json_extract(data, '$.seq') AS seq FROM session_checkpoints WHERE session_id = ?",
    ).get(sessionId) as { seq: number | null } | undefined
    const waiting = jobs.find((job) => job.status === 'queued' || job.status === 'running')
    const read = Math.max(checkpoint?.seq ?? 0, ...jobs.filter((job) => job !== waiting).map((job) => job.seq))
    // A review still to run reads from the review before it, so nothing after that goes yet.
    if (!waiting) return read
    return Math.min(read, Math.max(0, ...jobs.filter((job) => job.seq < waiting.seq).map((job) => job.seq)))
  }

  /** The first turn that began at or after `time`: every row before it is older. */
  private olderThan(sessionId: string, time: number): number {
    return (
      (
        this.prepare(
          "SELECT MIN(seq) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.steered') IS NULL AND json_extract(event, '$.at') >= ?",
        ).get(sessionId, time) as { seq: number | null }
      ).seq ?? Number.MAX_SAFE_INTEGER
    )
  }

  /** Tier one: tool calls keep their summary without input or output, and thinking goes. */
  private async slimDetails(sessionId: string, from: number, before: number, days: number): Promise<number> {
    const select = this.prepare(
      `SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') IN (${DETAIL_KINDS.map(() => '?').join(', ')})
         AND seq >= ? AND seq < ? AND json_extract(event, '$.cleared') IS NULL ORDER BY seq LIMIT ?`,
    )
    const update = this.prepare(UPDATE_EVENT_SQL)
    const remove = this.prepare('DELETE FROM agent_events WHERE session_id = ? AND seq = ?')
    let count = 0
    let next = from
    for (;;) {
      const rows = select.all(sessionId, ...DETAIL_KINDS, next, before, this.batch) as unknown as Row[]
      if (!rows.length) return count
      this.transaction(() => {
        for (const row of rows) {
          const event = parse(row.event)
          if (event.kind === 'thinking') remove.run(sessionId, row.seq)
          else if (event.kind === 'tool-use' || event.kind === 'tool-result')
            update.run(JSON.stringify(slim(event, days)), sessionId, sessionId, row.seq)
        }
      })
      bodiesOf(this.db)?.dropRows(
        sessionId,
        rows.map((row) => row.seq),
      )
      count += rows.length
      next = rows.at(-1)!.seq + 1
      await pause()
    }
  }

  /**
   * Tier two, for chats: whole turns that began before `time` go, except the newest messages, anything the person may
   * still answer or act on, and the cards of threads still open. The last row cleared becomes a note saying so.
   */
  private async deleteMessages(sessionId: string, limit: number, time: number, days: number): Promise<number> {
    const newest = this.prepare(
      `SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') IN ('user', 'text', 'content')
         AND json_extract(event, '$.agentId') IS NULL AND json_extract(event, '$.from.title') IS NOT ?
       ORDER BY seq DESC LIMIT 1 OFFSET ?`,
    ).get(sessionId, MARKER_TITLE, KEPT_MESSAGES - 1) as { seq: number } | undefined
    if (!newest) return 0
    const bound = Math.min(limit, newest.seq, this.olderThan(sessionId, time))
    // Whole turns only, so what stays begins with the person's message.
    const cut = (
      this.prepare(
        "SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.steered') IS NULL AND seq <= ?",
      ).get(sessionId, bound) as { seq: number | null }
    ).seq
    if (!cut || cut <= 1) return 0
    this.host.removingMessages(sessionId)
    const select = this.prepare(
      'SELECT seq, event FROM agent_events WHERE session_id = ? AND seq >= ? AND seq < ? ORDER BY seq LIMIT ?',
    )
    const resolved = new Set(
      (
        this.prepare(
          "SELECT json_extract(event, '$.requestId') AS id FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'request-resolved'",
        ).all(sessionId) as { id: string | null }[]
      ).flatMap((row) => (row.id ? [row.id] : [])),
    )
    const stays = (event: AgentEvent) =>
      KEPT_KINDS.includes(event.kind) ||
      (event.kind === 'user' && event.from?.kind === 'ramu' && event.from.title === MARKER_TITLE) ||
      (REQUEST_KINDS.includes(event.kind) && !resolved.has((event as { requestId: string }).requestId)) ||
      (event.kind === 'threads-started' &&
        event.threads.some((thread) => !thread.host && this.host.threadOpen(thread.taskId)))
    const remove = this.prepare('DELETE FROM agent_events WHERE session_id = ? AND seq = ?')
    const costs = this.prepare('SELECT * FROM turn_costs WHERE session_id = ? AND seq = ?')
    const attachments = new Set<string>()
    let marker: { seq: number; at: number | undefined } | null = null
    let count = 0
    let next = 1
    for (;;) {
      const rows = (select.all(sessionId, next, cut, this.batch) as unknown as Row[]).map((row) => ({
        seq: row.seq,
        event: parse(row.event),
      }))
      if (!rows.length) break
      next = rows.at(-1)!.seq + 1
      const gone = rows.filter((row) => !stays(row.event))
      for (const row of gone)
        if (row.event.kind === 'user' || row.event.kind === 'queue')
          for (const attachment of attachmentIds(row.event)) attachments.add(attachment)
      const last = gone.findLast((row) => row.event.kind !== 'result')
      if (last) marker = { seq: last.seq, at: last.event.at }
      if (!gone.length) continue
      this.transaction(() => {
        // A turn's cost stays counted in Usage after its messages go; the rows that stay keep the numbers in use.
        const kept = gone.flatMap((row) =>
          row.event.kind === 'result' ? [costs.get(sessionId, row.seq) as Record<string, unknown> | undefined] : [],
        )
        for (const row of gone) remove.run(sessionId, row.seq)
        for (const cost of kept) if (cost) restoreCost(this.db, cost)
      })
      bodiesOf(this.db)?.dropRows(
        sessionId,
        gone.map((row) => row.seq),
      )
      count += gone.length
      await pause()
    }
    if (!count || !marker) return count
    // The newest row cleared comes back as the note, so it sits where the older messages were.
    const note: AgentEvent = {
      kind: 'user',
      text: `Older messages were cleared after ${days} days`,
      from: { kind: 'ramu', title: MARKER_TITLE, values: { 0: String(days) } },
      ...(marker.at !== undefined ? { at: marker.at } : {}),
    }
    this.transaction(() => {
      this.prepare(
        'INSERT OR REPLACE INTO agent_events (session_id, seq, rev, event) VALUES (?, ?, (SELECT COALESCE(MAX(rev), 0) + 1 FROM agent_events WHERE session_id = ?), ?)',
      ).run(sessionId, marker.seq, sessionId, JSON.stringify(note))
    })
    this.host.messagesRemoved(sessionId, marker.seq)
    for (const id of attachments) {
      if (unusedAttachments(this.prepare, [id]).length) this.host.removeAttachment(id)
      await pause()
    }
    return count
  }

  private transaction(write: () => void): void {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      write()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
}

/** The note left where a chat's older messages were. */
export const MARKER_TITLE = TRIM_MARKER_TITLE

/** The attachments of `ids` no event row names any more. */
export function unusedAttachments(prepare: DatabaseSync['prepare'], ids: Iterable<string>): string[] {
  const used = prepare('SELECT 1 AS used FROM agent_events WHERE instr(event, ?) > 0 LIMIT 1')
  return [...ids].filter((id) => !used.get(id))
}

/**
 * Clear chat: deletes every row of a chat's session in one transaction, with the large tool outputs kept apart, and
 * gives the attachments only those rows used. Its turns' costs stay in Usage under a key of their own, since the
 * session's next rows start again from 1. The caller stops the session first.
 */
export function deleteConversation(db: DatabaseSync, sessionId: string, now = Date.now()): string[] {
  const prepare = bodiesOf(db)?.raw ?? db.prepare.bind(db)
  const attachments = new Set<string>()
  for (const row of prepare(
    "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') IN ('user', 'queue')",
  ).all(sessionId) as unknown as Row[])
    for (const id of attachmentIds(parse(row.event))) attachments.add(id)
  db.exec('BEGIN IMMEDIATE')
  try {
    const costs = prepare('SELECT * FROM turn_costs WHERE session_id = ?').all(sessionId) as Record<string, unknown>[]
    prepare('DELETE FROM agent_events WHERE session_id = ?').run(sessionId)
    prepare('DELETE FROM session_checkpoints WHERE session_id = ?').run(sessionId)
    for (const cost of costs) restoreCost(db, { ...cost, session_id: `${sessionId}:cleared:${now}` })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  bodiesOf(db)?.drop(sessionId)
  return unusedAttachments(prepare, attachments)
}

function attachmentIds(event: AgentEvent): string[] {
  if (event.kind === 'user') return (event.attachments ?? []).map((attachment) => attachment.id)
  if (event.kind === 'queue') return event.messages.flatMap((message) => message.attachments ?? []).map((a) => a.id)
  return []
}

function restoreCost(db: DatabaseSync, cost: Record<string, unknown>): void {
  const columns = Object.keys(cost)
  db.prepare(
    `INSERT OR REPLACE INTO turn_costs (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  ).run(...(Object.values(cost) as (string | number | null)[]))
}
