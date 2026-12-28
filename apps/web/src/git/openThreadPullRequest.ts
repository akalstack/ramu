import { pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { outsideRepository } from '@ramu/shared/pullRequests'
import { showsThread } from '@ramu/shared/sections'
import type { Task, TaskPullRequest } from '@ramu/shared/types'
import { closeOverlays } from '../workspace/navigateEvent'
import type { useWorkspace } from '../workspace/workspace'
import { showPullRequest } from './PullRequestsPage'

type Workspace = ReturnType<typeof useWorkspace>

/** The pull request among the thread's linked ones that has this address. */
export function threadPullRequest(task: Task | undefined, url: string) {
  const own = task?.pullRequest
  const key = pullRequestLinkKey(url)
  if (!own || !key) return undefined
  return [own, ...(own.others ?? [])].find((pr) => pullRequestLinkKey(pr.url) === key)
}

/**
 * Opens a thread's own pull request as a tab beside its conversation; a tab already open there is focused. The tab
 * reads through the thread's checkout, so a repository the thread doesn't hold opens on the Pull requests page instead.
 */
export function openThreadPullRequest(
  ws: Workspace,
  taskId: string,
  pr: Pick<TaskPullRequest, 'repoId' | 'url' | 'number' | 'title' | 'state'>,
) {
  const { repoId, url, number, title } = pr
  const readable =
    !!repoId &&
    (!!outsideRepository(repoId) ||
      !!ws.bindings[taskId]?.some(
        (binding) => binding.repoId === repoId && !binding.folderOnly && binding.setupState === 'ready',
      ))
  if (!readable) return showPullRequest(ws, url, pr.state !== 'open')
  closeOverlays()
  ws.openView(taskId, { kind: 'pull-request', repoId, url, number, title })
}

/** The same for a pull request known by its address; one the thread isn't linked to opens on the Pull requests page. */
export function openThreadPullRequestAt(ws: Workspace, taskId: string, url: string) {
  const pr = threadPullRequest(ws.task(taskId), url)
  if (pr) openThreadPullRequest(ws, taskId, pr)
  else showPullRequest(ws, url, false)
}

/**
 * A clicked link to the pull request of the thread on screen, opened as its tab with nothing to look up. False for any
 * other link, and for one clicked anywhere but in a thread, which opens as it otherwise would.
 */
export function openShownThreadPullRequest(ws: Workspace, url: string): boolean {
  const taskId = !ws.composing && showsThread(ws.ui, false) ? ws.ui.activeTaskId : null
  const pr = taskId ? threadPullRequest(ws.task(taskId), url) : undefined
  if (!taskId || !pr) return false
  openThreadPullRequest(ws, taskId, pr)
  return true
}
