// The one way the app opens a thread: in Threads, beside the thread list, wherever it was opened from.
import { sectionOf } from '@ramu/shared/sections'
import type { WorkspaceApi } from '../workspace/workspace'

type Store = Pick<WorkspaceApi, 'ui' | 'openTask' | 'setSidebar'>

/** Opens a thread on the host whose store this is, in Threads. */
export function openThread(store: Store, taskId: string): void {
  store.openTask(taskId)
  // Threads keeps a workspace tool that was open; any other section, and Threads' overview, open its list.
  if (sectionOf(store.ui.sidebar) !== 'threads' || store.ui.sidebar === 'work') store.setSidebar('projects')
}
