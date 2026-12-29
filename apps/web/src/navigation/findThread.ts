// A thread named by a link may not be among the threads this window holds: it holds the open ones and the newest
// finished ones, and reads older finished threads only when their list is paged to.
import { threadListOptions } from '@ramu/shared/doneThreads'
import { deletedThread } from '@ramu/shared/threadHosts'
import type { Task } from '@ramu/shared/types'
import { notify } from '@/components/app-toaster'
import { t } from '../i18n'
import { TOAST_MS } from '../chat/notificationCenter'
import type { HostApi } from '../workspace/HostProvider'
import type { WorkspaceApi } from '../workspace/workspace'

type Store = Pick<WorkspaceApi, 'task' | 'showTask'>

/**
 * What a link to a thread the host no longer has says. Archived threads are still on the host and open read-only, so
 * only a deleted thread is gone.
 */
export const deletedThreadText = () => t('This thread was deleted.')

/** Threads this window deleted: their tabs close without a notice, since the person just chose it. */
const deletedHere = new Set<string>()

/** Marks a thread this window is about to delete. */
export const deletingHere = (taskId: string) => void deletedHere.add(taskId)

/**
 * The threads open in tabs that a fresh read of the host no longer lists: deleted elsewhere (another device, an agent).
 * Archived threads are still listed, so they stay open; one that disappears while archived was removed by Ramu's own
 * cleanup, which deletes only long-archived threads, so it is left out too. Contexts that are not threads, threads this
 * window never held and threads it deleted itself are left out.
 */
export function deletedOpenThreads(
  openTaskIds: readonly string[],
  held: readonly (Pick<Task, 'id' | 'title'> & Partial<Pick<Task, 'status'>>)[],
  listed: ReadonlySet<string>,
): Pick<Task, 'id' | 'title'>[] {
  const open = new Set(openTaskIds)
  return held.filter(
    (task) => open.has(task.id) && !listed.has(task.id) && !deletedHere.has(task.id) && task.status !== 'archived',
  )
}

/** Says what became of a thread open in a tab, rather than closing its tab without a word: deleted only by its host's word. */
export async function sayThreadGone(task: Pick<Task, 'id' | 'title'>, invoke: HostApi['invoke']): Promise<void> {
  const deleted = await deletedThread(invoke, task.id).catch(() => null)
  notify.add({
    timeout: TOAST_MS.info,
    title: deleted ? deletedThreadText() : t('Thread not found'),
    description: task.title,
  })
}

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
