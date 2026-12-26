import { useSyncExternalStore } from 'react'
import type { WorkspaceApi } from '../workspace/workspace'

/** Opens the Routines section on one routine; the section picks it once it is on screen. */
export function showRoutine(ws: Pick<WorkspaceApi, 'setSidebar'>, id: string) {
  ws.setSidebar('routines')
  setTimeout(() => window.dispatchEvent(new CustomEvent('ramu:routine', { detail: { id } })), 100)
}

/** The routine open in each conversation's Routines tab; none shows the tab's list. */
const beside = new Map<string, string>()
const listeners = new Set<() => void>()

export function setRoutineBeside(taskId: string, id: string | null) {
  if (id) beside.set(taskId, id)
  else beside.delete(taskId)
  listeners.forEach((listener) => listener())
}

export const useRoutineBeside = (taskId: string) =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => beside.get(taskId) ?? null,
  )

/** Opens one routine beside the conversation it was made in, which stays on screen. */
export function openRoutineBeside(ws: Pick<WorkspaceApi, 'openView'>, taskId: string, id: string) {
  setRoutineBeside(taskId, id)
  ws.openView(taskId, { kind: 'routines' })
}
