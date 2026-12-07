import type { Task } from '../types/workspace'
import { attentionRank } from './threadStatus'
import { lifecycleChip, threadLifecycle, type LifecycleChip, type LifecycleTask } from './threadLifecycle'

/** The groups a chat's threads list under, most urgent first. */
export type ChatThreadGroupKey = 'needs-you' | 'running' | 'finished'

/** Each group's heading, untranslated; every client translates it. */
export const CHAT_THREAD_GROUP_LABELS: Record<ChatThreadGroupKey, string> = {
  'needs-you': 'Needs you',
  running: 'Running',
  finished: 'Finished',
}

/** In `attentionRank`'s order, so a rank is its group's index. */
const GROUP_ORDER: ChatThreadGroupKey[] = ['needs-you', 'running', 'finished']

/** How long a delivered thread stays among a chat's threads after its last activity; Threads keeps it after that. */
export const DELIVERED_STAYS_MS = 24 * 60 * 60 * 1000

/** The parts of a thread the grouping reads; a desktop task and a phone chat both fit. */
export type ChatThreadTask = LifecycleTask & Pick<Task, 'id' | 'lastActiveAt' | 'doneAt' | 'goalState' | 'lifecycle'>

/** The group a thread lists under: the same reading as its row's status mark, its unfinished goal included. */
function groupOf(task: ChatThreadTask): ChatThreadGroupKey {
  return GROUP_ORDER[attentionRank(task, task.goalState)]!
}

/** The thread's state with what its host observed, such as work it pushed or a pull request that merged. */
const lifecycleOf = (task: ChatThreadTask) => threadLifecycle(task, task.goalState, task.lifecycle)

/**
 * Whether a finished thread has delivered its work where it lands (merged, or pushed to its branch) with nothing left
 * waiting, and has been quiet for `DELIVERED_STAYS_MS`: it has nothing more to say in the chat's list. An open pull
 * request still waits on review, so it stays.
 */
function deliveredAndSettled(task: ChatThreadTask, now: number): boolean {
  if (groupOf(task) !== 'finished') return false
  const lifecycle = lifecycleOf(task)
  const via = lifecycle.delivered?.via
  return (
    lifecycle.state === 'delivered' &&
    (via === 'merged' || via === 'pushed') &&
    now - task.lastActiveAt >= DELIVERED_STAYS_MS
  )
}

export interface ChatThreadGroup<T> {
  key: ChatThreadGroupKey
  label: string
  threads: T[]
}

/**
 * The threads a chat looks after, as its list shows them: Needs you (a question, an approval, a limit or a failure),
 * then Running (at work, or waiting for room or on another thread), then Finished, newest activity first in each. A
 * thread archived or marked done leaves, and so does one that delivered its work a day ago; Threads still lists them.
 * A group with no threads is left out.
 */
export function chatThreadGroups<T extends ChatThreadTask>(tasks: readonly T[], now: number): ChatThreadGroup<T>[] {
  const buckets = new Map<ChatThreadGroupKey, T[]>()
  for (const task of tasks) {
    if (task.status === 'archived' || task.doneAt || deliveredAndSettled(task, now)) continue
    const key = groupOf(task)
    buckets.set(key, [...(buckets.get(key) ?? []), task])
  }
  return GROUP_ORDER.flatMap((key) => {
    const threads = buckets.get(key)
    if (!threads) return []
    return [
      { key, label: CHAT_THREAD_GROUP_LABELS[key], threads: threads.sort((a, b) => b.lastActiveAt - a.lastActiveAt) },
    ]
  })
}

/** A row's second line: catalog words with their values, then any raw detail (a command or file) after them. */
export interface ChatThreadLine {
  label: string
  values?: LifecycleChip['values']
  detail?: string
  tone: LifecycleChip['tone']
}

/**
 * What a thread's row says in place of its branch. While it runs: its live line, what its agent does right now
 * ("Running pnpm test") or what it waits on ("Waiting for room · 2nd"). Once finished: where its work landed
 * ("On main · 3759240"), its pull request, or how its run ended ("Failed", "Stopped"); null for a run that only
 * finished, which its group already says.
 */
export function chatThreadLine(task: ChatThreadTask & Pick<Task, 'step'>): ChatThreadLine | null {
  const lifecycle = lifecycleOf(task)
  const chip = lifecycleChip(lifecycle)
  const working = lifecycle.state === 'running' && !lifecycle.outcome
  if (working && task.step)
    return { label: task.step.label, ...(task.step.detail ? { detail: task.step.detail } : {}), tone: 'running' }
  const delivered = lifecycle.delivered
  if (lifecycle.state === 'delivered' && delivered?.via !== 'pull-request' && delivered?.branch && delivered.commit)
    return { label: 'On {0} · {1}', values: { 0: delivered.branch, 1: delivered.commit }, tone: 'good' }
  // A run that only finished says nothing its Finished group does not already say.
  if (lifecycle.state === 'running' && lifecycle.outcome === 'finished') return null
  return { label: chip.label, ...(chip.values ? { values: chip.values } : {}), tone: chip.tone }
}
