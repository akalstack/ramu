import type { AgentSettings } from '@ramu/shared/types'
import type { RamuBridge } from '@ramu/shared/api'
import { t } from '../i18n'
import type { useWorkspace } from '../workspace/workspace'

/**
 * Opens a pull request in a thread: the thread already on it, or a new worktree on its branch whose agent catches up
 * on it (`work`) or reviews it read-only (`review`). The new thread opens as soon as it exists; the host sets it up and
 * starts its agent on its own, and the thread shows how that goes, so leaving this screen loses nothing.
 */
export async function openPullRequestThread(
  ws: ReturnType<typeof useWorkspace>,
  invoke: RamuBridge['invoke'],
  input: {
    taskId: string
    repoId: string
    url: string
    purpose: 'work' | 'review'
    settings: AgentSettings
    /** Its project, when it was only just added and `ws` does not list it yet. */
    projectId?: string
  },
): Promise<string> {
  const handoff = await invoke('forge.pullRequestHandoff', input.taskId, input.repoId, input.url, input.purpose)
  if (handoff.existing) {
    ws.openTask(handoff.existing.taskId)
    return handoff.existing.taskId
  }
  if (!handoff.checkout) throw new Error(t('This pull request comes from a fork that cannot be checked out here.'))
  const projectId = input.projectId ?? ws.projectOf(input.taskId)?.id
  if (!projectId) throw new Error(t('This checkout is not part of a project.'))
  const { task } = await invoke(
    'thread.begin',
    { projectId, title: handoff.title, mode: 'worktree', checkout: handoff.checkout },
    undefined,
    handoff.prompt,
    input.settings,
    [],
    [],
    { repoId: input.repoId, url: input.url, purpose: input.purpose },
  )
  await ws.refresh()
  ws.openTask(task.id)
  return task.id
}
