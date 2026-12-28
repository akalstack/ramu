import { isConversation } from './chat/conversations'
import type { Task } from './types/workspace'

/**
 * Finished threads are listed a page at a time. The thread list carries every open thread, the newest finished ones and
 * any finished thread a device already holds; older ones are read by cursor when the Done list is opened and grown.
 */
type Listed = { id: string; status: string; doneAt?: number | null } & Partial<Pick<Task, 'projectId' | 'channel'>>

/** Finished threads the thread list carries before any are paged in. */
export const RECENT_DONE = 25
/** Finished threads read per page. */
export const DONE_PAGE = 25

export interface ThreadListOptions {
  /** Newest finished threads to include; the rest are paged with `tasks.donePage`. */
  recentDone: number
  /** Finished threads this device holds (open tabs, pages it read), kept in the list so they stay current. */
  keep?: string[]
}

/** Where a page of older finished threads starts: finished before `doneAt`, or then, after `id`. */
export interface DoneCursor {
  doneAt: number
  id: string
}

export const isDoneThread = (task: Listed) => task.status !== 'archived' && !!task.doneAt

/** When a thread's row says it was last touched: a done thread goes by when it was marked done, as its list does. */
export const threadTime = (
  task: Pick<Task, 'lastActiveAt'> & { doneAt?: number | null } & Partial<Pick<Task, 'projectId' | 'channel'>>,
): number => (task.doneAt && !isChat(task) ? task.doneAt : task.lastActiveAt)

const isChat = ({ projectId, channel }: Partial<Pick<Task, 'projectId' | 'channel'>>) =>
  !!projectId && isConversation({ projectId, channel })

/** Newest finished first; threads finished at the same moment in id order, so a cursor never skips or repeats one. */
export const doneOrder = (a: Pick<Listed, 'id' | 'doneAt'>, b: Pick<Listed, 'id' | 'doneAt'>) =>
  b.doneAt! - a.doneAt! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Whether a finished thread lists below `cursor`. */
export const isAfter = (task: Pick<Listed, 'id' | 'doneAt'>, cursor: DoneCursor) => doneOrder(task, cursor) > 0

/**
 * The thread list as asked: everything without options, as older devices ask. Chats list in their own section, never
 * among the finished threads, so each is listed however long ago it was marked done.
 */
export function listedThreads<T extends Listed>(tasks: T[], options?: ThreadListOptions): T[] {
  if (!options) return tasks
  const keep = new Set(options.keep)
  const recent = new Set(
    tasks
      .filter((task) => isDoneThread(task) && !isChat(task))
      .sort(doneOrder)
      .slice(0, options.recentDone)
      .map((task) => task.id),
  )
  return tasks.filter((task) => !isDoneThread(task) || isChat(task) || recent.has(task.id) || keep.has(task.id))
}

/** The finished threads after `cursor` (from the newest when null), up to `limit`, and how many are left after them. */
export function olderDoneThreads<T extends Listed>(
  tasks: readonly T[],
  cursor: DoneCursor | null,
  limit: number,
): { page: T[]; remaining: number } {
  const after = tasks.filter((task) => isDoneThread(task) && (!cursor || isAfter(task, cursor))).sort(doneOrder)
  return { page: after.slice(0, limit), remaining: Math.max(0, after.length - limit) }
}

/** What the thread list asks for: the newest finished threads and the ones `keep` names. */
export const threadListOptions = (keep: Iterable<string>): ThreadListOptions => ({
  recentDone: RECENT_DONE,
  keep: [...new Set(keep)].slice(0, 2000),
})
