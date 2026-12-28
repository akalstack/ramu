import { automaticCompactionOrigin } from '@ramu/shared/chat/compaction'
import { STOP_MARK } from './constants'
import { eventWrites, type EventWrites } from './eventWrites'
import { permissionKey, PermissionApprovals, commandPatterns } from './permissionApprovals'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import { commandDeploy } from '@ramu/shared/deployActions'
import { describeOutward, maskSensitive } from '@ramu/shared/outwardActions'
import { checkedOutward } from './outwardScope'
import { redactKnownDeep } from './secretGuard'
import { isStaleProgress } from '@ramu/shared/chat/agentTasks'
import { EMPTY_BLOCK_SCAN, scanBlocks, settledLength, type BlockScan } from '@ramu/shared/chat/settledText'
import type { AppPreferences, AgentEvent, AgentSessionState, AgentTask } from '@ramu/shared/types'
import type { MessageDispatcher } from './messageDispatcher'
import type { GoalManager } from './goalManager'
import type { SessionRegistry } from './sessionRegistry'
import { PRODUCTION_DEPLOY_NOTE, type UserRequests } from './userRequests'
import type { SessionStore } from './sessionStore'
import type { FallbackRouter } from './fallbackRouter'
import type { AgentTasks } from './agentTasks'
import type { TurnPauses } from './turnPauses'
import type { AgentService } from '../agent'
import type { Db } from '../db'

/** A reply's or thought's finished blocks go out at most this often. */
const REPLY_STEP_MS = 400
/** One quiet this long mid-block is sent whole. */
const REPLY_IDLE_MS = 800

/** A reply or thought still being written: its whole text so far, what of it went out and when. */
interface HeldText {
  event: Extract<AgentEvent, { kind: 'text' | 'thinking' }>
  replaces?: string
  scan: BlockScan
  sent: string
  sentAt: number
  timer?: NodeJS.Timeout
}

/** What SessionRecorder needs from the rest of the service. */
export interface SessionRecorderHost
  extends
    Pick<MessageDispatcher, 'dispatchQueued' | 'dispatchSteering' | 'wakeWorkspaceQueue' | 'workspaceQueue'>,
    Pick<GoalManager, 'getGoal' | 'saveGoal' | 'scheduleGoal' | 'turnEnded'>,
    Pick<SessionRegistry, 'draining' | 'finalizing' | 'live' | 'pendingEditors' | 'runners'>,
    Pick<
      UserRequests,
      'alreadyAllowed' | 'applySavedPermission' | 'endActions' | 'hasBlockingQuestions' | 'notifyWaiters'
    >,
    Pick<
      SessionStore,
      'emit' | 'events' | 'get' | 'hasRunningTasks' | 'latestEvent' | 'helperSummary' | 'list' | 'requestEvents'
    >,
    Pick<FallbackRouter, 'applyWaiting'>,
    Pick<AgentTasks, 'holdAnnouncedWaits'> {
  turnPauses(): Pick<TurnPauses, 'noted' | 'stateChanged'>
  preferences(): AppPreferences | undefined
  reviewHooks(): AgentService['reviewHooks']
  /** Deletes a chat's final `(quiet)` message; true when there was one. */
  dropQuietReply(id: string): boolean
}

/** Persists events and state transitions: appends or updates log entries, tracks running tools, and reacts to a session changing state. */
/** Ramu's `request_action` tool as each provider names it (`mcp__ramu__request_action`, `ramu.request_action`…). */
const ACTION_TOOL = /(?:^|__|[./:])request_action$/

/** How soon after the person asks to stop a turn its result still counts as that stop. */
const STOP_RESULT_MS = 60_000

/**
 * Events other code acts on as soon as they are recorded (a turn's end, a request and its answer, a state change):
 * their batch is committed at once, so nothing reading the database on another connection sees them late.
 */
