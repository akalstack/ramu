import { nextAction, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import type { Task } from '@ramu/shared/types'
import type { RamuBridge } from '@ramu/shared/api'

/** Whether the thread has work of its own to review or deliver: its own branch, or checks Ramu saw pass. */
export const hasOwnWork = (task: Task) => !!task.branch || !!task.lifecycle?.verified || !!task.pullRequest

/**
 * Whether Deliver is the thread's next step: it rests with committed work its base branch does not hold, and is not in
 * the line to deliver or delivered already. The header, its report card and the command palette all ask this.
 */
export function threadDeliverable(task: Task): boolean {
  return nextAction(threadLifecycle(task, task.goalState, task.lifecycle), hasOwnWork(task)) === 'deliver'
}

/** **Deliver**: the same thread delivery wherever it is pressed, along the project's deliver mode. */
export function deliverThread(invoke: RamuBridge['invoke'], taskId: string) {
  return invoke('threads.deliver', taskId)
}
