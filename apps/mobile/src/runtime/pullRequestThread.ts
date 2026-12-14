import type { AgentSettings } from '@ramu/shared/types'
import type { useStore } from './store'

type Invoke = ReturnType<typeof useStore>['invoke']

/**
 * Opens a pull request in a thread, as the desktop does: the thread already on it, or a new worktree on its branch whose
 * agent catches up on it (`work`) or reviews it read-only (`review`). The new thread opens as soon as it exists; the
 * host sets it up and starts its agent on its own, so leaving the screen loses nothing. Resolves with the host's task
 * id to open.
 */
export async function openPullRequestThread(
  invoke: Invoke,
  input: {
    computerId: string
    taskId: string
    /** The project's id on the host. */
    projectId: string
    repoId: string
    url: string
    purpose: 'work' | 'review'
    settings: AgentSettings
  },
): Promise<string> {
  // One call: the host makes the thread from what it already knows and reads the description while it sets up.
  const began = await invoke(
    input.computerId,
    'thread.beginPullRequest',
    input.taskId,
    input.repoId,
    input.url,
    input.purpose,
    input.projectId,
    input.settings,
  )
  return 'existing' in began ? began.existing : began.task.id
}
