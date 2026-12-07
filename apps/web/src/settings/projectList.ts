import type { ComputerStatus, Project, Task } from '@ramu/shared/types'
import { isRamuChat } from '@ramu/shared/workThreads'

/** A host as Settings → Projects lists it; `readOnly` while it is not connected, when its last known projects show. */
export interface ProjectHost {
  id: string
  name: string
  status: ComputerStatus
  current: boolean
  readOnly: boolean
}

/**
 * Every linked host, this window's own first and the rest in the order they were added. A rejected pairing is left out;
 * a host that is not connected is listed read-only.
 */
export function projectHosts(
  computers: readonly { id: string; name: string; status: ComputerStatus }[],
  current: string,
): ProjectHost[] {
  return computers
    .filter((computer) => computer.status !== 'rejected')
    .map(({ id, name, status }) => ({ id, name, status, current: id === current, readOnly: status !== 'connected' }))
    .sort((a, b) => Number(b.current) - Number(a.current))
}

/** One project's row: where its folder is, its repositories, its open threads and whether its folder is missing. */
export interface ProjectRow {
  project: Project
  folder: string | null
  repos: string[]
  openThreads: number
  missing: boolean
}

/**
 * A host's projects in the host's own order. `repos` is unknown (undefined) for a host that is not connected, whose
 * last overview carries projects and threads only.
 */
export function projectRows(
  projects: readonly Project[],
  tasks: readonly Task[],
  repos?: Readonly<Record<string, readonly { name: string; root: string }[]>>,
): ProjectRow[] {
  return projects.map((project) => {
    const own = repos?.[project.id] ?? []
    return {
      project,
      folder: project.root ?? own[0]?.root ?? null,
      repos: own.map((repo) => repo.name),
      openThreads: tasks.filter(
        (task) => task.projectId === project.id && task.status !== 'archived' && !task.doneAt && !isRamuChat(task),
      ).length,
      missing: project.reachable === false,
    }
  })
}
