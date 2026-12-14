import { NO_PROJECT, type TaskPullRequest } from './types'

// Cleanup without asking: the host tidies finished threads with no model call. These are its rules, kept apart from
// the host so every rule reads as a plain function of the threads' state and the time.

const DAY = 86_400_000
/** A routine keeps this many of its newest run threads; older ones are archived, except failures nobody opened. */
export const ROUTINE_KEEP_RUNS = 20
/** A chore or routine run that delivered its result is done once nobody wrote in it for this long. */
export const RESULT_QUIET_MS = DAY
/** Below this share of free space on the host's data disk, cleanup runs sooner, oldest first. */
export const LOW_DISK_SHARE = 0.1

/** What cleanup knows of one thread, all from the host's own state. */
export interface CleanupThread {
  id: string
  projectId: string
  archived: boolean
  createdAt: number
  lastActiveAt: number
  pinned: boolean
  doneAt: number | null
  /** When a person last had the thread on screen, on any device. */
  openedAt: number | null
  archivedAt: number | null
  routineId: string | null
  /** The thread that started it (a review's or a handoff's source). */
  parentId: string | null
  /** The states of the pull requests linked to it. */
  pullRequests: TaskPullRequest['state'][]
  /** How its last turn ended; `busy` while it works, waits on the person or has commands running. */
  outcome: 'completed' | 'failed' | 'busy' | 'none'
  /** When its last result arrived. */
  resultAt: number | null
  /** When a person last wrote in it. */
  messageAt: number | null
  /** The person chose **Keep** for it: cleanup leaves it alone for good. */
  kept: boolean
  /** Cleanup marked it done once already, so a person who reopened it is not overruled. */
  autoDone: boolean
}

/** Running, pinned, waiting on the person, or kept: cleanup never touches these. */
export const untouchable = (thread: CleanupThread) => thread.outcome === 'busy' || thread.pinned || thread.kept

/** Why a thread was marked done without the person: `delivered` is set by the host when the thread's report arrives. */
export type DoneReason = 'pull-request' | 'result' | 'parent' | 'delivered'

/**
 * Threads that are done by themselves: their pull requests all merged or closed, a chore or routine run that delivered
 * its result with nobody writing in it for a day, or a thread whose parent is done (reviews and handoffs, followed
 * down a chain in one pass).
 */
export function doneByItself(threads: CleanupThread[], now: number): { id: string; reason: DoneReason }[] {
  const byId = new Map(threads.map((thread) => [thread.id, thread]))
  const done = new Set(threads.filter((thread) => thread.doneAt !== null).map((thread) => thread.id))
  const open = threads.filter((thread) => !thread.archived && thread.doneAt === null && !thread.autoDone)
  const marked: { id: string; reason: DoneReason }[] = []
  const mark = (thread: CleanupThread, reason: DoneReason) => {
    marked.push({ id: thread.id, reason })
    done.add(thread.id)
  }
  for (const thread of open) {
    if (untouchable(thread)) continue
    if (thread.pullRequests.length && thread.pullRequests.every((state) => state !== 'open'))
      mark(thread, 'pull-request')
    else if (
      (thread.projectId === NO_PROJECT || thread.routineId) &&
      thread.outcome === 'completed' &&
      thread.resultAt !== null &&
      now - Math.max(thread.resultAt, thread.messageAt ?? 0) >= RESULT_QUIET_MS
    )
      mark(thread, 'result')
  }
  // A child may be listed before its parent, so the parent rule runs until nothing more changes.
  for (let changed = true; changed;) {
    changed = false
    for (const thread of open) {
      if (done.has(thread.id) || untouchable(thread) || !thread.parentId) continue
      const parent = byId.get(thread.parentId)
      if (parent && done.has(parent.id)) {
        mark(thread, 'parent')
        changed = true
      }
    }
  }
  return marked
}

export type ArchiveReason = 'done' | 'routine'

/**
 * Threads to archive: done for `days` without being opened since (`0` leaves done threads), and each routine's runs
 * past its newest 20, keeping every failed run nobody has opened. Uncommitted or unpushed work is checked by the host
 * before it archives.
 */
