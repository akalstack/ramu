import type { Task } from '../types'

/** One folder of a started thread's checkout that is still on the host's disk. */
export interface TouchedCheckout {
  repoId: string
  repoName: string
  /** The thread's own branch, or the one its project's checkout has out; null for a plain folder or a detached head. */
  branch: string | null
}

/** A thread this chat started on its own host, with the checkouts that survive. */
export interface TouchedLocal {
  taskId: string
  checkouts: TouchedCheckout[]
}

/** A thread this chat started on a linked host, as that host's pairing knows it. */
export interface TouchedRemote {
  /** The linked host's durable id, which this app's own host list names it by; null until that host has said it. */
  hostId: string | null
  hostName: string
  /** Its id on that host; null while the host has not started it yet. */
  taskId: string | null
  title: string
  state: 'pending' | 'started' | 'failed'
}

/** What the host answers for a chat's Explorer: the threads the chat started and what is left of their work. */
export interface TouchedProjects {
  threads: TouchedLocal[]
  /** Threads on this host whose checkout is gone; the section says so instead of listing them. */
  gone: { taskId: string; title: string }[]
  remote: TouchedRemote[]
}

/** The projects of the threads a chat touched, in the order each project was first touched, with their threads. */
export interface TouchedProject<T> {
  projectId: string
  threads: T[]
}

/**
 * Groups started threads by project, newest thread first inside a project, and splits each project's threads into the
 * ones still going and the finished ones the section folds. `isFinished` is the same notion of done the thread list uses.
 */
export function touchedByProject<T extends { task: Pick<Task, 'projectId' | 'createdAt'> }>(
  threads: readonly T[],
): TouchedProject<T>[] {
  const projects = new Map<string, T[]>()
  for (const thread of [...threads].sort((a, b) => a.task.createdAt - b.task.createdAt)) {
    const list = projects.get(thread.task.projectId) ?? []
    list.push(thread)
    projects.set(thread.task.projectId, list)
  }
  return [...projects].map(([projectId, list]) => ({ projectId, threads: list.reverse() }))
}

/** Splits a project's threads into those to show and those to fold, so a chat with many threads stays short. */
export function foldFinished<T>(threads: readonly T[], finished: (thread: T) => boolean) {
  return { open: threads.filter((thread) => !finished(thread)), done: threads.filter(finished) }
}
