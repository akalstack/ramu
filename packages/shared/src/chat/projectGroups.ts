import type { ProjectGroup } from '../types/workspace'
import { movedTo } from './threadOrder'

/** The longest name a group can have. */
export const GROUP_NAME_MAX = 60

type Grouped = { group?: ProjectGroup | null }

/** One group with the projects in it, wherever they run. */
export interface ProjectGroupList<T> {
  group: ProjectGroup
  projects: T[]
}

/**
 * The person's groups, in their order. Each project carries its group, so a group spans hosts and is the same on every
 * device; where projects disagree, such as after a rename while one's host was away, the newest word on it counts.
 */
export function projectGroups<T extends Grouped>(projects: readonly T[]): ProjectGroupList<T>[] {
  const groups = new Map<string, ProjectGroupList<T>>()
  for (const project of projects) {
    const { group } = project
    if (!group) continue
    const known = groups.get(group.id)
    if (!known) groups.set(group.id, { group, projects: [project] })
    else {
      known.projects.push(project)
      if (group.at > known.group.at) known.group = group
    }
  }
  return [...groups.values()].sort(
    (a, b) => a.group.place - b.group.place || a.group.at - b.group.at || (a.group.id < b.group.id ? -1 : 1),
  )
}

/** What a change to the groups writes: each project with the group it is in from now on, or none. */
export type GroupChange<T> = { project: T; group: ProjectGroup | null }

/** Whether a project's host keeps groups; one too old for them sends nothing about them. */
export const keepsGroups = (project: Grouped) => project.group !== undefined

const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, GROUP_NAME_MAX)

/** A group by this name for a project to go into: the one there is, else a new one at the end. Null for no name. */
export function groupNamed(
  groups: readonly ProjectGroupList<unknown>[],
  name: string,
  { id, at }: { id: string; at: number },
): ProjectGroup | null {
  const clean = cleanName(name)
  if (!clean) return null
  const same = groups.find(({ group }) => group.name.toLowerCase() === clean.toLowerCase())
  return same?.group ?? { id, name: clean, place: Math.max(-1, ...groups.map(({ group }) => group.place)) + 1, at }
}

/** A group with a new name, for every project in it; nothing when the name says nothing new. */
export function renamedGroup<T>({ group, projects }: ProjectGroupList<T>, name: string, at: number): GroupChange<T>[] {
  const clean = cleanName(name)
  if (!clean || clean === group.name) return []
  return projects.map((project) => ({ project, group: { ...group, name: clean, at } }))
}

/** The group goes; its projects stay. */
export const ungrouped = <T>({ projects }: ProjectGroupList<T>): GroupChange<T>[] =>
  projects.map((project) => ({ project, group: null }))

/** The groups with `from` moved to where `to` is: what changes on the projects of each group that has a new place. */
export function reorderedGroups<T>(
  groups: readonly ProjectGroupList<T>[],
  from: string,
  to: string,
  at: number,
): GroupChange<T>[] {
  const byId = new Map(groups.map((entry) => [entry.group.id, entry]))
  return movedTo([...byId.keys()], from, to).flatMap((id, place) => {
    const { group, projects } = byId.get(id)!
    return group.place === place ? [] : projects.map((project) => ({ project, group: { ...group, place, at } }))
  })
}

/** What each host is told: its own projects, each with its group. */
export function groupsByHost<T>(
  changes: readonly GroupChange<T>[],
  hostOf: (project: T) => string,
  /** A project's id as its host names it; a phone's rows carry it apart. */
  idOf: (project: T) => string,
): Map<string, [string, ProjectGroup | null][]> {
  const hosts = new Map<string, [string, ProjectGroup | null][]>()
  for (const { project, group } of changes) {
    const host = hostOf(project)
    hosts.set(host, [...(hosts.get(host) ?? []), [idOf(project), group]])
  }
  return hosts
}
