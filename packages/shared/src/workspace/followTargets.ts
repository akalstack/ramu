import { threadUiState, type ThreadLifecycle } from '../chat/threadLifecycle'
import type { Task } from '../types'
import { parentThreadId } from '../workThreads'

type Reporting = Pick<Task, 'startedFrom' | 'followedBy'>

/**
 * The threads on its host a thread reports back to: the one that started it, then those following it. Empty for the
 * person's own thread, whose reports go to no thread.
 */
export function reportsBackTo(task: Reporting): { taskId: string; title: string | null }[] {
  const starter = parentThreadId(task)
  const out = starter ? [{ taskId: starter, title: task.startedFrom?.title ?? null }] : []
  for (const follower of task.followedBy ?? [])
    if (!out.some((entry) => entry.taskId === follower.taskId))
      out.push({ taskId: follower.taskId, title: follower.title })
  return out
}

/** Whether a thread still reports to `here`. */
export const reportsHere = (task: Reporting, here: string | undefined) =>
  !!here && reportsBackTo(task).some((entry) => entry.taskId === here)

/**
 * Whether a thread may have more to report, so stopping its reports still means something. One that finished has not;
 * its open pull request can still bring it back to work.
 */
export const mayReportMore = (task: Pick<Task, 'status' | 'doneAt'>, lifecycle: ThreadLifecycle): boolean =>
  !task.doneAt &&
  task.status !== 'archived' &&
  (threadUiState(lifecycle) !== 'done' || lifecycle.delivered?.via === 'pull-request')

/**
 * Whether a thread's own menu or details offer Stop reporting back: while it may report more, and for as long as
 * another thread follows it, since this is what undoes Follow in chat.
 */
export const offersStopReporting = (
  task: Reporting & Pick<Task, 'status' | 'doneAt'>,
  lifecycle: ThreadLifecycle,
): boolean => reportsBackTo(task).length > 0 && (!!task.followedBy?.length || mayReportMore(task, lifecycle))

/** Where Follow in chat can send a thread's reports. */
export interface FollowTargets<T extends Task = Task> {
  /** The person's chats: chats inside the app first, then chat app conversations; latest first. */
  chats: T[]
  /** Every other open thread, latest first. */
  threads: T[]
}

/**
 * The chats and threads that could take `task`'s reports. Left out: the thread itself, archived threads, those its
 * reports already reach, and those that report to it, however far down, since the two would wake each other in turn.
 */
export function followTargets<T extends Task>(task: Task, tasks: readonly T[]): FollowTargets<T> {
  const byId = new Map<string, Task>(tasks.map((entry) => [entry.id, entry]))
  const reached = new Set(reportsBackTo(task).map((entry) => entry.taskId))
  const reportsToTask = (start: Task) => {
    const seen = new Set<string>()
    const queue = [start]
    while (queue.length) {
      const at = queue.shift()!
      if (seen.has(at.id)) continue
      seen.add(at.id)
      for (const { taskId } of reportsBackTo(at)) {
        if (taskId === task.id) return true
        const next = byId.get(taskId)
        if (next) queue.push(next)
      }
    }
    return false
  }
  const open = tasks
    .filter(
      (entry) => entry.id !== task.id && entry.status !== 'archived' && !reached.has(entry.id) && !reportsToTask(entry),
    )
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  const chats = open.filter((entry) => entry.channel)
  return {
    chats: [...chats.filter((entry) => entry.channel?.inApp), ...chats.filter((entry) => !entry.channel?.inApp)],
    threads: open.filter((entry) => !entry.channel),
  }
}
