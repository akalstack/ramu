import type { AgentEvent, AgentSessionState, Task } from '@ramu/shared/types'
import { agentActivityLabel } from '@ramu/shared/chat/agentActivity'
import type { Chat } from './types'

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

/**
 * Whether the phone shows a thread working, or messages waiting in its queue to go out, while the host says it is at
 * rest (`state`). A queue the host paused, or whose messages are all held for editing, waits on purpose.
 */
export function showsStaleWork(
  known: Pick<Chat, 'status' | 'executionState' | 'queue' | 'queuePaused'>,
  state: AgentSessionState | undefined,
): boolean {
  if (state === undefined || WORKING.includes(state)) return false
  const waiting = !known.queuePaused && (known.queue ?? []).some((message) => !message.held)
  return known.status === 'running' || WORKING.includes(known.executionState) || waiting
}

/**
 * A thread whose transcript a refresh did not read: the live stream keeps its history and queue, and the host's list
 * gives the rest. Its status and state are the host's: kept from the phone, a running status whose idle the phone
 * missed stayed for good.
 */
export function listedThread(
  known: Chat,
  task: Task,
  fields: Pick<Chat, 'id' | 'sessionId' | 'projectId' | 'computerId'>,
): Chat {
  const state = task.executionState ?? known.executionState
  return {
    ...known,
    ...task,
    ...fields,
    taskId: task.id,
    status: task.status,
    executionState: state,
    activityLabel: state === known.executionState ? known.activityLabel : agentActivityLabel(state),
    provider: known.provider,
    model: known.model,
    effort: known.effort,
    settings: known.settings,
    preview: known.preview,
    lastReply: known.lastReply,
    items: known.items,
    queue: known.queue,
    goal: known.goal,
    branch: task.branch === undefined ? known.branch : (task.branch ?? ''),
  }
}

/**
 * How far a listed thread's transcript is, as one text to compare with the thread's own `readMark`. `app` is the app's
 * version, since another version may make other rows of the same transcript. When the thread last moved is part of it
 * because a changed message gives removed events' numbers out again. Undefined from a host that does not say.
 */
export const transcriptMark = (task: Pick<Task, 'mainSession' | 'lastActiveAt'>, app: string): string | undefined =>
  task.mainSession
    ? [app, task.mainSession.id, task.mainSession.cursor, task.mainSession.lastSeq, task.lastActiveAt].join(':')
    : undefined

/**
 * Whether the phone holds all a thread at rest has to show, so a refresh of any depth reads nothing of it. Reading
 * every thread again on each start and return took a phone hundreds of calls and megabytes for what it already had.
 */
export function holdsTranscript(
  known: Pick<Chat, 'readMark' | 'executionState' | 'items'>,
  mark: string | undefined,
  state: AgentSessionState | undefined,
): boolean {
  return (
    !!mark &&
    known.readMark === mark &&
    known.executionState === state &&
    !WORKING.includes(state) &&
    !!known.items.length
  )
}

/**
 * Whether a live event that arrived while a refresh read the host still applies once the read lands. One the read
 * transcript already holds is left out, but a change of state always applies: the host keeps no idle or running moment
 * in a transcript, so no read holds it, and the last one received is the thread's state now. Left out, a thread that
 * went idle during the read showed the list's older running for good.
 */
export function heldEventApplies(
  payload: { event: Pick<AgentEvent, 'kind'>; revision?: number },
  readRevision: number,
): boolean {
  return payload.event.kind === 'state' || payload.revision == null || payload.revision > readRevision
}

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
    /** The phone still shows work (running, or messages waiting to go) on a thread the host says is at rest. */
    staleWork?: boolean
  },
): boolean {
  // The host does not keep its idle and running moments, so a missed one is only ever caught up by reading the thread.
  if (depth === true || thread.staleWork) return true
  if (depth === false) return false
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
