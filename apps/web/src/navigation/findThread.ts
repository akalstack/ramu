// A thread named by a link may not be among the threads this window holds: it holds the open ones and the newest
// finished ones, and reads older finished threads only when their list is paged to.
import { threadListOptions } from '@ramu/shared/doneThreads'
import { t } from '../i18n'
import type { HostApi } from '../workspace/HostProvider'
import type { WorkspaceApi } from '../workspace/workspace'

type Store = Pick<WorkspaceApi, 'task' | 'showTask'>

/**
 * What a link to a thread the host no longer has says. Archived threads are still on the host and open read-only, so
 * only a deleted thread is gone.
 */
export const deletedThreadText = () => t('This thread was deleted.')

/**
 * Whether the thread exists on the host, reading it from there when this window does not hold it, so a link to an
 * older finished thread opens it instead of saying it is gone.
 */
export async function findThread(store: Store, invoke: HostApi['invoke'], taskId: string): Promise<boolean> {
  if (store.task(taskId)) return true
  const found = (await invoke('tasks.list', { ...threadListOptions([taskId]), recentDone: 0 })).find(
    (task) => task.id === taskId,
  )
  if (!found) return false
  store.showTask(found)
  return true
}
