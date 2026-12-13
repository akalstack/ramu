import type { Task } from '../types/workspace'
import { parentThreadId } from '../workThreads'
import { shownDone } from './threadDone'
import { threadLifecycle, type LifecycleGoal, type LifecycleTask } from './threadLifecycle'
import { rowEmphasis } from './threadRowFact'
import { threadStatus } from './threadStatus'

/**
 * Where a thread another thread started stands, for the starting thread's list of them: at work, asking the person,
 * waiting its turn, stopped without finishing, or done (finished, verified, delivered or marked done).
 */
export type StartedGroup = 'working' | 'needs-you' | 'waiting' | 'idle' | 'done'

const ORDER: Record<StartedGroup, number> = { working: 0, 'needs-you': 1, waiting: 2, idle: 3, done: 4 }

type StartedTask = LifecycleTask &
  Pick<Task, 'id' | 'startedFrom' | 'createdAt' | 'step'> &
  Partial<Pick<Task, 'waitingOn' | 'lifecycle'>>

/** The same state its sidebar row reads, so a thread waiting on another reads as waiting, never as working or done. */
export function startedGroup(task: StartedTask, goal?: LifecycleGoal | null): StartedGroup {
  if (shownDone(task)) return 'done'
  const status = threadStatus(task, false, goal)
  if (status) {
    const emphasis = rowEmphasis(status)
    if (emphasis === 'ongoing') return 'working'
    if (emphasis === 'needs-you' || emphasis === 'failed') return 'needs-you'
    if (emphasis === 'held') return 'waiting'
    if (status.kind === 'finished') return 'done'
  }
  const lifecycle = threadLifecycle(task, goal, task.lifecycle)
  if (lifecycle.state === 'delivered' || lifecycle.state === 'verified' || lifecycle.outcome === 'finished')
    return 'done'
  return 'idle'
}

/**
 * The threads `parentTaskId` started on its own host that are not archived: those still going, at work first, then
 * those asking the person, waiting their turn or stopped, each in the order they were started; and those done, apart,
 * so a list can fold them. `goalOf` reads each thread's goal the way the device holds it.
 */
export function startedThreads<T extends StartedTask>(
  parentTaskId: string,
  tasks: readonly T[],
  goalOf: (task: T) => LifecycleGoal | null | undefined = () => undefined,
): { open: { task: T; group: Exclude<StartedGroup, 'done'> }[]; done: T[] } {
  const started = tasks
    .filter((task) => task.status !== 'archived' && parentThreadId(task) === parentTaskId)
    .map((task) => ({ task, group: startedGroup(task, goalOf(task)) }))
    .sort((a, b) => ORDER[a.group] - ORDER[b.group] || a.task.createdAt - b.task.createdAt)
  return {
    open: started.filter((entry): entry is { task: T; group: Exclude<StartedGroup, 'done'> } => entry.group !== 'done'),
    done: started.filter((entry) => entry.group === 'done').map((entry) => entry.task),
  }
}
