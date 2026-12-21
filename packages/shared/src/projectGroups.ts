// The projects of several hosts as a list across hosts shows them: one repository once. No runtime import of the
// types, which the phone's node tests cannot load.
import { projectGroupKey } from '@ramu/shared/repositoryIdentity'

/** A project and the host it is on. */
export interface PlacedProject {
  host: string
  project: { id: string; name: string; repository?: string | null; root?: string | null }
}

/** One project of a list across hosts, wherever it is checked out. */
export interface ProjectGroup<P extends PlacedProject = PlacedProject> {
  key: string
  /** Its first member's name: hosts may name the same repository differently. */
  name: string
  /** At least one, in the order given. */
  members: P[]
}

/** Names a person reads as the same one. */
const alike = (name: string) => name.trim().toLowerCase()

/**
 * Projects of the same repository together, whatever each host calls it. A host with several projects of one repository
 * (folders of a monorepo, a second clone) means them as different projects, so that repository's are told apart by name
 * as well. A project whose repository is not known stays on its own: a shared name alone is only a guess.
 */
export function projectGroups<P extends PlacedProject>(placed: readonly P[]): ProjectGroup<P>[] {
  const hosts = new Map<string, Set<string>>()
  const several = new Set<string>()
  for (const { host, project } of placed) {
    if (!project.repository) continue
    const seen = hosts.get(project.repository) ?? new Set()
    if (seen.has(host)) several.add(project.repository)
    hosts.set(project.repository, seen.add(host))
  }
  const groups = new Map<string, ProjectGroup<P>>()
  for (const entry of placed) {
    const { host, project } = entry
    const shared = projectGroupKey(host, project)
    const key = project.repository && several.has(project.repository) ? `${shared}\n${alike(project.name)}` : shared
    const group = groups.get(key)
    if (group) group.members.push(entry)
    else groups.set(key, { key, name: project.name, members: [entry] })
  }
  return [...groups.values()]
}

/** Whether a group is what a project filter means: filters hold a name, which may be any host's for it. */
export const isGroupNamed = (group: ProjectGroup, name: string): boolean =>
  group.members.some(({ project }) => project.name === name)

/**
 * What tells groups of the same name apart, by group key: their hosts, else their repositories, else their folders.
 * A group whose name is its own has none.
 */
export function projectGroupDetails(
  groups: readonly ProjectGroup[],
  hostName: (host: string) => string,
): Map<string, string> {
  const named = new Map<string, ProjectGroup[]>()
  for (const group of groups) named.set(alike(group.name), [...(named.get(alike(group.name)) ?? []), group])
  const details = new Map<string, string>()
  const hostsOf = (group: ProjectGroup) => [...new Set(group.members.map(({ host }) => host))]
  const placeOf = (group: ProjectGroup) => hostsOf(group).map(hostName).join(', ')
  for (const same of named.values()) {
    if (same.length < 2) continue
    const hosts = same.flatMap(hostsOf)
    const oneHost = new Set(hosts).size === 1
    const repositories = same.map((group) => group.members[0]!.project.repository)
    const byHost = new Set(hosts).size === hosts.length && new Set(same.map(placeOf)).size === same.length
    const byRepository = repositories.every(Boolean) && new Set(repositories).size === same.length
    same.forEach((group, index) => {
      const folder = group.members[0]!.project.root
      details.set(
        group.key,
        byHost
          ? placeOf(group)
          : byRepository
            ? repositories[index]!
            : [oneHost ? '' : placeOf(group), folder].filter(Boolean).join(' · '),
      )
    })
  }
  return details
}

/** Finds the group a host's project is listed in; undefined for one the host no longer names, or no project. */
export function projectGroupOf<P extends PlacedProject>(
  groups: readonly ProjectGroup<P>[],
): (host: string, projectId: string) => ProjectGroup<P> | undefined {
  const byPlace = new Map(
    groups.flatMap((group) => group.members.map(({ host, project }) => [`${host}\n${project.id}`, group] as const)),
  )
  return (host, projectId) => byPlace.get(`${host}\n${projectId}`)
}
