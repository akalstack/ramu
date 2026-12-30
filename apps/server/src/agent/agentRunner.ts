import type {
  AgentEvent,
  AgentMcpStatus,
  AgentProvider,
  ElicitationAction,
  AgentScope,
  AgentSettings,
  Attachment,
  McpConnection,
} from '@ramu/shared/types'
import type { SelectionTransition } from '../providers/selectionTransition'

/** The provider cannot continue the saved session (no resume support, or it no longer has it). The chat goes on from its transcript. */
export class ResumeUnavailable extends Error {}

/** The folder a thread works in is not on disk, so no provider can start there. Said before one fails in its own words. */
export class FolderGone extends Error {
  constructor(folder: string) {
    super(
      `The folder this thread works in is gone: ${folder}. Put it back where it was and send your message again, or continue in a new thread.`,
    )
  }
}

/**
 * Another client holds the saved session (the Codex app or CLI has the same conversation open). Starting a new one
 * would quietly split the conversation, so the thread says so and waits for the person instead.
 */
export class SessionInUse extends Error {}

/**
 * `steer` found no running turn to take the message: the turn ended first. The message stays in the queue and starts
 * the next turn, so it is neither lost nor sent twice.
 */
export class TurnEnded extends Error {
  constructor() {
    super('The turn ended before the message reached it.')
  }
}

/** What a provider's own /goal loop reports about its goal; null when it has none. */
export interface NativeGoalReport {
  objective: string
  /** `limited`: the provider stopped at its token budget; `usage`: at a usage limit. */
  status: 'active' | 'paused' | 'blocked' | 'complete' | 'limited' | 'usage'
  /** Rounds its loop ran, when the provider counts them. */
  rounds?: number
  tokens?: number
  seconds?: number
  reason?: string
}

/** A provider's own /goal loop, as Ramu drives it. Ramu keeps the goal record and decides when it is done. */
export interface NativeGoalControl {
  /**
   * Gives the provider the goal. `active` starts its loop, which runs a turn of its own; `paused` only records it, so
   * Ramu's own first turn runs with the thread's settings. A provider without a paused state ignores a paused set.
   */
  set(goal: { objective: string; active: boolean; tokenBudget: number | null }): Promise<void>
  /** Ends the provider's goal, so its loop starts no more turns. Harmless when it has none. */
  clear(): Promise<void>
  /** Reports each change to the provider's goal, including one it had before Ramu asked (a resumed session). */
  onReport(listener: (report: NativeGoalReport | null) => void): void
}

export interface AgentRunner {
  /** The provider's own /goal loop, for a runtime whose loop Ramu can drive. */
  readonly goal?: NativeGoalControl
  /** Read-only preflight before stopping the process or changing the thread's saved settings. */
  planSettingsTransition?(settings: AgentSettings): SelectionTransition
  /** Whether `steer` accepts input during a turn. Runners without it are always queued. */
  readonly canSteer?: boolean
  /** Steering cancels the running turn instead of adding to it, so only the user's own messages may use it. */
  readonly steerInterrupts?: boolean
  mcpStatus?(): Promise<AgentMcpStatus>
  reconnectMcp?(name: string): Promise<void>
  signInMcp?(name: string): Promise<import('@ramu/shared/types').McpSignIn>
  /** Completes a sign-in from the address its page ended on, pasted on a device that could not return to the host. */
  finishMcpSignIn?(name: string, callbackUrl: string): Promise<void>
  reloadMcp?(): Promise<void>
  setTools?(connection: McpConnection): void
  /** Serves the runtime's client-terminal requests; given only to providers whose adapter enables `native.terminals`. */
  setTerminals?(host: import('../providers/acpTerminals').AcpTerminalHost): void
  /** Where the runner's heavy commands wait for room before it accepts them; see `CommandGate`. */
  setCommandGate?(gate: import('./commandGate').CommandGate): void
  /** What the person's Subagents setting and the host allow this process; absent where the provider gives no control. */
  setSubagents?(control: SubagentControl): void
  /** Tells Ramu which MCP server calls the agent judges itself in Auto; see `ConnectorCalls`. */
  setConnectorCalls?(calls: ConnectorCalls): void
  start(prompt: string, resume: string | null, attachments?: Attachment[]): Promise<void>
  send(prompt: string, attachments?: Attachment[]): Promise<void>
  steer(prompt: string, attachments?: Attachment[]): Promise<void>
  interrupt(): Promise<void>
  stop(): Promise<void>
  replyPermission(id: string, allow: boolean): void
  replyElicitation?(id: string, action: ElicitationAction, answers: Record<string, string>): void
  replyQuestion(id: string, answers: Record<string, string>): void
}
/**
 * Who decides a call to one of Ramu's MCP servers in Auto. An agent with its own reviewer judges each call before it
 * reaches Ramu, which then asks only for those the reviewer leaves to the person.
 */
export interface ConnectorCalls {
  /** Whether the agent running now judges these calls itself. Off until it says so. */
  setReviewed(reviewed: boolean): void
  /** The reviewer left this call to the person, so Ramu's card asks when it arrives. */
  escalate(tool: string, input: unknown): void
}

/** The same with what Ramu itself has to know about the tools those servers give an agent. */
export interface ConnectorTools extends ConnectorCalls {
  /** An agent process starts now, and reads the tools on offer once as it does. */
  launched(): void
  /** Whether other tools are on offer by now than the running agent read. */
  outdated(): boolean
}

/** How far a runner may let its provider start subagents. */
export interface SubagentControl {
  /** False leaves the provider's subagent tool out of this process. */
  offered: boolean
  /** The host or the plan was short when the process started, for a runtime whose limit is fixed then (Codex). */
  single: boolean
  /**
   * Asked where the provider asks before it starts one: null lets it start, else the reason it may not. `many` when the
   * call starts several at once.
   */
  admit(callId?: string, many?: boolean): string | null
}

export type AgentRunnerFactory = (
  scope: AgentScope,
  settings: AgentSettings,
  /** `usageLimit`: true when the failure is confidently a usage limit, 'low' when only a generic phrase matched. */
  emit: (event: AgentEvent, usageLimit?: boolean | 'low') => void,
  readOnly?: boolean,
  /** A title the provider chose for this conversation. Only runners that verifiably receive one call it; it is never recorded. */
  onTitle?: (title: string) => void,
) => AgentRunner

/**
 * How each provider runs a chat. A provider listed here runs through its runner; one that is not (Claude Code) uses the
 * Claude Agent SDK query loop. Adding a provider means writing one `AgentRunnerFactory` and listing it here.
 */
export type ProviderRunners = Partial<Record<AgentProvider, AgentRunnerFactory>>
