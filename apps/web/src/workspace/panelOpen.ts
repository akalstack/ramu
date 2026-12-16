// What the workspace panel's Files and Changes open, from the New tab page, the shortcuts and the thread's summary.
import type { GitStatus } from '@ramu/shared/types'
import type { WorkspaceApi } from './workspace'
import { isChangesView, openUncommitted } from './workspaceModel'

type PanelApi = Pick<WorkspaceApi, 'taskUi' | 'setSidebar' | 'activateView' | 'showChat' | 'openView'>

/** Files: the file shown last, or the file tree on its own when no file is open. */
export function openFiles(ws: PanelApi, taskId: string) {
  ws.setSidebar('explorer')
  const file = ws.taskUi[taskId]?.views.findLast((view) => view.kind === 'file')
  if (file) ws.activateView(taskId, file.id)
  else ws.showChat(taskId)
}

/** Changes: the change shown last, else the first uncommitted file, beside the tree of what changed. */
export function openChanges(
  ws: PanelApi,
  taskId: string,
  statuses: { repoId: string; status: Pick<GitStatus, 'entries'> }[] = [],
) {
  ws.setSidebar('scm')
  const change = ws.taskUi[taskId]?.views.findLast(isChangesView)
  if (change) return ws.activateView(taskId, change.id)
  ws.showChat(taskId)
  openUncommitted(ws, taskId, statuses)
}
