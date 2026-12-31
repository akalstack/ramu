import type { WorkingCounts } from '@ramu/shared/api'
import { TURN_OUTPUT_KINDS, currentStep, type AgentStep } from '@ramu/shared/chat/agentActivity'
import type { NewestRows } from '@ramu/shared/chat/missedRows'
import type { SourceCall, SourceCallDetail } from '@ramu/shared/chat/threadSources'
import { CONTEXT_MARKER, splitHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { PREVIEW_EVENT_KINDS, newestPreview, type LastMessagePreview } from '@ramu/shared/chat/lastMessagePreview'
import { CONTINUE_GAP_MS } from '@ramu/shared/chat/turnResult'
import { clipText } from '@ramu/shared/text'
import { coversPath } from './covers'
import { providerAccountId } from '../providers/providerBinaries'
import { supportsProviderAccounts } from '@ramu/shared/providers/providers'
import { randomUUID } from 'node:crypto'
import type { ProviderUse } from '@ramu/shared/chat/threadProviders'
import type {
  AgentProvider,
  AgentTask,
  AgentEvent,
  AgentScope,
  AgentSessionInfo,
  AgentSessionState,
  AgentSettings,
  QueuedMessage,
  ChatSearchHit,
  ThreadInputSummary,
} from '@ramu/shared/types'
import type { ReadPool } from './readPool'
import { runRead, type ReadAnswer, type ReadJob } from './readQueries'
import {
  changesOf,
  readTranscript,
  tailOf,
  withNewer,
  type TranscriptJob,
  type TranscriptRead,
  type TranscriptRow,
} from './transcriptQueries'
import { toolKind } from '@ramu/shared/chat/agentTools'
import { checkCallCommand, checkRunName } from '@ramu/shared/workCards'
import { isStaleProgress, latestTasks } from '@ramu/shared/chat/agentTasks'
import { withoutToolPictures } from '@ramu/shared/chat/toolPictures'
import { titleOf, toInfo, TITLE_SQL, type SessionRow } from './sessionRow'
import { excerpt } from './text'
import { RECORDED_ACCOUNT_PROVIDERS } from './settings'
import type { Db } from '../db'
import { eventWrites } from './eventWrites'
import type { Page } from '@ramu/shared/paging'
import { pageOf, readCursor } from '../paging'
import { readInputSummaries } from './inputSummaries'
import { transcriptOutline } from './transcriptOutline'
import { readSessionHelperSummary } from './helperSummaries'

/** What SessionStore needs from the rest of the service. */
export interface SessionStoreHost {
  onEvent(sessionId: string, event: AgentEvent, seq?: number, revision?: number): void
}

/** More rows written during one read than this, and it is simpler to read it again. */
const MAX_NEWER = 200

/** A session's newest change, seeked in the revision index; null for one with no events. */
const REVISION_SQL = '(SELECT MAX(rev) FROM agent_events r WHERE r.session_id = s.id) AS revision'
type RevisedRow = Omit<SessionRow, 'first_event'> & { revision: number | null }
/** A session as the thread list reads it, with how far its transcript is. */
export interface ListedSession extends AgentSessionInfo {
  cursor: number
  lastSeq: number
}
/** What lists show of one session's transcript, and the revision and state it was read at. */
interface SessionDigest extends Pick<AgentSessionInfo, 'title'> {
  revision: number | null
  rewinds: number
  state: AgentSessionState
  inputSummary: ThreadInputSummary | null
}
type ToolCall = Extract<AgentEvent, { kind: 'tool-use' }>
/** A session's helpers as their cards say, and each card's row with whether it is its helper's only one. */
interface HelperCards {
  revision: number | null
  rewinds: number
  tasks: Map<string, AgentTask>
  rows: Map<number, { agentId: string; only: boolean }>
  /** The last of those rows. */
  newest: number
}

/** The checks and edits found in a session up to `revision`, and its newest result with a diff. */
interface CheckTrail {
  revision: number
  rewinds: number
  /** `check` names the check a call ran; an edit has none. */
  calls: Map<number, { call: ToolCall; check: string | null }>
  edited: { seq: number; toolUseId: string } | null
}
/** An answer read from a session's rows, and the revision and rewinds it was read at. */
interface KeptRead<T> {
  revision: number
  rewinds: number
  value: T
}
/** The rows `currentStep` reads. */
const STEP_ROWS = "json_extract(event, '$.kind') IN ('tool-use', 'tool-result', 'user', 'result')"
/** The rows that can move where a turn under way began: a turn's edge, a goal or a helper's end. */
const TURN_EDGE_ROWS = `json_extract(event, '$.kind') IN ('user', 'result', 'goal', 'earlier-work')
  OR (json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.endedAt') IS NOT NULL)`
const EDIT_KINDS: ReadonlySet<string> = new Set(['edit', 'delete', 'move'])
/** Threads whose check trail is kept; the ones looked at longest ago are read whole again. */
const MAX_TRAILS = 200

/** With more changed threads than this, one read of every thread's open requests is quicker than one read each. */
const MANY_TASKS = 12

export const REQUEST_KINDS: readonly AgentEvent['kind'][] = [
  'question',
  'question-state',
  'permission-request',
  'elicitation',
  'secret-request',
  'request-resolved',
]

/** A provider's own subagent at work: its thread, the call that started it and when. */
export interface RunningSubagent {
  sessionId: string
  taskId: string
  callId: string
  startedAt: number
}

/** A turn's last reply is among its last rows; further back it has long been read. */
const NEWEST_REPLY_WITHIN = 200

/** Reads and writes a session's rows and event log. Holds no session state beyond the event revision counter. */
export class SessionStore {
  /** Runs long reads on worker threads; without them they are read here. */
  reads: Pick<ReadPool, 'run'> | null = null

  /** How often rows of each session were removed, which their revisions alone do not show. */
  private readonly rewinds = new Map<string, number>()

  /** Rows of this session were removed: what was kept of it is read again, and of no other. */
  rowsRemoved(id: string): void {
    this.rewinds.set(id, this.rewindsOf(id) + 1)
  }

  private rewindsOf(id: string): number {
    return this.rewinds.get(id) ?? 0
  }

  constructor(
    private readonly host: SessionStoreHost,
    private readonly db: Db,
  ) {}

  /** Top-level chats that are working or waiting for the user, for the computer switcher. */
  /** Top-level sessions that run or wait; `quiet` threads count only while they need the person. */
  counts(quiet?: (taskId: string) => boolean, held?: (id: string) => boolean): Required<WorkingCounts> {
    const rows = this.db
      .prepare(
        "SELECT id, task_id, state FROM agent_sessions WHERE parent_session_id IS NULL AND state IN ('starting', 'running', 'needs-input')",
      )
      .all() as unknown as { id: string; task_id: string; state: AgentSessionState }[]
    const counts = { running: 0, needsInput: 0, held: 0 }
    for (const row of rows)
      if (row.state === 'needs-input') counts.needsInput++
      else if (!quiet?.(row.task_id)) {
        counts.running++
        if (held?.(row.id)) counts.held++
      }
    return counts
  }

  /** Every thread's main session at work now. */
  working(): { id: string; taskId: string }[] {
    return this.db
      .prepare(
        "SELECT id, task_id AS taskId FROM agent_sessions WHERE parent_session_id IS NULL AND state IN ('starting', 'running')",
      )
      .all() as { id: string; taskId: string }[]
  }

  list(taskId: string): AgentSessionInfo[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, ${TITLE_SQL} FROM agent_sessions s WHERE task_id = ? AND parent_session_id IS NULL ORDER BY created_at`,
      )
      .all(taskId) as unknown as SessionRow[]
    const summaries = readInputSummaries(this.db, taskId)
    return rows.map((row) => ({
      ...toInfo(row, titleOf(row.first_event)),
      inputSummary: summaries.get(row.id) ?? null,
    }))
  }

  /** Every task's top-level sessions, oldest first: `list` for all tasks at once, with one read of the input summaries. */
  /** Each session's providers with when each last ran there: one row per provider a session has handed off between. */
  providerUses(): Map<string, ProviderUse[]> {
    const rows = this.db
      .prepare('SELECT session_id, provider, updated_at FROM session_provider_sessions')
      .all() as unknown as { session_id: string; provider: AgentProvider; updated_at: number }[]
    const bySession = new Map<string, ProviderUse[]>()
    for (const row of rows)
      bySession.set(row.session_id, [
        ...(bySession.get(row.session_id) ?? []),
        { provider: row.provider, at: row.updated_at },
      ])
    return bySession
  }

  /** Every thread's own sessions, or one thread's. */
  listByTask(taskId?: string): Map<string, ListedSession[]> {
    const rows = this.db
      .prepare(
        `SELECT s.*, ${REVISION_SQL}, (SELECT MAX(seq) FROM agent_events r WHERE r.session_id = s.id) AS last_seq
         FROM agent_sessions s WHERE parent_session_id IS NULL ${taskId === undefined ? '' : 'AND task_id = ?'} ORDER BY created_at`,
      )
      .all(...(taskId === undefined ? [] : [taskId])) as unknown as (RevisedRow & { last_seq: number | null })[]
    const digests = this.digestsOf(rows)
    const byTask = new Map<string, ListedSession[]>()
    for (const row of rows) {
      const sessions = byTask.get(row.task_id) ?? []
      const { title, inputSummary } = digests.get(row.id)!
      sessions.push({
        ...toInfo(row, title),
        inputSummary,
        cursor: row.revision ?? 0,
        lastSeq: row.last_seq ?? 0,
      })
      byTask.set(row.task_id, sessions)
    }
    return byTask
  }

  /** Whether a thread has an agent of its own yet, read from the sessions alone. */
  hasMain(taskId: string): boolean {
    return !!this.db
      .prepare('SELECT 1 FROM agent_sessions WHERE task_id = ? AND parent_session_id IS NULL LIMIT 1')
      .get(taskId)
  }

  /**
   * Each thread's own agent that is starting or working on a turn, read from the sessions alone: what the line for
   * room counts, which it does for every waiting thread each time a list is drawn.
   */
  atWork(): Pick<AgentSessionInfo, 'id' | 'taskId' | 'state' | 'parentId'>[] {
    const rows = this.db
      .prepare(
        "SELECT id, task_id AS taskId, state FROM agent_sessions WHERE parent_session_id IS NULL AND state IN ('starting','running')",
      )
      .all() as { id: string; taskId: string; state: AgentSessionInfo['state'] }[]
    return rows.map((row) => ({ ...row, parentId: null }))
  }

  /** The running native subagents of every main session, as last recorded; background commands are not among them. */
  runningSubagents(): RunningSubagent[] {
    return this.db
      .prepare(
        `SELECT s.id AS sessionId, s.task_id AS taskId,
          COALESCE(json_extract(e.event, '$.toolUseId'), json_extract(e.event, '$.agentId')) AS callId,
          COALESCE(json_extract(e.event, '$.startedAt'), 0) AS startedAt
        FROM agent_sessions s JOIN agent_events e INDEXED BY agent_events_running ON e.session_id = s.id
        WHERE s.parent_session_id IS NULL
          AND json_extract(e.event, '$.kind') = 'agent'
          AND json_extract(e.event, '$.status') = 'running'
          AND COALESCE(json_extract(e.event, '$.taskType'), '') != 'local_bash'
          AND COALESCE(json_extract(e.event, '$.recovered'), 0) = 0`,
      )
      .all() as unknown as RunningSubagent[]
  }

  all(): AgentSessionInfo[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, ${REVISION_SQL},
      (SELECT json_extract(w.event,'$.retryAt') FROM agent_events w WHERE w.session_id=s.id AND json_extract(w.event,'$.kind')='provider-wait' ORDER BY seq DESC LIMIT 1) AS waiting_until
      FROM agent_sessions s ORDER BY created_at DESC`,
      )
      .all() as unknown as (RevisedRow & { waiting_until: number | null })[]
    const digests = this.digestsOf(rows)
    return rows.map((row) => {
      const { title, inputSummary } = digests.get(row.id)!
      return {
        ...toInfo(row, title),
        inputSummary,
        pendingInput: !!inputSummary,
        waitingUntil: row.waiting_until,
      }
    })
  }

  /** What lists show of each session's transcript, kept while its rows stay as they were (`digestsOf`). */
  private readonly digests = new Map<string, SessionDigest>()

  /**
   * The title and open requests of these sessions, read again only for those whose transcript or state changed since
   * the last list: the lists are read several times a turn, and all but the working threads are as they were.
   */
  private digestsOf(rows: readonly RevisedRow[]): Map<string, SessionDigest> {
    if (this.digests.size > rows.length + 1000) this.digests.clear()
    const stale = rows.filter((row) => {
      const kept = this.digests.get(row.id)
      return kept?.revision !== row.revision || kept.state !== row.state || kept.rewinds !== this.rewindsOf(row.id)
    })
    if (stale.length) {
      const tasks = new Set(stale.map((row) => row.task_id))
      const summaries =
        tasks.size > MANY_TASKS
          ? readInputSummaries(this.db)
          : new Map([...tasks].flatMap((taskId) => [...readInputSummaries(this.db, taskId)]))
      const first = this.db.prepare('SELECT event FROM agent_events WHERE session_id = ? ORDER BY seq LIMIT 1')
      for (const row of stale) {
        const opening = first.get(row.id) as { event: string } | undefined
        this.digests.set(row.id, {
          revision: row.revision,
          rewinds: this.rewindsOf(row.id),
          state: row.state,
          title: titleOf(opening?.event ?? null),
          inputSummary: summaries.get(row.id) ?? null,
        })
      }
    }
    return this.digests
  }

  private readonly helperCards = new Map<string, HelperCards>()

  /** Each session's own helpers as their newest cards say, reading only the cards written since the last look. */
  helpersBySession(): Map<string, AgentTask[]> {
    const rows = this.db.prepare(`SELECT s.id, ${REVISION_SQL} FROM agent_sessions s`).all() as {
      id: string
      revision: number | null
    }[]
    if (this.helperCards.size > rows.length + 1000) this.helperCards.clear()
    const found = new Map<string, AgentTask[]>()
    for (const { id, revision } of rows) {
      let kept = this.helperCards.get(id)
      if (kept?.rewinds !== this.rewindsOf(id)) kept = undefined
      if (kept?.revision !== revision) {
        const after = kept?.revision ?? null
        if (!kept || after === null || !this.addCards(id, kept, after)) this.addCards(id, (kept = this.noCards(id)))
        kept.revision = revision
        this.helperCards.set(id, kept)
      }
      if (kept!.tasks.size) found.set(id, [...kept!.tasks.values()])
    }
    return found
  }

  private noCards(id: string): HelperCards {
    return { revision: null, rewinds: this.rewindsOf(id), tasks: new Map(), rows: new Map(), newest: 0 }
  }

  /**
   * Takes in the cards written after `after`, or all of them. False when only all of them give the right answer: an
   * earlier row became a card or stopped being one, or a card changed that is not its helper's only one.
   */
  private addCards(id: string, kept: HelperCards, after?: number): boolean {
    const cards = (
      after === undefined
        ? this.db
            .prepare(
              "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' ORDER BY seq",
            )
            .all(id)
        : this.db
            .prepare(
              `SELECT seq, CASE json_extract(event, '$.kind') WHEN 'agent' THEN event END AS event
               FROM agent_events INDEXED BY agent_events_rev WHERE session_id = ? AND rev > ? ORDER BY seq`,
            )
            .all(id, after)
    ) as { seq: number; event: string | null }[]
    for (const { seq, event } of cards) {
      const held = kept.rows.get(seq)
      if (event === null) {
        if (held) return false
        continue
      }
      const card = JSON.parse(event) as Extract<AgentEvent, { kind: 'agent' }>
      const previous = kept.tasks.get(card.agentId)
      if (held ? held.agentId !== card.agentId || !held.only : seq < kept.newest) return false
      if (held || !isStaleProgress(previous, card)) kept.tasks.set(card.agentId, latestTasks([card])[0]!)
      if (held) continue
      if (previous) for (const row of kept.rows.values()) if (row.agentId === card.agentId) row.only = false
      kept.rows.set(seq, { agentId: card.agentId, only: !previous })
      kept.newest = seq
    }
    return true
  }

  /**
   * Adds `root` to the covered paths of the task's sessions (helpers included) whose folder already holds it, as when
   * a repository is cloned into the workspace folder a thread works in. A session never gains a folder it could not
   * reach before. Returns the sessions that changed.
   */
  cover(taskId: string, root: string): string[] {
    const rows = this.db
      .prepare('SELECT id, cwd, additional_dirs, covers FROM agent_sessions WHERE task_id = ?')
      .all(taskId) as unknown as { id: string; cwd: string; additional_dirs: string; covers: string }[]
    const changed: string[] = []
    for (const row of rows) {
      const covers = JSON.parse(row.covers) as string[]
      const reach = [row.cwd, ...(JSON.parse(row.additional_dirs) as string[]), ...covers]
      if (covers.includes(root) || !coversPath(reach, root)) continue
      this.db
        .prepare('UPDATE agent_sessions SET covers = ? WHERE id = ?')
        .run(JSON.stringify([...covers, root]), row.id)
      changed.push(row.id)
    }
    return changed
  }

  /** The other way round: a folder removed from a thread's workspace leaves what its sessions reach. */
  uncover(taskId: string, root: string): void {
    const rows = this.db
      .prepare('SELECT id, additional_dirs, covers FROM agent_sessions WHERE task_id = ?')
      .all(taskId) as unknown as { id: string; additional_dirs: string; covers: string }[]
    const without = (dirs: string) => JSON.stringify((JSON.parse(dirs) as string[]).filter((dir) => dir !== root))
    for (const row of rows)
      this.db
        .prepare('UPDATE agent_sessions SET additional_dirs = ?, covers = ? WHERE id = ?')
        .run(without(row.additional_dirs), without(row.covers), row.id)
  }

  /** Whether the chat still exists: one deleted meanwhile is ordinary for work that wakes later. */
  has(id: string): boolean {
    return !!eventWrites(this.db).read('SELECT 1 FROM agent_sessions WHERE id = ?').get(id)
  }

  get(id: string): AgentSessionInfo {
    // Read beside the batch writer's held row updates, not through `db.prepare`, which writes them all first: this runs
    // several times per recorded event, and every such write undid the merging of a reply's or tool's updates.
    const writes = eventWrites(this.db)
    const row = writes
      .read(
        `SELECT s.*, ${TITLE_SQL}, (SELECT seq FROM agent_events e WHERE e.session_id = s.id ORDER BY seq LIMIT 1) AS first_seq FROM agent_sessions s WHERE id = ?`,
      )
      .get(id) as unknown as (SessionRow & { first_seq: number | null }) | undefined
    if (!row) throw new Error(`Unknown agent session ${id}`)
    const held = row.first_seq === null ? undefined : writes.held(id, row.first_seq)
    return toInfo(row, titleOf(held === undefined ? row.first_event : held))
  }

  /** Case-insensitive substring search over top-level chats' user and agent messages, newest first. */
  searchMessages(query: string, limit = 60): ChatSearchHit[] {
    return this.searchMessagesPage(query, null, limit).items
  }

  /** The same search a page at a time, continuing after the previous page's last hit. */
  searchMessagesPage(query: string, cursor: string | null, limit: number): Page<ChatSearchHit> {
    const needle = query.trim().toLowerCase()
    if (needle.length < 2) return { items: [], next: null }
    const after = readCursor(cursor, 1)
    const rows = this.db
      .prepare(
        `SELECT e.rowid AS position, s.task_id AS taskId, e.session_id AS sessionId, e.seq AS seq, json_extract(e.event, '$.kind') AS kind, json_extract(e.event, '$.text') AS text
      FROM agent_events e JOIN agent_sessions s ON s.id = e.session_id
      WHERE s.parent_session_id IS NULL AND json_extract(e.event, '$.kind') IN ('user', 'text') AND instr(lower(json_extract(e.event, '$.text')), ?) > 0
      ${after ? 'AND e.rowid < ?' : ''}
      ORDER BY e.rowid DESC LIMIT ?`,
      )
      .all(...(after ? [needle, Number(after[0]), limit + 1] : [needle, limit + 1])) as {
      position: number
      taskId: string
      sessionId: string
      seq: number
      kind: string
      text: string
    }[]
    return pageOf(
      rows,
      limit,
      (row) => [row.position],
      ({ taskId, sessionId, seq, kind, text }): ChatSearchHit => ({
        taskId,
        sessionId,
        seq,
        role: kind === 'user' ? 'user' : 'agent',
        snippet: excerpt(text, needle),
      }),
    )
  }

  /** Only bounded visible main-thread prose is needed to name a thread, never tools or helper transcripts. */
  titleContext(taskId: string): { users: string[]; replies: string[] } {
    const prose = `SELECT e.session_id AS sessionId, e.seq, substr(json_extract(e.event, '$.text'), 1, 3000) AS text
      FROM agent_events e JOIN agent_sessions s ON s.id=e.session_id
      WHERE s.task_id=? AND s.parent_session_id IS NULL AND json_extract(e.event, '$.agentId') IS NULL
        AND json_extract(e.event, '$.kind')=? AND trim(COALESCE(json_extract(e.event, '$.text'),'')) != ''`
    type Row = { sessionId: string; seq: number; text: string }
    const first = this.db.prepare(`${prose} ORDER BY s.created_at, s.rowid, e.seq LIMIT 1`).get(taskId, 'user') as
      Row | undefined
    if (!first) return { users: [], replies: [] }
    const recent = this.db
      .prepare(`${prose} ORDER BY s.created_at DESC, s.rowid DESC, e.seq DESC LIMIT 2`)
      .all(taskId, 'user') as Row[]
    const replies = this.db
      .prepare(`${prose} ORDER BY s.created_at DESC, s.rowid DESC, e.seq DESC LIMIT 2`)
      .all(taskId, 'text') as Row[]
    // Only what the person typed names the thread; the hidden context Ramu adds (project notes, references) does not.
    // The read is cut at 3000 characters, which can drop the block's closing tag, so its opening marker ends it too.
    const typed = (text: string) => {
      const cut = text.indexOf(CONTEXT_MARKER)
      return cut >= 0 ? text.slice(0, cut) : splitHiddenContext(text).typed
    }
    return {
      users: [
        typed(first.text),
        ...recent
          .reverse()
          .filter((row) => row.sessionId !== first.sessionId || row.seq !== first.seq)
          .map((row) => typed(row.text).slice(0, 1500)),
      ],
      replies: replies.reverse().map((row) => row.text.slice(0, 1000)),
    }
  }

  private eventRevision = 0

  emit(id: string, event: AgentEvent, seq?: number) {
    this.host.onEvent(id, event, seq, ++this.eventRevision)
  }

  /**
   * The rows that changed since `cursor` (a revision the client already holds), including rows edited in place, so
   * a reconnecting client need not re-read the whole transcript. A cursor the server cannot honor gets a full
   * snapshot flagged `reset`: none yet, one from the future, a client that holds later rows than exist (a rewind),
   * or more changes than the bound. A client that asks for pages gets the first bounded part of a long catch-up with
   * `more`, and asks again from the cursor it returns, so no answer carries a whole transcript it already holds.
   *
   * A client that also passes `snapshotAfter` takes a snapshot in parts too: rows in order after that seq, each part
   * bounded, with `after` naming where the next starts. A long thread then never needs one answer larger than a client
   * accepts. Its first part (`snapshotAfter` 0) is the `reset`; the cursor to keep is that part's.
   */
  changes(
    id: string,
    cursor: number,
    knownLastSeq: number,
    limit?: number,
    maxBytes?: number,
    paged?: boolean,
    snapshotAfter?: number,
  ) {
    this.get(id)
    const job = { kind: 'changes', sessionId: id, cursor, knownLastSeq, limit, maxBytes, paged, snapshotAfter } as const
    return changesOf(readTranscript(this.db, job), this.eventRevision)
  }

  /**
   * The same read on the worker when there is one, so a long transcript does not hold up everything else. Rows may be
   * written meanwhile, and clients are told of them at once, so they are taken into the answer before it is given. An
   * edit of an earlier message removes rows and reuses their numbers, so an answer from before one is read again here.
   */
  async readAside(job: TranscriptJob): Promise<{ read: TranscriptRead; revision: number }> {
    const { sessionId: id } = job
    this.get(id)
    // Counted before the read: an event it missed then still has a higher number, and the client applies it again.
    const revision = this.eventRevision
    const rewinds = this.rewindsOf(id)
    const read = await this.reads?.run({ kind: 'transcript', job }).catch(() => null)
    this.get(id)
    const newer = read && rewinds === this.rewindsOf(id) ? this.rowsAfter(id, read.head.rev, job.later) : null
    if (!read || !newer) return { read: readTranscript(this.db, job), revision: this.eventRevision }
    return { read: withNewer(read, newer), revision }
  }

  /** How far a transcript is: its newest row, and the newest reply near the end with how much of it is written. */
  newestRows(id: string): NewestRows {
    this.get(id)
    const { seq } = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM agent_events WHERE session_id = ?')
      .get(id) as { seq: number }
    const row = this.db
      .prepare(
        `SELECT seq, json_extract(event, '$.text') AS text FROM agent_events
         WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'text'
           AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT 1`,
      )
      .get(id, seq - NEWEST_REPLY_WITHIN) as { seq: number; text: string } | undefined
    return row ? { seq, reply: { seq: row.seq, length: row.text.length } } : { seq }
  }

  /**
   * A long read off the host's thread when the read workers can take it, else here. Its answer is of the moment it was
   * read, so a caller that must see rows written meanwhile uses `readAside`.
   */
  async readPooled<J extends ReadJob>(job: J): Promise<ReadAnswer<J>> {
    const answer = await this.reads?.run(job).catch(() => null)
    return answer ?? runRead(this.db, job)
  }

  /** What changed after `rev`, or null when that is enough to read it all again. */
  private rowsAfter(id: string, rev: number, later = false): TranscriptRow[] | null {
    const rows = this.db
      .prepare('SELECT seq, event FROM agent_events WHERE session_id = ? AND rev > ? ORDER BY rev LIMIT ?')
      .all(id, rev, MAX_NEWER + 1) as { seq: number; event: string }[]
    if (rows.length > MAX_NEWER) return null
    return rows.map(({ seq, event }) => {
      const parsed = JSON.parse(event) as AgentEvent
      return { seq, event: later ? withoutToolPictures(id, seq, parsed) : parsed }
    })
  }

  /**
   * The end of a transcript, bounded in rows and bytes and starting at a turn when one fits, so a long thread can show
   * before the rest of it arrives. `complete` says nothing older exists.
   */
  tail(id: string, maxRows?: number, maxBytes?: number) {
    this.get(id)
    return tailOf(readTranscript(this.db, { kind: 'tail', sessionId: id, maxRows, maxBytes }))
  }

  events(id: string): AgentEvent[] {
    const rows = this.db.prepare('SELECT event FROM agent_events WHERE session_id = ? ORDER BY seq').all(id) as {
      event: string
    }[]
    return rows.map((r) => JSON.parse(r.event) as AgentEvent)
  }

  /** Every event in order, a tool's input and output and the agent's thinking left out: see `transcriptOutline`. */
  outline(id: string): AgentEvent[] {
    return [...transcriptOutline(this.db, id)]
  }

  rootOf(id: string): string {
    return (
      (
        this.db.prepare('SELECT parent_session_id AS p FROM agent_sessions WHERE id = ?').get(id) as
          { p: string | null } | undefined
      )?.p ?? id
    )
  }

  /**
   * What a working session does now, as `currentStep` reads it, from only the main agent's newest tool calls and turn
   * edges, so a thread list can show it without loading the transcript. Kept until one of those is written: they can
   * carry whole files, and every list asks for every working thread.
   */
  currentStep(id: string, state: AgentSessionState): AgentStep | null {
    if (state !== 'running') return currentStep(state, [])
    return this.keptUntil(this.steps, id, STEP_ROWS, () => {
      const rows = this.newest(id, ['tool-use', 'tool-result', 'user', 'result'], 40, true)
      const value = currentStep(
        state,
        rows.reverse().map((row) => JSON.parse(row.event) as AgentEvent),
      )
      return { value, settled: true }
    })
  }

  /**
   * The newest message of the conversation, as a chat's row previews it, from only its last few messages by the kind
   * index, so a thread list can show it without loading the transcript.
   */
  lastMessagePreview(id: string): LastMessagePreview | null {
    const rows = this.newest(id, PREVIEW_EVENT_KINDS, 12, true)
    return newestPreview(rows.map((row) => JSON.parse(row.event) as AgentEvent))
  }

  /**
   * The newest events of these kinds, newest first. Each kind is read backwards from the kind index and stops at the
   * limit: one query over all of them sorts every such event of a long transcript.
   */
  private newest(id: string, kinds: readonly AgentEvent['kind'][], limit: number, own: boolean): { event: string }[] {
    const one = `SELECT * FROM (SELECT seq, event FROM agent_events WHERE session_id = ?
      AND json_extract(event, '$.kind') = ? ${own ? "AND json_extract(event, '$.agentId') IS NULL" : ''}
      ORDER BY seq DESC LIMIT ?)`
    return this.db
      .prepare(`${kinds.map(() => one).join(' UNION ALL ')} ORDER BY seq DESC LIMIT ?`)
      .all(...kinds.flatMap((kind) => [id, kind, limit]), limit) as { event: string }[]
  }

  /** Why a failed session stopped, in one line for a list; null when its last word was not an error. */
  failureReason(id: string): string | null {
    const row = this.newest(id, ['result', 'error'], 1, true)[0]
    const event = row && (JSON.parse(row.event) as AgentEvent)
    const text = event?.kind === 'error' ? event.message : event?.kind === 'result' && event.isError ? event.text : null
    const line = text?.trim().split('\n')[0]?.replace(/\s+/g, ' ')
    return line ? clipText(line, 160) : null
  }

  /** The newest event of these kinds, read without parsing the transcript. */
  latestEvent<K extends AgentEvent['kind']>(id: string, ...kinds: K[]): Extract<AgentEvent, { kind: K }> | undefined {
    const row = this.newest(id, kinds, 1, false)[0]
    return row ? (JSON.parse(row.event) as Extract<AgentEvent, { kind: K }>) : undefined
  }

  private readonly queues = new Map<
    string,
    { revision: number; rewinds: number; queue: Extract<AgentEvent, { kind: 'queue' }> | undefined }
  >()

  /**
   * What waits to be sent, as last recorded. Every list asks this of each of its threads, nearly all of them as they
   * were, so with the transcript's `revision` at hand it is read again only for those that changed.
   */
  lastQueue(id: string, revision?: number): Extract<AgentEvent, { kind: 'queue' }> | undefined {
    const kept = revision === undefined ? undefined : this.queues.get(id)
    const rewinds = this.rewindsOf(id)
    if (kept && kept.revision === revision && kept.rewinds === rewinds) return kept.queue
    const queue = this.latestEvent(id, 'queue')
    if (revision !== undefined) {
      if (this.queues.size > 5000) this.queues.clear()
      this.queues.set(id, { revision, rewinds, queue })
    }
    return queue
  }

  /**
   * The tools a thread's agents called, each name once, and the skills its Skill calls named, read by the kind index
   * without parsing the transcripts. Sub-agents' calls count: they work for the thread.
   */
  toolsUsed(taskId: string): { names: string[]; skillInputs: string[] } {
    const names = this.db
      .prepare(
        `SELECT DISTINCT json_extract(e.event, '$.name') AS name FROM agent_sessions s
         JOIN agent_events e ON e.session_id = s.id AND json_extract(e.event, '$.kind') = 'tool-use'
         WHERE s.task_id = ?`,
      )
      .all(taskId) as { name: string | null }[]
    const skills = this.db
      .prepare(
        `SELECT DISTINCT json_extract(e.event, '$.input') AS input FROM agent_sessions s
         JOIN agent_events e ON e.session_id = s.id AND json_extract(e.event, '$.kind') = 'tool-use'
         WHERE s.task_id = ? AND json_extract(e.event, '$.name') = 'Skill' LIMIT 200`,
      )
      .all(taskId) as { input: string | null }[]
    return {
      names: names.flatMap((row) => (row.name ? [row.name] : [])),
      skillInputs: skills.flatMap((row) => (row.input ? [row.input] : [])),
    }
  }

  /**
   * The calls a thread's agents made to connectors' tools and to skills, oldest first and the newest `limit` of them,
   * read by the kind index. What each returned is left in the transcript until `sourceDetail` is asked for it.
   */
  sourceCalls(taskId: string, limit = 1000): SourceCall[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM (
           SELECT s.id AS sessionId, e.seq AS seq, json_extract(e.event, '$.toolUseId') AS id,
             json_extract(e.event, '$.name') AS name,
             CASE WHEN json_extract(e.event, '$.name') = 'Skill' THEN json_extract(e.event, '$.input') END AS input
           FROM agent_sessions s
           JOIN agent_events e ON e.session_id = s.id AND json_extract(e.event, '$.kind') = 'tool-use'
           WHERE s.task_id = ? AND (json_extract(e.event, '$.name') LIKE 'mcp\\_%' ESCAPE '\\'
             OR json_extract(e.event, '$.name') = 'Skill')
           ORDER BY e.seq DESC LIMIT ?)
         ORDER BY seq`,
      )
      .all(taskId, limit) as { sessionId: string; id: string | null; name: string | null; input: string | null }[]
    return rows.flatMap((row) =>
      row.id && row.name
        ? [
            {
              id: row.id,
              sessionId: row.sessionId,
              name: row.name,
              ...(row.input ? { input: row.input.slice(0, 2000) } : {}),
            },
          ]
        : [],
    )
  }

  /** What one call was given and returned, each capped, for a reader that opens it. */
  sourceDetail(sessionId: string, toolUseId: string): SourceCallDetail | null {
    const row = this.db.prepare(
      `SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.toolUseId') = ?
         AND json_extract(event, '$.kind') = ? ORDER BY +seq LIMIT 1`,
    )
    const use = row.get(sessionId, toolUseId, 'tool-use') as { event: string } | undefined
    if (!use) return null
    const call = JSON.parse(use.event) as Extract<AgentEvent, { kind: 'tool-use' }>
    const done = row.get(sessionId, toolUseId, 'tool-result') as { event: string } | undefined
    const result = done ? (JSON.parse(done.event) as Extract<AgentEvent, { kind: 'tool-result' }>) : undefined
    const text = result ? resultText(result) : undefined
    return {
      ...(call.input ? { input: call.input.slice(0, SOURCE_TEXT_LIMIT) } : {}),
      ...(text ? { result: text.slice(0, SOURCE_TEXT_LIMIT) } : {}),
      truncated:
        !!text &&
        (text.length > SOURCE_TEXT_LIMIT || !!result?.content?.some((item) => item.type === 'text' && item.more)),
      isError: !!result?.isError,
    }
  }

  /** Every event of one kind, oldest first, read without parsing the rest of the transcript. */
  eventsOfKind<K extends AgentEvent['kind']>(id: string, kind: K): Extract<AgentEvent, { kind: K }>[] {
    const rows = this.db
      .prepare(`SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = ? ORDER BY seq`)
      .all(id, kind) as { event: string }[]
    return rows.map((row) => JSON.parse(row.event) as Extract<AgentEvent, { kind: K }>)
  }

  /**
   * Every event of these kinds in order, read by the kind index. A long transcript takes tens of milliseconds to read
   * and parse whole, in which the host answers nobody, so anything done often reads only what it uses.
   */
  eventsOfKinds(id: string, kinds: readonly AgentEvent['kind'][]): AgentEvent[] {
    return this.rowsOfKinds(id, kinds).map((row) => row.event)
  }

  /** `eventsOfKinds` with each event's place in the transcript, for a reader that names a turn by it; `since` leaves out earlier ones. */
  rowsOfKinds(id: string, kinds: readonly AgentEvent['kind'][], since = 0): { seq: number; event: AgentEvent }[] {
    const query = this.db.prepare(
      "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = ? AND seq >= ?",
    )
    return kinds
      .flatMap((kind) => query.all(id, kind, since) as { seq: number; event: string }[])
      .sort((a, b) => a.seq - b.seq)
      .map((row) => ({ seq: row.seq, event: JSON.parse(row.event) as AgentEvent }))
  }

  /**
   * What each of a thread's helpers wrote, in order and as stored, from one pass over the transcript: a reader that
   * asks helper by helper would read a long thread once for each of them.
   */
  helperRows(id: string): Map<string, { seq: number; event: string }[]> {
    const rows = this.db
      .prepare(
        `SELECT seq, json_extract(event, '$.agentId') AS agentId, event FROM agent_events
         WHERE session_id = ? AND json_extract(event, '$.agentId') IS NOT NULL ORDER BY seq`,
      )
      .all(id) as { seq: number; agentId: string; event: string }[]
    const helpers = new Map<string, { seq: number; event: string }[]>()
    for (const { agentId, ...row } of rows) {
      const own = helpers.get(agentId)
      if (own) own.push(row)
      else helpers.set(agentId, [row])
    }
    return helpers
  }

  private readonly trails = new Map<string, CheckTrail>()

  /**
   * What `observedChecks` reads of a transcript, in order: every check and edit the thread's tools ran, those checks'
   * results, and the newest result that carries a diff. The rest changes nothing there. A long thread is looked at
   * after every turn, so what was found is kept and only rows written since are read.
   */
  checkTrail(id: string): AgentEvent[] {
    const { revision } = this.db
      .prepare('SELECT MAX(rev) AS revision FROM agent_events WHERE session_id = ?')
      .get(id) as {
      revision: number | null
    }
    let trail = this.trails.get(id)
    if (!trail || trail.rewinds !== this.rewindsOf(id))
      trail = { revision: -1, rewinds: this.rewindsOf(id), calls: new Map(), edited: null }
    if (revision !== null && revision > trail.revision) {
      // The first read seeks by kind; later ones by revision, which passes over everything already read.
      const first = trail.revision < 0
      const from = first ? 'agent_events' : 'agent_events INDEXED BY agent_events_rev'
      const since = first ? '' : 'AND rev > ?'
      const bounds = first ? [id] : [id, trail.revision]
      const calls = this.db
        .prepare(
          `SELECT seq, event FROM ${from} WHERE session_id = ? ${since} AND json_extract(event, '$.kind') = 'tool-use'`,
        )
        .all(...bounds) as { seq: number; event: string }[]
      for (const row of calls) {
        const call = JSON.parse(row.event) as ToolCall
        // An edit counts for its place alone, so what it wrote is not kept.
        const command = EDIT_KINDS.has(toolKind(call)) ? null : checkCallCommand(call)
        if (command) trail.calls.set(row.seq, { call, check: checkRunName(command) })
        else if (EDIT_KINDS.has(toolKind(call)))
          trail.calls.set(row.seq, { call: { ...call, input: undefined, content: undefined }, check: null })
        else trail.calls.delete(row.seq)
      }
      // Newest first, so a thread that edits files stops at its latest edit; the text test spares parsing the rest.
      const edited = this.db
        .prepare(
          `SELECT seq, json_extract(event, '$.toolUseId') AS toolUseId FROM ${from}
           WHERE session_id = ? ${since} AND json_extract(event, '$.kind') = 'tool-result' AND instr(event, '"diff"') > 0
             AND EXISTS (SELECT 1 FROM json_each(event, '$.content') item WHERE json_extract(item.value, '$.type') = 'diff')
           ORDER BY seq DESC LIMIT 1`,
        )
        .get(...bounds) as CheckTrail['edited'] | undefined
      if (edited && edited.seq > (trail.edited?.seq ?? 0)) trail.edited = edited
      trail.revision = revision
      this.trails.delete(id)
      this.trails.set(id, trail)
      if (this.trails.size > MAX_TRAILS) this.trails.delete(this.trails.keys().next().value!)
    }
    // Only a check's newest run counts, so a thread that ran one a thousand times has one result read, not a thousand.
    const newest = new Map<string, number>()
    for (const [seq, { check }] of trail.calls)
      if (check !== null && seq > (newest.get(check) ?? -1)) newest.set(check, seq)
    const found = new Map<number, AgentEvent>()
    for (const [seq, { call, check }] of trail.calls)
      if (check === null || newest.get(check) === seq) found.set(seq, call)
    const result = this.db.prepare(
      "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.toolUseId') = ? AND json_extract(event, '$.kind') = 'tool-result'",
    )
    for (const seq of newest.values())
      for (const row of result.all(id, trail.calls.get(seq)!.call.toolUseId) as { seq: number; event: string }[])
        found.set(row.seq, JSON.parse(row.event) as AgentEvent)
    if (trail.edited && !found.has(trail.edited.seq))
      found.set(trail.edited.seq, {
        kind: 'tool-result',
        toolUseId: trail.edited.toolUseId,
        isError: false,
        summary: '',
        content: [{ type: 'diff', path: '', oldText: null, newText: '' }],
      })
    return [...found].sort((a, b) => a[0] - b[0]).map(([, event]) => event)
  }

  /** The seq of each message the person sent in this session, oldest first, read by the kind index without parsing. */
  userMessageSeqs(id: string): number[] {
    const rows = this.db
      .prepare(
        "SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.agentId') IS NULL ORDER BY seq",
      )
      .all(id) as { seq: number }[]
    return rows.map((row) => row.seq)
  }

  /**
   * The newest message the person wrote themselves (not a report, a message from Ramu or a channel) in the turn running
   * now, sent at or after `since`: a turn that ended after it has passed, so what runs later (a goal continuation, a
   * report's turn) answers nobody. Null when the turn running now was not started or steered by the person.
   */
  personMessageThisTurn(id: string, since: number): { seq: number; first: boolean } | null {
    const ended = this.db
      .prepare(
        "SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'result' AND json_extract(event, '$.agentId') IS NULL",
      )
      .get(id) as { seq: number | null }
    const row = this.db
      .prepare(
        `SELECT seq FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'user'
         AND json_extract(event, '$.agentId') IS NULL AND json_extract(event, '$.from') IS NULL
         AND json_extract(event, '$.joined') IS NULL AND json_extract(event, '$.at') >= ? ORDER BY seq DESC LIMIT 1`,
      )
      .get(id, ended.seq ?? -1, since) as { seq: number } | undefined
    if (!row) return null
    return { seq: row.seq, first: this.userMessageSeqs(id)[0] === row.seq }
  }

  /** Everything asked of the person in this session and what became of it. */
  requestEvents(id: string): AgentEvent[] {
    return this.eventsOfKinds(id, REQUEST_KINDS)
  }

  /**
   * Changes whenever a session's transcript does: a row added, edited in place (each write bumps its `rev`) or removed.
   * A reader keeps what it built from the transcript until this changes, instead of reading it again.
   */
  eventsStamp(id: string): string {
    const row = this.db
      .prepare('SELECT count(*) AS count, COALESCE(MAX(rev), 0) AS rev FROM agent_events WHERE session_id = ?')
      .get(id) as { count: number; rev: number }
    return `${row.count}:${row.rev}`
  }

  eventCount(id: string): number {
    return (
      this.db.prepare('SELECT count(*) AS count FROM agent_events WHERE session_id = ?').get(id) as { count: number }
    ).count
  }

  /** How many stored events come up to event `seq`: its position once older rows were cleared and numbers have gaps. */
  eventsUpTo(id: string, seq: number): number {
    return (
      this.db.prepare('SELECT count(*) AS count FROM agent_events WHERE session_id = ? AND seq <= ?').get(id, seq) as {
        count: number
      }
    ).count
  }

  /** The number of the newest event, for telling whether a transcript grew: a seek, where `eventCount` reads every row. */
  lastSeq(id: string): number {
    const row = this.db.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?').get(id)
    return (row as { seq: number | null }).seq ?? 0
  }

  private readonly steps = new Map<string, KeptRead<AgentStep | null>>()
  private readonly turnStarts = new Map<string, KeptRead<number | null>>()

  /** What `read` found in this session, kept until a row matching `rows` is written or rows go; unsettled, not at all. */
  private keptUntil<T>(
    kept: Map<string, KeptRead<T>>,
    id: string,
    rows: string,
    read: () => { value: T; settled: boolean },
  ): T {
    const rewinds = this.rewindsOf(id)
    const { revision } = this.db
      .prepare('SELECT COALESCE(MAX(rev), 0) AS revision FROM agent_events WHERE session_id = ?')
      .get(id) as { revision: number }
    const last = kept.get(id)
    if (last?.rewinds === rewinds && !this.wroteAfter(id, last.revision, rows)) {
      last.revision = revision
      return last.value
    }
    const { value, settled } = read()
    if (settled) kept.set(id, { revision, rewinds, value })
    else kept.delete(id)
    return value
  }

  private wroteAfter(id: string, revision: number, rows: string): boolean {
    return !!this.db
      .prepare(
        `SELECT 1 FROM agent_events INDEXED BY agent_events_rev WHERE session_id = ? AND rev > ? AND (${rows}) LIMIT 1`,
      )
      .get(id, revision)
  }

  /**
   * When the stretch of work now running began: `turnStartedAt` over the transcript, found by its turns' edges alone.
   * A goal's run walks back through every turn it has had, and each list asks for every working thread, so the answer
   * is kept until a row that can change it is written: what a turn puts out once it is under way cannot.
   */
  turnStartedAt(id: string): number | null {
    return this.keptUntil(this.turnStarts, id, TURN_EDGE_ROWS, () => {
      const start = this.workStartedAt(id)
      const goal = this.activeGoalStartedAt(id)
      const value = start !== null && goal !== null && goal > start ? goal : start
      return { value, settled: this.turnUnderWay(id) }
    })
  }

  /** Whether the newest turn has put something out, after which more of its output no longer moves where it began. */
  private turnUnderWay(id: string): boolean {
    const result = this.db
      .prepare(
        `SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'result'
         AND json_extract(event, '$.agentId') IS NULL`,
      )
      .get(id) as { seq: number | null }
    const output = this.db.prepare(
      `SELECT 1 FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = ? AND seq > ?
       AND json_extract(event, '$.agentId') IS NULL AND json_extract(event, '$.at') IS NOT NULL LIMIT 1`,
    )
    return TURN_OUTPUT_KINDS.some((kind) => output.get(id, kind, result.seq ?? 0))
  }

  /** When the goal now active began, as `turnStartedAt` reads it, so its clock skips the work before it was set. */
  private activeGoalStartedAt(id: string): number | null {
    const goal = (order: 'ASC' | 'DESC', which: string, ...values: string[]) =>
      this.db
        .prepare(
          `SELECT json_extract(event, '$.goal.status') AS status, json_extract(event, '$.goal.id') AS goalId,
           json_extract(event, '$.goal.turns') AS turns, COALESCE(json_extract(event, '$.at'), json_extract(event, '$.goal.updatedAt')) AS at FROM agent_events
           WHERE session_id = ? AND json_extract(event, '$.kind') = 'goal' AND json_extract(event, '$.agentId') IS NULL
           ${which} ORDER BY seq ${order} LIMIT 1`,
        )
        .get(id, ...values) as
        { status: string | null; goalId: unknown; turns: number | null; at: number | null } | undefined
    const latest = goal('DESC', '')
    if (latest?.status !== 'active' || typeof latest.goalId !== 'string' || !latest.goalId) return null
    const first = goal('ASC', "AND json_extract(event, '$.goal.id') = ?", latest.goalId)
    return first?.turns === 0 ? first.at : null
  }

  private workStartedAt(id: string): number | null {
    type Edge = { seq: number; at: number | null; steered: number | null }
    const find = (kind: AgentEvent['kind'], which: string, order: 'ASC' | 'DESC', from: number) =>
      this.db
        .prepare(
          `SELECT seq, json_extract(event, '$.at') AS at, json_extract(event, '$.steered') AS steered FROM agent_events
           WHERE session_id = ? AND json_extract(event, '$.kind') = ? AND seq ${order === 'ASC' ? '>' : '<'} ?
           AND json_extract(event, '$.agentId') IS NULL ${which} ORDER BY seq ${order} LIMIT 1`,
        )
        .get(id, kind, from) as Edge | undefined
    // The first output after `seq`, or the report or notice that woke the agent for it, as `turnStartedAt` reads it.
    const workAfter = (seq: number) =>
      [
        ...TURN_OUTPUT_KINDS.map((kind) => find(kind, "AND json_extract(event, '$.at') IS NOT NULL", 'ASC', seq)),
        find(
          'user',
          "AND json_extract(event, '$.at') IS NOT NULL AND json_extract(event, '$.steered') IS NULL AND COALESCE(json_extract(event, '$.from.kind'), 'channel-message') <> 'channel-message'",
          'ASC',
          seq,
        ),
      ]
        .filter((edge) => edge !== undefined)
        .sort((a, b) => a.seq - b.seq)[0]
    const resumedAfter = (seq: number) => workAfter(seq)?.at ?? null
    /**
     * Whether the work after this result carried on the same turn, as `resumedTurns` decides over a transcript: a goal
     * still active, a message from Ramu marked as continuing, or work resumed soon after the turn's last work, counting
     * helpers that ended after the result.
     */
    // A message steered in after the turn's last call: the answer was written without it, so what follows is its work.
    const lateSteer = (result: Edge) => {
      const steer = find('user', "AND json_extract(event, '$.joined') IS NULL", 'DESC', result.seq)
      if (!steer?.steered) return null
      const ran = Math.max(
        find('tool-use', '', 'DESC', result.seq)?.seq ?? 0,
        find('earlier-work', "AND json_extract(event, '$.steps') > 0", 'DESC', result.seq)?.seq ?? 0,
        find('result', '', 'DESC', result.seq)?.seq ?? 0,
      )
      return steer.seq > ran ? steer : null
    }
    // Whether a held goal keeps the work from carrying on the turn this result closed, as `goalHolds` reads it.
    const goalHeld = (result: Edge, work: Edge) => {
      const since = Math.max(
        find('result', '', 'DESC', result.seq)?.seq ?? 0,
        find(
          'user',
          "AND json_extract(event, '$.steered') IS NULL AND (json_extract(event, '$.from') IS NULL OR json_extract(event, '$.from.kind') = 'channel-message')",
          'DESC',
          result.seq,
        )?.seq ?? 0,
      )
      const held = `json_extract(event, '$.goal') IS NOT NULL
        AND COALESCE(json_extract(event, '$.goal.status'), '') NOT IN ('active', 'completed')`
      const goals = `FROM agent_events WHERE session_id = ?1 AND json_extract(event, '$.kind') = 'goal'
        AND json_extract(event, '$.agentId') IS NULL`
      const row = this.db
        .prepare(
          `SELECT
             (SELECT ${held} ${goals} AND seq < ?3 ORDER BY seq DESC LIMIT 1) AS atResult,
             (SELECT ${held} ${goals} AND seq < ?2 ORDER BY seq DESC LIMIT 1) AS before,
             (SELECT 1 ${goals} AND seq > ?2 AND seq < ?3 AND NOT (${held}) LIMIT 1) AS freed,
             (SELECT 1 ${goals} AND seq > ?3 AND seq < ?4 AND ${held} LIMIT 1) AS heldAfter,
             (SELECT 1 ${goals} AND seq > ?3 AND seq < ?4
               AND json_extract(event, '$.goal.status') = 'active' LIMIT 1) AS resumed`,
        )
        .get(id, since, result.seq, work.seq) as Record<
        'atResult' | 'before' | 'freed' | 'heldAfter' | 'resumed',
        number | null
      >
      if (row.heldAfter) return true
      return !!row.atResult && (!!row.resumed || !row.before || !!row.freed)
    }
    const carriedOn = (result: Edge, work: Edge) => {
      if (lateSteer(result)) return false
      const row = this.db
        .prepare(
          `SELECT
             (SELECT json_extract(event, '$.goal.status') FROM agent_events WHERE session_id = ?1
               AND json_extract(event, '$.kind') = 'goal' AND seq < ?3 AND json_extract(event, '$.agentId') IS NULL
               ORDER BY seq DESC LIMIT 1) AS goal,
             (SELECT 1 FROM agent_events WHERE session_id = ?1 AND seq > ?2 AND seq < ?3
               AND json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.from.continues') = 1 LIMIT 1) AS continues,
             (SELECT json_extract(event, '$.isError') FROM agent_events WHERE session_id = ?1 AND seq = ?2) AS failed`,
        )
        .get(id, result.seq, work.seq) as {
        goal: string | null
        continues: number | null
        failed: number | null
      }
      // A goal held (paused, blocked, out of turns) and resumed later starts over: the wait was not work.
      if (row.failed || goalHeld(result, work)) return false
      if (row.goal === 'active' || row.continues) return true
      if (result.at === null || work.at === null) return false
      const helpers = this.db
        .prepare(
          `SELECT MAX(json_extract(event, '$.endedAt')) AS ended FROM agent_events WHERE session_id = ?
           AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.endedAt') BETWEEN ? AND ?`,
        )
        .get(id, result.at, work.at) as { ended: number | null }
      return work.at - Math.max(result.at, helpers.ended ?? 0) <= CONTINUE_GAP_MS
    }
    let before = Number.MAX_SAFE_INTEGER
    // The earliest work found so far of a goal's run of turns, which the clock falls back to when no message heads it.
    let earliest: number | null = null
    for (;;) {
      // A message Ramu or another thread sent by itself is work picked up by itself, not a person's new turn.
      const user = find(
        'user',
        "AND json_extract(event, '$.steered') IS NULL AND (json_extract(event, '$.from') IS NULL OR json_extract(event, '$.from.kind') = 'channel-message')",
        'DESC',
        before,
      )
      const result = find('result', '', 'DESC', before)
      if (!result || (user && user.seq > result.seq)) return user?.at ?? resumedAfter(user?.seq ?? 0) ?? earliest
      const work = workAfter(result.seq)
      const resumed = work && work.seq < before ? work.at : null
      if (work && resumed !== null && carriedOn(result, work)) {
        earliest = resumed
        before = result.seq
        continue
      }
      if (resumed !== null) return lateSteer(result)?.at ?? resumed
      before = result.seq
    }
  }

  queued(id: string): QueuedMessage[] {
    return this.latestEvent(id, 'queue')?.messages ?? []
  }

  queuePaused(id: string): boolean {
    return !!this.latestEvent(id, 'queue')?.paused
  }

  /** Whether the session's thread is marked done, which holds every turn the person did not start. */
  threadDone(id: string): boolean {
    const row = this.db
      .prepare('SELECT t.done_at AS doneAt FROM agent_sessions s JOIN tasks t ON t.id = s.task_id WHERE s.id = ?')
      .get(id) as { doneAt: number | null } | undefined
    return !!row?.doneAt
  }

  /** Whether the session's thread is archived, where nothing Ramu notices by itself is kept for it. */
  threadArchived(id: string): boolean {
    const row = this.db
      .prepare(
        'SELECT t.archived_at AS archivedAt FROM agent_sessions s JOIN tasks t ON t.id = s.task_id WHERE s.id = ?',
      )
      .get(id) as { archivedAt: number | null } | undefined
    return !!row?.archivedAt
  }

  /** The latest recorded state of one sub-agent. */
  task(id: string, agentId: string): AgentTask | null {
    const writes = eventWrites(this.db)
    const row = writes.card(id, agentId)
    return row ? (JSON.parse(writes.held(id, row.seq) ?? row.event) as AgentTask) : null
  }

  /** The background task Claude records for one of its commands, by the call that started it. */
  taskOfCall(id: string, toolUseId: string): AgentTask | null {
    const row = this.db
      .prepare(
        "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.toolUseId') = ? ORDER BY seq DESC LIMIT 1",
      )
      .get(id, toolUseId) as { event: string } | undefined
    return row ? (JSON.parse(row.event) as AgentTask) : null
  }

  /**
   * Whether the agent lately set its provider to wake it by itself (a check back, a timer, a watched command): that
   * lives in the provider's process and ends with it. Read from the newest events only.
   */
  wakesItself(id: string): boolean {
    return !!this.db
      .prepare(
        `SELECT 1 FROM agent_events
         WHERE session_id = ? AND seq > (SELECT MAX(seq) FROM agent_events WHERE session_id = ?) - 1000
           AND json_extract(event, '$.kind') = 'tool-use'
           AND json_extract(event, '$.name') IN ('ScheduleWakeup', 'CronCreate', 'Monitor') LIMIT 1`,
      )
      .get(id, id)
  }

  hasRunningTasks(id: string): boolean {
    return !!this.db
      .prepare(
        "SELECT 1 FROM agent_events INDEXED BY agent_events_running WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.status') = 'running' LIMIT 1",
      )
      .get(id)
  }

  /**
   * Whether work that lives inside the provider's own process is still running: its native sub-agents and background
   * commands. Helpers Ramu started run in their own sessions and outlive a restart of this one.
   */
  /**
   * Whether a task that may still edit files is running: a sub-agent. A background command (a dev server, a build) is
   * left out; it rarely touches tracked files and may run for hours, so a turn's changes do not wait for it.
   */
  hasRunningEditors(id: string): boolean {
    return !!this.db
      .prepare(
        "SELECT 1 FROM agent_events INDEXED BY agent_events_running WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.status') = 'running' AND COALESCE(json_extract(event, '$.taskType'), '') != 'local_bash' LIMIT 1",
      )
      .get(id)
  }

  hasNativeWork(id: string): boolean {
    return !!this.db
      .prepare(
        "SELECT 1 FROM agent_events INDEXED BY agent_events_running WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.status') = 'running' LIMIT 1",
      )
      .get(id)
  }

  /** Running helpers of one session, excluding advisor consultations, shell commands and restored activity. */
  helperSummary(id: string) {
    return readSessionHelperSummary(this.db, id)
  }

  isRecoveryPending(id: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM agent_recovery WHERE session_id = ?').get(id)
  }

  createSession(
    taskId: string,
    scope: AgentScope,
    settings: AgentSettings,
    state: AgentSessionState,
    parentId: string | null = null,
  ): AgentSessionInfo {
    const accountId = settings.accountId ?? providerAccountId(settings.provider)
    if (
      supportsProviderAccounts(settings.provider) &&
      (RECORDED_ACCOUNT_PROVIDERS.has(settings.provider) || accountId !== 'default')
    )
      settings = { ...settings, accountId }
    const row: SessionRow = {
      id: randomUUID(),
      task_id: taskId,
      repo_id: null,
      provider: settings.provider,
      settings: JSON.stringify(settings),
      cwd: scope.cwd,
      additional_dirs: JSON.stringify(scope.additionalDirs),
      covers: JSON.stringify(scope.covers),
      state,
      provider_session_id: null,
      created_at: Date.now(),
      first_event: null,
    }
    this.db
      .prepare(
        `INSERT INTO agent_sessions (id, task_id, repo_id, provider, cwd, additional_dirs, covers, state, provider_session_id, created_at, settings, parent_session_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.id,
        row.task_id,
        row.repo_id,
        row.provider,
        row.cwd,
        row.additional_dirs,
        row.covers,
        row.state,
        row.provider_session_id,
        row.created_at,
        row.settings,
        parentId,
      )
    return this.get(row.id)
  }
}

/** The most of a call's input or result a Sources row carries to the screen. */
const SOURCE_TEXT_LIMIT = 40_000

/** A tool result's text: its text parts, else the summary the provider gave it. */
function resultText(result: Extract<AgentEvent, { kind: 'tool-result' }>): string {
  const text = (result.content ?? []).flatMap((item) => (item.type === 'text' ? [item.text] : [])).join('\n')
  return text.trim() ? text : result.summary
}
