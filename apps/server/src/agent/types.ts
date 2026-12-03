import type { Options, PermissionResult, Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { AdviceStatus, AgentProvider, AgentTaskStatus } from '@ramu/shared/types'
import type { Isolation } from '../workspace/isolation'
import type { InputQueue } from './inputQueue'

/** Starts one Claude Agent SDK query; replaced in tests. */
export type QueryFn = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query

/** A sub-agent chat running on behalf of a parent chat. */
export interface ChildRun {
  parentId: string
  name: string
  type?: string
  prompt: string
  /** Waiting for the result as a tool result; otherwise it is reported with a message. */
  waiter?: (result: SubagentResult) => void
  report: boolean
  /** A question to the parent that is waiting for its answer. */
  asking?: (answer: string) => void
  settled: boolean
  promptSeen: boolean
  isolation?: Isolation
  /** A read-only custom agent: it never writes, so it never counts as another writer in the checkout. */
  readOnly?: boolean
  lastText: string
  toolUses: number
  /** The calls counted in `toolUses`, read from the parent's transcript once. */
  seenTools?: Set<string>
  startedAt: number
  /** The shape its result must have; see `helperResults.ts`. */
  returns?: import('./helperResults').ResultSchema
  /** Its result did not match and it was asked once to fix it; the report it gave before that request. */
  fixing?: { report: string; error: string; sending: boolean }
  /** Reports of its own helpers on their way to it: it is not done until they have started its next turn. */
  incoming?: number
}
export interface SubagentInput {
  description: string
  prompt: string
  type?: string
  background?: boolean
  name?: string
  /** The person chose the model, so routing and automatic selection are skipped. */
  settings?: import('@ramu/shared/types').AgentSettings
  /** The custom agent this helper runs: its instructions lead the prompt and read-only narrows its access. */
  custom?: import('@ramu/shared/customAgents').CustomAgent
  /** A model handle the agent asked for, such as `opus-5.5`; resolved to settings before the start. */
  model?: string
  /** Abilities the helper's whole job needs; it starts on a provider that has every one of them. */
  needs?: import('@ramu/shared/providers/abilities').Ability[]
  /** `worktree` gives it its own copy of the checkout; `shared` keeps it in the thread's unless another writer is there. */
  isolation?: 'shared' | 'worktree'
  role?: import('@ramu/shared/chat/helperRoles').HelperRole
  /** Ramu started this custom agent on its own, and why; its card says so. */
  startedBy?: import('@ramu/shared/customAgents').CustomAgentTrigger
  /** Repeating a call with the same id returns the first call's result instead of starting a second helper. */
  requestId?: string
  /** The JSON Schema its result must match; it then ends with a JSON object that Ramu checks and hands back as `result`. */
  returns?: import('./helperResults').ResultSchema
}
export interface SubagentResult {
  agentId: string
  name: string
  status: AgentTaskStatus
  report: string
  provider: AgentProvider
  model: string
  /** What the caller should do now, for a result that is not the final report. */
  next?: string
  /** The helper's result, checked against the `returns` schema it was started with. */
  result?: Record<string, unknown>
  /** Why there is no `result` although `returns` asked for one. */
  resultError?: string
}

export interface AdviceRequest {
  sessionId: string
  status: AdviceStatus
  /** Tool calls currently waiting; advice that was waited for is not delivered again as a message. */
  waiters: number
  abort: AbortController
  done: Promise<void>
}

/** A permission or question the user has not answered yet. */
export interface PendingRequest {
  kind: 'permission' | 'question'
  input: Record<string, unknown>
  resolve: (r: PermissionResult) => void
}

/** The live Claude SDK query behind a chat. */
export interface LiveSession {
  query: Query
  input: InputQueue
  abort: AbortController
  pending: Map<string, PendingRequest>
  done?: Promise<void>
}
