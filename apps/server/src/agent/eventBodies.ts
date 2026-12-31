// A tool's large input or output (a screenshot, a long log, a written file) is kept apart from its row. Saving a
// megabyte into `agent_events` cost the host's thread several milliseconds, most of it SQLite parsing the JSON again
// for the event indexes and the search and cost triggers. The row keeps a short form of the event, with every small
// field as it was and long strings cut, so every query of the events reads it as before; the whole event goes to a
// database of its own, written on a thread of its own. Rows are read back whole wherever events are read
// (`inlining`), so what clients and the rest of the host are given does not change.
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { Worker } from 'node:worker_threads'
import type { AgentEvent } from '@ramu/shared/types'

/** How a short form begins: its body's key, then the whole event's size, then the event with long strings cut. */
const PREFIX = '{"ramuBody":"'
const NONCE_LENGTH = 36
/** Events whose strings add up to less stay whole in their row: the separate write would cost about as much. */
const BODY_MIN_CHARS = 32_768
/** Each long string's start kept in the row. */
export const KEPT_CHARS = 2_000
/** How long a commit waits for the bodies its rows name, so another connection never reads a row before its body. */
export const BODY_WAIT_MS = 250
/** How long bodies gather before they are sent to be saved, so a tool's output updated many times is saved once. */
const GATHER_MS = 20
const CLOSE_WAIT_MS = 5_000

const SCHEMA = `CREATE TABLE IF NOT EXISTS event_bodies (
  nonce TEXT PRIMARY KEY, session_id TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL, UNIQUE (session_id, seq)
)`
const PUT_SQL = 'INSERT OR REPLACE INTO event_bodies (nonce, session_id, seq, body) VALUES (?, ?, ?, ?)'
const DROP_SQL = 'DELETE FROM event_bodies WHERE session_id = ? AND seq >= ?'
const MOVE_SQL = 'UPDATE event_bodies SET session_id = ? WHERE session_id = ?'
const DROP_ROWS_SQL = 'DELETE FROM event_bodies WHERE session_id = ? AND seq IN (SELECT value FROM json_each(?))'
const READ_SQL = 'SELECT body FROM event_bodies WHERE nonce = ?'

/**
 * The size SQL reads a row as, for a byte budget: a short form counts as the whole event it stands for. The length
 * test comes first so a long row is never loaded only to read its start.
 */
export const STORED_SIZE_SQL = `CASE WHEN length(CAST(event AS BLOB)) < ${BODY_MIN_CHARS} AND substr(event, 1, ${PREFIX.length}) = '${PREFIX}' THEN json_extract(event, '$.ramuSize') ELSE length(CAST(event AS BLOB)) END`

/** Where a profile's bodies are kept: beside its database, named after it. */
export const bodiesPathOf = (path: string) => `${path.replace(/\.(db|sqlite)$/, '')}-bodies.db`

interface Body {
  sessionId: string
  seq: number
  nonce: string
  event: AgentEvent
}

type ToWorker =
  | { type: 'put'; bodies: Body[] }
  | { type: 'drop'; sessionId: string; from: number }
  | { type: 'move'; from: string; to: string }
  | { type: 'drop-rows'; sessionId: string; seqs: string }
  | 'close'
type FromWorker = { type: 'saved'; nonces: string[] } | { type: 'failed'; nonces: string[]; error: string }

/**
 * A sort larger than SQLite's page cache otherwise goes through a temporary file: reading a long list then writes it to
 * disk each time. Nothing saved is in there, so memory is as safe a place for it.
 */
export const SORT_IN_MEMORY = 'PRAGMA temp_store = MEMORY;'

