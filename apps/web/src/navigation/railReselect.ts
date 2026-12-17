// Choosing the section already on screen again (⌘1 on a thread), like tapping a phone's active tab.
import type { WorkspaceUiState } from '@ramu/shared/types'

/**
 * Whether pressing Threads again while Threads is on screen goes back to its list: from an open thread, a workspace tool,
 * or the overview, which still remembers the thread left last and would otherwise reopen it. A new thread being written
 * stays, so its draft is not dropped.
 */
export function reselectShowsThreadList(
  ui: Pick<WorkspaceUiState, 'sidebar' | 'activeTaskId'>,
  composing: boolean,
): boolean {
  if (composing) return false
  return ui.sidebar !== 'projects' || !!ui.activeTaskId
}
