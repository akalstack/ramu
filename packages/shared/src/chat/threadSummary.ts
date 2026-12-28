import type { Task } from '../types/workspace'
import { parentThreadId } from '../workThreads'
import { startedGroup } from './startedThreads'
import type { LifecycleGoal, LifecycleTask } from './threadLifecycle'
import { derivedBranch } from './threadRowFact'

/**
 * What a thread's summary shows and in what order, the same for every device: what it is doing now, what came of it
 * and what to do with that, then where it belongs. Each group is
 * drawn under its name; a row with nothing to say is left out, and so is a group without rows.
 * What is live and may need a tap or a Stop (commands, servers) has its chip by the message box and is not repeated.
 */
export const SUMMARY_GROUPS = [
  { name: 'Models used', rows: ['agent'] },
  { name: 'Goal', rows: ['goal'] },
  { name: 'Plan', rows: ['progress'] },
  { name: 'Threads', rows: ['threads', 'origin'] },
  { name: 'Agents', rows: ['agents'] },
  { name: 'Changes', rows: ['changes', 'pull-request', 'commit'] },
  { name: 'Artifacts', rows: ['results'] },
  { name: 'Instructions', rows: ['instructions'] },
  { name: 'Checkpoint', rows: ['checkpoint'] },
  { name: 'Sources', rows: ['sources'] },
  // A project's own: its folder, the repositories its threads used and its host, which its conversation does not name.
  { name: 'Project details', rows: ['folder', 'repositories', 'host'] },
] as const

export type SummaryRowName = (typeof SUMMARY_GROUPS)[number]['rows'][number]

/** How many results show before the rest wait behind View all. */
export const SUMMARY_SHOWN = 3

/**
 * Whether the summary names the thread's branch: it has changes or a pull request, or the branch says something the
 * title does not. An untouched thread on its default branch, or on the one Ramu named after it, has nothing to open.
 */
export const showsSummaryBranch = (thread: {
  changed: boolean
  pullRequest: boolean
  branch?: string | null
  title?: string
  branchFromTitle?: boolean
}): boolean =>
  thread.changed ||
  thread.pullRequest ||
  (!!thread.branch &&
    !/^(main|master)$/.test(thread.branch) &&
    !derivedBranch(thread.branch, thread.title, thread.branchFromTitle))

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

/** Whether any thread a thread leads asks the person, waits for an approval or failed, which marks its summary's button. */
export const startedNeedsYou = <T extends SummaryTask>(
  taskId: string,
  tasks: readonly T[],
  goalOf: (task: T) => LifecycleGoal | null | undefined = () => undefined,
): boolean => threadsOf(taskId, tasks).some((task) => startedGroup(task, goalOf(task)) === 'needs-you')
