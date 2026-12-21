import type { Options, PermissionResult, Query, SDKUserMessage, SpareProcess } from '@anthropic-ai/claude-agent-sdk'
import type { InputQueue } from './inputQueue'

/** Starts one Claude Agent SDK query; replaced in tests. */
export type QueryFn = (params: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query

/** Starts a parked Claude Code process for a session not known yet (the SDK's `prewarm`); replaced in tests. */
export type PrewarmFn = (options: Options) => Promise<SpareProcess>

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
  /** Claude Code's plugins changed since this process read them; it reads them again before its next turn. */
  pluginsChanged?: boolean
}
