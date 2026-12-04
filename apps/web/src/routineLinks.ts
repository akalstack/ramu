import type { WorkspaceApi } from './workspace/workspace'

/** Opens Work → Routines on one routine; the page picks it once it is on screen. */
export function showRoutine(ws: Pick<WorkspaceApi, 'setSidebar'>, id: string) {
  ws.setSidebar('schedules')
  setTimeout(() => window.dispatchEvent(new CustomEvent('ramu:schedule', { detail: { id } })), 100)
}