const COMMIT_AT_ONCE = new Set<AgentEvent['kind']>([
  'result',
  'state',
  'error',
  'permission-request',
  'question',
  'elicitation',
  'secret-request',
  'request-resolved',
  'turn-pause',
])

export class SessionRecorder {
  private readonly writes: EventWrites

  constructor(
    private readonly host: SessionRecorderHost,
    private readonly db: Db,
  ) {
    this.writes = eventWrites(db)
  }

  /** A row found by a key its updates never change, with the newest of its held updates. */
  private messageRow(id: string, messageId: string, replaces: string | undefined): { seq: number } | undefined {
    const seq = this.writes.messageRow(id, replaces ? [messageId, replaces] : [messageId])
    return seq === undefined ? undefined : { seq }
  }

  private found(id: string, row: { seq: number; event?: string } | undefined) {
    return row && { seq: row.seq, event: this.writes.held(id, row.seq) ?? row.event }
  }

  readonly activeTools = new Map<string, Set<string>>()
  /** The main agent's `request_action` calls still running, by session: their cards end when the last one returns. */
  private actionCalls = new Map<string, Set<string>>()

  /**
   * Replies and thoughts still being written, by session and message. Each goes out a whole Markdown block at a time,
   * whatever pieces its provider streams, so every client shows complete paragraphs, list items, tables and code
   * blocks, and a long thought is not saved and sent whole many times a second.
   */
  private readonly unsettled = new Map<string, Map<string, HeldText>>()

  /**
   * Sessions whose running turn is a retry Ramu started by itself, with the last error each one showed. Such a retry
   * that fails the same way says nothing new: the thread already shows the error and that it is waiting, so the error
   * is not written again and the failed result is marked, instead of the same line counting up with every attempt.
   */
  private readonly ownRetries = new Set<string>()
  private readonly lastErrors = new Map<string, string>()

  /** The turn about to start is Ramu's own retry (true), or the person's or over (false). */
  ownRetry(id: string, on: boolean): void {
    if (on) this.ownRetries.add(id)
    else this.ownRetries.delete(id)
  }

  /** When the person last asked each session's turn to stop. */
  private readonly stopsRequested = new Map<string, number>()

  /** The person asked this session's turn to stop: the result it ends with is a stop, not a failure. */
  requestStop(id: string): void {
    this.stopsRequested.set(id, Date.now())
  }

  /**
   * A turn's result as it is kept, and the state it leaves. Providers end a turn the person stopped with an error
   * (Claude Code's `error_during_execution`), which read as "Agent failed" and marked the thread failed. A result that
   * arrives soon after the person asked to stop is that stop: it is kept as `interrupted`, which every view reads as
   * stopped, and the agent rests ready for the next message. A request with no turn running expires instead of hiding a
   * later failure.
   */
  turnResult(
    id: string,
    result: Extract<AgentEvent, { kind: 'result' }>,
  ): { result: Extract<AgentEvent, { kind: 'result' }>; state: 'idle' | 'failed' } {
    const requested = this.stopsRequested.get(id)
    this.stopsRequested.delete(id)
    if (requested !== undefined && Date.now() - requested < STOP_RESULT_MS)
      return { result: { ...result, isError: false, text: 'interrupted' }, state: 'idle' }
    return { result, state: result.isError ? 'failed' : 'idle' }
  }

