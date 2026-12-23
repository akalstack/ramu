// What the workspace panel's Explorer and Source control open, from the + menu, the shortcuts and the thread's summary.
import type { WorkspaceApi } from './workspace'

type PanelApi = Pick<WorkspaceApi, 'openView'>

/** Explorer: its tab, which is added once per workspace and shown again when it is already there. */
export function openFiles(ws: PanelApi, taskId: string) {
  ws.openView(taskId, { kind: 'explorer' })
}

/** Changes: its own tab beside Files or an open file, added once per workspace and shown again after that. */
export function openSourceControl(ws: PanelApi, taskId: string) {
  ws.openView(taskId, { kind: 'scm' })
}

/** Sources: its tab, which is added once per workspace and shown again when it is already there. */
export function openSources(ws: PanelApi, taskId: string) {
  ws.openView(taskId, { kind: 'sources' })
}
