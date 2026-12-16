import type { TaskUiState } from '../types'

/** Tab changes stay instant; animate only when removing the panel's last tabs. */
export function closingPanel(state: TaskUiState | undefined, viewIds: string[]): 'editor' | null {
  if (!state) return null
  const closing = new Set(viewIds)
  const tabs = state.views.filter((view) => view.kind !== 'agent')
  return tabs.some((view) => view.id === state.activeViewId) && tabs.every((view) => closing.has(view.id))
    ? 'editor'
    : null
}