  record(id: string, event: AgentEvent, replacesMessageId?: string): void {
    let recorded = event
    if (recorded.kind === 'error' && !('agentId' in recorded && recorded.agentId)) {
      const repeated = this.ownRetries.has(id) && this.lastErrors.get(id) === recorded.message
      this.lastErrors.set(id, recorded.message)
      if (repeated) return
    } else if (recorded.kind === 'result' && recorded.isError) {
      if (this.ownRetries.has(id)) recorded = { ...recorded, ownRetry: true }
    } else if (recorded.kind === 'text' || recorded.kind === 'tool-use' || recorded.kind === 'result') {
      // The turn got somewhere, so a failure after this is news again.
      this.ownRetries.delete(id)
      this.lastErrors.delete(id)
    }
    if (recorded.kind === 'tool-use' || recorded.kind === 'tool-result')
      this.host.reviewHooks()?.observe?.(id, recorded)
    if ((recorded.kind === 'text' || recorded.kind === 'thinking') && recorded.messageId) {
      const held = this.unsettled.get(id) ?? new Map<string, HeldText>()
      // Another reply from the same agent has begun, so what it wrote before is finished. A new thought ends only the
      // thought before it.
      for (const [messageId, entry] of held)
        if (
          messageId !== recorded.messageId &&
          messageId !== replacesMessageId &&
          (recorded.kind === 'text' || entry.event.kind === 'thinking') &&
          (entry.event.agentId ?? '') === (recorded.agentId ?? '')
        )
          this.releaseText(id, messageId)
      // Set after that, which drops the session's map once it holds nothing.
      this.unsettled.set(id, held)
      const previous = held.get(recorded.messageId) ?? (replacesMessageId ? held.get(replacesMessageId) : undefined)
      clearTimeout(previous?.timer)
      if (replacesMessageId) held.delete(replacesMessageId)
      held.set(recorded.messageId, {
        event: recorded,
        replaces: replacesMessageId ?? previous?.replaces,
        scan: scanBlocks(previous?.scan ?? EMPTY_BLOCK_SCAN, recorded.text),
        // One updated again after it went out whole must not shrink back to its last finished block.
        sent: previous?.sent ?? this.recordedText(id, recorded.messageId),
        sentAt: previous?.sentAt ?? Number.NEGATIVE_INFINITY,
      })
      this.deliverText(id, recorded.messageId, false)
      return
    }
    // Anything else the agent does (a tool, a question, its result) means the reply before it is complete.
    if (recorded.kind !== 'thinking') this.releaseText(id)
    // A chat's report that needs nothing from the person ends with only `(quiet)`: that message is not kept.
    if (recorded.kind === 'result' && !recorded.isError && !recorded.agentId && this.host.dropQuietReply(id))
      recorded = { ...recorded, text: '', quiet: true }
    this.persist(id, recorded, replacesMessageId)
    this.host.turnPauses().noted(id, recorded)
    // A settings change held for the provider's own sub-agents and commands goes ahead once the last of them ends.
    if (
      (recorded.kind === 'agent' && recorded.status !== 'running') ||
      (recorded.kind === 'state' && recorded.state !== 'running' && recorded.state !== 'starting')
    )
      queueMicrotask(
        () =>
          void Promise.resolve()
            .then(() => this.host.applyWaiting(id))
            // The service may have closed its database since: a session that has ended has nothing left to apply.
            .catch((error: unknown) => {
              if ((error as { code?: unknown } | null)?.code !== 'ERR_INVALID_STATE') console.error(error)
            }),
      )
  }

  /**
   * Sends held text's finished blocks, at most every few hundred milliseconds so a fast stream is not written once
   * per line. The step that comes due runs on a timer rather than waiting for the provider's next piece, and text
   * that goes quiet mid-block (the agent thinking before a tool) is sent whole, so what it wrote never looks lost.
   */
  private deliverText(id: string, messageId: string, idle: boolean): void {
    const entry = this.unsettled.get(id)?.get(messageId)
    if (!entry) return
    clearTimeout(entry.timer)
    entry.timer = undefined
    const now = Date.now()
    const ready = idle ? entry.event.text : entry.event.text.slice(0, settledLength(entry.scan))
    // What already shows never shrinks; a provider that rewrote its text (not a continuation) replaces it.
    const fresh = ready !== '' && !entry.sent.startsWith(ready)
    const waiting = fresh && !idle && now - entry.sentAt < REPLY_STEP_MS
    if (fresh && !waiting) {
      this.persist(id, { ...entry.event, text: ready }, entry.replaces)
      entry.sent = ready
      entry.sentAt = now
    }
    if (entry.sent === entry.event.text) return
    const timer = setTimeout(
      () => {
        if (this.unsettled.get(id)?.get(messageId) === entry) this.deliverText(id, messageId, !waiting)
      },
      waiting ? entry.sentAt + REPLY_STEP_MS - now : REPLY_IDLE_MS,
    )
    timer.unref?.()
    entry.timer = timer
  }

