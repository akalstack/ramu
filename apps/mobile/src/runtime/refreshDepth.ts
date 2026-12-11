import type { AgentEvent, AgentSessionState } from '@ramu/shared/types'

/**
 * How much of a host a refresh re-reads. `true` reads every held transcript (a reconnect); `false` only the lists.
 * `'live'` adds the threads that can have changed without the phone seeing it, and a set adds just those tasks.
 */
export type RefreshDepth = boolean | 'live' | ReadonlySet<string>

/**
 * Whether a refresh keeps the repositories it already has for each project: they change only when someone adds or
 * removes one, which the host announces and a reconnect reads. Opening a thread asked for every project's first.
 */
export const keepsRepositories = (depth: RefreshDepth): boolean => typeof depth !== 'boolean'

/** A refresh for threads' own rows changing: the thread list again, each project keeping its repositories. */
export const THREAD_ROWS: RefreshDepth = new Set<string>()

const WORKING: readonly (AgentSessionState | undefined)[] = ['starting', 'running', 'needs-input']

/** Whether a thread the phone already holds must read its transcript in this refresh. */
export function readsTranscript(
  depth: RefreshDepth,
  thread: {
    taskId: string
    /** The state the host reports now, and the one the phone last saw. */
    state: AgentSessionState | undefined
    knownState: AgentSessionState | undefined
    /** A sent message on this thread still waits to appear in its transcript. */
    awaitingDelivery: boolean
  },
): boolean {
  if (typeof depth === 'boolean') return depth
  if (depth !== 'live') return depth.has(thread.taskId)
  // Every other thread reaches the phone in brief, so its state events already say when it needs reading.
  return thread.awaitingDelivery || thread.state !== thread.knownState || WORKING.includes(thread.state)
}

/** A thread that is not open shows only a summary, which need not follow its every step. */
const HIDDEN_REBUILD_MS = 2_000

/** What its row, Needs you or the Live Activity must show at once even so: a request for the person, or its end. */
const PROMPT_KINDS: ReadonlySet<AgentEvent['kind']> = new Set([
  'state',
  'result',
  'error',
  'question',
  'question-state',
  'permission-request',
  'request-resolved',
  'elicitation',
  'secret-request',
])

/**
 * How long a transcript rebuild waits: on a slow phone, long enough that rebuilding never takes most of its time, and
 * for a thread that is not open, longer still.
 */
export function rebuildDelay(lastBuildMs: number, shown: boolean, kind?: AgentEvent['kind']): number {
  const delay = Math.min(500, Math.max(50, lastBuildMs * 4))
  return shown || !kind || PROMPT_KINDS.has(kind) ? delay : HIDDEN_REBUILD_MS
}
