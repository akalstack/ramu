import { collapseRoutineRuns } from '@ramu/shared/chat/routineRuns'
import {
  groupByState,
  isRamuChat,
  nestUnderParents,
  parentThreadId,
  type NestedThread,
  type ThreadStateKey,
} from '@ramu/shared/workThreads'
import { NO_PROJECT, type Project, type Task } from '@ramu/shared/types'
import { attentionRank } from '@ramu/shared/chat/threadStatus'
import { t } from '../../i18n'
import { pinnedFirst } from './constants'

/** Done threads gather across projects, including pinned and projectless threads. */
export function sidebarThreads(tasks: Task[]) {
  const visible = tasks.filter((task) => task.status !== 'archived' && !isRamuChat(task))
  return {
    active: visible.filter((task) => !task.doneAt),
    done: visible.filter((task) => task.doneAt).sort((a, b) => b.doneAt! - a.doneAt!),
  }
}

/**
 * A chat's threads in the order its shortcut list shows them: those that need the person (input, approval, a limit, a
 * failure) first, then those at work or waiting their turn, then the rest, which have finished and only wait to be
 * marked done. Pinned threads lead each group, then the most recently active.
 */
export function byAttention(tasks: Task[]): Task[] {
  return [...tasks].sort(
    (a, b) => attentionRank(a) - attentionRank(b) || pinnedFirst(a, b) || b.lastActiveAt - a.lastActiveAt,
  )
}

/** Archived threads, most recently active first, for Work's Archived filter. */
export const archivedThreads = (tasks: Task[]) =>
  tasks
    .filter((task) => task.status === 'archived' && !isRamuChat(task))
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)

/** What Work → Threads is asked to show: archived threads, and one project (by name, as its filter does) or host. */
interface WorkThreadsRequest {
  archived?: boolean
  project?: string
  host?: string
}

let workRequest: WorkThreadsRequest | null = null

/** Opens Work → Threads narrowed as asked; Settings → Projects opens a project's threads here. */
export const openWorkThreads = (request: WorkThreadsRequest) => {
  workRequest = request
  window.dispatchEvent(new Event('ramu:work-threads'))
}

/** Opens Work → Threads on its Archived filter: the sidebar's foot, the command menu and Settings search lead here. */
export const openArchivedThreads = () => openWorkThreads({ archived: true })

/** What Work was last asked to show, if it has not shown it yet; asking clears it. */
export const takeWorkThreadsRequest = () => {
  const request = workRequest
  workRequest = null
  return request
}

/** The project a row names in a list across projects; a thread outside any project says so rather than naming none. */
export const threadProjectName = (projects: Project[], projectId: string) =>
  projectId === NO_PROJECT ? t('No project') : projects.find((project) => project.id === projectId)?.name

/** The window's own host keeps its plain keys, so a person's saved tree survives; other hosts are namespaced. */
export const sidebarTreeKey = (host: string, own: string, key: string) => (host === own ? key : `host:${host}:${key}`)

/**
 * Every stored key that closes a section whose open state is shared by all hosts. A section closed under one host's
 * namespace counts too, so a choice made while that host was on screen still holds.
 */
export const sharedSectionKeys = (collapsed: readonly string[], key: string) =>
  collapsed.filter((entry) => entry === key || (entry.startsWith('host:') && entry.endsWith(`:${key}`)))

/** One section of the sidebar's open threads: Pinned, or a state the threads are in. */
export interface SidebarSection {
  key: 'pinned' | ThreadStateKey
  rows: NestedThread<Task>[]
  /** Threads in the section, nested ones included. */
  total: number
  /** Rows beyond the section's first `limit`, shown once it is expanded. */
  hidden: number
}

/**
 * A host's open threads as the sidebar lists them, across every project: pinned threads first, then the rest by what
 * they need (Needs you, Working, Ready for review, Idle), newest first in each. A thread sits under the thread that
 * started it when both are in one section. Quiet routine runs fold into their newest run. Ready for review and Idle show
 * their first `limit` rows until `expanded` names them, always keeping the open thread in view.
 */
export function sidebarSections(
  active: Task[],
  options: {
    limit: number
    expanded: (key: ThreadStateKey) => boolean
    folded: (taskId: string) => boolean
    activeId?: string | null
    unread?: ReadonlySet<string>
  },
): { sections: SidebarSection[]; earlierRuns: Record<string, number> } {
  const pinned = active.filter((task) => task.pinnedAt).sort(pinnedFirst)
  const rest = active.filter((task) => !task.pinnedAt).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  const { visible, earlierRuns } = collapseRoutineRuns(
    rest,
    (task) => task.id === options.activeId || !!options.unread?.has(task.id),
  )
  const nest = (tasks: Task[]) =>
    nestUnderParents(
      tasks,
      (task) => task.id,
      (task) => parentThreadId(task),
      options.folded,
    )
  const section = (key: SidebarSection['key'], tasks: Task[]): SidebarSection => {
    const rows = nest(tasks)
    const capped = (key === 'review' || key === 'idle') && !options.expanded(key)
    // A cap counts top-level rows, so a thread never shows without the threads under it.
    let roots = 0
    const shown = capped
      ? rows.filter((row) => (row.depth === 0 ? ++roots <= options.limit : roots <= options.limit))
      : rows
    if (capped && options.activeId && !shown.some((row) => row.thread.id === options.activeId)) {
      const open = rows.find((row) => row.thread.id === options.activeId)
      if (open) shown.push({ ...open, depth: 0 })
    }
    return { key, rows: shown, total: tasks.length, hidden: Math.max(0, rows.length - shown.length) }
  }
  return {
    sections: [
      ...(pinned.length ? [section('pinned', pinned)] : []),
      ...groupByState(visible).map((group) => section(group.key, group.threads)),
    ],
    earlierRuns,
  }
}
