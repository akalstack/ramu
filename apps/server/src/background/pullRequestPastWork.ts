import type { AgentService } from '../agent'
import type { Workspace } from '../workspace/workspace'
import type { PullRequestWatchService } from './pullRequestWatches'
import type { PullRequestWrites } from './pullRequestWrites'

const KEY = 'pull-request-past-work'

/**
 * Links threads to the pull requests they already worked on as the author, from the writes they posted, once per host.
 * The newest thread of a pull request comes first, so it is the one that follows it. A pull request that cannot be
 * read now is asked for again when the host next starts; the rest are never asked for twice.
 */
export async function linkPastWork(
  workspace: Pick<Workspace, 'getAppState' | 'setAppState' | 'checkoutOf'>,
  agents: Pick<AgentService, 'get'>,
  writes: Pick<PullRequestWrites, 'pastWork'>,
  watches: Pick<PullRequestWatchService, 'work'>,
): Promise<void> {
  if (workspace.getAppState<boolean>(KEY, false)) return
  let unread = false
  for (const { sessionId, repoId, url } of writes.pastWork()) {
    let place: { taskId: string; cwd: string }
    try {
      const { taskId } = agents.get(sessionId)
      place = { taskId, cwd: workspace.checkoutOf(taskId, repoId).cwd }
    } catch {
      // The thread or its checkout is gone.
      continue
    }
    await watches.work(place.taskId, place.cwd, repoId, url).catch(() => {
      unread = true
    })
  }
  if (!unread) workspace.setAppState(KEY, true)
}
