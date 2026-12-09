// The one way the app opens a thread: the thread with where it was opened from. The shared rules
// (`@ramu/shared/navigation`) decide the section beside it; this applies them to the host's store.
import { placeThread, type NavOrigin } from '@ramu/shared/navigation'
import { sectionOf } from '@ramu/shared/sections'
import type { WorkspaceApi } from '../workspace/workspace'

type Store = Pick<WorkspaceApi, 'ui' | 'openTask' | 'setSidebar'>

/** An entry point with no place of its own: a notification, a link, the palette or search. */
export const NO_ORIGIN: NavOrigin = { kind: 'none' }

/** Where the store is now, as the origin of a thread opened from its list or its center. */
export const hereOrigin = (store: Pick<WorkspaceApi, 'ui'>): NavOrigin =>
  sectionOf(store.ui.sidebar) === 'needs-you' ? { kind: 'needs-you' } : { kind: 'threads' }

/** Opens a thread on the host whose store this is. From Needs you its list stays beside it; from anywhere else it opens in Threads. */
export function openThread(store: Store, taskId: string, origin = hereOrigin(store)): void {
  const placement = placeThread({ thread: { taskId }, origin })
  store.openTask(taskId)
  if (placement.section === 'needs-you') store.setSidebar('needs-you')
  // Threads keeps a workspace tool that was open; any other section, and Threads' overview, open its list.
  else if (sectionOf(store.ui.sidebar) !== 'threads' || store.ui.sidebar === 'work') store.setSidebar('projects')
}
