import type { Project } from '@ramu/shared/types'

/**
 * Where Work's **Open project** goes for a project filtered by name: the host on screen when it has the project, else
 * the first connected host that has it, else any host that lists it. None when no host has a project by that name.
 */
export function projectToOpen(
  sources: readonly { host: string; projects: readonly Project[] }[],
  name: string,
  activeHost: string,
  connected: (host: string) => boolean,
): { host: string; projectId: string } | undefined {
  const having = sources.flatMap((source) => {
    const project = source.projects.find((entry) => entry.name === name)
    return project ? [{ host: source.host, projectId: project.id }] : []
  })
  return having.find((entry) => entry.host === activeHost) ?? having.find((entry) => connected(entry.host)) ?? having[0]
}
