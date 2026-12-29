import { waitDelay } from '@ramu/shared/chat/delayedStatus'
import { threadStatus, turnWait, WORKING_STATUS, type ThreadStatus } from '@ramu/shared/chat/threadStatus'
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

/** Messages a thread's row counts: those in this device's outbox and those still going out from its message box. */
interface RowMessages {
  outboxed: { count: number; attention: boolean; since: number } | null
  unsent: { waiting: number; failed: number }
}

/**
 * The messages waiting to be sent, for a thread's row. One on its way to a reachable host is not counted until it has
 * taken a while; one that failed, waits for its files or has no host to go to counts at once.
 */
export function useRowWaiting(
  taskId: string,
  { outboxed, unsent }: RowMessages,
  reachable: boolean,
): { count: number; attention: boolean } | null {
  const count = (outboxed?.count ?? 0) + unsent.waiting + unsent.failed
  const attention = !!outboxed?.attention || unsent.failed > 0
  const real = attention || unsent.waiting > 0 || !reachable
  const waits = useDelayedStatus(
    taskId,
    count ? 'waiting' : null,
    real ? 0 : outboxed ? waitDelay(outboxed.since, Date.now()) : undefined,
  )
  return count && waits ? { count, attention } : null
}
