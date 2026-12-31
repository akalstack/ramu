import { currentStep } from '@ramu/shared/chat/agentActivity'
import { noFallbackText } from '@ramu/shared/providers/fallbackRows'
import type { NoFallbackReason } from '@ramu/shared/providers/routing'
import { clipText } from '@ramu/shared/text'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import type { AgentEvent, AgentSessionInfo, MessageOrigin } from '@ramu/shared/types'
import type { AgentService } from '../agent'
import { readSessionHelperSummary } from '../agent/helperSummaries'
import type { Db } from '../db'
import type { Workspace } from '../workspace/workspace'

const MINUTE = 60_000
/** A turn with nothing recorded for this long, and no tool call open, has gone quiet. */
export const QUIET_AFTER_MS = 20 * MINUTE
/** A tool call may be a long test or build, so one still open gets longer. Provider shells give up well before this. */
export const QUIET_TOOL_AFTER_MS = 60 * MINUTE
/** A running command explains silence for this long; past it, a hung build is worth a warning too. */
export const COMMAND_EXCUSE_MS = 120 * MINUTE
/** A usage limit that lifts sooner than this resolves itself without anyone needing to know. */
export const LIMIT_AFTER_MS = 10 * MINUTE
/** At least this long between two warnings of the same kind about one thread. */
const AGAIN_AFTER_MS = 60 * MINUTE
const EVERY_MS = 30_000
/** Scans further apart than this mean the host slept or the service was held: that time is not the thread's silence. */
const GAP_MS = 3 * MINUTE

const KEY = 'thread-quiet:'

type Reason = 'silent' | 'limit'

interface Warned {
  reason: Reason
  sessionId: string
  seq: number
  at: number
}

/** What explains a thread's silence, read from the parts of the host that hold its work. */
export interface QuietWaits {
  /** It waits its turn: for the screen, for room, for a heavy command's slot, or its commands are paused. */
  held(taskId: string): boolean
  /** A heavy command (a test suite, a build, an install) of the thread runs now. */
  runningHeavy(taskId: string): boolean
  /** The background commands Ramu launched for the thread. */
  commands(taskId: string): readonly BackgroundTerminalInfo[]
}

/**
 * Tells a thread that started another when that one goes quiet: it is mid-turn and has recorded nothing for a long
 * while, or it waits at a usage limit with nothing to fall back to. Without this the starting thread waits for a report
 * that may be hours away. Only the starting thread hears, once per stall, and not while it is at a usage limit itself;
 * nothing here asks anything of the person.
 */
export class QuietThreads {
  waits?: QuietWaits

  private lastScan: number | null = null
  /** Silence counts from here at the earliest: the service's first look, or the first after a sleep. */
  private floor = 0
  /** When each thread's silence last had a good reason, so it gets the whole threshold again afterwards. */
  private readonly excused = new Map<string, number>()

  constructor(
    private readonly db: Db,
    private readonly workspace: Pick<Workspace, 'getTask' | 'getAppState' | 'setAppState'>,
    private readonly agents: AgentService,
    private readonly now: () => number = Date.now,
  ) {}

  async scan(): Promise<void> {
    const now = this.now()
    if (this.lastScan !== null && now - this.lastScan < EVERY_MS) return
    if (this.lastScan === null || now - this.lastScan > GAP_MS) this.floor = now
    this.lastScan = now
    const rows = this.db
      .prepare(
        `SELECT l.target_task_id AS taskId, l.source_session_id AS source FROM thread_links l
           JOIN tasks t ON t.id = l.target_task_id
           WHERE l.source_session_id IS NOT NULL AND l.target_session_id IS NOT NULL AND t.done_at IS NULL
             AND t.status != 'archived'`,
      )
      .all() as { taskId: string; source: string }[]
    for (const row of rows)
      try {
        await this.check(row.taskId, row.source, now)
      } catch (error) {
        console.error('Quiet thread:', error)
      }
  }

