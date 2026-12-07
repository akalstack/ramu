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

/** Ramu's main chat: the one Ramu chat that is no topic's. */
export const isMainChat = (task: Pick<Task, 'kind' | 'topic'>) => isRamuChat(task) && !task.topic

/**
 * What a chat is called where it is announced: a notification, Needs you, the inbox. Ramu's main chat is `mainChat`
 * whatever its host titled it (an older host calls it "Ramu"), and a topic's chat is its topic. Both live on one host,
 * so `host` (given when more than one host is linked) follows their name. Any other thread keeps its title.
 */
export function chatLabel(
  task: Pick<Task, 'kind' | 'topic' | 'title'>,
  { mainChat, host }: { mainChat: string; host?: string },
): string {
  if (!isRamuChat(task)) return task.title
  const name = task.topic ? task.topic.title || task.title : mainChat
  return host ? `${name} · ${host}` : name
}

/** The id of the thread that started `task` on the same host, if any; another host's thread is listed apart. */
export const parentThreadId = (task: Pick<Task, 'startedFrom'>) =>
  task.startedFrom && !task.startedFrom.host && task.startedFrom.taskId ? task.startedFrom.taskId : undefined

/**
 * The thread a thread was started from on the same host, when it is known there. A thread started from another host's
 * thread names that host, and is listed as its own.
 */
const parentOf = (task: Task, lookup: (taskId: string) => Task | undefined) => {
  const id = parentThreadId(task)
  return id ? lookup(id) : undefined
}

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

/** A thread in a list, with how deep it sits under the threads that started it and how many it started there. */
export interface NestedThread<T> {
  thread: T
  depth: number
  /** Threads listed under this one at any depth, counted even while they are folded away. */
  descendants: number
}

/**
 * The list with every thread placed right under the thread that started it, when both are in the list, so a review or
 * a helper sits with the work it belongs to. A thread whose starter is not listed keeps its place. Order among
 * siblings is the order given. The descendants of a thread `folded` names are counted but left out.
 */
export function nestUnderParents<T>(
  threads: readonly T[],
  idOf: (thread: T) => string,
  parentOf: (thread: T) => string | undefined,
  folded: (id: string) => boolean = () => false,
): NestedThread<T>[] {
  const ids = new Set(threads.map(idOf))
  const children = new Map<string, T[]>()
  const roots: T[] = []
  for (const thread of threads) {
    const parent = parentOf(thread)
    if (parent && parent !== idOf(thread) && ids.has(parent))
      children.set(parent, [...(children.get(parent) ?? []), thread])
    else roots.push(thread)
  }
  const placed = new Set<string>()
  const count = (id: string, seen: Set<string>): number =>
    (children.get(id) ?? []).reduce((sum, child) => {
      const childId = idOf(child)
      if (seen.has(childId)) return sum
      seen.add(childId)
      return sum + 1 + count(childId, seen)
    }, 0)
  const out: NestedThread<T>[] = []
  const visit = (thread: T, depth: number, shown: boolean) => {
    const id = idOf(thread)
    if (placed.has(id)) return
    placed.add(id)
    if (shown) out.push({ thread, depth, descendants: count(id, new Set([id])) })
    for (const child of children.get(id) ?? []) visit(child, depth + 1, shown && !folded(id))
  }
  for (const root of roots) visit(root, 0, true)
  // Threads that only start each other in a loop have no root; they keep their own places.
  for (const thread of threads) visit(thread, 0, true)
  return out
}

/** Whether every thread was worked by the same one agent, so naming it on each row would say nothing. */
export function oneAgentForAll(tasks: readonly Pick<Task, 'providers'>[]): boolean {
  const agents = new Set(tasks.flatMap((task) => task.providers ?? []))
  return agents.size <= 1
}

/**
 * The threads listed beside a Ramu chat: Everything (null) lists every thread, a topic only the threads it started or
 * that were moved into it.
 */
export function threadsOfTopic<T extends Pick<Task, 'id'>>(
  tasks: readonly T[],
  topic: { threadIds: readonly string[] } | null,
): T[] {
  if (!topic) return [...tasks]
  const own = new Set(topic.threadIds)
  return tasks.filter((task) => own.has(task.id))
}
