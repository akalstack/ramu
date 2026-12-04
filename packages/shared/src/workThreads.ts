import type { Task } from './types'

/** Who started a thread, which is how Work → Threads groups them. */
export type ThreadStarter = { kind: 'you' } | { kind: 'ramu' } | { kind: 'routine'; scheduleId: string }

/** A thread as Work lists it: the host it lives on with the thread. */
export interface HostThread {
  host: string
  task: Task
}

/** One starter's threads, each with how deep it nests under the thread that started it. */
export interface StarterGroup {
  key: string
  host: string | null
  starter: ThreadStarter
  rows: { thread: HostThread; depth: number }[]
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
 * Who started `task`: a routine's run, Ramu (its chat, or an agent whose thread is gone), or the person. A thread
 * another thread started belongs to whoever started that one, so a review sits with the work it reviews.
 */
export function threadStarter(task: Task, lookup: (taskId: string) => Task | undefined): ThreadStarter {
  const seen = new Set<string>()
  let current = task
  for (;;) {
    if (current.scheduleId) return { kind: 'routine', scheduleId: current.scheduleId }
    if (!current.startedFrom) return { kind: 'you' }
    const parent = parentOf(current, lookup)
    if (!parent || seen.has(parent.id)) return { kind: 'ramu' }
    if (isRamuChat(parent)) return { kind: 'ramu' }
    seen.add(current.id)
    current = parent
  }
}

const starterKey = (host: string, starter: ThreadStarter) =>
  starter.kind === 'routine' ? `routine:${host}:${starter.scheduleId}` : starter.kind

/**
 * Threads grouped by who started them: You, then Ramu, then each routine by `routineName`. A thread started by another
 * listed thread nests under it; one whose starter is not listed (finished, archived or elsewhere) stands on its own in
 * its starter's group. Within a level, `order` decides.
 */
export function groupByStarter(
  threads: HostThread[],
  {
    lookup,
    routineName,
    order,
  }: {
    /** Every thread a host has, including ones the list leaves out, so a starter is found through them. */
    lookup: (host: string, taskId: string) => Task | undefined
    routineName: (host: string, scheduleId: string) => string
    order: (a: Task, b: Task) => number
  },
): StarterGroup[] {
  const listed = new Set(threads.map(({ host, task }) => `${host}:${task.id}`))
  const children = new Map<string, HostThread[]>()
  const roots: HostThread[] = []
  for (const thread of threads) {
    const parent = parentOf(thread.task, (id) => lookup(thread.host, id))
    const parentKey = parent && `${thread.host}:${parent.id}`
    if (parentKey && listed.has(parentKey) && parentKey !== `${thread.host}:${thread.task.id}`)
      children.set(parentKey, [...(children.get(parentKey) ?? []), thread])
    else roots.push(thread)
  }
  const byOrder = (a: HostThread, b: HostThread) => order(a.task, b.task)
  const groups = new Map<string, StarterGroup>()
  for (const root of roots.sort(byOrder)) {
    const starter = threadStarter(root.task, (id) => lookup(root.host, id))
    const key = starterKey(root.host, starter)
    const group = groups.get(key) ?? { key, host: starter.kind === 'routine' ? root.host : null, starter, rows: [] }
    groups.set(key, group)
    const visited = new Set<string>()
    const add = (thread: HostThread, depth: number) => {
      const id = `${thread.host}:${thread.task.id}`
      if (visited.has(id)) return
      visited.add(id)
      group.rows.push({ thread, depth })
      for (const child of (children.get(id) ?? []).sort(byOrder)) add(child, depth + 1)
    }
    add(root, 0)
  }
  const rank = (group: StarterGroup) => (group.starter.kind === 'you' ? 0 : group.starter.kind === 'ramu' ? 1 : 2)
  const name = (group: StarterGroup) =>
    group.starter.kind === 'routine' && group.host ? routineName(group.host, group.starter.scheduleId) : ''
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || name(a).localeCompare(name(b)))
}
