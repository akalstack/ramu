import type { Task } from '@ramu/shared/types'
import { isArchivedThread } from '@ramu/shared/archivedThreads'

/**
 * Every thread a title search considers: the live ones, then, only when the person asks to include them, the archived
 * ones, which no list shows otherwise.
 */
export function searchableChats(tasks: readonly Task[], includeArchived = false): Task[] {
  const live = tasks.filter((task) => !isArchivedThread(task))
  return includeArchived ? [...live, ...tasks.filter(isArchivedThread)] : live
}
