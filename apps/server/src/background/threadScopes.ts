import { normalizeScope } from '@ramu/shared/threadScope'
import type { Workspace } from '../workspace/workspace'

/** The app_state key of a thread's declared scope: the paths and globs it said it would change when it started. */
export const scopeKey = (taskId: string) => `thread-scope:${taskId}`

export function saveScope(workspace: Pick<Workspace, 'setAppState'>, taskId: string, scope: readonly string[]): void {
  const clean = normalizeScope(scope)
  if (clean.length) workspace.setAppState(scopeKey(taskId), clean)
}

export function scopeOf(workspace: Pick<Workspace, 'getAppState'>, taskId: string): string[] {
  const stored = workspace.getAppState<unknown>(scopeKey(taskId), [])
  return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : []
}
