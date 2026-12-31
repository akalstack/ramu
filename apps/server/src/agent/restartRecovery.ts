import { UPDATE_EVENT_SQL } from './eventRevision'
import type { AppPreferences, AgentTask, AgentEvent, AgentSessionState, SetupOmission } from '@ramu/shared/types'
import { isDeepStrictEqual } from 'node:util'
import { questionState } from '@ramu/shared/chat/questions'
import { helperRecoverySources, type HelperHistoryLoader } from './helperHistory'
import { isHandbackNote, latestTasks } from '@ramu/shared/chat/agentTasks'
import { WRITING_STATES } from './constants'
import { errorMessage } from './util'
import { transcriptOf } from './handoff'
import type { MessageDispatcher } from './messageDispatcher'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { UserRequests } from './userRequests'
import type { SessionStarter } from './sessionStarter'
import type { SessionStore } from './sessionStore'
import type { AgentTasks } from './agentTasks'
import type { GoalManagerHost } from './goalManager'
import type { AgentService } from '../agent'
import type { Db } from '../db'

/** What RestartRecovery needs from the rest of the service. */
export interface RestartRecoveryHost
  extends
    Pick<GoalManagerHost, 'admitStart' | 'pauseHeld' | 'pauseAnswers'>,
    Pick<MessageDispatcher, 'updateQueue' | 'workspaceBusy'>,
    Pick<SessionRecorder, 'record' | 'setState'>,
    Pick<SessionRegistry, 'live' | 'runners'>,
    Pick<UserRequests, 'questionStatus'>,
    Pick<SessionStarter, 'send'>,
    Pick<
      SessionStore,
      | 'emit'
      | 'eventsOfKinds'
      | 'helperRows'
      | 'eventCount'
      | 'get'
      | 'hasRunningTasks'
      | 'isRecoveryPending'
      | 'queuePaused'
      | 'queued'
      | 'latestEvent'
      | 'requestEvents'
    >,
    Pick<AgentTasks, 'settleTasks' | 'updateTask'> {
  helperHistory(): AgentService['helperHistory']
  preferences(): AppPreferences | undefined
  setupOmissions(): AgentService['setupOmissions']
  shutdown(): AgentService['shutdown']
}

/** What happens to unfinished chats across an app restart: marking them restored, reloading helper output and resuming them. */
export class RestartRecovery {
  constructor(
    private readonly host: RestartRecoveryHost,
    private readonly db: Db,
  ) {}

  private recoveringChats = false
  /** Room came for a chat while another was being resumed, so the list is read once more. */
  private recoverAgain = false
  /** One wake for every chat waiting for room, so asking again on each tick adds no callers to the line. */
  private readonly resumeWhenRoom = () => void this.resumeInterruptedChats().catch(console.error)

  private readonly helperRecoveryPending = new Set<string>()

  private helperRecovery: Promise<void> | null = null

  /** After a restart no SDK process survives: anything not terminal becomes "restored" (transcript only). */
  markRestoredOnBoot(): void {
    this.prepareForRestart()
    // Only the turns still running when the service stopped were interrupted; every other session also reads as
    // restored from here on, but its last turn had ended, and how it ended stands.
    this.db
      .prepare(
        'INSERT OR IGNORE INTO agent_interrupted_turns (session_id, at) SELECT session_id, ? FROM agent_recovery',
      )
      .run(Date.now())
    this.db
      .prepare(`UPDATE agent_sessions SET state = 'restored' WHERE state NOT IN ('stopped', 'failed', 'restored')`)
      .run()
    this.db
      .prepare("UPDATE agent_sessions SET state = 'restored' WHERE id IN (SELECT session_id FROM agent_recovery)")
      .run()
    this.db.prepare("UPDATE tasks SET status = 'idle' WHERE status IN ('running', 'needs-input')").run()
    const sessions = this.db.prepare('SELECT id FROM agent_sessions').all() as { id: string }[]
    for (const { id } of sessions)
      if (
        !this.host.get(id).parentId &&
        (this.host.get(id).providerSessionId || this.host.latestEvent(id, 'init')) &&
        this.host.latestEvent(id, 'agent')
      )
        this.helperRecoveryPending.add(id)
    for (const { id } of sessions)
      for (const event of this.host.requestEvents(id)) {
        // Every approval's waiter lived in the old process, and approvals never wait on a clock: the card says it
        // expired, and the agent's retry asks again.
        if (event.kind === 'permission-request') {
          if (!questionState(this.host.requestEvents(id), event.requestId).outcome)
            this.host.record(id, { kind: 'request-resolved', requestId: event.requestId, outcome: 'expired' })
          continue
        }
        // A secret card's waiter lived in the old process; nobody can receive an answer now.
        if (event.kind === 'elicitation' || event.kind === 'secret-request') {
          if (!questionState(this.host.requestEvents(id), event.requestId).outcome)
            this.host.record(id, { kind: 'request-resolved', requestId: event.requestId, outcome: 'cancelled' })
          continue
        }
        if (event.kind !== 'question') continue
        const state = this.host.questionStatus(id, event.requestId)
        if (state.outcome) continue
        if (event.responseMode === 'message' && state.waiting)
          this.host.record(id, { kind: 'question-state', requestId: event.requestId, waiting: false })
        else if (event.responseMode !== 'message')
          this.host.record(id, { kind: 'request-resolved', requestId: event.requestId, outcome: 'cancelled' })
      }
  }

