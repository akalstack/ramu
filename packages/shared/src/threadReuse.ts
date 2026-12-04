import type { AgentProvider } from './types/agent'

/**
 * Whether new work goes into a thread that already exists or starts a new one. One rule for everything that hands work
 * to threads without the person choosing (routine runs, reminders that check something, triggers, and later handoffs and
 * channel requests), so the same situation is always handled the same way.
 *
 * Reusing keeps what the thread already knows and, while the provider's prompt cache is warm, costs less; a new thread
 * starts clean and small. Reuse is right when the work continues the same subject, picks up unfinished work, or follows
 * so soon that the cache is still warm; otherwise a fresh thread avoids carrying old context into unrelated work.
 */
export type ThreadChoice = 'auto' | 'new' | 'same'

export interface ReuseCandidate {
  taskId: string
  /** `missing` for a deleted thread. */
  state: 'running' | 'resting' | 'needs-input' | 'failed' | 'done' | 'archived' | 'missing'
  provider: AgentProvider
  readOnly: boolean
  /** What the thread worked on (an issue, a pull request, a webhook subject), or null for a plain timed run. */
  subject: string | null
  /** Share of the context window in use, 0-100, when known. */
  contextPercent: number | null
  /** When its last turn ended or its last message arrived. */
  lastActivityAt: number
  /** When the provider's prompt cache for it runs out, when known. */
  cacheUntil: number | null
  /** Changes in its checkout that are not committed and pushed. */
  unsavedWork: boolean
}

export interface ReuseRequest {
  choice: ThreadChoice
  provider: AgentProvider
  readOnly: boolean
  subject: string | null
  now: number
}

export type ReuseDecision =
  | {
      reuse: true
      taskId: string
      /** The thread is busy: the work waits for its current turn. */ queue: boolean
      why: ReuseReason
    }
  | { reuse: false; why: ReuseReason }

export type ReuseReason =
  | 'asked-new'
  | 'asked-same'
  | 'none'
  | 'gone'
  | 'context-full'
  | 'other-provider'
  | 'access-differs'
  | 'failed'
  | 'same-subject'
  | 'busy'
  | 'unfinished'
  | 'cache-warm'
  | 'stale'

/** Past this share of its context window a thread starts compacting; new work then gets a new thread with a brief. */
export const REUSE_CONTEXT_PERCENT = 60
/** Unfinished work is picked up when it is this recent; older, a new thread starts from what is pushed. */
export const UNFINISHED_REUSE_MS = 24 * 60 * 60_000
/** Without a reported cache lifetime, a thread counts as warm this long after its last turn. */
export const DEFAULT_WARM_MS = 5 * 60_000

const closed = (state: ReuseCandidate['state']) => state === 'missing' || state === 'archived'

export function chooseThread(candidate: ReuseCandidate | null, request: ReuseRequest): ReuseDecision {
  const reuse = (why: ReuseReason): ReuseDecision => ({
    reuse: true,
    taskId: candidate!.taskId,
    queue: candidate!.state === 'running',
    why,
  })
  if (request.choice === 'new') return { reuse: false, why: 'asked-new' }
  if (!candidate) return { reuse: false, why: 'none' }
  if (closed(candidate.state)) return { reuse: false, why: 'gone' }
  if (request.choice === 'same') return reuse('asked-same')
  if (candidate.provider !== request.provider) return { reuse: false, why: 'other-provider' }
  if (candidate.readOnly !== request.readOnly) return { reuse: false, why: 'access-differs' }
  // A thread that failed may be stuck on what broke it, so new work gets a clean start.
  if (candidate.state === 'failed') return { reuse: false, why: 'failed' }
  if ((candidate.contextPercent ?? 0) >= REUSE_CONTEXT_PERCENT) return { reuse: false, why: 'context-full' }
  const sameSubject = request.subject !== null && candidate.subject === request.subject
  if (sameSubject) return reuse('same-subject')
  // Unrelated work never waits behind a busy thread, and never shares its session.
  if (candidate.state === 'running') return { reuse: false, why: 'busy' }
  const age = request.now - candidate.lastActivityAt
  if (
    (candidate.state === 'needs-input' || candidate.unsavedWork) &&
    age < UNFINISHED_REUSE_MS &&
    request.subject === null
  )
    return reuse('unfinished')
  // A different subject starts clean even while the cache is warm, so one issue's context never leaks into another's.
  if (request.subject !== null && candidate.subject !== null) return { reuse: false, why: 'stale' }
  if (request.now < (candidate.cacheUntil ?? candidate.lastActivityAt + DEFAULT_WARM_MS)) return reuse('cache-warm')
  return { reuse: false, why: 'stale' }
}
