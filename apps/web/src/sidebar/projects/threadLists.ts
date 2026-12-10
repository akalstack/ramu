import { NO_PROJECT, type Project, type Task } from '@ramu/shared/types'
import { t } from '../../i18n'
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
