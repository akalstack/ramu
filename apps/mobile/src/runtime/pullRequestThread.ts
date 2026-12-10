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
    /** Reasons in the phone's language. */
    say: (text: string) => string
  },
): Promise<string> {
  const { computerId } = input
  const handoff = await invoke(
    computerId,
    'forge.pullRequestHandoff',
    input.taskId,
    input.repoId,
    input.url,
    input.purpose,
  )
  if (handoff.existing) return handoff.existing.taskId
  if (!handoff.checkout)
    throw new Error(input.say('This pull request comes from a fork that cannot be checked out here.'))
  const { task } = await invoke(
    computerId,
    'thread.begin',
    { projectId: input.projectId, title: handoff.title, mode: 'worktree', checkout: handoff.checkout },
    undefined,
    handoff.prompt,
    input.settings,
    [],
    [],
    { repoId: input.repoId, url: input.url, purpose: input.purpose },
  )
  return task.id
}
