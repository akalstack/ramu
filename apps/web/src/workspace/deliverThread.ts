import { useSyncExternalStore } from 'react'
import { nextAction, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import type { DeliveryAction, DeliveryMode } from '@ramu/shared/ship'
import type { Task } from '@ramu/shared/types'
import type { RamuBridge } from '@ramu/shared/api'
import { errorText } from '../lib/errors'

/** Whether the thread has work of its own to review or deliver: its own branch, or checks Ramu saw pass. */
export const hasOwnWork = (task: Task) => !!task.branch || !!task.lifecycle?.verified || !!task.pullRequest

/**
 * Whether Deliver is the thread's next step: it rests with committed work its base branch does not hold, and is not in
 * the line to deliver or delivered already. The header, its report card and the command palette all ask this.
 */
export function threadDeliverable(task: Task): boolean {
  return nextAction(threadLifecycle(task, task.goalState, task.lifecycle), hasOwnWork(task)) === 'deliver'
}

/**
 * A Deliver the person pressed whose card has not come from the host yet. The thread shows it at once as a Delivering
 * card, and its header as delivering; the host's card replaces it when it arrives, or it goes with the error.
 */
export interface PendingDelivery {
  taskId: string
  at: number
  mode?: DeliveryMode
  /** The card the host made for it, once the host said. */
  deliveryId?: string
  /** Why the host refused; the Ready to deliver card shows it until the next try. */
  error?: string
}

const pending = new Map<string, PendingDelivery>()
const listeners = new Set<() => void>()
/** A pending card the host never answered for goes after this long, so it never spins forever. */
const PENDING_LIMIT = 60_000

function set(taskId: string, value: PendingDelivery | null) {
  if (value) pending.set(taskId, value)
  else pending.delete(taskId)
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The Deliver the person just pressed for this thread, until the host's card stands in for it. */
export function usePendingDelivery(taskId: string | undefined): PendingDelivery | undefined {
  const read = () => (taskId ? pending.get(taskId) : undefined)
  return useSyncExternalStore(subscribe, read, read)
}

/** The host's card for the pending delivery arrived, or it is in line already: the pending card steps aside. */
export function settlePendingDelivery(taskId: string) {
  const entry = pending.get(taskId)
  if (entry && !entry.error) set(taskId, null)
}

/** Forgets the error a Deliver left, as the person dismisses it or tries again. */
export function clearDeliveryError(taskId: string) {
  if (pending.get(taskId)?.error) set(taskId, null)
}

/**
 * **Deliver**: the same thread delivery wherever it is pressed, along the project's deliver mode or the one picked.
 * The thread shows it as delivering at once; the host's answer settles it, and a refusal takes it back with its reason.
 */
export async function deliverThread(invoke: RamuBridge['invoke'], taskId: string, mode?: DeliveryMode) {
  const at = Date.now()
  set(taskId, { taskId, at, ...(mode ? { mode } : {}) })
  const timer = setTimeout(() => {
    if (pending.get(taskId)?.at === at && !pending.get(taskId)?.error) set(taskId, null)
  }, PENDING_LIMIT)
  try {
    const result = await invoke('threads.deliver', taskId, mode)
    if (pending.get(taskId)?.at === at)
      // A pull request has no card in the transcript: the thread's own turn takes it from here.
      set(
        taskId,
        result.deliveryId && result.mode !== 'pr' ? { ...pending.get(taskId)!, deliveryId: result.deliveryId } : null,
      )
    return result
  } catch (error) {
    clearTimeout(timer)
    if (pending.get(taskId)?.at === at) set(taskId, { taskId, at, error: errorText(error) })
    throw error
  }
}

/** A control on a delivery: Stop, Retry, Skip, Move, Revert or Fix with agent. */
export function deliveryAction(invoke: RamuBridge['invoke'], taskId: string, action: DeliveryAction) {
  return invoke('threads.deliveryAction', taskId, action)
}

/** How each deliver mode reads in the Deliver menu and the Ready to deliver card. */
export const DELIVER_MODES: Record<DeliveryMode, { label: string; target: string }> = {
  merge: { label: 'Land on main', target: 'Lands on main' },
  push: { label: 'Land on main and push', target: 'Lands on main and pushes' },
  pr: { label: 'Open pull request', target: 'Opens a pull request' },
}
