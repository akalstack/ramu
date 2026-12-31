import type { AgentEvent } from '@ramu/shared/types'
import { INSERT_EVENT_SQL, UPDATE_EVENT_SQL } from './eventRevision'
import { BODY_WAIT_MS, bodiesOf, shortForm, type EventBodies } from './eventBodies'
import type { Db } from '../db'

/** Writes held in one transaction before it is committed: events, bytes and time, whichever comes first. */
const MAX_WRITES = 64
const MAX_BYTES = 1_000_000
const HOLD_MS = 50
/** Helpers whose place is remembered; past this they are looked up anew. */
const MAX_CARDS = 5000
/** How long a thread nobody has on screen keeps its streamed row updates off the disk while the host is under load. */
const OFF_SCREEN_HOLD_MS = 1500

/** Statements by other code that read what a held row update would change, so the update is applied first. */
const READS_EVENTS = /agent_events|session_search/

const INSERT_RETURNING_SQL = `${INSERT_EVENT_SQL} RETURNING seq`

/**
 * Saves a thread's events in batches. A commit per event is what made one busy thread slow the whole service, so
 * writes go into one transaction held for a few dozen milliseconds, and each update to a row waits there too, keeping
 * only the newest. Every insert runs at once on the service's one connection, so its number comes from the insert,
 * and every read on that connection sees it: clients are told of each event as before, in order and with its number,
 * and only what reaches the disk is grouped.
 *
 * Anything else that starts a transaction or runs a script on the connection (`exec`) commits the held one first,
 * other code reading events (`prepare`) gets the held row updates applied first, and closing the database commits it,
 * so the rest of the service never sees a held write or meets a transaction it did not start.
 *
 * While the host is under load, a thread nobody has on screen (a background thread or a sub-agent) keeps its row
 * updates, which a streamed reply makes many times a second, for up to `OFF_SCREEN_HOLD_MS` and writes only the newest:
 * its readers still get every update, only the disk sees fewer.
 *
 * A tool's large event is written as its short form, its body kept apart (`eventBodies.ts`); a held transaction waits
 * a moment for the bodies its rows name before it commits, so a read on another connection finds them.
 */
export class EventWrites {
  private holding = false
  private writes = 0
  private bytes = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  /** Row updates not yet written, newest by session and seq, with when the row first waited. */
  private readonly updates = new Map<
    string,
    { sessionId: string; seq: number; event: string; messageId?: string; since: number }
  >()
  /** When set, says whether the host is under load and whether a session is on someone's screen. */
  offScreen: { busy(): boolean; onScreen(sessionId: string): boolean } | undefined
  private keptTimer: ReturnType<typeof setTimeout> | undefined
  private readonly exec: Db['exec']
  private readonly rawPrepare: Db['prepare']
  /** Statements this writer runs on every event, prepared once: compiling them again each time was a large share of a write. */
  private readonly statements = new Map<string, ReturnType<Db['prepare']>>()
  private readonly bodies: EventBodies | undefined
  /** When the held transaction was first due to commit, while it waits for bodies. */
  private due: number | undefined

  constructor(private readonly db: Db) {
    this.exec = db.exec.bind(db)
    this.bodies = bodiesOf(db)
    this.rawPrepare = this.bodies?.raw ?? db.prepare.bind(db)
    // Other code's reads give large events whole; this writer's own statements read rows as stored.
    const prepare = db.prepare.bind(db)
    const close = db.close.bind(db)
    db.exec = (sql) => {
      // Updates kept back for threads off screen go first too, so a transaction that is rolled back can't take them.
      this.commit(/^\s*BEGIN/i.test(sql))
      this.exec(sql)
    }
    db.prepare = ((sql: string, ...rest: unknown[]) => {
      if (this.updates.size && READS_EVENTS.test(sql)) this.applyUpdates()
      return (prepare as (sql: string, ...rest: unknown[]) => ReturnType<Db['prepare']>)(sql, ...rest)
    }) as Db['prepare']
    db.close = () => {
      if (db.isOpen) this.commit(true)
      clearTimeout(this.keptTimer)
      close()
    }
  }