  /** What a reply or thought already shows. */
  private recordedText(id: string, messageId: string): string {
    const row = this.db
      .prepare(
        "SELECT json_extract(event, '$.text') AS text FROM agent_events WHERE session_id = ? AND json_extract(event, '$.messageId') = ? LIMIT 1",
      )
      .get(id, messageId) as { text: string | null } | undefined
    return row?.text ?? ''
  }

  /** Sends the rest of what is held back for its block to end: one message, or everything of the session. */
  private releaseText(id: string, messageId?: string): void {
    const held = this.unsettled.get(id)
    if (!held) return
    for (const [key, entry] of [...held]) {
      if (messageId !== undefined && key !== messageId) continue
      clearTimeout(entry.timer)
      held.delete(key)
      if (entry.event.text !== entry.sent) this.persist(id, entry.event, entry.replaces)
    }
    if (!held.size) this.unsettled.delete(id)
  }

  private persist(id: string, recorded: AgentEvent, replacesMessageId?: string): void {
    const questionRequestId = recorded.kind === 'question' ? recorded.requestId : undefined
    if (
      recorded.kind === 'question' &&
      recorded.responseMode === 'message' &&
      this.host.requestEvents(id).some((e) => e.kind === 'question' && e.requestId === questionRequestId)
    )
      return
    if (recorded.kind === 'permission-request') {
      if (!recorded.cwd) recorded = { ...recorded, cwd: this.host.get(id).cwd }
      const pending = this.host.live.get(id)?.pending.get(recorded.requestId)
      const command =
        recorded.approvalCommand ??
        (pending?.kind === 'permission' && recorded.toolName === 'Bash' && typeof pending.input.command === 'string'
          ? pending.input.command
          : undefined)
      // A production deploy asks however the provider would have answered: never through a saved rule, at most once
      // per thread.
      if (!recorded.productionDeploy && command && commandDeploy(command) === 'production')
        recorded = {
          ...recorded,
          detail: `${recorded.detail}\n${PRODUCTION_DEPLOY_NOTE}`,
          productionDeploy: true,
          approvalOnceOnly: true,
          approvalKey: undefined,
          approvalPatterns: undefined,
        }
      // Ramu's own tools and connector calls describe their actions themselves; other provider requests are read here.
      const input = pending?.kind === 'permission' ? pending.input : command ? { command } : undefined
      const described =
        !recorded.outward && input && !/^mcp__(ramu|shared_mcp)__/.test(recorded.toolName)
          ? describeOutward(pending?.kind === 'permission' ? recorded.toolName : 'Bash', input)
          : null
      if (described) {
        const outward = checkedOutward(this.db, id, this.host.get(id).cwd, described)
        recorded = {
          ...recorded,
          outward,
          // Sensitive values never reach the record, and such a request is never saved as a rule.
          ...(outward.sensitive.length
            ? {
                title: maskSensitive(recorded.title),
                detail: maskSensitive(recorded.detail),
                ...(recorded.approvalCommand ? { approvalCommand: maskSensitive(recorded.approvalCommand) } : {}),
                approvalOnceOnly: true,
                approvalKey: undefined,
                approvalPatterns: undefined,
              }
            : {}),
        }
      }
      const key = recorded.approvalOnceOnly
        ? undefined
        : (recorded.approvalKey ??
          (pending?.kind === 'permission' ? permissionKey(recorded.toolName, pending.input) : undefined))
      if (key)
        recorded = {
          ...recorded,
          approvalKey: key,
          approvalCommand: command,
          approvalPatterns: [...new Set([...(recorded.approvalPatterns ?? []), ...commandPatterns(command)])],
          approvalSessionId: recorded.approvalSessionId ?? id,
          approvalProvider: recorded.approvalProvider ?? this.host.get(id).provider,
          approvalProjectId:
            recorded.approvalProjectId ?? new PermissionApprovals(this.db).project(this.host.get(id).taskId),
        }
    }
    if (
      recorded.kind === 'permission-request' &&
      recorded.approvalKey &&
      recorded.approvalCommand &&
      recorded.approvalProvider === 'antigravity' &&
      this.host.get(id).settings.access === 'auto'
    ) {
      const approvals = new PermissionApprovals(this.db)
      approvals.ensureAntigravityDefaults()
      const rule = approvals.find(
        'antigravity',
        recorded.approvalKey,
        recorded.approvalProjectId,
        recorded.approvalCommand,
        'auto',
      )
      if (rule?.behavior === 'ask')
        recorded = {
          ...recorded,
          approvalReviewRule: rule.label,
          approvalOnceOnly: true,
          approvalKey: undefined,
          approvalPatterns: undefined,
        }
    }
    // Values Ramu knows are secrets (saved variables and keys, answered secrets, variables kept from agents) never
    // reach the transcript, whichever provider ran the tool.
    if (recorded.kind === 'tool-use' || recorded.kind === 'tool-result' || recorded.kind === 'permission-request')
      recorded = redactKnownDeep(recorded)
    if (recorded.agentId && recorded.kind !== 'agent') {
      /* a sub-agent's tools do not hold up steering of the main agent */
    } else if (recorded.kind === 'tool-use') {
      const tools = this.activeTools.get(id) ?? new Set<string>()
      tools.add(recorded.toolUseId)
      this.activeTools.set(id, tools)
      if (ACTION_TOOL.test(recorded.name))
        this.actionCalls.set(id, (this.actionCalls.get(id) ?? new Set()).add(recorded.toolUseId))
    } else if (recorded.kind === 'tool-result' && !recorded.running) {
      // An agent's client can give up on a long wait (Claude Code after five silent minutes) without Ramu hearing of it,
      // which left the card asking the person to act for nobody. Once the call has returned, its card ends.
      const calls = this.actionCalls.get(id)
      if (calls?.delete(recorded.toolUseId) && !calls.size) {
        this.actionCalls.delete(id)
        queueMicrotask(() => this.host.endActions(id, 'The agent stopped waiting for this.'))
      }
      const tools = this.activeTools.get(id)
      tools?.delete(recorded.toolUseId)
      if (!tools?.size) {
        this.activeTools.delete(id)
        queueMicrotask(() => {
          void this.host.dispatchSteering(id)
        })
      }
    } else if (recorded.kind === 'result') {
      // A finished turn waits on nothing, so a card asking the person to act in it is over too.
      this.actionCalls.delete(id)
      queueMicrotask(() => this.host.endActions(id, 'The turn ended before this was done.'))
    }
    let event: AgentEvent = recorded.at ? recorded : { ...recorded, at: Date.now() }
    // A compaction after Ramu's own `/compact` for an idle thread: its divider says it happened automatically.
    if (
      event.kind === 'compaction' &&
      !event.agentId &&
      !event.automatic &&
      automaticCompactionOrigin(this.host.latestEvent(id, 'user')?.from)
    )
      event = { ...event, automatic: true }
    // Compaction updates retain their first timeline position, including late token readings.
    if (event.kind === 'compaction' && event.compactionId) {
      const previous = this.found(
        id,
        this.writes
          .read(
            "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'compaction' AND json_extract(event, '$.compactionId') = ? AND COALESCE(json_extract(event, '$.agentId'), '') = ? LIMIT 1",
          )
          .get(id, event.compactionId, event.agentId ?? '') as { seq: number; event: string } | undefined,
      )
      if (previous?.event) {
        const earlier = JSON.parse(previous.event) as Extract<AgentEvent, { kind: 'compaction' }>
        const merged = { ...earlier, ...event, at: earlier.at }
        this.writes.update(id, previous.seq, merged)
        this.host.emit(id, merged, previous.seq)
        return
      }
    }
    // A wait is recorded when it begins and gets its end in the same row.
    if (event.kind === 'turn-pause' && event.to !== undefined) {
      const row = this.writes
        .read(
          "SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'turn-pause' AND json_extract(event, '$.from') = ? LIMIT 1",
        )
        .get(id, event.from) as { seq: number } | undefined
      if (row) {
        this.writes.update(id, row.seq, event)
        this.writes.commit()
        this.host.emit(id, event, row.seq)
        return
      }
    }
    if (event.kind === 'question-state') {
      const previous = this.found(
        id,
        this.writes
          .read(
            "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'question-state' AND json_extract(event, '$.requestId') = ? LIMIT 1",
          )
          .get(id, event.requestId) as { seq: number; event: string } | undefined,
      )
      if (previous?.event) {
        const earlier = JSON.parse(previous.event) as Extract<AgentEvent, { kind: 'question-state' }>
        const merged = { ...earlier, ...event, answers: { ...earlier.answers, ...event.answers } }
        this.writes.update(id, previous.seq, merged)
        this.host.emit(id, merged, previous.seq)
        return
      }
    }
    if (
      event.kind === 'tool-use' ||
      event.kind === 'tool-result' ||
      (event.kind === 'content' && event.messageId) ||
      event.kind === 'plan' ||
      event.kind === 'turn-diff' ||
      (event.kind === 'text' && event.messageId) ||
      (event.kind === 'thinking' && event.messageId) ||
      event.kind === 'agent'
    ) {
      // Streamed text and sub-agent progress update their earlier event in place. A tool, diff or sub-agent is found by
      // a key its updates keep, so it is read beside its held updates; a message is found by an id an update can
      // change (a replaced message), so the held updates are searched too (`messageRow`).
      const row = (
        event.kind === 'tool-use'
          ? this.writes
              .read(
                "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'tool-use' AND json_extract(event, '$.toolUseId') = ? AND COALESCE(json_extract(event, '$.agentId'), '') = ? LIMIT 1",
              )
              .get(id, event.toolUseId, event.agentId ?? '')
          : event.kind === 'tool-result'
            ? this.writes
                .read(
                  "SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'tool-result' AND json_extract(event, '$.toolUseId') = ? AND COALESCE(json_extract(event, '$.agentId'), '') = ? LIMIT 1",
                )
                .get(id, event.toolUseId, event.agentId ?? '')
            : event.kind === 'turn-diff'
              ? this.writes
                  .read(
                    "SELECT seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'turn-diff' AND json_extract(event, '$.turnId') = ? LIMIT 1",
                  )
                  .get(id, event.turnId)
              : event.kind === 'agent'
                ? this.writes
                    .read(
                      "SELECT seq, event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.agentId') = ? LIMIT 1",
                    )
                    .get(id, event.agentId)
                : this.messageRow(id, (event as { messageId: string }).messageId, replacesMessageId)
      ) as { seq: number; event?: string } | undefined
      const previous = this.found(id, row)
      if (previous) {
        if (event.kind === 'agent' && previous.event && isStaleProgress(JSON.parse(previous.event) as AgentTask, event))
          return
        if (event.kind === 'tool-use' && previous.event) event.at = (JSON.parse(previous.event) as AgentEvent).at
        this.writes.update(id, previous.seq, event)
        this.host.emit(id, event, previous.seq)
        if (event.kind === 'agent' && previous.event)
          this.noteCommandEnd(id, JSON.parse(previous.event) as AgentTask, event)
        return
      }
    }
    const seq = this.writes.insert(id, event)
    if (COMMIT_AT_ONCE.has(event.kind)) this.writes.commit()
    if (event.kind === 'permission-request' && this.host.alreadyAllowed(id, event)) return this.answer(id, event, seq)
    // A request answered for the person is shown only now, right before its answer.
    if (event.kind === 'request-resolved') this.answering.get(id)?.shown.get(event.requestId)?.()
    this.host.emit(id, event, seq)
    if (event.kind === 'request-resolved') this.host.notifyWaiters(id, event.requestId)
  }

