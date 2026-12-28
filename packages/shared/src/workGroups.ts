// What Work's open threads need. Apart from workThreads, which the phone's tests load in Node, because the lifecycle it
// reads brings in modules Node cannot resolve without a bundler.
import { threadLifecycle, threadUiState, type LifecycleGoal, type LifecycleTask } from './chat/threadLifecycle'

/** What an open thread needs, most urgent first. */
export type WorkGroupKey = 'needs-you' | 'running' | 'waiting' | 'landing' | 'idle'

/**
 * What an open thread needs, read from its shared UI state so it agrees with the row's glyph: Needs you while it asks
 * the person something, or failed; Running while its agent, or the checks it waits on, work; Waiting while it waits its
 * turn or a usage limit, or its goal waits, is paused or is blocked; Ready to land once it is ready for review or has an open pull
 * request; otherwise Idle.
 */
export function workGroup(task: LifecycleTask, goal?: LifecycleGoal | null): WorkGroupKey {
  if (task.status === 'needs-input' || (task.status === 'failed' && !task.doneAt)) return 'needs-you'
  const life = threadLifecycle(task, goal)
  const state = threadUiState(life)
  if (state === 'needs-you' || state === 'failed') return 'needs-you'
  if (state === 'running' || state === 'waiting-checks') return 'running'
  const held = state === 'waiting-limit' || state === 'blocked' || state === 'paused'
  // A goal waiting for a thread or a time goes on by itself, so it is not idle.
  const goalWaits = !!life.waiting && 'goal' in life.waiting && !!life.waiting.goal
  if (held || goalWaits || life.waiting?.on === 'room') return 'waiting'
  if (task.status === 'ready-for-review' || life.delivered?.via === 'pull-request') return 'landing'
  return 'idle'
}

/**
 * Whether a list shortened by "Show more" keeps the thread in view anyway: it needs the person, is at work or waits for
 * room, so nothing that matters now is ever folded away.
 */
export const staysInView = (task: LifecycleTask, goal?: LifecycleGoal | null) => {
  const key = workGroup(task, goal)
  return key !== 'landing' && key !== 'idle'
}
