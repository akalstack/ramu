import { mcpServerDetails } from './mcpStatus'
import { streamShare } from './streamShare'
import { toolDescription, toolInput } from '../providers/acpEvents'
import { agentContent } from '@ramu/shared/chat/agentContent'
import type { Query, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { AgentTaskStatus, AgentEvent, TurnTokens } from '@ramu/shared/types'
import { claudeReadings, type ClaudeRateLimitInfo } from '../providers/usage'
import { ClaudeTextStream } from '../providers/claudeTextStream'
import { handbackReport, isHandbackNote, latestTasks } from '@ramu/shared/chat/agentTasks'
import { str } from './util'
import { summarizeInput, summarizeToolResult, subagentOf, serverToolUse, serverToolResult } from './toolSummaries'
import { classifyLimit } from '../providers/limitClassifier'
import { isConnectionError } from '../providers/connectionError'
import type { ContextUsageTracker } from './contextUsage'
import type { SessionProcess } from './sessionProcess'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionRegistry } from './sessionRegistry'
import type { FallbackRouter } from './fallbackRouter'
import type { SessionStore } from './sessionStore'
import type { AgentTasks } from './agentTasks'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import type { GoalDriver, GoalManager } from './goalManager'
import { claudeGoalSignal, claudeHasGoals } from './nativeGoals'

/** Sub-agent calls whose task is remembered, across every session: the oldest is read again when needed. */
const MAX_CALL_TASKS = 2000

/** Claude Code's own `/goal` in one process, as its transcript messages show it. */
interface ClaudeGoalWatch {
  /** The Claude Code version from the process's init message. */
  version?: string
  /** The condition Claude Code holds now; absent when it has none. */
  condition?: string
  /** Times its evaluator found the condition unmet and sent the agent back to work. */
  rounds: number
  /** Ramu sent `/goal <condition>` and waits for Claude Code to confirm it. */
  arming?: boolean
  /** `/goal clear` commands Ramu sent that have not run yet: their turns are Ramu's own and leave no trace. */
  quiet: number
  /** The turn running now is one of those. */
  quietTurn?: boolean
}

/** What ClaudeStreamPump needs from the rest of the service. */
export interface ClaudeStreamPumpHost
  extends
    Pick<ContextUsageTracker, 'refreshContext' | 'context' | 'setContext' | 'noteRequest'>,
    Pick<SessionProcess, 'fail'>,
    Pick<SessionRecorder, 'record' | 'setState' | 'turnResult'>,
    Pick<SessionRegistry, 'live'>,
    Pick<FallbackRouter, 'fallback'>,
    Pick<GoalManager, 'nativeReport' | 'nativeUnavailable'>,
    Pick<SessionStore, 'get' | 'eventsOfKinds'>,
    Pick<AgentTasks, 'settleTasks' | 'updateTask'> {
  /** Whether the service is going down, so a process it ends is left for restart recovery. */
  shutdown(): boolean
  usage(): AgentService['usage']
}

/** Reads a Claude SDK query to its end and turns its messages into recorded events. */
export class ClaudeStreamPump {
  /** Each Claude process's cost so far, from its last result. */
  private readonly costSoFar = new WeakMap<Query, number>()

  /** Each Claude process's own `/goal`. */
  private readonly goals = new WeakMap<Query, ClaudeGoalWatch>()

  private goalWatch(query: Query): ClaudeGoalWatch {
    let watch = this.goals.get(query)
    if (!watch) this.goals.set(query, (watch = { rounds: 0, quiet: 0 }))
    return watch
  }

  /**
   * Claude Code's own `/goal` loop for the session's running process: sent as the command itself, read back from the
   * messages Claude Code writes. Only a release known to run `/goal` through the SDK gets one.
   */
  goalDriver(id: string): GoalDriver | null {
    const live = this.host.live.get(id)
    if (!live) return null
    const watch = this.goalWatch(live.query)
    if (!claudeHasGoals(watch.version)) return null
    const current = () => this.host.live.get(id)?.query === live.query
    return {
      provider: 'claude-code',
      process: live.query,
      control: {
        set: async ({ objective, active }) => {
          if (!active) return
          if (!current()) throw new Error('Claude Code is not running.')
          watch.arming = true
          live.input.push(`/goal ${objective}`)
          this.host.setState(id, 'running')
        },
        clear: async () => {
          if (!watch.condition || !current()) return
          watch.quiet++
          live.input.push('/goal clear')
        },
      },
      stop: async () => {
        if (current()) await live.query.interrupt()
      },
    }
  }