  /** Requests a saved choice is about to answer, by session, and whether the session asked to wait meanwhile. */
  private readonly answering = new Map<string, { shown: Map<string, () => void>; waits: boolean }>()

  /**
   * Answers a request the person already decided, such as with Always allow. A provider takes answers only once it has
   * finished asking, so the answer follows in a moment; until then nothing shows the request and the session does not
   * count as waiting for the person. A request the provider no longer takes that way is shown as any other.
   */
  private answer(id: string, request: Extract<AgentEvent, { kind: 'permission-request' }>, seq: number): void {
    const held = this.answering.get(id) ?? { shown: new Map<string, () => void>(), waits: false }
    this.answering.set(id, held)
    const show = () => {
      if (held.shown.delete(request.requestId)) this.host.emit(id, request, seq)
    }
    held.shown.set(request.requestId, show)
    queueMicrotask(() => {
      try {
        this.host.applySavedPermission(id, request)
      } finally {
        show()
        if (!held.shown.size) {
          this.answering.delete(id)
          if (held.waits && this.host.hasBlockingQuestions(id)) this.setState(id, 'needs-input')
        }
      }
    })
  }

  /** With a threshold set, a Claude command still running in the foreground after that long moves to the background on its own. */
  /**
   * A background command's task is updated where it started, so nothing in the conversation marked when it ended. Its
   * end is recorded where it happened, as a stop the person asked for is. Claude reports its longer foreground commands
   * as tasks too; those end with their own tool row, so only one that ran in the background is marked.
   */
  private noteCommandEnd(id: string, earlier: AgentTask, task: AgentTask): void {
    if (task.taskType !== 'local_bash' || !task.background || task.recovered || earlier.status !== 'running') return
    if (task.status !== 'completed' && task.status !== 'failed') return
    this.persist(id, {
      kind: 'background-command-end',
      // Not `agentId`, which marks a sub-agent's own events and keeps them out of the conversation.
      commandId: task.agentId,
      command: task.name,
      failed: task.status === 'failed',
    })
  }

