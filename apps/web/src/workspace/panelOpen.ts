// What the workspace panel's Explorer and Source control open, from the New tab page, the shortcuts and the thread's summary.
import type { GitStatus } from '@ramu/shared/types'
import type { WorkspaceApi } from './workspace'
import { isChangesView, openUncommitted } from './workspaceModel'

type PanelApi = Pick<WorkspaceApi, 'taskUi' | 'activateView' | 'openView'>

/** Explorer: its tab, which is added once per workspace and shown again when it is already there. */
export function openFiles(ws: Pick<PanelApi, 'openView'>, taskId: string) {
  ws.openView(taskId, { kind: 'explorer' })
}

/** Source control: its tab (changed files, commit, stage and branches), added once per workspace. */
export function openSourceControl(ws: Pick<PanelApi, 'openView'>, taskId: string) {
  ws.openView(taskId, { kind: 'scm' })
}

/** Sources: its tab, which is added once per workspace and shown again when it is already there. */
export function openSources(ws: Pick<PanelApi, 'openView'>, taskId: string) {
  ws.openView(taskId, { kind: 'sources' })
}

/** The thread's changes: the change shown last, else the first uncommitted file; Source control when nothing changed. */
export function openChanges(
  ws: PanelApi,
  taskId: string,
  statuses: { repoId: string; status: Pick<GitStatus, 'entries'> }[] = [],
) {
  const change = ws.taskUi[taskId]?.views.findLast(isChangesView)
  if (change) return ws.activateView(taskId, change.id)
  if (statuses.some(({ status }) => status.entries.length)) return openUncommitted(ws, taskId, statuses)
  openSourceControl(ws, taskId)
}