  /**
   * Reads what a message says about Claude Code's `/goal` and passes it on. True when the message is Ramu's own goal
   * bookkeeping, which leaves nothing in the thread: the command's output, or the whole turn of a `/goal clear`.
   */
  private goalMessage(id: string, query: Query, msg: SDKMessage): boolean {
    const watch = this.goalWatch(query)
    const wire = msg as SDKMessage & { claude_code_version?: string }
    if (msg.type === 'system' && msg.subtype === 'init') {
      if (wire.claude_code_version) watch.version = wire.claude_code_version
      if (watch.quiet > 0) {
        watch.quiet--
        watch.quietTurn = true
        return true
      }
      return false
    }
    if (msg.type === 'result') {
      if (watch.quietTurn) {
        watch.quietTurn = false
        return true
      }
      if (watch.arming) {
        watch.arming = false
        // Claude Code did not confirm the goal: this release does not take `/goal` this way, so Ramu's loop drives.
        if (!watch.condition) {
          this.host.nativeUnavailable(id, query)
          return false
        }
      }
      // Still set when the turn ends: a met condition clears itself as the turn ends, a failure pauses it.
      if (watch.condition) {
        const condition = watch.condition
        const met = msg.subtype === 'success' && !msg.is_error
        if (met) watch.condition = undefined
        this.host.nativeReport(id, query, {
          objective: condition,
          status: met ? 'complete' : 'paused',
          rounds: watch.rounds,
          ...(met ? {} : { reason: msg.subtype }),
        })
      }
      return false
    }
    const signal = claudeGoalSignal(msg)
    if (!signal) return watch.quietTurn === true
    if (signal.kind === 'set') {
      watch.condition = signal.condition
      watch.rounds = 0
      this.host.nativeReport(id, query, { objective: signal.condition, status: 'active', rounds: 0 })
    } else if (signal.kind === 'cleared') {
      watch.condition = undefined
      this.host.nativeReport(id, query, null)
    } else if (signal.kind === 'unmet') {
      watch.condition ??= signal.condition
      watch.rounds++
      this.host.nativeReport(id, query, {
        objective: watch.condition,
        status: 'active',
        rounds: watch.rounds,
        reason: signal.reason,
      })
    } else if (signal.kind === 'active') {
      watch.condition = signal.condition
      watch.rounds = signal.rounds
      this.host.nativeReport(id, query, {
        objective: signal.condition,
        status: 'active',
        rounds: signal.rounds,
        ...(signal.reason ? { reason: signal.reason } : {}),
      })
    }
    return true
  }

  constructor(
    private readonly host: ClaudeStreamPumpHost,
    private readonly db: Db,
  ) {}

  /** Agent tool calls in flight, by session and tool use id: what the main agent asked for, so the task it starts gets a name. */
  readonly agentCalls = new Map<
    string,
    Map<string, { name?: string; description?: string; prompt?: string; subagentType?: string; model?: string }>
  >()

  /** The model each sub-agent was last recorded on, by session and agent, so its replies update it only on a change. */
  private readonly agentModels = new Map<string, string>()

  /**
   * The task each sub-agent call started, by session and call, or null while none has. A sub-agent's every streamed
   * token names only its call, and finding the task from the thread's recorded tasks each time took half the service's
   * time while sub-agents wrote. A task is tied to its call only by `task_started`, read here, which sets the entry.
   */
  private readonly callTasks = new Map<string, string | null>()

