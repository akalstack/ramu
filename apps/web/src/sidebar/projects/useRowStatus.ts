import { waitDelay } from '@ramu/shared/chat/delayedStatus'
import { threadStatus, turnWait, WORKING_STATUS, type ThreadStatus } from '@ramu/shared/chat/threadStatus'
import { sendMarkDelay, type WaitingSends } from '@ramu/shared/chat/waitingSend'
import type { Task } from '@ramu/shared/types'
import { useDelayedStatus } from '../../lib/useDelayedStatus'

/**
 * How a thread's row says it stands: `threadStatus`, with a turn just sent reading as work until its wait for room has
 * lasted. A done row says only that, whatever its last turn did or still waits for.
 */
export function useRowStatus(task: Task, unread: boolean, done: boolean): ThreadStatus | null {
  const wait = done ? null : turnWait(task, task.goalState)
  const waits = useDelayedStatus(task.id, wait && 'waiting', wait ? waitDelay(wait.since, Date.now()) : undefined)
  if (done) return null
  return wait && !waits ? WORKING_STATUS : threadStatus(task, unread, task.goalState)
}

/**
 * The messages waiting to be sent, for a thread's row: those in this device's outbox and those still going out from its
 * message box, marked by the rule the phone shares (`sendMarkDelay`).
 */
export function useRowWaiting(
  taskId: string,
  sends: readonly (WaitingSends | null)[],
  hostStatus: string | null,
): { count: number; attention: boolean } | null {
  const mine = sends.filter((some) => some !== null)
  const count = mine.reduce((sum, some) => sum + some.count, 0)
  const attention = mine.some((some) => some.attention)
  const since = Math.min(...mine.map((some) => some.since))
  const waits = useDelayedStatus(
    taskId,
    count ? 'waiting' : null,
    count ? sendMarkDelay({ attention, since }, hostStatus, Date.now()) : undefined,
  )
  return count && waits ? { count, attention } : null
}
