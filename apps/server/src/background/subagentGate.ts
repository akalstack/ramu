import type { SubagentHold, SubagentMode } from '@ramu/shared/subagents'
import type { AgentSettings } from '@ramu/shared/types'

/** Subagents and helpers one thread may run at once while the host or its plan is short. Never less: one always starts. */
export const SCARCE_SUBAGENTS = 1
/** From this share of the login's fullest usage window its plan counts as nearly used up. */
export const PLAN_NEARLY_USED_PERCENT = 90
/** A call let through counts as running this long, until its subagent is reported or the call ends. */
const STARTING_MS = 60_000
/**
 * A subagent the provider shows before it asks for it counts only once let through, or after this long: of two asked
 * for together the first must see none, or both would be refused.
 */
const SETTLING_MS = 5_000
/** The thread says why subagents are held once in this time, not at every try. */
const TOLD_MS = 10 * 60_000

/** What the gate reads about the host and a thread. */
export interface SubagentSources {
  mode(): SubagentMode
  /** Whether the person asked for subagents in this session, or a brief passes such a request on. */
  asked(sessionId: string): boolean
  /** The native subagents running in the thread, by the call that started each. */
  native(taskId: string): readonly { callId: string; startedAt: number }[]
  /** The thread's Ramu helpers at work. */
  helpers(taskId: string): number
  lowMemory(): boolean
  /** How full the login these settings run on is, in percent; null when nothing is known. */
  planUsed(settings: AgentSettings): number | null
  /** Whether another helper would go past the host's limit of agents. */
  full(): boolean
  /** Shows the thread's line saying why. */
  held(sessionId: string, why: SubagentHold): void
}

export interface SubagentAsk {
  taskId: string
  sessionId: string
  /** What the subagent would run on. */
  settings: AgentSettings
  /** The tool call that starts it, when the provider names it. */
  callId?: string
  /** A thread of its own that Ramu starts, rather than the provider's subagent inside the caller's process. */
  helper?: boolean
  /** It starts several agents at once (Claude's Workflow, an Antigravity batch), which cannot be kept to one. */
  many?: boolean
}

export const SUBAGENTS_OFF =
  'Subagents are off in Settings › Running in background › Subagents. Do this work yourself. If a skill or command needs one, tell the person it cannot run until they turn Subagents on.'
export const SUBAGENTS_NOT_ASKED =
  'Subagents is set to Only when I ask, and neither the person nor your brief asked for one. Do this work yourself.'

const SHORT: Record<SubagentHold, string> = {
  memory: 'This host is low on memory',
  plan: "This login's plan is almost used up",
  room: 'As many agents run on this host as may',
}

const refusal = (why: SubagentHold, many: boolean) =>
  many
    ? `${SHORT[why]}, so this thread may run one subagent at a time and nothing that starts several. Do the work yourself or start single subagents one after another.`
    : `${SHORT[why]}, so this thread may run one subagent at a time and one is already working. Do this work yourself, or start it when that one ends.`

/**
 * Decides whether a thread may start another subagent or helper: by the person's setting, then by what the host and the
 * plan have left. How many run is otherwise the provider's choice. A refused start is answered at once with the reason
 * rather than held, so a parent never sits in a call that waits for its own helper to end.
 */
export class SubagentGate {
  /** Calls let through whose subagent does not show as running yet. */
  private readonly starting = new Map<string, { taskId: string; at: number }>()
  /** Calls let through, kept while their subagent runs. */
  private readonly admitted = new Set<string>()
  private readonly told = new Map<string, { why: SubagentHold; at: number }>()

  constructor(
    private readonly sources: SubagentSources,
    private readonly now: () => number = Date.now,
  ) {}

  mode(): SubagentMode {
    return this.sources.mode()
  }

  /** Why the setting keeps this session from starting any subagent, or null when it may. `prompt` is being sent now. */
  denied(sessionId: string, prompt?: boolean | null): string | null {
    const mode = this.sources.mode()
    if (mode === 'off') return SUBAGENTS_OFF
    if (mode === 'asked' && !(prompt ?? this.sources.asked(sessionId))) return SUBAGENTS_NOT_ASKED
    return null
  }

  /** What is short for a subagent on these settings, or null while the provider decides by itself. */
  short(settings: AgentSettings, helper = false): SubagentHold | null {
    if (this.sources.lowMemory()) return 'memory'
    if ((this.sources.planUsed(settings) ?? 0) >= PLAN_NEARLY_USED_PERCENT) return 'plan'
    return helper && this.sources.full() ? 'room' : null
  }

  /** The thread's subagents and helpers running or just let through, without the call that asks. */
  running(taskId: string, asking?: string): number {
    const now = this.now()
    const native = this.sources.native(taskId)
    let count = this.sources.helpers(taskId)
    for (const { callId, startedAt } of native)
      if (callId !== asking && (this.admitted.has(callId) || now - startedAt >= SETTLING_MS)) count += 1
    for (const [callId, entry] of this.starting) {
      if (now - entry.at >= STARTING_MS) this.starting.delete(callId)
      else if (entry.taskId === taskId && callId !== asking && !native.some((agent) => agent.callId === callId))
        count += 1
    }
    return count
  }

  /** Lets a subagent start and counts it from now, or says why not. */
  admit(ask: SubagentAsk): { why?: SubagentHold; reason: string } | null {
    const denied = this.denied(ask.sessionId)
    if (denied) return { reason: denied }
    const why = this.short(ask.settings, ask.helper)
    if (why && (ask.many || this.running(ask.taskId, ask.callId) >= SCARCE_SUBAGENTS))
      return { why, reason: this.hold(ask.sessionId, why, ask.many) }
    if (ask.callId) {
      this.starting.set(ask.callId, { taskId: ask.taskId, at: this.now() })
      this.admitted.add(ask.callId)
    }
    return null
  }

  /** Tells the person why another subagent is held, once in a while, and returns the reason for the agent. */
  hold(sessionId: string, why: SubagentHold, many = false): string {
    const told = this.told.get(sessionId)
    if (told?.why !== why || this.now() - told.at >= TOLD_MS) {
      this.told.set(sessionId, { why, at: this.now() })
      this.sources.held(sessionId, why)
    }
    return refusal(why, many)
  }

  /** The call ended: a subagent it left running in the background counts by itself from here. */
  ended(callId: string): void {
    this.starting.delete(callId)
  }

  /** The subagent, or the process it ran in, is gone. */
  gone(callId: string): void {
    this.starting.delete(callId)
    this.admitted.delete(callId)
  }

  /** The thread's process stopped: nothing it was starting will come. */
  left(taskId: string): void {
    for (const [callId, entry] of this.starting) if (entry.taskId === taskId) this.gone(callId)
  }
}
