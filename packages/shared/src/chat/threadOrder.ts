import type { Task } from '../types/workspace'

/** How thread and chat lists order their rows: as Ramu sorts them, or as the person dragged them. */
export type ThreadSort = 'auto' | 'manual'

type Ordered = Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt' | 'lastActiveAt'>>

/**
 * The person's own order: what they have placed, by place, and above it what they have not, newest first, so a new
 * thread arrives on top and nothing moves when a thread is merely active.
 */
function byPlace(a: Ordered, b: Ordered): number {
  if (a.position == null && b.position == null) return (b.createdAt ?? 0) - (a.createdAt ?? 0)
  if (a.position == null) return -1
  if (b.position == null) return 1
  return a.position - b.position
}

/**
 * A list as it shows: pinned rows first, then the rest. `auto` keeps the order the list came in, with the newest pin
 * first; `manual` orders each part as the person dragged it.
 */
export function listOrder<T extends Ordered>(list: readonly T[], sort: ThreadSort = 'auto'): T[] {
  const pinned = list
    .filter((task) => !!task.pinnedAt)
    .sort(sort === 'manual' ? byPlace : (a, b) => b.pinnedAt! - a.pinnedAt!)
  const rest = list.filter((task) => !task.pinnedAt)
  return [...pinned, ...(sort === 'manual' ? rest.sort(byPlace) : rest)]
}

/** `ids` with the one at `from` moved to where `to` is; unchanged when either is not in it. */
export function movedTo(ids: readonly string[], from: string, to: string): string[] {
  const at = ids.indexOf(from)
  const target = ids.indexOf(to)
  const next = [...ids]
  if (at < 0 || target < 0) return next
  next.splice(target, 0, ...next.splice(at, 1))
  return next
}

/** What each host is told after a drag: its own threads of `tasks`, each with its place in the list as shown. */
export function placesByHost<T>(
  tasks: readonly T[],
  hostOf: (task: T) => string,
  /** A thread's id as its host names it; a phone's rows carry it apart. */
  idOf: (task: T) => string,
): Map<string, [string, number][]> {
  const hosts = new Map<string, [string, number][]>()
  tasks.forEach((task, place) => {
    const host = hostOf(task)
    hosts.set(host, [...(hosts.get(host) ?? []), [idOf(task), place]])
  })
  return hosts
}
