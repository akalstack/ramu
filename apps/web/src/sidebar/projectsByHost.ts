import { useSyncExternalStore } from 'react'
import { projectGroupKey } from '@ramu/shared/repositoryIdentity'
import type { Project } from '@ramu/shared/types'
import { deviceStorage } from '../deviceStorage'

const KEY = 'sidebar:projectsByHost'

/** This device's choice: one repository's projects on several hosts as one group (the default) or one per host. */
export function useSeparateByHost(): [boolean, (separate: boolean) => void] {
  const separate = useSyncExternalStore(
    (listener) => deviceStorage.subscribe((key) => key === KEY && listener()),
    () => deviceStorage.getItem(KEY) === 'separate',
  )
  const set = (next: boolean) => (next ? deviceStorage.setItem(KEY, 'separate') : deviceStorage.removeItem(KEY))
  return [separate, set]
}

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
