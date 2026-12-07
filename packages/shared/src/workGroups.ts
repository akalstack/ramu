// Work's groups of open threads, by what each needs. Apart from workThreads, which the phone's tests load in Node,
// because the lifecycle it reads brings in modules Node cannot resolve without a bundler.
import { threadLifecycle, type LifecycleGoal, type LifecycleTask } from './chat/threadLifecycle'

/** The groups Work lists open threads under, most urgent first. */
export type WorkGroupKey = 'needs-you' | 'running' | 'waiting' | 'landing' | 'idle'

/** Each group's heading, untranslated; every client translates it. */
export const WORK_GROUP_LABELS: Record<WorkGroupKey, string> = {
  'needs-you': 'Needs you',
  running: 'Running',
  waiting: 'Waiting for room',
  landing: 'Ready to land',
  idle: 'Idle',
}

const WORK_GROUP_ORDER: WorkGroupKey[] = ['needs-you', 'running', 'waiting', 'landing', 'idle']

/**
 * The group Work lists an open thread under, read from its lifecycle so the group agrees with the row's glyph: Needs
 * you while it waits on the person or a usage limit, or failed; Running while its agent, or the checks it waits on,
 * work; Waiting for room while it waits its turn on its host; Ready to land once it is ready for review, in line to
 * deliver or has an open pull request; otherwise Idle.
 */
export function workGroup(task: LifecycleTask, goal?: LifecycleGoal | null): WorkGroupKey {
  if (task.status === 'needs-input' || task.status === 'failed') return 'needs-you'
  const life = threadLifecycle(task, goal)
  const wait = life.waiting?.on
  if (wait === 'person' || wait === 'limit' || life.outcome === 'failed') return 'needs-you'
  if (wait === 'room') return 'waiting'
  if ((life.state === 'running' && !life.outcome) || wait === 'checks') return 'running'
  if (task.status === 'ready-for-review' || wait === 'delivery' || life.delivered?.via === 'pull-request')
    return 'landing'
  return 'idle'
}

/** One group's threads, in the order given. */
export interface WorkGroup<T> {
  key: WorkGroupKey
  label: string
  /** Rows to draw: every one in a group that is never capped, otherwise the first `limit` until expanded. */
  threads: T[]
  total: number
  /** Threads out of view; 0 when everything shows. */
  hidden: number
}

/**
 * Open threads by Work's groups, so the list answers "what needs me, what is at work, and what waits?" whatever project
 * the threads belong to. A group with no threads is left out, and archived threads list under none. Needs you, Running
 * and Waiting for room are never capped; Ready to land and Idle show their first `limit` until their key is in
 * `expanded`. `goalOf` gives a thread's goal where the client keeps it apart from the thread.
 */
export function groupByWork<T extends LifecycleTask>(
  threads: readonly T[],
  options: {
    limit?: number
    expanded?: ReadonlySet<string>
    goalOf?: (thread: T) => LifecycleGoal | null | undefined
  } = {},
): WorkGroup<T>[] {
  const buckets = new Map<WorkGroupKey, T[]>()
  for (const thread of threads) {
    if (thread.status === 'archived') continue
    const key = workGroup(thread, options.goalOf?.(thread))
    buckets.set(key, [...(buckets.get(key) ?? []), thread])
  }
  return WORK_GROUP_ORDER.flatMap((key) => {
    const all = buckets.get(key)
    if (!all) return []
    const capped = options.limit !== undefined && (key === 'landing' || key === 'idle') && !options.expanded?.has(key)
    const threads = capped ? all.slice(0, options.limit) : all
    return [{ key, label: WORK_GROUP_LABELS[key], threads, total: all.length, hidden: all.length - threads.length }]
  })
}

/**
 * Work's one-line summary beside its title, such as "3 running · 2 need you · 1 waiting for room": catalog keys with
 * their counts, translated where they are shown. Groups with no threads are left out.
 */
export function workSummary(
  groups: readonly Pick<WorkGroup<unknown>, 'key' | 'total'>[],
): { text: string; values: { 0: number } }[] {
  const count = (key: WorkGroupKey) => groups.find((group) => group.key === key)?.total ?? 0
  const running = count('running')
  const need = count('needs-you')
  const waiting = count('waiting')
  return [
    ...(running ? [{ text: '{0} running', values: { 0: running } }] : []),
    ...(need ? [{ text: need === 1 ? '1 needs you' : '{0} need you', values: { 0: need } }] : []),
    ...(waiting ? [{ text: '{0} waiting for room', values: { 0: waiting } }] : []),
  ]
}
