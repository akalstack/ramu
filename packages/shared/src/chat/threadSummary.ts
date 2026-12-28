import type { Task } from '../types/workspace'
import { parentThreadId } from '../workThreads'
import { startedGroup } from './startedThreads'
import type { LifecycleGoal, LifecycleTask } from './threadLifecycle'
import { derivedBranch } from './threadRowFact'

/**
 * What the details of a project and of a thread show and in what order, the same for every device: what it is doing,
 * what came of it, then where it works and what it runs on. Each group is drawn under its name; a row with nothing to
 * say is left out, and so is a group without rows.
 * What is live and may need a tap or a Stop (commands, servers) has its chip by the message box and is not repeated.
 */
export const PROJECT_DETAILS = [
  { name: 'State', rows: ['state'] },
  { name: 'Needs you', rows: ['needs-you'] },
  { name: 'Goal', rows: ['goal'] },
  { name: 'Plan', rows: ['progress'] },
  { name: 'Threads', rows: ['threads'] },
  { name: 'Agents', rows: ['agents'] },
  { name: 'Changes', rows: ['changes'] },
  { name: 'Pull requests', rows: ['pulls'] },
  { name: 'Artifacts', rows: ['results'] },
  { name: 'Routines', rows: ['routines'] },
  { name: 'Context', rows: ['folder', 'context', 'instructions'] },
  { name: 'Models used', rows: ['agent'] },
  { name: 'About', rows: ['host', 'origin'] },
  { name: 'Sources', rows: ['sources'] },
] as const

export const THREAD_DETAILS = [
  { name: 'State', rows: ['state'] },
  { name: 'Goal', rows: ['goal'] },
  { name: 'Plan', rows: ['progress'] },
  { name: 'Changes', rows: ['changes', 'commit', 'pull-request'] },
  { name: 'Artifacts', rows: ['results'] },
  { name: 'Threads', rows: ['threads'] },
  { name: 'Agents', rows: ['agents'] },
  { name: 'Repository', rows: ['place'] },
  { name: 'Instructions', rows: ['instructions'] },
  { name: 'Models used', rows: ['agent'] },
  { name: 'About', rows: ['host', 'origin'] },
  { name: 'Sources', rows: ['sources'] },
  { name: 'Checkpoint', rows: ['checkpoint'] },
] as const

type SummaryGroup = (typeof PROJECT_DETAILS)[number] | (typeof THREAD_DETAILS)[number]
export type SummaryRowName = SummaryGroup['rows'][number]

/** The groups of one conversation's details, in order. */
export const detailsGroups = (project: boolean): readonly SummaryGroup[] => (project ? PROJECT_DETAILS : THREAD_DETAILS)

/** What the view is called, everywhere it is named. */
export const detailsName = (project: boolean) => (project ? 'Project details' : 'Thread details')

/** Many names as one line, such as “GitHub, Figma +3”: the first two, and how many more there are. */
export const namesLine = (names: readonly string[], shown = 2): string =>
  names.length > shown ? `${names.slice(0, shown).join(', ')} +${names.length - shown}` : names.join(', ')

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
