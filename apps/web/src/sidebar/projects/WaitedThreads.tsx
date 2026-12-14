import type { Task } from '@ramu/shared/types'
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { waitedThreadsLine, type WaitedThreadsLine } from '@ramu/shared/chat/waitedThreads'

/** What a row says while its agent waits on other threads, by name or count; null when it waits on none. */
export const rowWaits = (task: Task): WaitedThreadsLine | null =>
  waitedThreadsLine(threadLifecycle(task, task.goalState).waiting, task.waitingOn)
