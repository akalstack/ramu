import { askedMessage } from '@ramu/shared/chat/visibleMessage'
import { isAcpProvider } from '@ramu/shared/providers/providers'
import type { AgentTask } from '@ramu/shared/types'
import { isStaleProgress, taskMessagePrompt, taskStopPrompt } from '@ramu/shared/chat/agentTasks'
import { announcesWait } from '@ramu/shared/chat/helperPresentation'
import { WRITING_STATES } from './constants'
import { isUsageLimit } from './usageLimit'
import type { MessageDispatcher } from './messageDispatcher'
import type { ClaudeStreamPump } from './claudeStreamPump'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { SessionStore } from './sessionStore'
import type { NativeSubagents } from './nativeSubagents'
import type { Db } from '../db'

/** Claude lists a command as movable about three seconds after its call starts; a press waits this long for that. */
const BACKGROUND_PATIENCE_MS = 6000
const BACKGROUND_RETRY_MS = 250

/** What AgentTasks needs from the rest of the service. */
export interface AgentTasksHost
  extends
    Pick<MessageDispatcher, 'submit' | 'wakeWorkspaceQueue'>,
    Pick<ClaudeStreamPump, 'agentCalls'>,
    Pick<SessionRecorder, 'finalize' | 'record' | 'syncTaskStatus'>,
    Pick<SessionRegistry, 'live' | 'runners'>,
    Pick<SessionStore, 'emit' | 'events' | 'get' | 'hasRunningEditors' | 'hasRunningTasks' | 'task' | 'taskOfCall'>,
    Pick<NativeSubagents, 'continueNative'> {
  /** A background command ended, so the room it held for a heavy command frees. */
  backgroundCommandEnded(id: string, agentId: string, toolUseId?: string): void
  /** A native subagent ended, so the room it took frees. */
  subagentEnded(callId: string): void
}

/** The sub-agents and background commands inside a chat: recording their state and stopping or messaging them. */
export class AgentTasks {
  constructor(
    private readonly host: AgentTasksHost,
    private readonly db: Db,
  ) {}

  /** Records a sub-agent's new state, keeping when it was first seen. */
  updateTask(id: string, agentId: string, patch: Partial<AgentTask>): void {
    const current = this.host.task(id, agentId) as (AgentTask & { at?: number }) | null
    const defined = Object.fromEntries(
      Object.entries(patch).filter(([key, value]) => value !== undefined && !(key === 'name' && value === '')),
    ) as Partial<AgentTask>
    if (defined.resumedAt && current?.status !== 'running' && defined.resumedAt >= (current?.endedAt ?? 0))
      defined.resumedAt = Math.max(defined.resumedAt, (current?.endedAt ?? 0) + 1)
    if (isStaleProgress(current, defined)) return
    // A helper keeps the provider it ran on, so its logo stays right after the thread switches provider.
    const provider = defined.provider ?? current?.provider ?? this.host.get(id).provider
    const next: AgentTask = { name: 'Agent', status: 'running', ...current, ...defined, agentId, provider }
    if (next.awaited === false) delete next.awaited
    if (defined.status === 'running' && defined.resumedAt) {
      delete next.endedAt
      delete next.durationMs
      next.startedAt = defined.resumedAt
      next.recovered = false
    }
    this.host.record(id, { ...next, kind: 'agent', ...(current?.at ? { at: current.at } : {}) })
    // The sidebar shows a chat as working while its agents run, and settles when they finish. Progress that leaves the
    // task's status as it was cannot change the chat's, and reading every session of the chat for each one was a large
    // share of the service's time while sub-agents worked.
    if (current?.status !== next.status && this.host.syncTaskStatus(id))
      this.host.emit(id, { kind: 'state', state: this.host.get(id).state })
    if (current?.status === 'running' && next.status !== 'running' && next.taskType === 'local_bash')
      this.host.backgroundCommandEnded(id, agentId, next.toolUseId)
    if (current?.status === 'running' && next.status !== 'running' && next.taskType !== 'local_bash')
      this.host.subagentEnded(next.toolUseId ?? agentId)
    // The last sub-agent finished after the turn: capture the changes now. Other chats wait for every task to end.
    if (current?.status === 'running' && next.status !== 'running' && this.host.get(id).state === 'idle') {
      if (!this.host.hasRunningEditors(id)) this.host.finalize(id)
      if (!this.host.hasRunningTasks(id)) this.host.wakeWorkspaceQueue()
    }
    if (
      current?.status === 'running' &&
      next.status === 'failed' &&
      isUsageLimit(`${next.error ?? ''} ${next.summary ?? ''}`)
    )
      this.host.continueNative(id, next)
  }

