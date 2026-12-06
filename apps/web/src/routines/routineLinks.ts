import type { WorkspaceApi } from '../workspace/workspace'

/** Opens the Routines section on one routine; the section picks it once it is on screen. */
export function showRoutine(ws: Pick<WorkspaceApi, 'setSidebar'>, id: string) {
  ws.setSidebar('routines')
  setTimeout(() => window.dispatchEvent(new CustomEvent('ramu:routine', { detail: { id } })), 100)
}
