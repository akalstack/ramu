import type { RamuBridge } from '@ramu/shared/api'
import type { Task } from '@ramu/shared/types'
import { t } from '../i18n'

/**
 * What removing a project does, as its confirmation says it: the host's `projects.remove` with `deleteThreads` deletes
 * every thread (archived ones too) after stopping its agents and commands, and the project's rules, then forgets the
 * project and its worktrees while their folders and branches stay on disk.
 */
export const removeProjectNotice = () => [
  t(
    'Its threads, archived ones included, are deleted with their agent transcripts, and their running agents and commands stop. Its repository rules are deleted too.',
  ),
  t(
    'Its folder, worktrees and branches stay on the host. Adding the folder again brings the repository back without its threads.',
  ),
]

/** Removes a project and its threads on its host, then drops them from the store so no tab stays on a deleted thread. */
export async function removeProject(
  invoke: RamuBridge['invoke'],
  store: { tasks: Task[]; refresh(): Promise<unknown>; forgetTask(taskId: string): void },
  projectId: string,
) {
  const threads = store.tasks.filter((task) => task.projectId === projectId).map((task) => task.id)
  await invoke('projects.remove', projectId, { deleteThreads: true })
  await store.refresh()
  for (const id of threads) store.forgetTask(id)
}
