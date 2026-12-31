// The Threads list beside a chat: which one group each thread is in, the same on the desktop and the phone.
import type { Task } from '../types/workspace'
import type { TaskPullRequest } from '../types/forge'
import { shownDone } from './threadDone'
import { threadStanding, threadStatus, type ThreadStatus } from './threadStatus'
import { threadLifecycle, type LifecycleGoal, type LifecycleTask } from './threadLifecycle'

/**
 * The groups in the order they show. `working` is only what runs now; `waiting` goes on by itself later, and also holds a
 * blocked goal, first and marked, since it asks nothing that Needs you could show but does not go on without the person.
 * `idle` holds what fits nowhere else: a thread the person stopped or paused, or one nothing was sent to.
 * `finished` ended by itself and is still open; only a thread marked done is under `done`, so nothing else moves a row there.
 */
export const THREAD_BOARD_GROUPS = [
  'needs-you',
  'review',
  'working',
  'waiting',
  'merging',
  'finished',
  'idle',
  'done',
] as const
export type ThreadBoardGroup = (typeof THREAD_BOARD_GROUPS)[number]

/** Each group's heading, an English catalog key. */
export const THREAD_BOARD_LABELS: Record<ThreadBoardGroup, string> = {
  'needs-you': 'Needs you',
  review: 'Ready for review',
  working: 'Working',
  waiting: 'Waiting',
  merging: 'Merging',
  finished: 'Finished',
  idle: 'Idle',
  done: 'Done',
}

type BoardTask = LifecycleTask & Partial<Pick<Task, 'goalState' | 'lifecycle' | 'step' | 'waitingOn'>>

/** Whether the pull request's service, or Ramu, merges it without the person doing anything more. */
const mergesItself = (pr: Pick<TaskPullRequest, 'merging' | 'onHold'>) =>
  (pr.merging === 'queued' || pr.merging === 'auto') && (!pr.onHold || !!pr.onHold.worker)

/** Where the thread's own open pull requests stand; one it only reviews counts while its review waits to be sent. */
function pullRequestGroup(pr: TaskPullRequest | null | undefined): 'review' | 'merging' | null {
  if (!pr) return null
  const open = [pr, ...(pr.others ?? [])].filter(
    (one) => one.state === 'open' && (one.role !== 'reviewer' || !!one.prepared),
  )
  if (!open.length) return null
  return open.every(mergesItself) ? 'merging' : 'review'
}

/**
 * The one group a thread is in, or null for an archived one, which no list shows. One marked done is done whatever else
 * is true of it, as its row's check mark says (`threadRowState`). Of the others what asks the person comes first, then
 * work going on, then what it waits for, then its pull request, then how it ended. A thread that only waits for its pull
 * request's checks to merge it is merging, not waiting.
 */
export function threadBoardGroup(
  task: BoardTask,
  goal: LifecycleGoal | null | undefined = task.goalState,
): ThreadBoardGroup | null {
  if (task.status === 'archived') return null
  if (shownDone(task)) return 'done'
  if (task.status === 'needs-input' || task.status === 'failed') return 'needs-you'
  const standing = threadStanding(task, goal)
  if (standing === 'needs-you' || standing === 'working') return standing
  const life = threadLifecycle(task, goal, task.lifecycle)
  const wait = life.waiting
  const pullRequest = pullRequestGroup(task.pullRequest)
  if (wait?.on === 'checks' && !wait.commands && pullRequest === 'merging') return 'merging'
  if (standing === 'waiting' || standing === 'blocked') return 'waiting'
  // Paused work, whose pull request may still be half done.
  if (standing === 'paused') return 'idle'
  if (pullRequest) return pullRequest
  if (life.state === 'queued' || life.outcome === 'stopped') return 'idle'
  return 'finished'
}

export interface ThreadBoardSection<T> {
  group: ThreadBoardGroup
  threads: T[]
}

type ListedTask = BoardTask & Pick<Task, 'createdAt' | 'lastActiveAt' | 'turnStartedAt'>

/** A blocked goal, which only the person can move, then those in line by their place, then the rest that wait. */
const linePlace = (task: BoardTask, goal: LifecycleGoal | null | undefined) => {
  if (threadStanding(task, goal) === 'blocked') return 0
  return task.hold?.kind === 'room' ? 1 + (task.hold.position ?? 0) : Number.MAX_SAFE_INTEGER
}

/**
 * A chat's threads in their groups, empty groups left out. Work at hand keeps the order it was started in, so a row
 * never jumps while its agent writes; every other group shows the latest first.
 */
export function threadBoard<T extends ListedTask>(
  threads: readonly T[],
  goalOf: (task: T) => LifecycleGoal | null | undefined = (task) => task.goalState,
): ThreadBoardSection<T>[] {
  const groups = new Map<ThreadBoardGroup, T[]>()
  for (const task of threads) {
    const group = threadBoardGroup(task, goalOf(task))
    if (!group) continue
    const list = groups.get(group)
    if (list) list.push(task)
    else groups.set(group, [task])
  }
  return THREAD_BOARD_GROUPS.flatMap((group) => {
    const list = groups.get(group)
    if (!list) return []
    const threadsInOrder = list.sort((a, b) =>
      group === 'working'
        ? a.createdAt - b.createdAt
        : group === 'waiting'
          ? linePlace(a, goalOf(a)) - linePlace(b, goalOf(b)) || a.createdAt - b.createdAt
          : group === 'done'
            ? (b.doneAt ?? b.lastActiveAt) - (a.doneAt ?? a.lastActiveAt)
            : b.lastActiveAt - a.lastActiveAt,
    )
    return [{ group, threads: threadsInOrder }]
  })
}