  private async check(taskId: string, sourceSessionId: string, now: number): Promise<void> {
    const sessions = this.agents.list(taskId)
    const session = sessions.findLast((entry) => !entry.parentId)
    if (!session) return
    const found = this.limited(session, now) ?? this.silent(taskId, session, sessions, now)
    if (!found) return
    const warned = this.workspace.getAppState<Warned | null>(`${KEY}${taskId}`, null)
    if (warned?.reason === found.reason && !this.rearmed(warned, session.id, now)) return
    const source = this.agents.get(sourceSessionId)
    // As with reports: a thread that failed or that the person stopped is not woken.
    if (['failed', 'stopped'].includes(source.state)) return
    const starter = this.workspace.getTask(source.taskId)
    if (starter.doneAt || starter.status === 'archived') return
    // At a usage limit itself, a turn to read this would only fail. It hears once it can run, if this is still so then.
    if (this.agents.providerWait(source.id) || this.agents.startLimit(source.settings, source.taskId)) return

    const { title } = this.workspace.getTask(taskId)
    const minutes = Math.round(found.forMs / MINUTE)
    const step = this.lastStep(session.id)
    const why = found.reason === 'limit' ? await this.noFallback(session.id) : null
    const what =
      found.reason === 'silent'
        ? `has recorded nothing for ${minutes} minutes in the middle of its turn (silent)`
        : `has waited ${minutes} minutes at a usage limit (usage-limited)${found.retryIn === undefined ? '' : `; Ramu tries it again in about ${found.retryIn} minutes`}`
    const next =
      found.reason === 'silent'
        ? 'Check it with thread_status; thread_message it if it is stuck, or tell the person.'
        : 'It continues by itself when the limit lifts. Do not wait on it for anything urgent: tell the person, or give the work to a thread on another model.'
    const text = `Ramu: the thread "${title}" (threadId ${taskId}) ${what}.${why ? ` ${noFallbackText(why)}` : ''}${step ? ` Last step: ${step}.` : ''} ${next}`
    const from: MessageOrigin = {
      kind: 'ramu',
      title: found.reason === 'silent' ? '{0} has gone quiet' : '{0} is waiting at a usage limit',
      values: { 0: title },
      detail: clipText(text, 4000),
    }
    await this.agents.submit(source.id, text, 'queue', [], undefined, false, from)
    this.workspace.setAppState(`${KEY}${taskId}`, {
      reason: found.reason,
      sessionId: session.id,
      seq: this.lastSeq(session.id),
      at: now,
    } satisfies Warned)
  }

  /** Why no fallback takes over, for the agent to tell the person the same thing their screen says. */
  private async noFallback(sessionId: string): Promise<NoFallbackReason | null> {
    try {
      return (await this.agents.nextRoute(sessionId)).noFallback ?? null
    } catch {
      return null
    }
  }

  /** Whether the thread has got somewhere since its warning, so a new stall is news again. */
  private rearmed(warned: Warned, sessionId: string, now: number): boolean {
    if (now - warned.at < AGAIN_AFTER_MS) return false
    if (warned.sessionId !== sessionId) return true
    // Cleared or rewound since: its numbers started again from lower.
    if (this.lastSeq(sessionId) < warned.seq) return true
    // A retry at a limit records text of its own (the limit's error), so only a tool call shows work went on.
    const kinds = warned.reason === 'limit' ? "'tool-use','tool-result'" : "'text','tool-use','tool-result'"
    return !!this.db
      .prepare(
        `SELECT 1 FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') IN (${kinds}) LIMIT 1`,
      )
      .get(sessionId, warned.seq)
  }

  private limited(session: AgentSessionInfo, now: number): { reason: 'limit'; forMs: number; retryIn?: number } | null {
    const wait = this.agents.providerWait(session.id)
    // With auto-resume off the thread has already reported that it stopped at the limit.
    if (!wait || wait.cause === 'network' || !this.agents.autoResumeOf(session.id)) return null
    const first = this.db
      .prepare(
        `SELECT MIN(json_extract(event, '$.updatedAt')) AS at FROM agent_events WHERE session_id = ?
           AND json_extract(event, '$.kind') = 'provider-wait' AND json_extract(event, '$.retryAt') IS NOT NULL
           AND seq > COALESCE((SELECT MAX(seq) FROM agent_events WHERE session_id = ?
             AND json_extract(event, '$.kind') = 'tool-use'), 0)`,
      )
      .get(session.id, session.id) as { at: number | null }
    const forMs = Math.max(0, now - (first.at ?? wait.updatedAt))
    const left = (wait.retryAt ?? now) - now
    if (forMs < LIMIT_AFTER_MS && left < LIMIT_AFTER_MS) return null
    return { reason: 'limit', forMs, ...(left > 0 ? { retryIn: Math.ceil(left / MINUTE) } : {}) }
  }

