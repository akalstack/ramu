import type { Task } from '../types/workspace'
import { parentThreadId } from '../workThreads'
import { startedCounts, startedGroup, startedSplit, type StartedGroup } from './startedThreads'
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
  { name: 'Agents', rows: ['agents'] },
  { name: 'Changes', rows: ['changes', 'pull-request', 'commit'] },
  { name: 'Artifacts', rows: ['results'] },
  { name: 'Instructions', rows: ['instructions'] },
  { name: 'Threads', rows: ['threads', 'origin'] },
  { name: 'Checkpoint', rows: ['checkpoint'] },
  { name: 'Sources', rows: ['sources'] },
  // A project's own: its folder, the repositories its threads used and its host, which its conversation does not name.
  { name: 'Project details', rows: ['folder', 'repositories', 'host'] },
] as const

export type SummaryRowName = (typeof SUMMARY_GROUPS)[number]['rows'][number]

/** How many results or started threads show before the rest wait behind View all. */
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

/** One phrase of the summary: an English catalog key with its numbers. */
export interface SummaryPart {
  text: string
  values: Record<string, number>
}

/** What a thread's or chat's summary says about the threads it leads, for the desktop popover and the phone alike. */
export interface ThreadSummary<T = unknown> {
  /** Whether any of them asks the person, which marks the summary's button. */
  needsYou: boolean
  /** Counts in the order that matters, then open pull requests, then finished and done: English catalog keys with their numbers. */
  parts: SummaryPart[]
  /** All of them: those asking the person first, then at work, waiting, stopped, finished and done. */
  threads: { task: T; group: StartedGroup }[]
}

const SUMMARY_ORDER: Record<StartedGroup, number> = {
  'needs-you': 0,
  working: 1,
  waiting: 2,
  idle: 3,
  finished: 4,
  done: 5,
}

export function threadSummary<T extends SummaryTask>(
  taskId: string,
  tasks: readonly T[],
  goalOf: (task: T) => LifecycleGoal | null | undefined = () => undefined,
): ThreadSummary<T> {
  const led = threadsOf(taskId, tasks).map((task) => ({ task, group: startedGroup(task, goalOf(task)) }))
  const open = led.flatMap(({ group }) => (group === 'done' ? [] : [{ group: group as Exclude<StartedGroup, 'done'> }]))
  const done = led.length - open.length
  const finished = open.filter(({ group }) => group === 'finished').length
  const pulls = led.filter(({ task }) => task.pullRequest?.state === 'open').map(({ task }) => task.pullRequest!.number)
  return {
    needsYou: led.some(({ group }) => group === 'needs-you'),
    parts: [
      ...startedSplit(startedCounts(open)),
      ...pulls.map((number): SummaryPart => ({ text: '#{0} open', values: { '0': number } })),
      ...(finished ? [{ text: '{0} finished', values: { '0': finished } }] : []),
      ...(done ? [{ text: '{0} done', values: { '0': done } }] : []),
    ],
    threads: led.sort((a, b) => SUMMARY_ORDER[a.group] - SUMMARY_ORDER[b.group]),
  }
}