/** One part of a chat row's status: an English catalog key with its number, and whether it asks the person. */
export interface ThreadBoardCount {
  group: 'working' | 'waiting' | 'needs-you' | 'review'
  text: string
  values: Record<string, number>
}

/**
 * How a project's threads stand and how many there are in all, for its card:
 * "2 working · 1 to review · 44 threads". `done` is how many are marked done, which only the hosts can count.
 */
export function threadBoardCounts(
  sections: readonly ThreadBoardSection<unknown>[],
  done: number,
): Pick<ThreadBoardCount, 'text' | 'values'>[] {
  const open = sections.reduce((sum, { group, threads }) => sum + (group === 'done' ? 0 : threads.length), 0)
  const total = open + done
  if (!total) return []
  return [
    ...threadBoardTotals(sections),
    total === 1 ? { text: '1 thread', values: {} } : { text: '{0} threads', values: { 0: total } },
  ]
}

/** How a chat's threads stand in words, for its summary: "1 working · 2 to review", the numbers its Threads list shows. */
export function threadBoardTotals(sections: readonly ThreadBoardSection<unknown>[]): ThreadBoardCount[] {
  const count = (group: ThreadBoardGroup) => sections.find((section) => section.group === group)?.threads.length ?? 0
  const working = count('working')
  const waiting = count('waiting')
  const needsYou = count('needs-you')
  const review = count('review')
  const parts: ThreadBoardCount[] = []
  if (working) parts.push({ group: 'working', text: '{0} working', values: { 0: working } })
  if (waiting) parts.push({ group: 'waiting', text: '{0} waiting', values: { 0: waiting } })
  if (needsYou)
    parts.push({
      group: 'needs-you',
      text: needsYou === 1 ? '1 needs you' : '{0} need you',
      values: needsYou === 1 ? {} : { 0: needsYou },
    })
  if (review) parts.push({ group: 'review', text: '{0} to review', values: { 0: review } })
  return parts
}

/**
 * The same for a chat's one row, which has room for less: how many wait for a review only while none works, waits or
 * needs the person; nothing at all when every thread rests.
 */
export function threadBoardStatus(sections: readonly ThreadBoardSection<unknown>[]): ThreadBoardCount[] {
  const totals = threadBoardTotals(sections)
  const pressing = totals.filter(({ group }) => group !== 'review')
  return pressing.length ? pressing : totals
}

/** How many of a host's threads work and how many wait or stand blocked, as their rows and groups say it. */
export function standingCounts<T extends BoardTask>(
  tasks: readonly T[],
  goalOf: (task: T) => LifecycleGoal | null | undefined = (task) => task.goalState,
): { working: number; waiting: number } {
  const counts = { working: 0, waiting: 0 }
  for (const task of tasks) {
    const group = threadBoardGroup(task, goalOf(task))
    if (group === 'working' || group === 'waiting') counts[group]++
  }
  return counts
}

/**
 * A chat's row while the chat itself stands at a usage limit: with none of its threads at work, the limit says more
 * than how many wait, so the row says its own state (`own`) in place of that count.
 */
export function chatRowStands<Part extends Pick<ThreadBoardCount, 'group'>>(
  parts: readonly Part[],
  status: Pick<ThreadStatus, 'kind'> | null | undefined,
): { own: boolean; parts: readonly Part[] } {
  if (status?.kind !== 'limit' || parts.some(({ group }) => group === 'working')) return { own: false, parts }
  return { own: true, parts: parts.filter(({ group }) => group !== 'waiting') }
}

/** How many threads a summary lists; the rest wait behind View all. */
export const SUMMARY_THREADS = 3
const SUMMARY_THREAD_GROUPS = ['needs-you', 'working', 'waiting', 'merging', 'review'] as const

/**
 * The threads a summary lists, most pressing first: those that ask the person, failed, work, wait their turn or have
 * work to review. Those that rest or are done are left to the whole list.
 */
export function summaryThreads<T extends BoardTask>(
  sections: readonly ThreadBoardSection<T>[],
  goalOf: (task: T) => LifecycleGoal | null | undefined = (task) => task.goalState,
): T[] {
  const failed = (task: T) => threadStatus(task, false, goalOf(task))?.kind === 'failed'
  return SUMMARY_THREAD_GROUPS.flatMap((group) => {
    const threads = sections.find((section) => section.group === group)?.threads ?? []
    return group === 'needs-you'
      ? [...threads.filter((task) => !failed(task)), ...threads.filter(failed)]
      : [...threads]
  })
}

/** A thread on the host that runs it. */
export interface PlacedThread<T> {
  host: string
  task: T
}
