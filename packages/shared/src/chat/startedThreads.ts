import type { Task } from '../types/workspace'
import { parentThreadId } from '../workThreads'
import { shownDone } from './threadDone'
import { threadLifecycle, type LifecycleGoal, type LifecycleTask } from './threadLifecycle'
import { rowEmphasis } from './threadRowFact'
import { threadStatus } from './threadStatus'

/**
 * Where a thread another thread started stands, for the starting thread's list of them: at work, asking the person,
 * waiting its turn, stopped without finishing, finished (verified and delivered included), or marked done.
 */
export type StartedGroup = 'working' | 'needs-you' | 'waiting' | 'idle' | 'finished' | 'done'

const ORDER: Record<StartedGroup, number> = { working: 0, 'needs-you': 1, waiting: 2, idle: 3, finished: 4, done: 5 }

type StartedTask = LifecycleTask &
  Pick<Task, 'id' | 'startedFrom' | 'createdAt' | 'step'> &
  Partial<Pick<Task, 'waitingOn' | 'lifecycle'>>

/** The same state its sidebar row reads, so a thread waiting on another reads as waiting, never as working or done. */
export function startedGroup(
  task: LifecycleTask & Partial<Pick<Task, 'step' | 'waitingOn' | 'lifecycle'>>,
  goal?: LifecycleGoal | null,
): StartedGroup {
  if (shownDone(task)) return 'done'
  const status = threadStatus(task, false, goal)
  if (status) {
    const emphasis = rowEmphasis(status)
    if (emphasis === 'ongoing') return 'working'
    if (emphasis === 'needs-you' || emphasis === 'failed') return 'needs-you'
    if (emphasis === 'held') return 'waiting'
    if (status.kind === 'finished') return 'finished'
  }
  const lifecycle = threadLifecycle(task, goal, task.lifecycle)
  if (lifecycle.state === 'delivered' || lifecycle.state === 'verified' || lifecycle.outcome === 'finished')
    return 'finished'
  return 'idle'
}

/**
 * The threads `parentTaskId` started on its own host that are not archived: those still going, at work first, then
 * those asking the person, waiting their turn, stopped or finished, each in the order they were started; and those marked done, apart,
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

/** How many of a thread's open started threads are at work, waiting their turn, and asking the person. */
export interface StartedCounts {
  working: number
  waiting: number
  needsYou: number
}

export function startedCounts(open: readonly { group: Exclude<StartedGroup, 'done'> }[]): StartedCounts {
  const counts: StartedCounts = { working: 0, waiting: 0, needsYou: 0 }
  for (const { group } of open)
    if (group === 'working') counts.working++
    else if (group === 'waiting') counts.waiting++
    else if (group === 'needs-you') counts.needsYou++
  return counts
}

/** One part of a count line: an English catalog key with its number, and how it reads. */
export interface StartedCountPart {
  kind: 'working' | 'waiting' | 'needs-you'
  text: string
  values: Record<string, number>
}

const part = (kind: StartedCountPart['kind'], n: number): StartedCountPart =>
  kind === 'needs-you'
    ? { kind, text: n === 1 ? '1 needs you' : '{0} need you', values: n === 1 ? {} : { '0': n } }
    : { kind, text: kind === 'working' ? '{0} working' : '{0} waiting', values: { '0': n } }

/**
 * The full split a row, a header or a details list shows, joined with " · ": "2 working · 6 waiting · 1 needs you".
 * Working is an agent actually running; waiting is a thread queued for room, after another thread, in the line to land
 * or held. Empty parts are left out.
 */
export function startedSplit(counts: StartedCounts): StartedCountPart[] {
  return [
    counts.working ? part('working', counts.working) : null,
    counts.waiting ? part('waiting', counts.waiting) : null,
    counts.needsYou ? part('needs-you', counts.needsYou) : null,
  ].filter((entry): entry is StartedCountPart => !!entry)
}

/** What a waiting started thread waits for. */
export type StartedWait = 'room' | 'thread' | 'person' | 'limit' | 'held'

/** Each wait's words, English catalog keys. */
export const STARTED_WAIT_LABELS: Record<StartedWait, string> = {
  room: 'Waits for a free slot',
  thread: 'Waits for another thread',
  person: 'Waits for you',
  limit: 'Waits for usage to reset',
  held: 'Held',
}

/** What a thread that is not at work waits for, read from its lifecycle; null when it waits on nothing. */
export function startedWait(task: StartedTask, goal?: LifecycleGoal | null): StartedWait | null {
  const lifecycle = threadLifecycle(task, goal, task.lifecycle)
  const wait = lifecycle.waiting
  if (wait?.on === 'room') return 'room'
  if (wait?.on === 'thread') return 'thread'
  if (wait?.on === 'person') return 'person'
  if (wait?.on === 'limit') return 'limit'
  return lifecycle.state === 'queued' ? 'held' : null
}
