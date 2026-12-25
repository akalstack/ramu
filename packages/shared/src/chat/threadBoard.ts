// The Threads list beside a chat: which one group each thread is in, the same on the desktop and the phone.
import type { Task } from '../types/workspace'
import type { TaskPullRequest } from '../types/forge'
import { parentThreadId } from '../workThreads'
import { workGroup } from '../workGroups'
import { isConversation } from './conversations'
import { shownDone } from './threadDone'
import { threadLifecycle, type LifecycleGoal, type LifecycleTask } from './threadLifecycle'

/**
 * The groups in the order they show. `idle` holds what fits nowhere else: a thread the person stopped or paused, a goal
 * that is blocked, or one nothing was sent to. None of them works, asks something, has work to review or is finished.
 */
export const THREAD_BOARD_GROUPS = ['needs-you', 'review', 'working', 'merging', 'idle', 'done'] as const
export type ThreadBoardGroup = (typeof THREAD_BOARD_GROUPS)[number]

/** Each group's heading, an English catalog key. */
export const THREAD_BOARD_LABELS: Record<ThreadBoardGroup, string> = {
  'needs-you': 'Needs you',
  review: 'Ready for review',
  working: 'Working',
  merging: 'Merging',
  idle: 'Idle',
  done: 'Done',
}

type BoardTask = LifecycleTask & Partial<Pick<Task, 'goalState' | 'lifecycle'>>

/** Whether the pull request's service, or Ramu, merges it without the person doing anything more. */
const mergesItself = (pr: Pick<TaskPullRequest, 'merging'>) => pr.merging === 'queued' || pr.merging === 'auto'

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
 * The one group a thread is in, or null for an archived one, which no list shows. What asks the person comes first, then
 * whether the person called it done, then work going on or in line, then its pull request, then how it ended. A thread
 * that only waits for its pull request's checks to merge it is merging, not working.
 */
export function threadBoardGroup(
  task: BoardTask,
  goal: LifecycleGoal | null | undefined = task.goalState,
): ThreadBoardGroup | null {
  if (task.status === 'archived') return null
  const need = workGroup(task, goal)
  if (need === 'needs-you') return 'needs-you'
  const life = threadLifecycle(task, goal, task.lifecycle)
  const wait = life.waiting
  if (shownDone(task) && need !== 'running') return 'done'
  const pullRequest = pullRequestGroup(task.pullRequest)
  if (wait?.on === 'checks' && !wait.commands && pullRequest === 'merging') return 'merging'
  if (need === 'running' || wait?.on === 'room' || wait?.on === 'thread' || wait?.on === 'limit') return 'working'
  // Paused or blocked work, whose pull request may still be half done.
  if (wait?.on === 'person') return 'idle'
  if (pullRequest) return pullRequest
  if (life.state === 'queued' || life.outcome === 'stopped') return 'idle'
  return 'done'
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
  group: ThreadBoardGroup
  text: string
  values: Record<string, number>
}

/**
 * How a chat's threads stand, for its one row: "2 working · 1 needs you", the numbers its Threads list shows. With
 * neither, how many wait for a review; nothing at all when every thread rests.
 */
export function threadBoardStatus(sections: readonly ThreadBoardSection<unknown>[]): ThreadBoardCount[] {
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
  if (!parts.length && review) parts.push({ group: 'review', text: '{0} to review', values: { 0: review } })
  return parts
}

/** A thread on the host that runs it. */
export interface PlacedThread<T> {
  host: string
  task: T
}

type ChildTask = Pick<Task, 'id' | 'projectId' | 'channel' | 'startedFrom' | 'reportsTo' | 'startedElsewhere'>

/**
 * The chat a thread belongs to, so that opening it goes beside that chat: the one it reports to or was started from,
 * through any threads between them and across linked hosts. Null for a chat itself and for a thread the person started.
 * `find` reads one host's thread by id; `startedOn` the thread whose agent started this one from another host.
 */
export function chatOfThread<T extends ChildTask>(
  thread: PlacedThread<T>,
  find: (host: string, taskId: string) => T | undefined,
  startedOn: (taskId: string) => PlacedThread<T> | undefined,
): PlacedThread<T> | null {
  if (isConversation(thread.task)) return null
  const seen = new Set<string>()
  let current: PlacedThread<T> | undefined = thread
  while (current && !seen.has(`${current.host}:${current.task.id}`)) {
    const { host, task }: PlacedThread<T> = current
    seen.add(`${host}:${task.id}`)
    const reports: T | undefined = task.reportsTo ? find(host, task.reportsTo) : undefined
    if (reports && isConversation(reports)) return { host, task: reports }
    const parentId = parentThreadId(task)
    const parent: T | undefined = parentId ? find(host, parentId) : undefined
    const above: PlacedThread<T> | undefined = parent ? { host, task: parent } : startedOn(task.id)
    if (above && isConversation(above.task)) return above
    current = above
  }
  return null
}
