/**
 * Archived threads stay out of every thread list, sidebar and filter. They are reached on one Archived threads page,
 * read a page at a time newest first, and open read-only from any link.
 */
type Listed = { id: string; status: string; title?: string; archivedAt?: number | null; createdAt?: number }

/** Archived threads read per page. */
export const ARCHIVED_PAGE = 25

/**
 * Who archived a thread: the person, another thread's agent (or the thread itself), or Ramu on its own (cleanup, a
 * delivered thread, `/clear`). Null on threads archived before this was recorded.
 */
export type ArchivedBy = { kind: 'person' } | { kind: 'thread'; taskId: string; title: string } | { kind: 'ramu' }

/** Where a page of archived threads starts: archived before `archivedAt`, or then, after `id`. */
export interface ArchivedCursor {
  archivedAt: number
  id: string
}

export const isArchivedThread = (task: { status: string }) => task.status === 'archived'

/** When it was archived; a thread archived before that was recorded goes by when it was made. */
const archivedTime = (task: Listed) => task.archivedAt ?? task.createdAt ?? 0

/** Newest archived first; threads archived at the same moment in id order, so a cursor never skips or repeats one. */
export const archivedOrder = (a: Listed, b: Listed) =>
  archivedTime(b) - archivedTime(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * The archived threads after `cursor` (from the newest when null), up to `limit`, and how many are left after them.
 * `query` keeps only the threads whose title holds it, ignoring case.
 */
export function archivedThreadsPage<T extends Listed>(
  tasks: readonly T[],
  cursor: ArchivedCursor | null,
  limit: number,
  query = '',
): { page: T[]; remaining: number } {
  const words = query.trim().toLocaleLowerCase()
  const after = tasks
    .filter(
      (task) =>
        isArchivedThread(task) &&
        (!words || (task.title ?? '').toLocaleLowerCase().includes(words)) &&
        (!cursor ||
          archivedTime(task) < cursor.archivedAt ||
          (archivedTime(task) === cursor.archivedAt && task.id > cursor.id)),
    )
    .sort(archivedOrder)
  return { page: after.slice(0, limit), remaining: Math.max(0, after.length - limit) }
}

/** The cursor after the last thread of a page read: the next page starts after it. Null when none was read. */
export function archivedCursor(tasks: readonly Listed[]): ArchivedCursor | null {
  const oldest = tasks.filter(isArchivedThread).sort(archivedOrder).at(-1)
  return oldest ? { archivedAt: archivedTime(oldest), id: oldest.id } : null
}

/**
 * The name the "Archived by" bar shows: the archiving thread's current title when it is still here, else the title it
 * had then. Null for the person (shown as "you") and for an unrecorded archive.
 */
export function archivedByName(
  by: ArchivedBy | null | undefined,
  titleOf: (taskId: string) => string | undefined,
): { kind: 'person' | 'ramu' | 'unknown' } | { kind: 'thread'; taskId: string; title: string } {
  if (!by) return { kind: 'unknown' }
  if (by.kind !== 'thread') return { kind: by.kind }
  return { kind: 'thread', taskId: by.taskId, title: titleOf(by.taskId) || by.title }
}