  /**
   * A statement that sees held inserts but not held updates; the caller reads those with `held`. Rows come as stored,
   * a large tool event as its short form, which keeps every field but the long strings.
   */
  read(sql: string) {
    return this.statement(sql)
  }

  /** Appends a session's event and returns its number. */
  insert(sessionId: string, event: AgentEvent): number {
    const held = this.hold()
    const short = this.bodies && shortForm(event)
    const stored = short ? short.stored : JSON.stringify(event)
    const { seq } = this.statement(INSERT_RETURNING_SQL).get(sessionId, sessionId, sessionId, stored) as {
      seq: number
    }
    if (short) this.bodies!.hold(sessionId, seq, short.nonce, event)
    if (held) this.count(stored)
    return seq
  }

  /** Replaces a session's event, keeping only the newest of the replacements held for the same row. */
  update(sessionId: string, seq: number, event: AgentEvent): void {
    const short = this.bodies && shortForm(event)
    const stored = short ? short.stored : JSON.stringify(event)
    if (short) this.bodies!.hold(sessionId, seq, short.nonce, event)
    const key = `${sessionId}\0${seq}`
    if (!this.hold()) {
      // A kept older update must not land after this one.
      this.updates.delete(key)
      this.statement(UPDATE_EVENT_SQL).run(stored, sessionId, sessionId, seq)
      return
    }
    const messageId = 'messageId' in event && typeof event.messageId === 'string' ? event.messageId : undefined
    const since = this.updates.get(key)?.since ?? Date.now()
    this.updates.set(key, { sessionId, seq, event: stored, since, ...(messageId ? { messageId } : {}) })
    this.count(stored)
  }

  /** The newest held replacement of a row as stored, if any. */
  held(sessionId: string, seq: number): string | undefined {
    return this.updates.get(`${sessionId}\0${seq}`)?.event
  }

  /**
   * The row of a session's message by its id, seen with the held updates and without writing them: an update can
   * replace a message and its id, so a held row is matched by its newest text and a stored row a held update replaced
   * is passed over. Streamed replies look their row up on every update; writing every held update first for that made
   * each update a write of its own. Ordering by `+seq` keeps SQLite on the message index; by `seq` it walks the whole
   * thread, a tenth of a second for each piece of a reply in a long one.
   */
  messageRow(sessionId: string, ids: readonly string[]): number | undefined {
    for (const update of this.updates.values())
      if (update.sessionId === sessionId && update.messageId && ids.includes(update.messageId)) return update.seq
    const rows = this.statement(
      "SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.messageId') IN (?, ?) ORDER BY +seq",
    ).all(sessionId, ids[0] ?? null, ids[1] ?? null) as { seq: number }[]
    return rows.find((row) => !this.updates.has(`${sessionId}\0${row.seq}`))?.seq
  }

  /** Where each helper's card was found last. A thread of thousands of cards is asked for one with every step of it. */
  private readonly cards = new Map<string, number>()

  /** A helper's one card as stored, seen like `read`. Its remembered place is only a guess until the row proves it. */
  card(sessionId: string, agentId: string): { seq: number; event: string } | undefined {
    const key = `${sessionId}\0${agentId}`
    const at = this.cards.get(key)
    const card = "json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.agentId') = ?"
    const found = (at !== undefined &&
      this.statement(`SELECT seq, event FROM agent_events WHERE session_id = ? AND seq = ? AND ${card}`).get(
        sessionId,
        at,
        agentId,
      )) as { seq: number; event: string } | undefined | false
    if (found) return found
    const row = this.statement(`SELECT seq, event FROM agent_events WHERE session_id = ? AND ${card} LIMIT 1`).get(
      sessionId,
      agentId,
    ) as { seq: number; event: string } | undefined
    if (this.cards.size >= MAX_CARDS) this.cards.clear()
    if (row) this.cards.set(key, row.seq)
    else this.cards.delete(key)
    return row
  }

