import { useEffect, useState, useSyncExternalStore } from 'react'
import { perHost, type IssueHost, type ProjectIssue } from '@ramu/shared/issueStart'
import type { MobileProject } from './types'
import type { useStore } from './store'

type Store = ReturnType<typeof useStore>

/** The issue each host's New project page starts from, kept while the app is open, like what is picked there. */
export const projectIssues = perHost<ProjectIssue>()

export const useProjectIssue = (host: string): ProjectIssue | null =>
  useSyncExternalStore(projectIssues.subscribe, () => projectIssues.get(host))

/** One host's repositories by the ids it knows them by: the phone's own put the host in front. */
export const hostRepositories = (projects: readonly MobileProject[], host: string): MobileProject[] =>
  projects.flatMap((project) =>
    project.computerId === host ? [{ ...project, id: project.id.slice(project.id.indexOf(':') + 1) }] : [],
  )

export const issueHosts = (store: Pick<Store, 'computers' | 'projects' | 'isOnline'>): IssueHost<MobileProject>[] =>
  store.computers.map((computer) => ({
    host: computer.id,
    online: store.isOnline(computer.id),
    projects: hostRepositories(store.projects, computer.id),
  }))

/** What New thread on `host` is told of an issue: another host's names that host and the details to link it by. */
export function issueFrom({ host, issue }: ProjectIssue['row'], target: string): Record<string, string> {
  const { id, url, key, tracker } = issue
  return {
    issue: id,
    ...(host === target ? {} : { issueHost: host, issueLink: JSON.stringify({ url, key, tracker }) }),
  }
}

const answered = new Map<string, boolean>()

/** Whether a host's projects can start from an issue; undefined until it has said so. Asked once per host. */
export function useIssueProjects(
  store: Pick<Store, 'computers' | 'invoke' | 'isOnline'>,
  inAppOn: (host: string) => boolean | undefined,
): (host: string) => boolean | undefined {
  const [, redraw] = useState(0)
  const { invoke } = store
  const wanted = store.computers
    .filter((computer) => !answered.has(computer.id) && store.isOnline(computer.id))
    .map((computer) => computer.id)
    .join('\n')
  useEffect(() => {
    let live = true
    for (const host of wanted.split('\n').filter(Boolean))
      invoke(host, 'channels.list').then(
        (summary) => {
          answered.set(host, summary.issueProjects === true)
          if (live) redraw((count) => count + 1)
        },
        () => {},
      )
    return () => {
      live = false
    }
  }, [wanted, invoke])
  return (host) => (inAppOn(host) ? answered.get(host) : inAppOn(host))
}
