import type { Task } from '../types/workspace'
import { parentThreadId } from '../workThreads'
import { startedCounts, startedGroup, startedSplit, type StartedGroup } from './startedThreads'
import type { LifecycleGoal, LifecycleTask } from './threadLifecycle'

type SummaryTask = LifecycleTask &
  Pick<Task, 'id' | 'status' | 'startedFrom' | 'reportsTo' | 'pullRequest'> &
  Partial<Pick<Task, 'step' | 'waitingOn' | 'lifecycle'>>

/**
 * The open threads a thread or chat leads, as the sidebar nests them: those it started or that report to it, and
 * theirs in turn. Archived threads are left out.
 */
export function threadsOf<T extends Pick<Task, 'id' | 'status' | 'startedFrom' | 'reportsTo'>>(
  taskId: string,
  tasks: readonly T[],
): T[] {
  const under = new Set([taskId])
  const found: T[] = []
  let waiting = tasks.filter((task) => task.status !== 'archived' && task.id !== taskId)
  for (let more = true; more;) {
    more = false
    waiting = waiting.filter((task) => {
      const parent = parentThreadId(task)
      if (!(parent && under.has(parent)) && !(task.reportsTo && under.has(task.reportsTo))) return true
      under.add(task.id)
      found.push(task)
      more = true
      return false
    })
  }
  return found
}

/** One phrase of the summary: an English catalog key with its numbers. */
export interface SummaryPart {
  text: string
  values: Record<string, number>
}

/** What a thread's or chat's summary says about the threads it leads, for the desktop popover and the phone alike. */
export interface ThreadSummary {
  /** Whether any of them asks the person, which marks the summary's button. */
  needsYou: boolean
  /** Counts in the order that matters, then open pull requests, then done: English catalog keys with their numbers. */
  parts: SummaryPart[]
  /** How many of them there are, done ones included. */
  total: number
}

export function threadSummary<T extends SummaryTask>(
  taskId: string,
  tasks: readonly T[],
  goalOf: (task: T) => LifecycleGoal | null | undefined = () => undefined,
): ThreadSummary {
  const led = threadsOf(taskId, tasks).map((task) => ({ task, group: startedGroup(task, goalOf(task)) }))
  const unfinished = led.flatMap(({ group }) =>
    group === 'done' ? [] : [{ group: group as Exclude<StartedGroup, 'done'> }],
  )
  const done = led.length - unfinished.length
  const pulls = led.filter(({ task }) => task.pullRequest?.state === 'open').map(({ task }) => task.pullRequest!.number)
  return {
    needsYou: led.some(({ group }) => group === 'needs-you'),
    parts: [
      ...startedSplit(startedCounts(unfinished)),
      ...pulls.map((number): SummaryPart => ({ text: '#{0} open', values: { '0': number } })),
      ...(done ? [{ text: '{0} done', values: { '0': done } }] : []),
    ],
    total: led.length,
  }
}

/** A pull request's stage as the summary words it: an English catalog key. */
export function pullRequestStage(pullRequest: { draft?: boolean; state: string }): string {
  return pullRequest.draft
    ? 'Draft'
    : pullRequest.state === 'open'
      ? 'Open'
      : pullRequest.state === 'merged'
        ? 'Merged'
        : 'Closed'
}
