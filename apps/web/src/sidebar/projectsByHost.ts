import { projectGroupKey } from '@ramu/shared/repositoryIdentity'
import type { Project } from '@ramu/shared/types'

/** One project as the sidebar lists it across hosts: a repository once however many hosts have it. */
export interface SharedProject {
  key: string
  name: string
  members: { host: string; project: Project }[]
}

/**
 * Every host's projects in one list, as on the phone: a repository several hosts have is one entry in the place its
 * first host lists it, and a project without a remote stays its own host's entry.
 */
export function projectGroups(hosts: { host: string; projects: Project[] }[]): SharedProject[] {
  const groups = new Map<string, SharedProject>()
  for (const { host, projects } of hosts)
    for (const project of projects) {
      const key = projectGroupKey(host, project)
      const group = groups.get(key) ?? { key, name: project.name, members: [] }
      group.members.push({ host, project })
      groups.set(key, group)
    }
  return [...groups.values()]
}

/**
 * Groups in the order this device last dropped them into; a project not placed yet keeps its own place after them,
 * as a new project goes last on its host.
 */
export function orderGroups(groups: readonly SharedProject[], saved: readonly string[]): SharedProject[] {
  const at = new Map(saved.map((key, index) => [key, index]))
  return groups
    .map((group, index) => ({ group, rank: at.get(group.key) ?? saved.length + index }))
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => entry.group)
}

/** Each host's own projects in the merged order, so its own list and the phone show them the same way. */
export function hostOrders(groups: readonly SharedProject[]): Map<string, string[]> {
  const orders = new Map<string, string[]>()
  for (const group of groups)
    for (const { host, project } of group.members) orders.set(host, [...(orders.get(host) ?? []), project.id])
  return orders
}
