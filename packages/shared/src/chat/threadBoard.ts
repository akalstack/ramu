// The Threads list beside a chat: which one group each thread is in, the same on the desktop and the phone.
import type { Task } from '../types/workspace'
import type { TaskPullRequest } from '../types/forge'
import { workGroup } from '../workGroups'
import { shownDone } from './threadDone'
import { rowEmphasis } from './threadRowFact'
import { threadStatus } from './threadStatus'
import { threadLifecycle, type LifecycleGoal, type LifecycleTask } from './threadLifecycle'

/**
 * The groups in the order they show. `idle` holds what fits nowhere else: a thread the person stopped or paused, a goal
 * that is blocked, or one nothing was sent to. None of them works, asks something, has work to review or is finished.
 * `finished` ended by itself and is still open; only a thread marked done is under `done`, so nothing else moves a row there.
 */
export const THREAD_BOARD_GROUPS = ['needs-you', 'review', 'working', 'merging', 'finished', 'idle', 'done'] as const
export type ThreadBoardGroup = (typeof THREAD_BOARD_GROUPS)[number]

/** Each group's heading, an English catalog key. */
export const THREAD_BOARD_LABELS: Record<ThreadBoardGroup, string> = {
  'needs-you': 'Needs you',
  review: 'Ready for review',
  working: 'Working',
  merging: 'Merging',
  finished: 'Finished',
  idle: 'Idle',
  done: 'Done',
}

type BoardTask = LifecycleTask & Partial<Pick<Task, 'goalState' | 'lifecycle'>>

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
 * work going on or in line, then its pull request, then how it ended. A thread that only waits for its pull request's checks to merge it is merging, not working.
 */
export function threadBoardGroup(
  task: BoardTask,
  goal: LifecycleGoal | null | undefined = task.goalState,
): ThreadBoardGroup | null {
  if (task.status === 'archived') return null
  if (shownDone(task)) return 'done'
  const need = workGroup(task, goal)
  if (need === 'needs-you') return 'needs-you'
  const life = threadLifecycle(task, goal, task.lifecycle)
  const wait = life.waiting
  const pullRequest = pullRequestGroup(task.pullRequest)
  if (wait?.on === 'checks' && !wait.commands && pullRequest === 'merging') return 'merging'
  if (
    need === 'running' ||
    wait?.on === 'room' ||
    wait?.on === 'thread' ||
    wait?.on === 'checks' ||
    wait?.on === 'limit'
  )
    return 'working'
  // Paused or blocked work, whose pull request may still be half done.
  if (wait?.on === 'person' || wait?.on === 'paused') return 'idle'
  if (pullRequest) return pullRequest
  if (life.state === 'queued' || life.outcome === 'stopped') return 'idle'
  return 'finished'
}

export interface ThreadBoardSection<T> {
  group: ThreadBoardGroup
  threads: T[]
}

type ListedTask = BoardTask & Pick<Task, 'createdAt' | 'lastActiveAt' | 'turnStartedAt'>

/** Running threads, then those in line by their place, then the rest that wait. */
const linePlace = (task: BoardTask) => {
  if (task.status === 'running' && !task.hold) return 0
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
        ? linePlace(a) - linePlace(b) || a.createdAt - b.createdAt
        : group === 'done'
          ? (b.doneAt ?? b.lastActiveAt) - (a.doneAt ?? a.lastActiveAt)
          : b.lastActiveAt - a.lastActiveAt,
    )
    return [{ group, threads: threadsInOrder }]
  })
}

/** One part of a chat row's status: an English catalog key with its number, and whether it asks the person. */
export interface ThreadBoardCount {
  group: 'working' | 'needs-you' | 'review'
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
  const needsYou = count('needs-you')
  const review = count('review')
  const parts: ThreadBoardCount[] = []
  if (working) parts.push({ group: 'working', text: '{0} working', values: { 0: working } })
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
 * The same for a chat's one row, which has room for less: how many wait for a review only while none works or needs the
 * person; nothing at all when every thread rests.
 */
export function threadBoardStatus(sections: readonly ThreadBoardSection<unknown>[]): ThreadBoardCount[] {
  const totals = threadBoardTotals(sections)
  const pressing = totals.filter(({ group }) => group !== 'review')
  return pressing.length ? pressing : totals
}

/** How many threads a summary lists; the rest wait behind View all. */
export const SUMMARY_THREADS = 3
const SUMMARY_THREAD_GROUPS = ['needs-you', 'working', 'merging', 'review'] as const

/**
 * The threads a summary lists, most pressing first: those that ask the person, failed, work, wait their turn or have
 * work to review. Those that rest or are done are left to the whole list.
 */
export function summaryThreads<T extends BoardTask>(
  sections: readonly ThreadBoardSection<T>[],
  goalOf: (task: T) => LifecycleGoal | null | undefined = (task) => task.goalState,
): T[] {
  const failed = (task: T) => rowEmphasis(threadStatus(task, false, goalOf(task))) === 'failed'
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
