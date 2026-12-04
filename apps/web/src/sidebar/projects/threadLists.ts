import { collapseRoutineRuns } from '@ramu/shared/chat/routineRuns'
import { isRamuChat } from '@ramu/shared/workThreads'
import { AUTO_PROJECT, NO_PROJECT, type Project, type Task } from '@ramu/shared/types'
import type { WorkspaceApi } from '../../workspace/workspace'
import { t } from '../../i18n'

/** Done threads gather across projects, including pinned and projectless threads. */
export function sidebarThreads(tasks: Task[]) {
  const visible = tasks.filter((task) => task.status !== 'archived' && !isRamuChat(task))
  return {
    active: visible.filter((task) => !task.doneAt),
    done: visible.filter((task) => task.doneAt).sort((a, b) => b.doneAt! - a.doneAt!),
  }
}

/**
 * The project the open thread, project or new thread is in: the sidebar beside it lists only that project's threads.
 * A thread outside any project, or nothing open, is the host's threads without a project.
 */
export function sidebarProjectId(ws: Pick<WorkspaceApi, 'ui' | 'composing' | 'projectOf' | 'task'>) {
  if (ws.composing && ws.composing !== AUTO_PROJECT) return ws.composing
  const ctx = ws.ui.activeTaskId
  if (!ctx) return NO_PROJECT
  return ws.projectOf(ctx)?.id ?? ws.task(ctx)?.projectId ?? NO_PROJECT
}

/** Archived threads, most recently active first, for Work's Archived filter. */
export const archivedThreads = (tasks: Task[]) =>
  tasks
    .filter((task) => task.status === 'archived' && !isRamuChat(task))
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)

let archivedRequested = false

/** Opens Work → Threads on its Archived filter: the sidebar's foot, the command menu and Settings search lead here. */
export const openArchivedThreads = () => {
  archivedRequested = true
  window.dispatchEvent(new Event('ramu:archived'))
}

/** Whether Work was opened for its archived threads since this was last asked; asking clears it. */
export const takeArchivedRequest = () => {
  const requested = archivedRequested
  archivedRequested = false
  return requested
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

/** Use the same bounded project preview for local and remote hosts. Keep the active thread visible. */
export function projectThreadPreview(
  tasks: Task[],
  projectId: string,
  limit: number,
  expanded: boolean,
  activeId?: string | null,
  unread?: ReadonlySet<string>,
) {
  const sorted = tasks
    .filter(
      (task) =>
        task.projectId === projectId &&
        task.status !== 'archived' &&
        !task.doneAt &&
        !task.pinnedAt &&
        !isRamuChat(task),
    )
    .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  const { visible, earlierRuns } = collapseRoutineRuns(sorted, (task) => task.id === activeId || !!unread?.has(task.id))
  return {
    tasks: expanded ? sorted : visible.filter((task, index) => index < limit || task.id === activeId),
    hasMore: sorted.length > Math.min(limit, visible.length),
    earlierRuns: expanded ? {} : earlierRuns,
  }
}