  setState(id: string, state: AgentSessionState): void {
    const answering = this.answering.get(id)
    if (answering && state === 'needs-input') {
      answering.waits = true
      return
    }
    // A turn that ended, stopped or waits on the person has nothing more to add to its replies.
    if (state !== 'running' && state !== 'starting') this.releaseText(id)
    if (state === 'failed') {
      const goal = this.host.getGoal(id)
      if (goal?.status === 'active')
        this.host.saveGoal(id, {
          ...goal,
          status: 'blocked',
          reason: 'The agent failed. Resolve the error, then resume the goal.',
          updatedAt: Date.now(),
        })
    }
    if (['idle', 'failed', 'stopped'].includes(state)) {
      this.activeTools.delete(id)
    }
    this.db.prepare('UPDATE agent_sessions SET state = ? WHERE id = ?').run(state, id)
    // A turn that runs is past whatever Stop held the thread, or the resume that lifted it.
    if (state === 'starting' || state === 'running')
      this.db.prepare('DELETE FROM app_state WHERE key = ?').run(`${STOP_MARK}${id}`)
    // A turn a restart interrupted is over once the session moves on: it resumed, was stopped or failed.
    if (state !== 'restored') this.db.prepare('DELETE FROM agent_interrupted_turns WHERE session_id = ?').run(id)
    // What a turn wrote is on disk before anything acts on its new state.
    this.writes.commit()
    this.host.turnPauses().stateChanged(id, state)
    // A turn that ends saying it will continue when its checks finish is not finished: those commands hold the thread.
    if (state === 'idle') this.host.holdAnnouncedWaits(id)
    // Keep the checkout owned until the final snapshot is durable. Another chat
    // must not start writing between the provider result and review capture.
    // Sub-agents may still be changing files after the turn ends; the capture waits for the last one. A background
    // command does not hold it, as T3 Code captures a turn when it ends: a dev server would keep its changes from
    // ever showing.
    if (['idle', 'failed', 'stopped'].includes(state) && !(state === 'idle' && this.host.pendingEditors(id)))
      this.finalize(id)
    this.syncTaskStatus(id)
    if (['failed', 'stopped'].includes(state)) {
      const previous = this.host.latestEvent(id, 'state', 'user')
      if (previous?.kind !== 'state' || previous.state !== state) this.record(id, { kind: 'state', state })
      else this.host.emit(id, { kind: 'state', state })
    } else this.host.emit(id, { kind: 'state', state })
    if (state === 'idle') this.host.turnEnded(id)
    if (state === 'running')
      queueMicrotask(() => {
        void this.host.dispatchSteering(id)
      })
    if (state === 'idle')
      queueMicrotask(() => {
        // A settings change held for this turn goes first, so what waited behind the turn is sent with it.
        void this.host
          .applyWaiting(id)
          .then(() => this.host.dispatchQueued(id))
          // The service may have closed its database since.
          .catch((error: unknown) => {
            if ((error as { code?: unknown } | null)?.code !== 'ERR_INVALID_STATE') console.error(error)
          })
      })
    if (['idle', 'failed', 'restored'].includes(state) && goalContinues(this.host.getGoal(id)))
      this.host.scheduleGoal(id)
    if (['idle', 'failed', 'stopped'].includes(state) && !this.host.reviewHooks()?.complete)
      this.host.wakeWorkspaceQueue()
  }