  async pump(id: string, query: Query): Promise<void> {
    const textStream = new ClaudeTextStream()
    const partials = new Map<string, Extract<AgentEvent, { kind: 'text' | 'thinking' }>>()
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (this.host.live.get(id)?.query === query) for (const event of partials.values()) this.host.record(id, event)
      partials.clear()
    }
    const streamText = (event: Extract<AgentEvent, { kind: 'text' | 'thinking' }>) => {
      partials.set(event.messageId!, event)
      // Keep token bursts from causing a database write and renderer update per token.
      timer ??= setTimeout(flush, 50)
    }
    const slice = streamShare(id, { subAgent: !!this.host.get(id).parentId })
    try {
      for await (const msg of query) {
        const turn = slice.share()
        if (turn) await turn
        if (this.host.live.get(id)?.query !== query) return
        if (msg.type !== 'stream_event') flush()
        const wire = msg as SDKMessage & {
          rate_limit_info?: { status?: string; isUsingOverage?: boolean }
          api_error?: string
        }
        if (wire.type === 'rate_limit_event' && wire.rate_limit_info) {
          const account = this.host.get(id).settings.accountId ?? 'default'
          const readings = claudeReadings(
            wire.rate_limit_info as ClaudeRateLimitInfo,
            this.host.usage()?.list({ 'claude-code': account }),
          ).map((reading) => (account === 'default' ? reading : { ...reading, accountId: account }))
          if (readings.length) this.host.usage()?.update(readings)
        }
        if (wire.type === 'rate_limit_event' && wire.rate_limit_info?.status === 'rejected') continue
        const limit =
          wire.api_error === 'usage_limit_reached'
            ? ({ confidence: 'high' } as const)
            : msg.type === 'result' && msg.is_error
              ? classifyLimit(msg, { provider: 'claude-code', channel: 'error' })
              : null
        // A turn that ended on a dropped connection waits and is tried again, as one that threw does.
        if (!limit && msg.type === 'result' && msg.is_error && isConnectionError(resultText(msg))) {
          this.handle(id, msg, textStream, streamText)
          const text = resultText(msg)
          queueMicrotask(() => this.host.fail(id, new Error(text)))
          return
        }
        if (limit) {
          this.host.record(id, {
            kind: 'error',
            message:
              limit.confidence === 'high' ? 'Claude usage limit reached.' : 'Claude may have reached a usage limit.',
          })
          // Queue after this pump exits so teardown never waits on itself.
          queueMicrotask(() => void this.host.fallback(id, limit.confidence))
          return
        }
        if (this.goalMessage(id, query, msg)) continue
        this.handle(id, msg, textStream, streamText)
      }
      if (this.host.live.get(id)?.query === query) {
        flush()
        this.host.settleTasks(id)
        this.host.live.delete(id)
        // A finished turn stays idle when its process closes. One that closes mid-turn was not stopped by anyone (a
        // stop detaches the query first): the process was lost. `fail` leaves the service's own shutdown to recovery.
        if (['starting', 'running', 'needs-input'].includes(this.host.get(id).state))
          this.host.fail(id, new Error('Claude Code ended before the turn finished.'))
      }
    } catch (err) {
      if (this.host.live.get(id)?.query !== query) return // stopped or replaced
      flush()
      this.host.live.delete(id)
      const limit = classifyLimit(err, { provider: 'claude-code', channel: 'error' })
      if (limit) queueMicrotask(() => void this.host.fallback(id, limit.confidence))
      else this.host.fail(id, err)
    } finally {
      flush()
    }
  }

  private handle(
    id: string,
    msg: SDKMessage,
    textStream: ClaudeTextStream,
    streamText: (event: Extract<AgentEvent, { kind: 'text' | 'thinking' }>) => void,
  ): void {
    switch (msg.type) {
      case 'stream_event': {
        const block = textStream.partial(msg)
        if (block) {
          const agentId = msg.parent_tool_use_id ? this.claudeAgentId(id, msg) : undefined
          streamText(
            block.kind === 'thinking'
              ? { kind: 'thinking', text: block.text, messageId: block.messageId, ...(agentId ? { agentId } : {}) }
              : {
                  kind: 'text',
                  text: block.text,
                  messageId: block.messageId,
                  nativeMessageId: block.nativeMessageId,
                  ...(agentId ? { agentId } : {}),
                },
          )
        }
        return
      }
      case 'system':
        if (msg.subtype === 'status' && msg.status === 'compacting') {
          const context = this.host.context(id)
          this.host.record(id, {
            kind: 'compaction',
            state: 'started',
            ...(context ? { beforeTokens: context.used, contextWindow: context.max } : {}),
          })
        } else if (msg.subtype === 'status' && msg.compact_result === 'failed')
          this.host.record(id, { kind: 'compaction', state: 'failed' })
        else if (msg.subtype === 'compact_boundary') {
          const context = this.host.context(id)
          const event: Extract<AgentEvent, { kind: 'compaction' }> = {
            kind: 'compaction',
            state: 'completed',
            compactionId: msg.uuid,
            beforeTokens: msg.compact_metadata.pre_tokens,
            afterTokens: msg.compact_metadata.post_tokens,
            ...(context ? { contextWindow: context.max } : {}),
          }
          this.host.record(id, event)
          const query = this.host.live.get(id)?.query
          // Some SDK versions omit post_tokens. Read the provider's context at the boundary.
          if (event.afterTokens === undefined && query)
            void query
              .getContextUsage?.({ detail: 'summary' })
              .then((usage) => {
                if (this.host.live.get(id)?.query !== query) return
                this.host.setContext(id, usage.totalTokens, usage.maxTokens)
                this.host.record(id, { ...event, afterTokens: usage.totalTokens, contextWindow: usage.maxTokens })
              })
              .catch(() => {})
          else if (event.afterTokens !== undefined && context) this.host.setContext(id, event.afterTokens, context.max)
        }
        this.handleTask(id, msg)
        if (msg.subtype === 'init') {
          this.db.prepare('UPDATE agent_sessions SET provider_session_id = ? WHERE id = ?').run(msg.session_id, id)
          this.host.record(id, {
            kind: 'init',
            provider: 'claude-code',
            model: msg.model,
            cwd: msg.cwd,
            providerSessionId: msg.session_id,
            mcpServers: mcpServerDetails(msg.mcp_servers ?? []),
          })
          this.host.setState(id, 'running')
        }
        return
      case 'assistant': {
        if (!msg.parent_tool_use_id) this.host.noteRequest(id, msg.message.usage?.cache_creation)
        const replacements = textStream.complete(msg)
        // Sub-agent output is kept, marked with its agent, for that agent's own transcript.
        const agentId = msg.parent_tool_use_id ? this.claudeAgentId(id, msg) : undefined
        const tag = agentId ? { agentId } : {}
        if (agentId) this.noteAgentModel(id, agentId, msg.message.model)
        for (const [index, block] of msg.message.content.entries()) {
          if (block.type === 'text' && block.text.trim())
            this.host.record(
              id,
              {
                kind: 'text',
                text: block.text,
                ...(msg.message.id ? { nativeMessageId: msg.message.id } : {}),
                ...(msg.uuid ? { messageId: `claude:${msg.uuid}:${index}` } : {}),
                ...tag,
              },
              replacements.get(index),
            )
          else if (['image', 'audio', 'resource', 'resource_link'].includes((block as { type: string }).type))
            this.host.record(id, {
              kind: 'content',
              content: agentContent(block),
              messageId: `claude:${msg.uuid}:${index}`,
              ...tag,
            })
          else if (
            (block as { type: string }).type === 'thinking' &&
            (block as { thinking?: string }).thinking?.trim()
          ) {
            this.host.record(
              id,
              {
                kind: 'thinking',
                text: (block as { thinking: string }).thinking.trim(),
                messageId: `claude:${msg.uuid}:${index}`,
                ...tag,
              },
              replacements.get(index),
            )
          } else if (
            (block as { type: string }).type === 'server_tool_use' ||
            (block as { type: string }).type === 'mcp_tool_use'
          ) {
            const call = serverToolUse(block as unknown as Record<string, unknown>)
            if (call) this.host.record(id, { kind: 'tool-use', ...call })
          } else if (/_tool_result$/.test((block as { type: string }).type)) {
            const result = serverToolResult(block as unknown as Record<string, unknown>)
            if (result) this.host.record(id, { kind: 'tool-result', ...result })
          } else if (block.type === 'tool_use') {
            const input = block.input as Record<string, unknown>
            if (block.name === 'Agent' || block.name === 'Task') {
              const calls = this.agentCalls.get(id) ?? new Map()
              calls.set(block.id, {
                name: str(input.name),
                description: str(input.description),
                prompt: str(input.prompt),
                subagentType: str(input.subagent_type),
                // A family (`sonnet`) or a full id; `inherit` says only that it runs on the thread's model.
                model: str(input.model) === 'inherit' ? undefined : str(input.model),
              })
              this.agentCalls.set(id, calls)
            }
            this.host.record(id, {
              kind: 'tool-use',
              toolUseId: block.id,
              name: block.name,
              summary: summarizeInput(input),
              title: toolDescription(input),
              input: toolInput(input),
              ...tag,
            })
          }
        }
        return
      }
      case 'user': {
        const agentId = msg.parent_tool_use_id ? this.claudeAgentId(id, msg) : undefined
        const content = msg.message.content
        if (typeof content === 'string') return
        for (const block of content) {
          if (block.type === 'tool_result') {
            this.host.record(id, {
              kind: 'tool-result',
              toolUseId: block.tool_use_id,
              isError: Boolean(block.is_error),
              summary: summarizeToolResult(block.content, Boolean(block.is_error)),
              ...(block.content ? { content: agentContent(block.content) } : {}),
              ...(agentId ? { agentId } : {}),
            })
          }
        }
        return
      }
      case 'result': {
        textStream.finishMainTurn()
        // Claude reports what its process has cost so far; the turn cost what it added since the last result.
        const query = this.host.live.get(id)?.query
        const total = typeof msg.total_cost_usd === 'number' ? msg.total_cost_usd : null
        const before = (query && this.costSoFar.get(query)) ?? 0
        if (query && total !== null) this.costSoFar.set(query, total)
        const { result, state } = this.host.turnResult(id, {
          kind: 'result',
          isError: msg.is_error,
          text: msg.subtype === 'success' ? msg.result : msg.subtype,
          costUsd: total === null ? null : Math.max(0, total - before),
          turnCost: true,
          ...claudeTokens(msg.usage),
          ...claudeTurnModel(msg.modelUsage, this.host.get(id).settings.model),
          accountId: this.host.get(id).settings.accountId ?? 'default',
        })
        this.host.record(id, result)
        const current = this.host.live.get(id)?.query
        if (current) this.host.refreshContext(id, current)
        // The agent's claim that it finished; checks and review decide readiness.
        this.host.setState(id, state)
        return
      }
      default:
        return
    }
  }

  /** Claude's task lifecycle messages: sub-agents and background commands, which may outlive the turn. */
  private claudeAgentId(id: string, msg: { parent_tool_use_id: string | null }): string {
    const tagged = msg as { agent_id?: string }
    if (tagged.agent_id) return tagged.agent_id
    const key = `${id}\0${msg.parent_tool_use_id}`
    let task = this.callTasks.get(key)
    if (task === undefined) {
      task =
        latestTasks(this.host.eventsOfKinds(id, ['agent'])).find((task) => task.toolUseId === msg.parent_tool_use_id)
          ?.agentId ?? null
      this.noteCallTask(key, task)
    }
    return task ?? subagentOf(msg)
  }

  private noteCallTask(key: string, task: string | null): void {
    this.callTasks.delete(key)
    this.callTasks.set(key, task)
    if (this.callTasks.size > MAX_CALL_TASKS) this.callTasks.delete(this.callTasks.keys().next().value!)
  }

  /**
   * A sub-agent's replies name the model that wrote them, which is what it runs on even when the Agent call named
   * none or only a family. Only a sub-agent already recorded is updated, so a stray reply starts no helper row.
   */
  private noteAgentModel(id: string, agentId: string, model: unknown): void {
    // Claude Code marks replies it wrote itself, such as an API error, as `<synthetic>`.
    if (typeof model !== 'string' || !model || model.startsWith('<')) return
    const key = `${id}:${agentId}`
    if (this.agentModels.get(key) === model) return
    if (!latestTasks(this.host.eventsOfKinds(id, ['agent'])).some((task) => task.agentId === agentId)) return
    this.agentModels.set(key, model)
    this.host.updateTask(id, agentId, { model })
  }

  private handleTask(id: string, msg: SDKMessage): void {
    const m = msg as unknown as Record<string, any>
    if (m.type !== 'system' || typeof m.task_id !== 'string') return
    const agentId: string = m.task_id
    const usage = m.usage
      ? { tokens: m.usage.total_tokens, toolUses: m.usage.tool_uses, durationMs: m.usage.duration_ms }
      : {}
    if (m.subtype === 'task_started') {
      if (m.tool_use_id) this.noteCallTask(`${id}\0${m.tool_use_id}`, agentId)
      const call = m.tool_use_id ? this.agentCalls.get(id)?.get(m.tool_use_id) : undefined
      const agent = m.task_type === undefined || m.task_type === 'local_agent' || m.task_type === 'remote_agent'
      this.host.updateTask(id, agentId, {
        toolUseId: m.tool_use_id,
        name: m.description || call?.description || (agent ? 'Agent' : 'Background task'),
        agentType: m.subagent_type ?? call?.subagentType,
        ...(agent && call?.model ? { model: call.model } : {}),
        taskType: m.task_type,
        status: 'running',
        background: !!m.is_backgrounded,
        prompt: m.prompt ?? call?.prompt,
        startedAt: Date.now(),
        address: call?.name ?? agentId,
        canStop: true,
        canMessage: agent,
        recovered: false,
        recoveryError: '',
      })
    } else if (m.subtype === 'task_progress') {
      this.host.updateTask(id, agentId, { summary: m.summary, ...usage })
    } else if (m.subtype === 'task_updated') {
      const patch = m.patch ?? {}
      const status: AgentTaskStatus | undefined =
        patch.status === 'completed'
          ? 'completed'
          : patch.status === 'failed'
            ? 'failed'
            : patch.status === 'killed'
              ? 'stopped'
              : patch.status
                ? 'running'
                : undefined
      this.host.updateTask(id, agentId, {
        status,
        name: patch.description,
        background: patch.is_backgrounded,
        error: patch.error,
        endedAt: patch.end_time,
      })
    } else if (m.subtype === 'task_notification') {
      const status: AgentTaskStatus =
        m.status === 'completed' ? 'completed' : m.status === 'failed' ? 'failed' : 'stopped'
      // A report handed back with SubagentHandback arrives as the sub-agent's own call; the summary only points at it.
      // Without that call it is cleared, so its last progress line does not read as its result.
      const summary = isHandbackNote(m.summary)
        ? (handbackReport(this.host.eventsOfKinds(id, ['tool-use']), agentId) ?? '')
        : m.summary || undefined
      this.agentModels.delete(`${id}:${agentId}`)
      this.host.updateTask(id, agentId, { status, summary, endedAt: Date.now(), ...usage })
    }
  }
}

