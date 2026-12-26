import { useSyncExternalStore } from 'react'
import { perHost, type ProjectIssue } from '@ramu/shared/issueStart'

/** The issue each host's New project page starts from, kept while the window is open, like what is picked there. */
export const projectIssues = perHost<ProjectIssue>()

export function useProjectIssue(host: string): ProjectIssue | null {
  const read = () => projectIssues.get(host)
  return useSyncExternalStore(projectIssues.subscribe, read, read)
}
