// What Work's open threads need. Apart from workThreads, which the phone's tests load in Node, because the lifecycle it
// reads brings in modules Node cannot resolve without a bundler.
import type { Task } from './types/workspace'
import { threadLifecycle, type LifecycleGoal, type LifecycleTask } from './chat/threadLifecycle'
import { threadStanding } from './chat/threadStatus'

/** What an open thread needs, most urgent first. */
export type WorkGroupKey = 'needs-you' | 'running' | 'waiting' | 'landing' | 'idle'

type WorkTask = LifecycleTask & Partial<Pick<Task, 'step' | 'waitingOn'>>

/**
 * What an open thread needs, read from how it stands (`threadStanding`) so it agrees with its row and its group: Needs
 * you while it asks the person something, or failed; Running while something of it runs now; Waiting while it goes on
 * by itself later, or is blocked or paused; Ready to land once it is ready for review or has an open pull request;
 * otherwise Idle.
 */
export function workGroup(task: WorkTask, goal?: LifecycleGoal | null): WorkGroupKey {
  if (task.status === 'needs-input' || (task.status === 'failed' && !task.doneAt)) return 'needs-you'
  const standing = threadStanding(task, goal)
  if (standing === 'needs-you') return 'needs-you'
  if (standing === 'working') return 'running'
  if (standing !== 'resting') return 'waiting'
  if (task.status === 'ready-for-review' || threadLifecycle(task, goal).delivered?.via === 'pull-request')
    return 'landing'
  return 'idle'
}

/**
 * Whether a list shortened by "Show more" keeps the thread in view anyway: it needs the person, is at work or waits,
 * so nothing that matters now is ever folded away.
 */
export const staysInView = (task: WorkTask, goal?: LifecycleGoal | null) => {
  const key = workGroup(task, goal)
  return key !== 'landing' && key !== 'idle'
}
