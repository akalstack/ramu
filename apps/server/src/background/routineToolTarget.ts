import type { Routine, RoutineInput } from '@ramu/shared/types'

// Where a routine an agent makes or changes runs, which the person rarely says in words.

/** A routine as `routine_create` and `routine_update` take it. */
export type ToolRoutine = Omit<RoutineInput, 'sourceTaskId' | 'targetTaskId' | 'projectId'> & {
  projectId?: string
  inThisThread?: boolean
}

/** A wait tells the thread that asked, as Schedule a message does, unless it only reads in threads of its own. */
export const tellsHere = (value: ToolRoutine): boolean => value.inThisThread ?? (value.once === true && !value.readOnly)

/** Asked for in a chat, new work also comes back there, unless a project or threads of its own were named. */
export const sendsHere = (value: ToolRoutine, inChat: boolean): boolean =>
  tellsHere(value) ||
  (inChat &&
    value.inThisThread === undefined &&
    !!value.prompt &&
    !value.readOnly &&
    !value.deliver &&
    value.projectId === undefined &&
    value.workspaceId === undefined)

/** An update replaces the routine, but not where it runs unless the replacement says so; null when it does. */
export function keptTarget(value: ToolRoutine, old: Routine) {
  if (value.inThisThread !== undefined || !old.targetTaskId || value.readOnly || value.deliver) return null
  if (!(value.prompt || value.once) || (value.projectId ?? old.projectId) !== old.projectId) return null
  return { projectId: old.projectId, workspaceId: old.workspaceId, targetTaskId: old.targetTaskId }
}