  /**
   * Records turns that Ramu itself ended and that nothing resumes (the service stopped on purpose, or an agent freed
   * the memory): they read as interrupted, never as stopped by the person or as finished.
   */
  markInterrupted(ids: readonly string[]): void {
    const cut = this.db.prepare(
      'INSERT OR IGNORE INTO agent_interrupted_turns (session_id, at) SELECT id, ? FROM agent_sessions WHERE id = ?',
    )
    const restored = this.db.prepare("UPDATE agent_sessions SET state = 'restored' WHERE id = ?")
    for (const id of ids) {
      restored.run(id)
      cut.run(Date.now(), id)
    }
  }

  /**
   * A thread whose ended turn waits on background commands loses them, and its wake-up, with the service: it resumes
   * like an interrupted one. A stop on purpose clears this with the rest.
   */
  keepWaiting(ids: readonly string[]): void {
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO agent_recovery SELECT id, ? FROM agent_sessions WHERE id = ? AND parent_session_id IS NULL',
    )
    for (const id of ids) insert.run(Number(this.host.queuePaused(id)), id)
  }

  /** Capture only unfinished root chats, including a finished main turn with helpers still working. */
  prepareForRestart(): void {
    const roots = this.db
      .prepare(
        "SELECT id, state FROM agent_sessions WHERE parent_session_id IS NULL AND state NOT IN ('stopped','failed','restored')",
      )
      .all() as { id: string; state: AgentSessionState }[]
    const insert = this.db.prepare('INSERT OR IGNORE INTO agent_recovery VALUES (?, ?)')
    for (const root of roots) {
      if (
        WRITING_STATES.includes(root.state) ||
        this.host.hasRunningTasks(root.id) ||
        this.db
          .prepare(
            "SELECT 1 FROM agent_sessions WHERE parent_session_id = ? AND state IN ('starting','running','needs-input')",
          )
          .get(root.id)
      )
        insert.run(root.id, Number(this.host.queuePaused(root.id)))
    }
  }

  /** Reload helper output even when automatic continuation is disabled. Failed reads retain local history. */
  restoreHelperTranscripts(): Promise<void> {
    if (this.helperRecovery) return this.helperRecovery
    this.helperRecovery = (async () => {
      for (const id of this.helperRecoveryPending) {
        if (this.host.shutdown()) break
        this.helperRecoveryPending.delete(id)
        const session = this.host.get(id)
        const count = this.host.eventCount(id)
        const snapshot = this.taskEvents(id, ['settings', 'init'])
        const tasks = latestTasks(snapshot).filter(
          (task) =>
            !this.db
              .prepare('SELECT 1 FROM agent_sessions WHERE id = ? AND parent_session_id = ?')
              .get(task.agentId, id),
        )
        if (!tasks.length || this.host.live.has(id) || this.host.runners.has(id)) continue
        const history: Awaited<ReturnType<HelperHistoryLoader>> = []
        for (const source of helperRecoverySources(session, snapshot, tasks)) {
          if (this.host.shutdown() || this.host.live.has(id) || this.host.runners.has(id)) break
          try {
            history.push(
              ...(await this.host.helperHistory()(source.session, source.tasks)).map((entry) => ({
                ...entry,
                task: {
                  ...entry.task,
                  provider: source.session.provider,
                  providerSessionId: source.session.providerSessionId!,
                },
              })),
            )
          } catch (error) {
            history.push(
              ...source.tasks.map((task) => ({
                task: {
                  ...task,
                  provider: source.session.provider,
                  providerSessionId: source.session.providerSessionId!,
                },
                events: [],
                error: errorMessage(error),
              })),
            )
          }
        }
        // A manual send/stop/provider switch while reading wins over the old snapshot.
        if (
          this.host.shutdown() ||
          this.host.live.has(id) ||
          this.host.runners.has(id) ||
          this.host.get(id).providerSessionId !== session.providerSessionId ||
          this.host.eventCount(id) !== count
        )
          continue
        const rows = history.some(({ events }) => events.length)
          ? this.host.helperRows(id)
          : (new Map() as ReturnType<SessionStore['helperRows']>)
        for (const { task, events, error } of history) {
          this.mergeHelperHistory(id, task, events, rows)
          this.host.updateTask(id, task.agentId, {
            ...task,
            status: task.status === 'running' ? 'stopped' : task.status,
            recovered: true,
            recoveryError: error ?? '',
            canStop: false,
            canMessage: false,
          })
        }
        // Unsupported providers and background commands still cannot keep a dead process alive.
        this.host.settleTasks(id)
      }
    })().finally(() => {
      this.helperRecovery = null
    })
    return this.helperRecovery
  }

  /** A thread's helper cards and what `latestTasks` needs beside them, with events of `more` kinds, in order. */
  private taskEvents(id: string, more: AgentEvent['kind'][] = []): AgentEvent[] {
    const events = this.host.eventsOfKinds(id, [...more, 'agent'])
    // The report a helper handed back is in one of its tool calls, most of a long thread, read only when a card asks.
    return events.some((event) => event.kind === 'agent' && isHandbackNote(event.summary))
      ? this.host.eventsOfKinds(id, [...more, 'agent', 'tool-use'])
      : events
  }

  private mergeHelperHistory(
    id: string,
    task: AgentTask,
    recovered: AgentEvent[],
    helpers: ReturnType<SessionStore['helperRows']>,
  ): void {
    const names = new Set([
      ...recovered.flatMap((event) => event.agentId ?? []),
      ...(task.toolUseId ? [task.toolUseId] : []),
    ])
    const existing = [...names]
      .flatMap((name) => helpers.get(name) ?? [])
      .sort((a, b) => a.seq - b.seq)
      .map((row) => ({ seq: row.seq, event: JSON.parse(row.event) as AgentEvent }))
    const used = new Set<number>()
    for (const event of recovered) {
      if (!event.agentId || !['text', 'tool-use', 'tool-result'].includes(event.kind)) continue
      const match = existing.find(
        ({ seq, event: old }) =>
          !used.has(seq) &&
          (old.agentId === event.agentId || (!!task.toolUseId && old.agentId === task.toolUseId)) &&
          old.kind === event.kind &&
          (event.kind === 'text' && old.kind === 'text'
            ? (event.messageId === old.messageId && !!event.messageId) ||
              (!old.messageId && old.text === event.text) ||
              (!!event.nativeMessageId &&
                event.nativeMessageId === old.nativeMessageId &&
                !!old.messageId?.startsWith('claude-stream:') &&
                event.text.startsWith(old.text))
            : (event.kind === 'tool-use' || event.kind === 'tool-result') &&
              (old.kind === 'tool-use' || old.kind === 'tool-result') &&
              (event.toolUseId === old.toolUseId || event.toolUseId === `${event.agentId}:${old.toolUseId}`)),
      )
      if (!match) {
        this.host.record(id, event)
        continue
      }
      used.add(match.seq)
      // Retain the original timestamp and readable input summary for already-received tool calls.
      const merged =
        event.kind === 'tool-use'
          ? { ...match.event, toolUseId: event.toolUseId, agentId: event.agentId }
          : { ...event, at: match.event.at }
      // Most rows are already as the provider has them. Writing them again would make every reader, on this host and on
      // other devices, take the whole conversation as changed after each restart.
      if (isDeepStrictEqual(JSON.parse(JSON.stringify(merged)), match.event)) continue
      this.db.prepare(UPDATE_EVENT_SQL).run(JSON.stringify(merged), id, id, match.seq)
      this.host.emit(id, merged, match.seq)
    }
  }

  /** Continue the original session; pending chats sharing a checkout wait for its current writer. */
  async resumeInterruptedChats(): Promise<void> {
    if (this.host.shutdown()) return
    if (this.recoveringChats) {
      this.recoverAgain = true
      return
    }
    this.recoveringChats = true
    try {
      await this.restoreHelperTranscripts()
      if (this.host.preferences()?.resumeChatsOnRestart === false) {
        this.db.prepare('DELETE FROM agent_recovery').run()
        return
      }
      const rows = this.db
        .prepare('SELECT session_id AS id, queue_paused AS paused FROM agent_recovery ORDER BY rowid')
        .all() as { id: string; paused: number }[]
      for (const { id, paused } of rows) {
        if (this.host.shutdown()) break
        if (!this.host.isRecoveryPending(id)) continue
        // An answer to the person in a paused project goes on; the rest waits for Resume.
        if (this.host.pauseHeld?.(id) && !this.host.pauseAnswers?.(id)) continue
        const session = this.host.get(id)
        if (this.host.workspaceBusy(session.covers)) continue
        // Every interrupted chat at once is what a restart would otherwise start, whatever the limit.
        const pending = () => this.host.isRecoveryPending(id)
        if (!this.host.admitStart(session.taskId, this.resumeWhenRoom, pending, 'delegated')) continue
        try {
          // Old requests belong to dead processes. Let the resumed provider ask again, without carrying approvals.
          const events = this.host.requestEvents(id)
          const resolved = new Set(events.filter((e) => e.kind === 'request-resolved').map((e) => e.requestId))
          for (const event of events)
            if (
              (event.kind === 'permission-request' ||
                (event.kind === 'question' && event.responseMode !== 'message')) &&
              !resolved.has(event.requestId)
            )
              this.host.record(id, { kind: 'request-resolved', requestId: event.requestId, outcome: 'cancelled' })
          const unfinished = new Set(
            latestTasks(this.host.eventsOfKinds(id, ['agent']))
              .filter((task) => task.status === 'running')
              .map((task) => task.agentId),
          )
          this.host.settleTasks(id)
          const tasks = latestTasks(this.taskEvents(id))
          const rows = tasks.length ? this.host.helperRows(id) : (new Map() as ReturnType<SessionStore['helperRows']>)
          const helpers = tasks
            .filter((task) => task.recovered || unfinished.has(task.agentId))
            .map((task) => ({
              agentId: task.agentId,
              name: task.name,
              status: task.status,
              prompt: task.prompt,
              progress: task.summary,
              recoveryError: task.recoveryError,
              transcript: transcriptOf(
                (rows.get(task.agentId) ?? []).map((row) => {
                  const { agentId: _, ...root } = JSON.parse(row.event) as AgentEvent
                  return root as AgentEvent
                }),
              ).slice(-5000),
            }))
          // A routine run's approval is the person's to answer, so the agent is not handed it.
          const pendingQuestions = events.flatMap((e) => {
            if (
              e.kind !== 'question' ||
              e.responseMode !== 'message' ||
              e.routineRunId ||
              questionState(events, e.requestId).outcome
            )
              return []
            const { drafts: _drafts, ...state } = this.host.questionStatus(id, e.requestId)
            return [state]
          })
          const instruction = `Ramu restarted while this thread was in progress. Continue the unfinished user request from the conversation. Inspect the current files and tool results before acting; do not repeat completed work or replay commands blindly. Previous processes and blocking input requests are gone. Ask again if an approval or blocking answer is still needed. Async questions below are still pending: reuse their IDs with question_status (wait: true to wait for them); do not ask duplicates. Reconcile unfinished helpers before starting replacements.\nPending questions: ${JSON.stringify(pendingQuestions).slice(-20000)}\nUnfinished helpers: ${JSON.stringify(helpers).slice(-20000)}`
          this.host.updateQueue(id, this.host.queued(id), !!paused)
          let setupOmissions: SetupOmission[] = []
          try {
            setupOmissions = this.host.setupOmissions()?.(session, session.settings) ?? []
          } catch {
            // Unreadable MCP connector configuration is reported in Settings; it must not stop a resume.
          }
          this.host.record(id, {
            kind: 'recovery',
            state: 'resumed',
            ...(setupOmissions.length ? { setupOmissions } : {}),
          })
          // Without a saved provider session, the launch hands the conversation over ahead of this.
          await this.host.send(id, instruction, [], undefined, false)
          if (!this.host.isRecoveryPending(id)) continue // Stopped or manually continued during recovery.
          this.db.prepare('DELETE FROM agent_recovery WHERE session_id = ?').run(id)
          // Scheduled work continues the same occurrence, rather than creating or replaying a run.
          this.db
            .prepare(
              "UPDATE routine_runs SET status = 'running', error = NULL WHERE session_id = ? AND status = 'interrupted'",
            )
            .run(id)
        } catch (error) {
          this.db.prepare('DELETE FROM agent_recovery WHERE session_id = ?').run(id)
          this.host.record(id, {
            kind: 'error',
            message: `Could not continue after restart: ${errorMessage(error)}. Continue this thread manually.`,
          })
          this.host.setState(id, 'failed')
        }
      }
    } finally {
      this.recoveringChats = false
      if (this.recoverAgain) {
        this.recoverAgain = false
        this.resumeWhenRoom()
      }
    }
  }
}
