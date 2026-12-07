import type { AutonomyGroupId } from './autonomy'

/** One action an agent took by itself under the autonomy policy, as the activity list in Settings shows it. */
export interface AutonomyActivityEntry {
  id: string
  at: number
  tool: string
  group: AutonomyGroupId | null
  taskId: string
  projectId: string | null
  /** One line in the agent's words of what changed, such as the routine's name. */
  summary: string
  undoable: boolean
  undoneAt?: number
  /** The ids its Undo needs; kept on the host, never sent to devices. */
  data?: Record<string, unknown>
}
