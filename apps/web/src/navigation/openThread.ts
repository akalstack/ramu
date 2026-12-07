// The one way the app opens a thread: the thread with where it was opened from. The shared rules
// (`@ramu/shared/navigation`) decide the section beside it; this applies them to the host's store.
import { originOfSection, placeThread, type NavOrigin } from '@ramu/shared/navigation'
import { sectionOf } from '@ramu/shared/sections'
import { isRamuChat } from '@ramu/shared/workThreads'
import type { WorkspaceApi } from '../workspace/workspace'
import { selectTopic, selectedTopic } from '../ramu/topics'

type Store = Pick<WorkspaceApi, 'ui' | 'task' | 'openTask' | 'setSidebar' | 'showRamu'>

/** An entry point with no place of its own: a notification, a link, the palette or search. */
export const NO_ORIGIN: NavOrigin = { kind: 'none' }

/** Where the store is now, as the origin of a thread opened from its list or its center. */
export const hereOrigin = (store: Pick<WorkspaceApi, 'ui'>, host: string): NavOrigin =>
  originOfSection(sectionOf(store.ui.sidebar), selectedTopic(host))

/**
 * Opens a thread on the host whose store this is. From Needs you or Ramu that section's list stays beside it; from
 * anywhere else it opens in Threads, and a Ramu conversation opens as Ramu's chat rather than as a thread pane.
 */
export function openThread(store: Store, host: string, taskId: string, origin = hereOrigin(store, host)): void {
  const task = store.task(taskId)
  const conversation = task && isRamuChat(task) ? { topicId: task.topic?.id ?? null } : undefined
  const placement = placeThread({ thread: { taskId, ...(conversation ? { conversation } : {}) }, origin })
  if (placement.center === 'ramu-chat') {
    selectTopic(host, placement.topicId)
    store.showRamu()
    return
  }
  store.openTask(taskId)
  if (placement.section !== 'threads') store.setSidebar(placement.section)
  // Threads keeps a workspace tool that was open; any other section, and Threads' overview, open its list.
  else if (sectionOf(store.ui.sidebar) !== 'threads' || store.ui.sidebar === 'work') store.setSidebar('projects')
}
