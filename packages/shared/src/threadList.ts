// The one thread list's filters and groups, and the Threads overview's summary, over every host's threads. Apart from
// workThreads because it needs NO_PROJECT at runtime, which the phone's node tests cannot load.
import { NO_PROJECT, type Project, type Task } from '@ramu/shared/types'
import { isRamuChat, threadState, threadsOfTopic, type HostThread, type ThreadStateKey } from '@ramu/shared/workThreads'

/** Which threads the thread list shows by state: open ones, finished (done) ones, archived ones, or all three. */
export type ThreadStatusFilter = 'active' | 'done' | 'archived' | 'all'

/**
 * The thread list's filters. `project` is a project's name, so a repository on several hosts is one choice, or
 * NO_PROJECT for threads outside any project; null lists every project. Hosts are chosen by the host filter, which
 * decides which `sources` are passed in.
 */
export interface ThreadFilters {
  status: ThreadStatusFilter
  project: string | null
}

export const DEFAULT_THREAD_FILTERS: ThreadFilters = { status: 'active', project: null }

/** One host's threads and projects, as the list reads them. */
export interface ThreadSource {
  host: string
  tasks: readonly Task[]
  projects: readonly Pick<Project, 'id' | 'name'>[]
}

/** The name a project filter matches a thread by, or NO_PROJECT for a thread outside any project. */
export function threadProjectKey(source: ThreadSource, task: Pick<Task, 'projectId'>): string {
  if (task.projectId === NO_PROJECT) return NO_PROJECT
  return source.projects.find((project) => project.id === task.projectId)?.name ?? task.projectId
}

/** Every host's listed threads by state: open, finished (newest first) and archived (most recently active first). */
export interface ListedThreads {
  active: HostThread[]
  done: HostThread[]
  archived: HostThread[]
}

/**
 * The threads of every host given, with or without a project, as the one thread list shows them under its project
 * filter and, beside a Ramu topic, only that topic's threads. Ramu's own chats are never rows.
 */
export function listedThreads(
  sources: readonly ThreadSource[],
  filters: Pick<ThreadFilters, 'project'>,
  topic: { threadIds: readonly string[] } | null = null,
): ListedThreads {
  const listed: ListedThreads = { active: [], done: [], archived: [] }
  for (const source of sources)
    for (const task of threadsOfTopic(source.tasks, topic)) {
      if (isRamuChat(task)) continue
      if (filters.project !== null && threadProjectKey(source, task) !== filters.project) continue
      const thread = { host: source.host, task }
      if (task.status === 'archived') listed.archived.push(thread)
      else if (task.doneAt) listed.done.push(thread)
      else listed.active.push(thread)
    }
  listed.done.sort((a, b) => b.task.doneAt! - a.task.doneAt!)
  listed.archived.sort((a, b) => b.task.lastActiveAt - a.task.lastActiveAt)
  return listed
}

/** How many threads each group of the list holds, so its headings, the rail and Needs you count the same threads. */
export function listedCounts(listed: ListedThreads): Record<ThreadStateKey | 'done' | 'archived', number> {
  const counts = {
    'needs-you': 0,
    working: 0,
    review: 0,
    idle: 0,
    done: listed.done.length,
    archived: listed.archived.length,
  }
  for (const { task } of listed.active) {
    const key = threadState(task.status)
    if (key) counts[key]++
  }
  return counts
}

/** What one host or project has on: threads at work, waiting on the person, and failed. */
export interface WorkSummaryRow {
  /** The host's id, or the project's name (NO_PROJECT for threads outside any project). */
  key: string
  working: number
  waiting: number
  failed: number
}

/**
 * The Threads overview's summary of open threads, per host when there are several, else per project: rows with
 * nothing working, waiting or failed are left out, busiest first.
 */
export function workSummary(sources: readonly ThreadSource[], by: 'host' | 'project'): WorkSummaryRow[] {
  const rows = new Map<string, WorkSummaryRow>()
  for (const { host, task } of listedThreads(sources, { project: null }).active) {
    const source = sources.find((entry) => entry.host === host)!
    const key = by === 'host' ? host : threadProjectKey(source, task)
    const row = rows.get(key) ?? { key, working: 0, waiting: 0, failed: 0 }
    if (task.status === 'running') row.working++
    else if (task.status === 'needs-input') row.waiting++
    else if (task.status === 'failed') row.failed++
    rows.set(key, row)
  }
  const weight = (row: WorkSummaryRow) => row.waiting + row.failed + row.working
  return [...rows.values()].filter((row) => weight(row) > 0).sort((a, b) => weight(b) - weight(a))
}
