import { isAcpProvider } from '@ramu/shared/providers/providers'
import type { AgentTask } from '@ramu/shared/types'
import { isStaleProgress, taskMessagePrompt, taskStopPrompt } from '@ramu/shared/chat/agentTasks'
import { WRITING_STATES } from './constants'
import { isUsageLimit } from './usageLimit'
import type { AdvisorService } from './advisorService'
import type { MessageDispatcher } from './messageDispatcher'
import type { SessionProcess } from './sessionProcess'
import type { ClaudeStreamPump } from './claudeStreamPump'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { SessionStore } from './sessionStore'
import type { SubagentRunner } from './subagentRunner'
import type { ProviderWaits } from './providerWait'
import type { Db } from '../db'

/** What AgentTasks needs from the rest of the service. */
export interface AgentTasksHost
  extends
    Pick<AdvisorService, 'abortAdvice'>,
    Pick<MessageDispatcher, 'submit' | 'wakeWorkspaceQueue'>,
    Pick<SessionProcess, 'stopAndWait'>,
    Pick<ClaudeStreamPump, 'agentCalls'>,
    Pick<SessionRecorder, 'finalize' | 'record' | 'syncTaskStatus'>,
    Pick<SessionRegistry, 'live' | 'runners'>,
    Pick<SessionStore, 'emit' | 'events' | 'get' | 'hasRunningEditors' | 'hasRunningTasks' | 'task'>,
    Pick<ProviderWaits, 'providerWait'>,
    Pick<SubagentRunner, 'children' | 'continueNative'> {}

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
    const next: AgentTask = { name: 'Agent', status: 'running', ...current, ...defined, agentId }
    if (next.awaited === false) delete next.awaited
    if (defined.status === 'running' && defined.resumedAt) {
      delete next.endedAt
      delete next.durationMs
      next.startedAt = defined.resumedAt
      next.recovered = false
    }
    this.host.record(id, { ...next, kind: 'agent', ...(current?.at ? { at: current.at } : {}) })
    // The sidebar shows a chat as working while its agents run, and settles when they finish.
    if (this.host.syncTaskStatus(id)) this.host.emit(id, { kind: 'state', state: this.host.get(id).state })
    // The last sub-agent finished after the turn: capture the changes now. Other chats wait for every task to end.
    if (current?.status === 'running' && next.status !== 'running' && this.host.get(id).state === 'idle') {
      if (!this.host.hasRunningEditors(id)) this.host.finalize(id)
      if (!this.host.hasRunningTasks(id)) this.host.wakeWorkspaceQueue()
    }
    if (
      current?.status === 'running' &&
      next.status === 'failed' &&
      !this.host.children.has(agentId) &&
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
      this.host.abortAdvice(agentId)
      // A sub-agent Ramu runs is its own process: it outlives a provider switch of its chat. One held at a usage limit has no
      // process but is not over: it continues after the reset, so its card must not be settled as stopped with its chat's.
      if (
        this.host.children.has(agentId) &&
        (this.host.live.has(agentId) || this.host.runners.has(agentId) || this.host.providerWait(agentId))
      )
        continue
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

  /** The person interrupted the turn, so the agent no longer continues when its commands end: none holds the thread. */
  stopAwaiting(id: string): void {
    for (const task of this.runningCommands(id)) if (task.awaited) this.updateTask(id, task.agentId, { awaited: false })
  }

  /** A helper Ramu runs for this session, or for one of its helpers: the thread shows and controls both. */
  private ownHelper(id: string, agentId: string): boolean {
    for (
      let run = this.host.children.get(agentId), hops = 0;
      run && hops < 4;
      run = this.host.children.get(run.parentId), hops++
    )
      if (run.parentId === id) return true
    return false
  }

  async stopTask(id: string, agentId: string): Promise<void> {
    const task = this.host.task(id, agentId)
    if (!task || task.status !== 'running') throw new Error('That agent is not running.')
    if (task.canStop !== true) throw new Error('This agent cannot be stopped directly.')
    if (task.taskType === 'advisor') {
      this.updateTask(id, agentId, { status: 'stopped', summary: '', endedAt: Date.now() })
      this.host.abortAdvice(agentId)
      return
    }
    if (this.ownHelper(id, agentId)) {
      await this.host.stopAndWait(agentId)
      return
    }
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
        true,
      )
      return
    }
    if (this.host.runners.has(id)) {
      await this.host.submit(id, taskStopPrompt(task), 'steer', [], undefined, true)
      return
    }
    throw new Error('That agent is no longer running.')
  }

  async messageTask(id: string, agentId: string, text: string): Promise<void> {
    const task = this.host.task(id, agentId)
    if (!task?.canMessage) throw new Error('This agent cannot receive messages.')
    const run = this.host.children.get(agentId)
    if (run && this.ownHelper(id, agentId)) {
      // Straight to the sub-agent; its next report comes back as a message.
      run.report = true
      if (run.asking) {
        // An answer never becomes a turn of the sub-agent's, so nothing else records it in its conversation.
        this.host.record(id, { kind: 'user', text: text.trim(), agentId })
        run.asking(text.trim())
        return
      }
      const child = this.host.get(agentId)
      await this.host.submit(
        agentId,
        text.trim(),
        WRITING_STATES.includes(child.state) ? 'steer' : 'queue',
        [],
        undefined,
        true,
      )
      return
    }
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

  /** Moves a running command to the background, as Ctrl+B does in Claude Code. The turn goes on and the result arrives as a task notification. */
  async backgroundTool(id: string, toolUseId: string): Promise<boolean> {
    const live = this.host.live.get(id)
    if (!live) throw new Error('Only a running Claude thread can move a command to the background.')
    return live.query.backgroundTasks(toolUseId)
  }
}