  /** Writes what is held and commits it; `all` also writes the updates kept back for threads off screen. */
  commit(all = false): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.due = undefined
    if (!this.holding) {
      if (all && this.updates.size && !this.db.isTransaction) {
        this.exec('BEGIN')
        this.applyUpdates()
        this.exec('COMMIT')
      }
      return
    }
    this.holding = false
    this.writes = 0
    this.bytes = 0
    // A failed write can end the transaction on its own (a full disk); then nothing held is left to commit.
    if (!this.db.isTransaction) return this.updates.clear()
    this.applyUpdates(all ? undefined : this.keepBack())
    this.exec('COMMIT')
    if (this.updates.size) this.writeKeptLater()
  }

  /** Which held updates wait for a later commit: those of threads off screen, while the host is busy and not for long. */
  private keepBack(): ((update: { sessionId: string; since: number }) => boolean) | undefined {
    const offScreen = this.offScreen
    if (!offScreen || !this.updates.size || !offScreen.busy()) return undefined
    const now = Date.now()
    const shown = new Map<string, boolean>()
    return ({ sessionId, since }) => {
      if (now - since >= OFF_SCREEN_HOLD_MS) return false
      let onScreen = shown.get(sessionId)
      if (onScreen === undefined) shown.set(sessionId, (onScreen = offScreen.onScreen(sessionId)))
      return !onScreen
    }
  }

  /** Writes the kept updates once the oldest has waited its time, in a transaction of its own if none comes first. */
  private writeKeptLater(): void {
    if (this.keptTimer) return
    let oldest = Infinity
    for (const { since } of this.updates.values()) oldest = Math.min(oldest, since)
    this.keptTimer = setTimeout(
      () => {
        this.keptTimer = undefined
        if (!this.updates.size || !this.db.isOpen) return
        try {
          if (this.hold()) this.commit()
          else this.writeKeptLater()
        } catch (error) {
          console.error('[ramu] could not save thread events', error)
        }
      },
      Math.max(0, oldest + OFF_SCREEN_HOLD_MS - Date.now()),
    )
    this.keptTimer.unref?.()
  }

  /**
   * Opens the held transaction if none is open. False when another one is: a write made inside someone else's
   * transaction is theirs to commit or roll back, so it is written at once and not held.
   */
  private hold(): boolean {
    if (this.holding && this.db.isTransaction) return true
    if (this.holding) this.commit()
    if (this.db.isTransaction) return false
    this.exec('BEGIN')
    this.holding = true
    this.commitIn(HOLD_MS)
    return true
  }

  /** Commits once the bodies the held rows name are saved, or once they have been waited for long enough. */
  private commitIn(ms: number): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      const now = Date.now()
      this.due ??= now
      if (this.bodies && !this.bodies.settled && now - this.due < BODY_WAIT_MS) return this.commitIn(5)
      try {
        this.commit()
      } catch (error) {
        console.error('[ramu] could not save thread events', error)
      }
    }, ms)
    // A process ending on its own still commits when it closes the database.
    this.timer.unref?.()
  }

  private statement(sql: string): ReturnType<Db['prepare']> {
    let statement = this.statements.get(sql)
    if (!statement) this.statements.set(sql, (statement = this.rawPrepare(sql)))
    return statement
  }

  private count(event: string): void {
    this.writes++
    this.bytes += event.length
    if (this.writes < MAX_WRITES && this.bytes < MAX_BYTES) return
    if (!this.bodies || this.bodies.settled) this.commit()
    else if (this.due === undefined) this.commitIn(0)
  }

  private applyUpdates(keep?: (update: { sessionId: string; since: number }) => boolean): void {
    if (!this.updates.size) return
    const statement = this.statement(UPDATE_EVENT_SQL)
    for (const [key, update] of this.updates) {
      if (keep?.(update)) continue
      statement.run(update.event, update.sessionId, update.sessionId, update.seq)
      this.updates.delete(key)
    }
  }
}

const writers = new WeakMap<Db, EventWrites>()

/** The one batch writer of a database, shared by everything that records its events. */
export function eventWrites(db: Db): EventWrites {
  let writes = writers.get(db)
  if (!writes) writers.set(db, (writes = new EventWrites(db)))
  return writes
}
