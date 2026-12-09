import { collapseRoutineRuns } from '@ramu/shared/chat/routineRuns'
import { nestUnderParents, parentThreadId, type NestedThread } from '@ramu/shared/workThreads'
import { groupByWork, type WorkGroupKey } from '@ramu/shared/workGroups'
import { NO_PROJECT, type Project, type Task } from '@ramu/shared/types'
import { t } from '../../i18n'
import { pinnedFirst } from './constants'
import { shownDone } from '@ramu/shared/chat/threadDone'

/** Done threads gather across projects, including pinned and projectless threads; one still delivering stays out. */
export function sidebarThreads(tasks: Task[]) {
  const visible = tasks.filter((task) => task.status !== 'archived')
  return {
    active: visible.filter((task) => !shownDone(task)),
    done: visible.filter(shownDone).sort((a, b) => b.doneAt! - a.doneAt!),
  }
}

/** The project a row names in a list across projects; a thread outside any project says so rather than naming none. */
export const threadProjectName = (projects: Project[], projectId: string) =>
  projectId === NO_PROJECT ? t('No project') : projects.find((project) => project.id === projectId)?.name

/** The project whose icon a row shows before its name; none for a thread outside any project or an unknown one. */
export const threadProjectIcon = (projects: Project[], projectId: string) => {
  const project = projectId === NO_PROJECT ? undefined : projects.find((p) => p.id === projectId)
  return project && { id: project.id, name: project.name }
}

/** The window's own host keeps its plain keys, so a person's saved tree survives; other hosts are namespaced. */
export const sidebarTreeKey = (host: string, own: string, key: string) => (host === own ? key : `host:${host}:${key}`)

/**
 * Every stored key that closes a section whose open state is shared by all hosts. A section closed under one host's
 * namespace counts too, so a choice made while that host was on screen still holds.
 */
export const sharedSectionKeys = (collapsed: readonly string[], key: string) =>
  collapsed.filter((entry) => entry === key || (entry.startsWith('host:') && entry.endsWith(`:${key}`)))

/** One section of Work's open threads: Pinned, a group of what the threads need, or Chat apps. */
export interface WorkSection {
  key: 'pinned' | WorkGroupKey | 'chat-apps'
  rows: NestedThread<Task>[]
  /** Threads in the section, nested ones included. */
  total: number
  /** Rows beyond the section's first `limit`, shown once it is expanded. */
  hidden: number
}

/**
 * Open threads as Work lists them, across every project: pinned threads first, then the rest by what they need (Needs
 * you, Running, Waiting for room, Ready to land, Idle), newest first in each. A thread sits under the thread that
 * started it when both are in one section. Quiet routine runs fold into their newest run. Ready to land and Idle show
 * their first `limit` rows until `expanded` names them, always keeping the open thread in view.
 */
export function workSections(
  active: Task[],
  options: {
    limit: number
    expanded: (key: WorkGroupKey) => boolean
    folded: (taskId: string) => boolean
    activeId?: string | null
    unread?: ReadonlySet<string>
  },
): { sections: WorkSection[]; earlierRuns: Record<string, number> } {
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
  const section = (key: WorkSection['key'], tasks: Task[]): WorkSection => {
    const rows = nest(tasks)
    const capped = (key === 'landing' || key === 'idle') && !options.expanded(key)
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
  const groups = groupByWork(visible, { goalOf: (task) => task.goalState })
  // A chat app's conversation thread idles between messages for as long as the app is linked, so idle ones gather
  // under Chat apps instead of crowding Idle; one that needs the person or runs stays in that group.
  const conversations = groups.find((group) => group.key === 'idle')?.threads.filter(isConversationThread) ?? []
  return {
    sections: [
      ...(pinned.length ? [section('pinned', pinned)] : []),
      ...groups
        .map((group) =>
          group.key === 'idle'
            ? { ...group, threads: group.threads.filter((task) => !isConversationThread(task)) }
            : group,
        )
        .filter((group) => group.threads.length)
        .map((group) => section(group.key, group.threads)),
      ...(conversations.length ? [section('chat-apps', conversations)] : []),
    ],
    earlierRuns,
  }
}

/** A linked chat app's conversation thread, outside any project. */
export const isConversationThread = (task: Pick<Task, 'projectId' | 'channel'>) =>
  task.projectId === NO_PROJECT && !!task.channel
