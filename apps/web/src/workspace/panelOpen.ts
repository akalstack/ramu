// What the workspace panel's Explorer and Source control open, from the + menu, the shortcuts and the thread's summary.
import type { WorkspaceApi } from './workspace'
import { THREADS_VIEW } from './workspaceModel'

type PanelApi = Pick<WorkspaceApi, 'openView'>

/**
 * Files. Beside an open file its list is enough, so only the list comes back; Changes turns into Files, as Files turns
 * into Changes.
 */
export function openFiles(ws: Pick<WorkspaceApi, 'openView' | 'setSidebar' | 'taskUi'>, taskId: string) {
  const state = ws.taskUi[taskId]
  const inChanges = state?.views.find((view) => view.id === state.activeViewId)?.kind === 'scm'
  ws.setSidebar('explorer')
  if (inChanges) ws.openView(taskId, { kind: 'explorer' })
}

/** Changes: Files turns into it, and beside anything else it is a tab of its own, once per workspace. */
export function openSourceControl(ws: PanelApi, taskId: string) {
  ws.openView(taskId, { kind: 'scm' })
}

/** Threads: a project's list of them, which it always has, or a thread's own, a tab like the others. */
export function openThreads(ws: PanelApi, taskId: string, project: boolean) {
  ws.openView(taskId, project ? THREADS_VIEW : { kind: 'started' })
}

/** Context: the repositories and folders a project works with. */
export function openContextList(ws: PanelApi, taskId: string) {
  ws.openView(taskId, { kind: 'repositories' })
}

/** Sources: its tab, which is added once per workspace and shown again when it is already there. */
export function openSources(ws: PanelApi, taskId: string) {
  ws.openView(taskId, { kind: 'sources' })
}

/** Everything of one kind that came of a project's threads, in its tab. */
export function openWorkList(ws: PanelApi, taskId: string, kind: 'pulls' | 'outputs' | 'routines') {
  ws.openView(taskId, { kind })
}
