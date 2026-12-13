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

/** The parts of a thread the grouping reads; a desktop task and a phone chat both fit. */
export type ChatThreadTask = LifecycleTask &
  Pick<Task, 'id' | 'lastActiveAt' | 'doneAt' | 'goalState' | 'lifecycle'> &
  Partial<Pick<Task, 'turnStartedAt'>>

/** The thread's state with what its host observed, such as work it pushed or a pull request that merged. */
const lifecycleOf = (task: ChatThreadTask) => threadLifecycle(task, task.goalState, task.lifecycle)

/**
 * The group a thread lists under: the same reading as its row's status mark, its unfinished goal included. One still
 * queued to start has not run, so it lists with the work under way rather than as finished.
 */
function groupOf(task: ChatThreadTask): ChatThreadGroupKey {
  const rank = attentionRank(task, task.goalState)
  return rank === 2 && lifecycleOf(task).state === 'queued' ? 'running' : GROUP_ORDER[rank]!
}

/** The branches work lands on; a push anywhere else still waits to land. */
const LANDING_BRANCHES = new Set(['main', 'master'])

/**
 * Whether a finished thread's work has landed, with nothing left waiting: its pull request merged, or it was pushed
 * onto main. It has nothing more to say in the chat's list, so it settles out of it at once. An open pull request still
 * waits on review, and a push to the thread's own branch still waits to land, so both stay.
 */
export function landed(task: ChatThreadTask): boolean {
  if (groupOf(task) !== 'finished') return false
  const lifecycle = lifecycleOf(task)
  if (lifecycle.state !== 'delivered') return false
  const delivered = lifecycle.delivered
  if (delivered?.via === 'merged') return true
  return delivered?.via === 'pushed' && !!delivered.branch && LANDING_BRANCHES.has(delivered.branch)
}

export interface ChatThreadGroup<T> {
  key: ChatThreadGroupKey
  label: string
  threads: T[]
}

/**
 * Where a thread sorts in its group. Running threads keep the order their current work began in, so a goal's next turn
 * or a message sent into the work doesn't move one to the top while the person reads the list.
 */
const listedAt = (key: ChatThreadGroupKey, task: ChatThreadTask) =>
  (key === 'running' ? task.turnStartedAt : null) ?? task.lastActiveAt

/**
 * The threads a chat looks after, as its list shows them: Needs you (a question, an approval, a limit or a failure),
 * then Running (at work, or waiting for room or on another thread), then Finished, newest first in each (running ones by when their work began). A
 * thread archived or marked done leaves, and so does one whose work landed (merged, or pushed onto main); Threads still
 * lists them.
 * A group with no threads is left out.
 */
export function chatThreadGroups<T extends ChatThreadTask>(tasks: readonly T[]): ChatThreadGroup<T>[] {
  const buckets = new Map<ChatThreadGroupKey, T[]>()
  for (const task of tasks) {
    if (task.status === 'archived' || task.doneAt || landed(task)) continue
    const key = groupOf(task)
    buckets.set(key, [...(buckets.get(key) ?? []), task])
  }
  return GROUP_ORDER.flatMap((key) => {
    const threads = buckets.get(key)
    if (!threads) return []
    return [
      {
        key,
        label: CHAT_THREAD_GROUP_LABELS[key],
        threads: threads.sort((a, b) => listedAt(key, b) - listedAt(key, a)),
      },
    ]
  })
}

/**
 * What a chat's threads pill says: how many run and how many wait on the person, as catalog words with their count,
 * running first. A part with no threads is left out, so with neither there is nothing to say and the pill hides;
 * finished threads stay in the list it opens but are not counted, since they ask nothing more of anyone.
 */
export function chatThreadSummary(
  groups: readonly Pick<ChatThreadGroup<unknown>, 'key' | 'threads'>[],
): { text: string; values: { 0: number } }[] {
  const count = (key: ChatThreadGroupKey) => groups.find((group) => group.key === key)?.threads.length ?? 0
  const running = count('running')
  const need = count('needs-you')
  return [
    ...(running ? [{ text: '{0} running', values: { 0: running } }] : []),
    ...(need ? [{ text: need === 1 ? '1 needs you' : '{0} need you', values: { 0: need } }] : []),
  ]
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
