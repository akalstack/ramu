/**
 * What passes between agents, read from their transcripts and report links: who asked whom, what was answered, how far
 * a message has travelled since the person wrote, and whether another link would close a loop.
 */
import type { MessageOrigin } from '@ramu/shared/types'
import type { Db } from '../db'

interface UserRow {
  seq: number
  from?: MessageOrigin
  at?: number
  steered?: boolean
  joined?: boolean
}

/** A session's own user events, newest first, up to `limit`. */
function userRows(db: Db, sessionId: string, limit = -1): UserRow[] {
  const rows = db
    .prepare(
      "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT ?",
    )
    .all(sessionId, limit) as { seq: number; event: string }[]
  return rows.map((row) => ({ ...(JSON.parse(row.event) as Omit<UserRow, 'seq'>), seq: row.seq }))
}

/** A person wrote it, in Ramu or in a chat app, rather than an agent or Ramu. */
const fromPerson = (from: MessageOrigin | undefined): boolean => !from || from.kind === 'channel-message'

export interface Traffic {
  /** The most agents any message or report that reached the thread since the person last wrote had passed through. */
  hops: number
  /** Threads that asked this one for something since then, as opposed to answering it. */
  askedBy: Set<string>
  /** The person's last message there, which a guard's one notice is counted from. */
  person: string
}

/** `sessionIds` are the thread's own, newest first. */
export function trafficSincePerson(db: Db, sessionIds: readonly string[]): Traffic {
  const traffic: Traffic = { hops: 0, askedBy: new Set(), person: '' }
  for (const sessionId of sessionIds)
    for (const row of userRows(db, sessionId, 200)) {
      const { from } = row
      if (fromPerson(from)) return { ...traffic, person: `${sessionId}:${row.seq}` }
      if (from?.kind === 'thread-message') {
        traffic.hops = Math.max(traffic.hops, from.hops ?? 0)
        if (from.taskId && !from.reply) traffic.askedBy.add(from.taskId)
      } else if (from?.kind === 'thread-report')
        traffic.hops = Math.max(traffic.hops, from.hops ?? 0, ...(from.also ?? []).map((other) => other.hops ?? 0))
    }
  return traffic
}

/**
 * What became of the request `follower` sent at `askedAt`: null until it reaches the thread. `reply` is what the thread
 * said after reading it, or null when it has moved to a newer session since. `over` once someone else's message started
 * other work there: what comes after answers them, not the follower. `sessionIds` are the thread's own, oldest first.
 */
export function requestReply(
  db: Db,
  sessionIds: readonly string[],
  follower: string,
  askedAt: number,
): { over: boolean; reply: string | null } | null {
  const own = (from: MessageOrigin | undefined) => from?.kind === 'thread-message' && from.taskId === follower
  for (const [index, sessionId] of sessionIds.entries()) {
    const rows = userRows(db, sessionId).reverse()
    const asked = rows.findIndex((row) => own(row.from) && (row.at ?? 0) >= askedAt)
    if (asked < 0) continue
    const next = rows
      .slice(asked + 1)
      .find(
        (row) =>
          !row.steered &&
          !row.joined &&
          (fromPerson(row.from) || (row.from?.kind === 'thread-message' && !own(row.from))),
      )
    if (!next && index < sessionIds.length - 1) return { over: false, reply: null }
    const said = db
      .prepare(
        "SELECT json_extract(event, '$.text') AS text FROM agent_events WHERE session_id = ? AND seq > ? AND seq < ? AND json_extract(event, '$.kind') = 'text' AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId, rows[asked]!.seq, next?.seq ?? Number.MAX_SAFE_INTEGER) as { text: string | null } | undefined
    return { over: !!next, reply: said?.text ?? '' }
  }
  return null
}

/**
 * Whether the reports of `from` reach `to`, directly or through the threads they reach. A link the other way would then
 * wake them all in turn for ever.
 */
export function reportsReach(db: Db, from: string, to: string): boolean {
  const up = db.prepare(
    `SELECT source_task_id AS id FROM thread_links WHERE target_task_id = ? AND source_task_id IS NOT NULL
     UNION SELECT follower_task_id AS id FROM thread_followers WHERE target_task_id = ?`,
  )
  const queue = [from]
  const seen = new Set<string>()
  while (queue.length && seen.size < 500) {
    const at = queue.shift()!
    if (seen.has(at)) continue
    seen.add(at)
    for (const { id } of up.all(at, at) as { id: string }[]) {
      if (id === to) return true
      queue.push(id)
    }
  }
  return false
}
