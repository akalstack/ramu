import type { Task } from '@ramu/shared/types'

/**
 * Whether the title bar names the host. A start page's bar, and the row under a started conversation's message box
 * (`ThreadPlaceRow`), already do, with what can be done about it; the title bar does only where neither is drawn.
 */
export const headerNamesHost = ({
  starting,
  task,
  viewOnly,
}: {
  starting: boolean | 'chat'
  task: Pick<Task, 'status' | 'executionState'> | undefined
  viewOnly: boolean
}) => !starting && (viewOnly || !task?.executionState || task.status === 'archived')
