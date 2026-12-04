import type { Options, PermissionResult, Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { AdviceStatus } from '@ramu/shared/types'
import type { InputQueue } from './inputQueue'

/** Starts one Claude Agent SDK query; replaced in tests. */
export type QueryFn = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query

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