export function dueForArchive(
  threads: CleanupThread[],
  days: number,
  now: number,
): { id: string; reason: ArchiveReason }[] {
  const live = threads.filter((thread) => !thread.archived && !untouchable(thread))
  const due = new Map<string, ArchiveReason>()
  for (const thread of live)
    if (days > 0 && thread.doneAt !== null && now - Math.max(thread.doneAt, thread.openedAt ?? 0) >= days * DAY)
      due.set(thread.id, 'done')
  const runs = new Map<string, CleanupThread[]>()
  // Counted among every unarchived run, so a pinned or busy one still takes its place among the newest.
  for (const thread of threads)
    if (thread.routineId && !thread.archived)
      runs.set(thread.routineId, [...(runs.get(thread.routineId) ?? []), thread])
  for (const list of runs.values())
    for (const thread of list.sort((a, b) => b.createdAt - a.createdAt).slice(ROUTINE_KEEP_RUNS)) {
      if (untouchable(thread) || due.has(thread.id)) continue
      const unseenFailure =
        thread.outcome === 'failed' && (thread.openedAt ?? 0) < (thread.resultAt ?? thread.lastActiveAt)
      if (!unseenFailure) due.set(thread.id, 'routine')
    }
  return [...due].map(([id, reason]) => ({ id, reason }))
}

/** Archived threads to delete: archived `days` ago or longer. `0` keeps them. */
export function dueForDelete(threads: CleanupThread[], days: number, now: number): string[] {
  if (days <= 0) return []
  return threads
    .filter(
      (thread) =>
        thread.archived && !untouchable(thread) && now - (thread.archivedAt ?? thread.lastActiveAt) >= days * DAY,
    )
    .map((thread) => thread.id)
}

/** The person's cleanup windows; `0` is Never. */
export interface CleanupDays {
  done: number
  archived: number
}

/** Whether the host's data disk is low enough for cleanup to run sooner. */
export const diskLow = (disk: { free: number; total: number } | null) =>
  !!disk && disk.total > 0 && disk.free / disk.total < LOW_DISK_SHARE

/**
 * With the disk low, finished threads to delete early, oldest first: archived ones by when they were archived, then done
 * ones by when they were done. None when archived threads are never deleted, since archiving alone frees no space; done
 * ones are left when they are never archived. Threads still open are never taken.
 */
export function lowDiskOrder(threads: CleanupThread[], days: CleanupDays): string[] {
  if (days.archived <= 0) return []
  const archived = threads
    .filter((thread) => thread.archived && !untouchable(thread))
    .sort((a, b) => (a.archivedAt ?? a.lastActiveAt) - (b.archivedAt ?? b.lastActiveAt))
  const done = threads
    .filter((thread) => days.done > 0 && !thread.archived && thread.doneAt !== null && !untouchable(thread))
    .sort((a, b) => a.doneAt! - b.doneAt!)
  return [...archived, ...done].map((thread) => thread.id)
}

/** A thread past its time that cleanup left alone because its work is not saved where it would survive. */
export interface HeldThread {
  taskId: string
  title: string
  projectId: string
  /** Changes not committed, or commits not pushed. */
  reason: 'uncommitted' | 'unpushed'
  /** What cleanup would have done. */
  due: 'archive' | 'delete'
  at: number
}

/**
 * The held threads cleanup would still archive or delete now, by the same rules that held them. One archived, brought
 * back, reopened, marked done again, pinned, kept, busy or deleted since is no longer due, so it no longer waits on the
 * person.
 */
export function heldStillDue(
  held: HeldThread[],
  threads: CleanupThread[],
  days: CleanupDays,
  lowDisk: boolean,
  now: number,
): HeldThread[] {
  const byId = new Map(threads.map((thread) => [thread.id, thread]))
  const archive = new Set(dueForArchive(threads, days.done, now).map((entry) => entry.id))
  const remove = new Set(dueForDelete(threads, days.archived, now))
  const early = new Set(lowDisk ? lowDiskOrder(threads, days) : [])
  return held.filter((entry) => {
    const thread = byId.get(entry.taskId)
    if (!thread) return false
    return entry.due === 'archive'
      ? !thread.archived && (archive.has(thread.id) || early.has(thread.id))
      : thread.archived && (remove.has(thread.id) || early.has(thread.id))
  })
}
