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

/**
 * Opens a pull request in the panel of the chat or thread that lists it, read through the checkout of the thread it came
 * from. One of a thread on another host opens on the Pull requests page, which reads every host.
 */
export function openWorkPullRequest(
  ws: Workspace,
  hostId: string,
  paneTaskId: string,
  thread: { host: string; task: Pick<Task, 'id'> },
  pr: TaskPullRequest,
) {
  if (thread.host !== hostId) return showPullRequest(ws, pr.url, pr.state !== 'open')
  if (thread.task.id === paneTaskId) return openThreadPullRequest(ws, paneTaskId, pr)
  const held = ws.bindings[thread.task.id]
  // Not read yet, the panel reads them; known not to hold the repository, only the page can show it.
  if (!pr.repoId || (held && !outsideRepository(pr.repoId) && !held.some((binding) => binding.repoId === pr.repoId)))
    return showPullRequest(ws, pr.url, pr.state !== 'open')
  const { repoId, url, number, title } = pr
  ws.openView(paneTaskId, { kind: 'pull-request', taskId: thread.task.id, repoId, url, number, title })
}

/** The same for a thread that only names the address; one it isn't linked to opens on the Pull requests page. */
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