  private silent(
    taskId: string,
    session: AgentSessionInfo,
    sessions: readonly AgentSessionInfo[],
    now: number,
  ): { reason: 'silent'; forMs: number } | null {
    if (!['starting', 'running'].includes(session.state)) return null
    // A limit wait is its own case, and one that lifts soon is not silence.
    if (this.agents.providerWait(session.id) || this.agents.isRecoveryPending(session.id)) return null
    // Sub-agents' work counts; a message sent to the thread, which it has not acted on, does not.
    const latest = this.db.prepare(
      `SELECT json_extract(event, '$.at') AS at FROM agent_events WHERE session_id = ?
         AND json_extract(event, '$.kind') NOT IN ('queue','state') AND json_extract(event, '$.steered') IS NULL
         ORDER BY seq DESC LIMIT 1`,
    )
    const at = Math.max(0, ...sessions.map((entry) => (latest.get(entry.id) as { at: number | null })?.at ?? 0))
    if (!at) return null
    const forMs = now - Math.max(at, this.floor, this.excused.get(taskId) ?? 0)
    if (forMs < QUIET_AFTER_MS) return null
    if (this.waiting(taskId, session.id) || (now - at < COMMAND_EXCUSE_MS && this.running(taskId, session.id, now))) {
      this.excused.set(taskId, now)
      return null
    }
    if (forMs < QUIET_TOOL_AFTER_MS && this.toolOpen(session.id)) return null
    return { reason: 'silent', forMs: now - at }
  }

  /** Waiting on the person or for its turn on the host, however long that takes. */
  private waiting(taskId: string, sessionId: string): boolean {
    return (
      this.agents.hasBlockingQuestions(sessionId) ||
      this.agents.openQuestions(sessionId).length > 0 ||
      !!this.waits?.held(taskId)
    )
  }

  /** A command it waits on runs: a heavy one, one it said it waits on, or one it launched this turn. */
  private running(taskId: string, sessionId: string, now: number): boolean {
    if (this.waits?.runningHeavy(taskId) || this.agents.commandWakes?.summary({ sessionId })) return true
    if ((readSessionHelperSummary(this.db, sessionId).commands ?? 0) > 0) return true
    const turn = this.db
      .prepare(
        `SELECT json_extract(event, '$.at') AS at FROM agent_events WHERE session_id = ?
           AND json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.steered') IS NULL
           ORDER BY seq DESC LIMIT 1`,
      )
      .get(sessionId) as { at: number | null } | undefined
    const since = turn?.at ?? now
    return !!this.waits
      ?.commands(taskId)
      .some(
        (command) =>
          command.state === 'running' &&
          !command.startedBy &&
          (command.agentWaiting || (command.startedAt >= since && now - command.startedAt < COMMAND_EXCUSE_MS)),
      )
  }

  private toolOpen(sessionId: string): boolean {
    // The latest few calls cover every batch of parallel ones, without reading a long turn.
    return !!this.db
      .prepare(
        `SELECT 1 FROM (SELECT seq, event FROM agent_events WHERE session_id = ?
             AND json_extract(event, '$.kind') = 'tool-use' ORDER BY seq DESC LIMIT 20) u
           WHERE u.seq > COALESCE((SELECT MAX(seq) FROM agent_events WHERE session_id = ?
               AND json_extract(event, '$.kind') = 'result' AND json_extract(event, '$.agentId') IS NULL), 0)
             AND NOT EXISTS (SELECT 1 FROM agent_events r WHERE r.session_id = ? AND r.seq > u.seq
               AND json_extract(r.event, '$.kind') = 'tool-result'
               AND json_extract(r.event, '$.toolUseId') = json_extract(u.event, '$.toolUseId')
               AND COALESCE(json_extract(r.event, '$.running'), 0) = 0)
           LIMIT 1`,
      )
      .get(sessionId, sessionId, sessionId)
  }

  private lastStep(sessionId: string): string {
    const row = this.db
      .prepare(
        `SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'tool-use'
           AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT 1`,
      )
      .get(sessionId) as { event: string } | undefined
    if (!row) return ''
    const step = currentStep('running', [JSON.parse(row.event) as AgentEvent])
    if (!step) return ''
    return clipText(step.detail ? `${step.label} ${step.detail}` : step.label, 200).replace(/\s+/g, ' ')
  }

  private lastSeq(sessionId: string): number {
    const row = this.db.prepare('SELECT MAX(seq) AS seq FROM agent_events WHERE session_id = ?').get(sessionId) as {
      seq: number | null
    }
    return row.seq ?? 0
  }
}