/**
 * The model a Claude turn ran on: the one it spent most on when Claude Code reports each model's share (a turn may hand
 * work to a smaller model), else the thread's chosen model; nothing when that is the provider's default.
 */
export function claudeTurnModel(
  usage: Record<string, { costUSD?: number | null }> | undefined | null,
  chosen: string,
): { model?: string } {
  const top = Object.entries(usage ?? {}).sort(([, a], [, b]) => (b.costUSD ?? 0) - (a.costUSD ?? 0))[0]?.[0]
  const model = top || chosen
  return model ? { model } : {}
}

/** A Claude turn's tokens: everything it read, cached or not, and what it wrote. */
export function claudeTokens(
  usage:
    | {
        input_tokens?: number | null
        output_tokens?: number | null
        cache_read_input_tokens?: number | null
        cache_creation_input_tokens?: number | null
      }
    | undefined,
): { tokens?: TurnTokens } {
  if (!usage || typeof usage.input_tokens !== 'number' || typeof usage.output_tokens !== 'number') return {}
  const cacheRead = usage.cache_read_input_tokens ?? 0
  const cacheWrite = usage.cache_creation_input_tokens ?? 0
  return {
    tokens: { input: usage.input_tokens + cacheRead + cacheWrite, output: usage.output_tokens, cacheRead, cacheWrite },
  }
}

/** What a failed result says went wrong: its text on success-shaped errors, else the errors it lists. */
function resultText(msg: Extract<SDKMessage, { type: 'result' }>): string {
  if (msg.subtype === 'success') return msg.result
  return 'errors' in msg && Array.isArray(msg.errors) ? msg.errors.join('\n') || msg.subtype : msg.subtype
}
