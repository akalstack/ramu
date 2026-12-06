import type { Task } from './types'

/** Who started a thread, which a host's work cards name. */
export type ThreadStarter =
  | { kind: 'you' }
  | { kind: 'ramu' }
  | { kind: 'routine'; routineId: string }
  /** A channel's **Can ask** sender, by the channel's id on the thread's host. */
  | { kind: 'channel'; channelId: string; name: string }

/** A thread as Work lists it: the host it lives on with the thread. */
export interface HostThread {
  host: string
  task: Task
}

/** Ramu's chat is a thread under the hood, but it is the Ramu page, never a row in a thread list. */
export const isRamuChat = (task: Pick<Task, 'kind'>) => task.kind === 'ramu-chat'

/**
 * The thread a thread was started from on the same host, when it is known there. A thread started from another host's
 * thread names that host, and is listed as its own.
 */
const parentOf = (task: Task, lookup: (taskId: string) => Task | undefined) =>
  task.startedFrom && !task.startedFrom.host && task.startedFrom.taskId ? lookup(task.startedFrom.taskId) : undefined

/**
 * Who started `task`: a routine's run, a channel's Can ask sender, Ramu (its chat, or an agent whose thread is gone), or
 * the person. A thread another thread started belongs to whoever started that one, so a review sits with the work it
 * reviews.
 */
export function threadStarter(task: Task, lookup: (taskId: string) => Task | undefined): ThreadStarter {
  const seen = new Set<string>()
  let current = task
  for (;;) {
    if (current.routineId) return { kind: 'routine', routineId: current.routineId }
    if (current.channel) return { kind: 'channel', channelId: current.channel.id, name: current.channel.name }
    if (!current.startedFrom) return { kind: 'you' }
    const parent = parentOf(current, lookup)
    if (!parent || seen.has(parent.id)) return { kind: 'ramu' }
    if (isRamuChat(parent)) return { kind: 'ramu' }
    seen.add(current.id)
    current = parent
  }
}

/** The states Work lists open threads under, most urgent first. */
export type ThreadStateKey = 'needs-you' | 'working' | 'review' | 'idle'

/** Each state's heading, untranslated; every client translates it. */
export const THREAD_STATE_LABELS: Record<ThreadStateKey, string> = {
  'needs-you': 'Needs you',
  working: 'Working',
  review: 'Ready for review',
  idle: 'Idle',
}

const STATE_ORDER: ThreadStateKey[] = ['needs-you', 'working', 'review', 'idle']

/** The state a thread lists under: a question or a failure needs the person; archived threads list under none. */
export function threadState(status: string): ThreadStateKey | null {
  if (status === 'needs-input' || status === 'failed') return 'needs-you'
  if (status === 'running') return 'working'
  if (status === 'ready-for-review') return 'review'
  return status === 'idle' ? 'idle' : null
}

/** One state's threads, in the order given. */
export interface ThreadStateGroup<T> {
  key: ThreadStateKey
  label: string
  /** Rows to draw: all that need the person or are working, otherwise the first `limit` until expanded. */
  threads: T[]
  total: number
  /** Threads out of view; 0 when everything shows. */
  hidden: number
}

/**
 * Open threads by what they need, so the list answers "what needs me, and what is at work?" whatever project the
 * threads belong to: Needs you, Working, Ready for review, then Idle. A state with no threads is left out. Needs you
 * and Working are never capped; the others show their first `limit` until their key is in `expanded`.
 */
export function groupByState<T extends { status: string }>(
  threads: readonly T[],
  options: { limit?: number; expanded?: ReadonlySet<string> } = {},
): ThreadStateGroup<T>[] {
  const buckets = new Map<ThreadStateKey, T[]>()
  for (const thread of threads) {
    const key = threadState(thread.status)
    if (key) buckets.set(key, [...(buckets.get(key) ?? []), thread])
  }
  return STATE_ORDER.flatMap((key) => {
    const all = buckets.get(key)
    if (!all) return []
    const capped =
      options.limit !== undefined && key !== 'needs-you' && key !== 'working' && !options.expanded?.has(key)
    const threads = capped ? all.slice(0, options.limit) : all
    return [{ key, label: THREAD_STATE_LABELS[key], threads, total: all.length, hidden: all.length - threads.length }]
  })
}
