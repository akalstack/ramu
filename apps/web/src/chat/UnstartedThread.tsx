import type { ReactNode } from 'react'
import type { Task } from '@ramu/shared/types'
import { ConversationState } from './ConversationState'
import { ParkedThreadView, useParkedThread } from './ParkedThread'

/**
 * A thread's pane while it has no conversation to open. One whose agent waits (for room, or for the thread it starts
 * after) shows its first message as soon as the host names it, without waiting for the list of conversations; until
 * then the pane says it loads. `children` is the empty thread's message box.
 */
export function UnstartedThread({
  taskId,
  task,
  loading,
  hostName,
  children,
}: {
  taskId: string
  task: Task | undefined
  /** The thread's conversations have not been read yet. */
  loading: boolean
  hostName: string
  children: ReactNode
}) {
  const parked = useParkedThread(taskId)
  if (parked.data && task) return <ParkedThreadView task={task} parked={parked.data} />
  // The thread list already says its agent waits or is starting, so an empty message box would be wrong.
  const starts = (!!task?.startSettings && !parked.isError) || (parked.isPending && task?.hold?.kind === 'room')
  if (loading || starts) return <ConversationState state="loading" hostName={hostName} />
  return children
}