// Inline so it runs the same from source, from the bundle and inside the packaged app, with nothing to resolve.
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads')
const { DatabaseSync } = require('node:sqlite')
const { path, closed } = workerData
const db = new DatabaseSync(path)
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;')
db.exec(${JSON.stringify(SCHEMA)})
const put = db.prepare(${JSON.stringify(PUT_SQL)})
const drop = db.prepare(${JSON.stringify(DROP_SQL)})
const move = db.prepare(${JSON.stringify(MOVE_SQL)})
const dropRows = db.prepare(${JSON.stringify(DROP_ROWS_SQL)})
parentPort.on('message', (request) => {
  if (request === 'close') {
    db.close()
    Atomics.store(closed, 0, 1)
    Atomics.notify(closed, 0)
    parentPort.close()
    return
  }
  if (request.type === 'drop') return void drop.run(request.sessionId, request.from)
  if (request.type === 'move') return void move.run(request.to, request.from)
  if (request.type === 'drop-rows') return void dropRows.run(request.sessionId, request.seqs)
  const nonces = request.bodies.map((body) => body.nonce)
  try {
    db.exec('BEGIN')
    for (const body of request.bodies) put.run(body.nonce, body.sessionId, body.seq, JSON.stringify(body.event))
    db.exec('COMMIT')
    parentPort.postMessage({ type: 'saved', nonces })
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    parentPort.postMessage({ type: 'failed', nonces, error: String(error && error.message) })
  }
})
`

/** An event's size as the strings in it add up, without writing it out. */
function charsOf(value: unknown): number {
  if (typeof value === 'string') return value.length
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + charsOf(item), 0)
  if (value && typeof value === 'object')
    return Object.values(value).reduce((sum: number, item) => sum + charsOf(item), 0)
  return 0
}

function cut(value: unknown): unknown {
  if (typeof value === 'string') return value.length > KEPT_CHARS ? value.slice(0, KEPT_CHARS) : value
  if (Array.isArray(value)) return value.map(cut)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cut(v)]))
  return value
}

/** The short form a row keeps of a tool's large event, or null when the event stays whole there. */
export function shortForm(event: AgentEvent): { stored: string; nonce: string } | null {
  if (event.kind !== 'tool-result' && event.kind !== 'tool-use') return null
  const size = charsOf(event)
  if (size < BODY_MIN_CHARS) return null
  const nonce = randomUUID()
  return { nonce, stored: JSON.stringify({ ramuBody: nonce, ramuSize: size, ...(cut(event) as object) }) }
}

const nonceOf = (stored: string) =>
  stored.startsWith(PREFIX) ? stored.slice(PREFIX.length, PREFIX.length + NONCE_LENGTH) : null

/** A short form read where its body cannot be: the event as the row keeps it. */
function withoutBody(stored: string): string {
  const { ramuBody: _body, ramuSize: _size, ...event } = JSON.parse(stored) as Record<string, unknown>
  return JSON.stringify(event)
}

type Row = Record<string, unknown>

/**
 * Statements that read events give each row's `event` whole. Only statements that name `agent_events` are wrapped, and
 * a row is looked at only when its event is a short form, so every other read costs a prefix test.
 */
function inlining(prepare: DatabaseSync['prepare'], whole: (stored: string) => string): DatabaseSync['prepare'] {
  const fix = (row: unknown) => {
    const event = (row as Row | undefined)?.event
    if (typeof event === 'string' && event.startsWith(PREFIX)) (row as Row).event = whole(event)
    return row
  }
  return ((sql: string, ...rest: unknown[]) => {
    const statement = (prepare as (sql: string, ...rest: unknown[]) => StatementSync)(sql, ...rest)
    if (!sql.includes('agent_events')) return statement
    const call = (method: 'get' | 'all' | 'iterate', args: unknown[]) =>
      (statement[method] as (...args: unknown[]) => unknown).apply(statement, args)
    return new Proxy(statement, {
      get(target, key) {
        if (key === 'get') return (...args: unknown[]) => fix(call('get', args))
        if (key === 'all')
          return (...args: unknown[]) => {
            const rows = call('all', args) as unknown[]
            for (const row of rows) fix(row)
            return rows
          }
        if (key === 'iterate')
          return function* (...args: unknown[]) {
            for (const row of call('iterate', args) as Iterable<unknown>) yield fix(row)
          }
        const value: unknown = Reflect.get(target, key, target)
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
      },
    })
  }) as DatabaseSync['prepare']
}

/** For a read worker: rows read whole from the saved bodies, and a body not saved yet fails the read. */
export function readBodiesFrom(db: DatabaseSync, path: string): void {
  let read: StatementSync | undefined
  let bodies: DatabaseSync | undefined
  const prepare = db.prepare.bind(db)
  db.prepare = inlining(prepare, (stored) => {
    try {
      // Opened at the first short form: until a large output is saved there may be no file to open.
      bodies ??= new DatabaseSync(bodiesPathOf(path), { readOnly: true })
      read ??= bodies.prepare(READ_SQL)
    } catch {
      bodies = undefined
    }
    const row = read?.get(nonceOf(stored)!) as { body: string } | undefined
    // Its row was committed before it was saved (a commit that could not wait): the host reads it from what it holds.
    if (!row) throw new Error('A large tool output is still being saved.')
    return row.body
  })
  const close = db.close.bind(db)
  db.close = () => {
    bodies?.close()
    close()
  }
}

/**
 * The bodies of one profile's large events: those not yet saved held here, so the host reads what it wrote at once,
 * and the rest read from their own database. Saved on a worker thread; where none can start, saved here.
 */
export class EventBodies {
  /** Bodies not yet saved, by nonce, with the newest nonce of each row so an update replaces what it supersedes. */
  private readonly unsaved = new Map<string, Body & { sent: boolean }>()
  private readonly newest = new Map<string, string>()
  private worker: Worker | null | undefined
  private closed: Int32Array | undefined
  private connection: DatabaseSync | undefined
  private read: StatementSync | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  /** `prepare` without reading bodies, for the writer's own statements. */
  readonly raw: DatabaseSync['prepare']

  constructor(
    db: DatabaseSync,
    private readonly path: string,
  ) {
    this.raw = db.prepare.bind(db)
    db.prepare = inlining(this.raw, (stored) => this.whole(stored))
    const close = db.close.bind(db)
    db.close = () => {
      this.close()
      close()
    }
  }

  /** Keeps a row's body until it is saved. Its short form names `nonce`. */
  hold(sessionId: string, seq: number, nonce: string, event: AgentEvent): void {
    const key = `${sessionId}\0${seq}`
    const previous = this.unsaved.get(this.newest.get(key) ?? '')
    // Not sent yet: its row's newer form replaces it before anything reads the row, so it need never be saved.
    if (previous?.sent === false) this.unsaved.delete(previous.nonce)
    this.newest.set(key, nonce)
    this.unsaved.set(nonce, { sessionId, seq, nonce, event, sent: false })
    this.timer ??= setTimeout(() => this.send(), GATHER_MS)
  }

  /** Whether every body held has been saved. */
  get settled(): boolean {
    return this.unsaved.size === 0
  }

  /** Forgets the bodies of a session's rows from `from` on, which are being deleted. */
  drop(sessionId: string, from = 0): void {
    for (const body of [...this.unsaved.values()])
      if (body.sessionId === sessionId && body.seq >= from) this.forget(body)
    this.change({ type: 'drop', sessionId, from }, DROP_SQL, sessionId, from)
  }

  /** Forgets the bodies of a session's rows `seqs`, which were deleted or kept without their long parts. */
  dropRows(sessionId: string, seqs: number[]): void {
    if (!seqs.length) return
    const dropped = new Set(seqs)
    for (const body of [...this.unsaved.values()])
      if (body.sessionId === sessionId && dropped.has(body.seq)) this.forget(body)
    const list = JSON.stringify(seqs)
    this.change({ type: 'drop-rows', sessionId, seqs: list }, DROP_ROWS_SQL, sessionId, list)
  }

  /** Moves a session's bodies with its rows to another session, so the rows it writes next cannot replace them. */
  move(from: string, to: string): void {
    for (const body of [...this.unsaved.values()])
      if (body.sessionId === from) {
        this.forget(body)
        body.sessionId = to
        this.unsaved.set(body.nonce, body)
        this.newest.set(`${to}\0${body.seq}`, body.nonce)
      }
    this.change({ type: 'move', from, to }, MOVE_SQL, to, from)
  }

  private forget(body: Body): void {
    this.unsaved.delete(body.nonce)
    const key = `${body.sessionId}\0${body.seq}`
    if (this.newest.get(key) === body.nonce) this.newest.delete(key)
  }

  /** Changes saved bodies after what was sent before, on the worker when there is one. */
  private change(message: ToWorker, sql: string, ...args: string[] | [string, number]): void {
    if (this.worker) this.post(message)
    else if (this.connection || existsSync(bodiesPathOf(this.path)))
      this.database()
        .prepare(sql)
        .run(...args)
  }

  /** A row's event whole: from what is held, else from the saved bodies, else as the row keeps it. */
  private whole(stored: string): string {
    const nonce = nonceOf(stored)!
    const held = this.unsaved.get(nonce)
    if (held) return JSON.stringify(held.event)
    let row: { body: string } | undefined
    try {
      this.read ??= this.database().prepare(READ_SQL)
      row = this.read.get(nonce) as typeof row
    } catch (error) {
      console.error('[ramu] Could not read large tool output:', error)
    }
    return row?.body ?? withoutBody(stored)
  }

  private send(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    const bodies = [...this.unsaved.values()].filter((body) => !body.sent)
    if (!bodies.length) return
    for (const body of bodies) body.sent = true
    const message = bodies.map(({ sessionId, seq, nonce, event }) => ({ sessionId, seq, nonce, event }))
    if (this.start()) return this.post({ type: 'put', bodies: message })
    this.write(message)
    this.saved(message.map((body) => body.nonce))
  }

  private start(): boolean {
    if (this.worker !== undefined) return this.worker !== null
    try {
      this.closed = new Int32Array(new SharedArrayBuffer(4))
      const worker = new Worker(WORKER_SOURCE, {
        eval: true,
        name: 'event bodies',
        workerData: { path: bodiesPathOf(this.path), closed: this.closed },
      })
      worker.unref()
      worker.on('message', (message: FromWorker) => {
        if (message.type === 'failed') console.error(`[ramu] Could not save large tool output: ${message.error}`)
        // Failed bodies stay held, so this run still reads them whole, and closing tries once more.
        else this.saved(message.nonces)
      })
      worker.on('error', (error) => this.lost(error instanceof Error ? error : new Error(String(error))))
      worker.on('exit', () => this.lost(new Error('The thread that saves large tool output stopped.')))
      this.worker = worker
    } catch (error) {
      console.error('[ramu] Large tool output is saved on the host thread:', error)
      this.worker = null
    }
    return this.worker !== null
  }

  private post(message: ToWorker): void {
    this.worker?.postMessage(message)
  }

  private saved(nonces: string[]): void {
    for (const nonce of nonces) {
      const body = this.unsaved.get(nonce)
      if (body) this.forget(body)
    }
  }

  /** Without the thread, what it had not confirmed is saved here, and so is everything after. */
  private lost(error: Error): void {
    if (!this.worker) return
    this.worker = null
    console.error(`[ramu] ${error.message} Large tool output is saved on the host thread.`)
    const bodies = [...this.unsaved.values()].filter((body) => body.sent)
    this.write(bodies)
    this.saved(bodies.map((body) => body.nonce))
  }

  private database(): DatabaseSync {
    if (!this.connection) {
      this.connection = new DatabaseSync(bodiesPathOf(this.path))
      // Waits only on the worker's commit, which it does only when closing or saving without the worker.
      this.connection.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;')
      this.connection.exec(SCHEMA)
    }
    return this.connection
  }

  private write(bodies: Body[]): void {
    if (!bodies.length) return
    const db = this.database()
    const put = db.prepare(PUT_SQL)
    db.exec('BEGIN')
    try {
      for (const body of bodies) put.run(body.nonce, body.sessionId, body.seq, JSON.stringify(body.event))
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      console.error('[ramu] Could not save large tool output:', error)
    }
  }

  /**
   * Saves everything held before the profile closes: the worker finishes what it was sent and stops, and whatever it
   * had not confirmed is saved again here (the same nonces, so the same rows).
   */
  private close(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    const worker = this.worker
    this.worker = null
    if (worker && this.closed) {
      worker.postMessage('close' satisfies ToWorker)
      Atomics.wait(this.closed, 0, 0, CLOSE_WAIT_MS)
      void worker.terminate()
    }
    this.write([...this.unsaved.values()])
    this.unsaved.clear()
    this.newest.clear()
    this.connection?.close()
    this.connection = undefined
    this.read = undefined
  }
}

const stores = new WeakMap<DatabaseSync, EventBodies>()

/** Keeps a file-backed profile's large events apart (see the top of this file). An in-memory one keeps them whole. */
export function keepBodiesApart(db: DatabaseSync, path: string): void {
  if (path !== ':memory:' && !stores.has(db)) stores.set(db, new EventBodies(db, path))
}

/** The body store of a profile, when it keeps them apart. */
export const bodiesOf = (db: DatabaseSync): EventBodies | undefined => stores.get(db)