  finalize(id: string): void {
    if (!this.host.reviewHooks()?.complete || this.host.finalizing.has(id)) return
    const operation = Promise.resolve().then(async () => {
      await this.host.draining.get(id)
      await this.host.reviewHooks()?.complete?.(id)
    })
    this.host.finalizing.set(id, operation)
    void operation
      .catch((error) => this.record(id, { kind: 'error', message: `Change capture failed: ${String(error)}` }))
      .finally(() => {
        this.host.finalizing.delete(id)
        if (this.host.get(id).state === 'idle') {
          this.host.workspaceQueue.add(id)
          this.host.wakeWorkspaceQueue()
        } else this.host.wakeWorkspaceQueue()
      })
  }

  /** A chat counts as running while any live session of it still has sub-agents or background tasks going. */
  syncTaskStatus(id: string): boolean {
    const session = this.host.get(id)
    const sessions = this.host.list(session.taskId)
    const latest = sessions.at(-1)
    const status = sessions.some((entry) => entry.state === 'needs-input')
      ? 'needs-input'
      : sessions.some(
            (entry) =>
              entry.state === 'running' ||
              entry.state === 'starting' ||
              ((this.host.live.has(entry.id) || this.host.runners.has(entry.id)) &&
                this.host.helperSummary(entry.id).active > 0),
          )
        ? 'running'
        : latest?.state === 'failed'
          ? 'failed'
          : latest?.state === 'idle'
            ? 'ready-for-review'
            : 'idle'
    const before = (
      this.db.prepare('SELECT status FROM tasks WHERE id = ?').get(session.taskId) as { status: string } | undefined
    )?.status
    this.db.prepare("UPDATE tasks SET status = ? WHERE id = ? AND status != 'archived'").run(status, session.taskId)
    return before !== undefined && before !== 'archived' && before !== status
  }
}