  /** When the main agent goes away, whatever it was still running goes with it. */
  settleTasks(id: string): void {
    const rows = this.db
      .prepare(
        "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.status') = 'running'",
      )
      .all(id) as { event: string }[]
    for (const row of rows) {
      const agentId = (JSON.parse(row.event) as AgentTask).agentId
      this.updateTask(id, agentId, { status: 'stopped', awaited: false, endedAt: Date.now() })
    }
    this.host.agentCalls.delete(id)
  }

  /** The session's own background commands still running, as its provider reported them. */
  private runningCommands(id: string): AgentTask[] {
    const rows = this.db
      .prepare(
        "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.status') = 'running' AND json_extract(event, '$.taskType') = 'local_bash'",
      )
      .all(id) as { event: string }[]
    return rows.map((row) => JSON.parse(row.event) as AgentTask).filter((task) => !task.recovered)
  }

  /**
   * background_wait: marks the session's own running background commands as waited on, or clears the mark. An id is
   * the command's task id, the name the agent addresses it by, or the tool call that started it. Nothing is started
   * or stopped, and an id that names no running command of this session comes back unmatched.
   */
  awaitCommands(id: string, taskIds: readonly string[], waiting: boolean): { matched: string[]; unmatched: string[] } {
    const commands = this.runningCommands(id)
    const matched: string[] = []
    const unmatched: string[] = []
    for (const taskId of new Set(taskIds)) {
      const found = commands.filter((task) => [task.agentId, task.address, task.toolUseId].includes(taskId))
      ;(found.length ? matched : unmatched).push(taskId)
      for (const task of found)
        if ((task.awaited === true) !== waiting) this.updateTask(id, task.agentId, { awaited: waiting })
    }
    return { matched, unmatched }
  }

  /**
   * At the end of a turn whose last reply says the agent will continue when its background commands end, marks the
   * commands started in that turn as waited on, as background_wait would. Agents often say so without calling the
   * tool, and the thread would otherwise read as finished while its checks still run. Commands from earlier turns, such
   * as a dev server, are left alone. Returns the ids it marked.
   */
  holdAnnouncedWaits(id: string, announced = this.announcedWait(id)): string[] {
    const turnStart = this.turnStart(id)
    if (!announced) return []
    const started = this.db
      .prepare(
        "SELECT json_extract(event, '$.agentId') AS agentId FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'agent' AND json_extract(event, '$.taskType') = 'local_bash'",
      )
      .all(id, turnStart) as { agentId: string }[]
    const thisTurn = new Set(started.map((row) => row.agentId))
    const held = this.runningCommands(id).filter((task) => thisTurn.has(task.agentId) && task.awaited !== true)
    for (const task of held) this.updateTask(id, task.agentId, { awaited: true })
    return held.map((task) => task.agentId)
  }

  /** Where the session's latest turn began in its transcript: after its latest message that started a turn. */
  private turnStart(id: string): number {
    return (
      this.db
        .prepare(
          "SELECT COALESCE(MAX(seq), 0) AS seq FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'user' AND json_extract(event, '$.steered') IS NULL",
        )
        .get(id) as { seq: number }
    ).seq
  }

