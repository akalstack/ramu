import { randomUUID } from 'node:crypto'
import { autonomyGroup, type AutonomyGroupId } from '@ramu/shared/autonomy'
import type { AutonomyActivityEntry } from '@ramu/shared/autonomyActivity'
import type { Workspace } from '../workspace/workspace'

const KEY = 'autonomy-activity'
/** Enough to find what agents did this week; older entries fall off. */
const KEEP = 200

/** Reverses one recorded action from the ids its call returned. */
export type Undoer = (data: Record<string, unknown>) => Promise<void> | void

/**
 * What agents did by themselves under the autonomy policy's Undo tier, newest first, with Undo where Ramu can reverse
 * it. Each entry keeps only the ids its undo needs, never the call's full input.
 */
export class AutonomyActivity {
  private readonly undoers = new Map<string, Undoer>()

  constructor(
    private readonly workspace: Pick<Workspace, 'getAppState' | 'setAppState'>,
    private readonly changed: () => void = () => {},
  ) {}

  /** How a tool's action is reversed, from the data `record` kept for it. */
  undoable(tool: string, undo: Undoer): void {
    this.undoers.set(tool, undo)
  }

  list(): AutonomyActivityEntry[] {
    const stored = this.workspace.getAppState<unknown>(KEY, [])
    return Array.isArray(stored) ? (stored as AutonomyActivityEntry[]) : []
  }

  record(entry: {
    tool: string
    taskId: string
    projectId: string | null
    summary: string
    data?: Record<string, unknown>
    at?: number
  }): AutonomyActivityEntry {
    const group: AutonomyGroupId | null = autonomyGroup(entry.tool)?.id ?? null
    const saved: AutonomyActivityEntry = {
      id: randomUUID(),
      at: entry.at ?? Date.now(),
      tool: entry.tool,
      group,
      taskId: entry.taskId,
      projectId: entry.projectId,
      summary: entry.summary.slice(0, 300),
      undoable: !!entry.data && this.undoers.has(entry.tool),
      ...(entry.data ? { data: entry.data } : {}),
    }
    this.workspace.setAppState(KEY, [saved, ...this.list()].slice(0, KEEP))
    this.changed()
    return saved
  }

  async undo(id: string): Promise<AutonomyActivityEntry> {
    const entry = this.list().find((item) => item.id === id)
    if (!entry) throw new Error('That action is no longer in the list.')
    if (entry.undoneAt) return entry
    const undo = this.undoers.get(entry.tool)
    if (!entry.undoable || !undo || !entry.data) throw new Error('Ramu cannot undo this one. Change it where it lives.')
    await undo(entry.data)
    const undone = { ...entry, undoneAt: Date.now() }
    this.workspace.setAppState(
      KEY,
      this.list().map((item) => (item.id === id ? undone : item)),
    )
    this.changed()
    return undone
  }
}
