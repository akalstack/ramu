import type { AgentSettings } from '@ramu/shared/types'
import type { RamuBridge } from '@ramu/shared/api'
import { t } from '../i18n'
import { isOlderServiceError } from '../lib/errors'
import type { useWorkspace } from '../workspace/workspace'
import { beginThread } from '../workspace/beginThread'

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
  const known = input.projectId ?? ws.projectOf(input.taskId)?.id
  if (known) {
    try {
      // One call: the host makes the thread from what it already knows and reads the description while it sets up.
      const began = await invoke(
        'thread.beginPullRequest',
        input.taskId,
        input.repoId,
        input.url,
        input.purpose,
        known,
        input.settings,
      )
      const opened = 'existing' in began ? began.existing : began.task.id
      if ('task' in began) ws.showTask(began.task)
      ws.openTask(opened)
      if ('task' in began) void ws.refresh().catch(() => {})
      return opened
    } catch (error) {
      if (!isOlderServiceError(error)) throw error
    }
  }
  const handoff = await invoke('forge.pullRequestHandoff', input.taskId, input.repoId, input.url, input.purpose)
  if (handoff.existing) {
    ws.openTask(handoff.existing.taskId)
    return handoff.existing.taskId
  }
  if (!handoff.checkout) throw new Error(t('This pull request comes from a fork that cannot be checked out here.'))
  const projectId = input.projectId ?? ws.projectOf(input.taskId)?.id
  if (!projectId) throw new Error(t('This checkout is not part of a repository in Ramu.'))
  return beginThread(
    ws,
    invoke,
    { projectId, title: handoff.title, mode: 'worktree', checkout: handoff.checkout },
    handoff.prompt,
    { settings: input.settings, link: { repoId: input.repoId, url: input.url, purpose: input.purpose } },
  )
}