  /** Whether the latest turn's last reply says the agent continues once its background commands end. */
  announcedWait(id: string): boolean {
    const reply = this.db
      .prepare(
        "SELECT json_extract(event, '$.text') AS text FROM agent_events WHERE session_id = ? AND seq > ? AND json_extract(event, '$.kind') = 'text' AND json_extract(event, '$.agentId') IS NULL ORDER BY seq DESC LIMIT 1",
      )
      .get(id, this.turnStart(id)) as { text: string | null } | undefined
    return !!reply?.text && announcesWait(reply.text)
  }

  /** The person interrupted the turn, so the agent no longer continues when its commands end: none holds the thread. */
  stopAwaiting(id: string): void {
    for (const task of this.runningCommands(id)) if (task.awaited) this.updateTask(id, task.agentId, { awaited: false })
  }

  async stopTask(id: string, agentId: string): Promise<void> {
    const task = this.host.task(id, agentId)
    if (!task || task.status !== 'running') throw new Error('That agent is not running.')
    if (task.canStop !== true) throw new Error('This agent cannot be stopped directly.')
    const live = this.host.live.get(id)
    if (live) {
      await live.query.stopTask(agentId)
      return
    }
    // An ACP runtime's own helper runs inside the turn: steering cancels the turn, which ends the helper, then continues.
    if (
      this.host.runners.has(id) &&
      (isAcpProvider(this.host.get(id).provider) || this.host.get(id).provider === 'claude-code')
    ) {
      this.updateTask(id, agentId, { status: 'stopped', canStop: false, endedAt: Date.now() })
      await this.host.submit(
        id,
        `The user stopped the sub-agent "${task.name.replace(/"/g, "'")}". Do not restart it; carry on without its result.`,
        'steer',
        [],
        undefined,
        false,
        askedMessage('You stopped the helper {0}', { 0: task.name }),
      )
      return
    }
    if (this.host.runners.has(id)) {
      await this.host.submit(
        id,
        taskStopPrompt(task),
        'steer',
        [],
        undefined,
        false,
        askedMessage('You stopped the helper {0}', { 0: task.name }),
      )
      return
    }
    throw new Error('That agent is no longer running.')
  }

  async messageTask(id: string, agentId: string, text: string): Promise<void> {
    const task = this.host.task(id, agentId)
    if (!task?.canMessage) throw new Error('This agent cannot receive messages.')
    const session = this.host.get(id)
    await this.host.submit(
      id,
      taskMessagePrompt(session.provider, task, text.trim()),
      WRITING_STATES.includes(session.state) ? 'steer' : 'queue',
      [],
      undefined,
      true,
    )
  }

  /**
   * Moves a running command to the background, as Ctrl+B does in Claude Code. The turn goes on and the result arrives as
   * a task notification. Claude registers a command as movable a few seconds after its call appears, and until then
   * answers false, so a press in that gap is retried briefly instead of being lost. It also answers false for a command
   * already moved (a second press, another device) or one that ended while it was moving, which is no failure. Throws
   * once it is clear nothing is left to move, so the person is told rather than left looking at a button that did
   * nothing.
   */
  async backgroundTool(id: string, toolUseId: string, patienceMs = BACKGROUND_PATIENCE_MS): Promise<true> {
    const live = this.host.live.get(id)
    if (!live) throw new Error('Only a running Claude thread can move a command to the background.')
    const until = Date.now() + patienceMs
    for (;;) {
      if (await live.query.backgroundTasks(toolUseId)) return true
      const task = this.host.taskOfCall(id, toolUseId)
      if (task && (task.background || task.status !== 'running')) return true
      if (Date.now() >= until || this.host.live.get(id) !== live) break
      await new Promise((resolve) => setTimeout(resolve, BACKGROUND_RETRY_MS))
    }
    throw new Error('This command can’t be moved to the background. It may have just finished.')
  }
}
