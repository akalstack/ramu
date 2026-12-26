import { useSyncExternalStore } from 'react'
import { perHost, type ProjectIssue } from '@ramu/shared/issueStart'

/** The issue each host's New project page starts from, kept while the window is open, like what is picked there. */
export const projectIssues = perHost<ProjectIssue>()

export const useProjectIssue = (host: string): ProjectIssue | null =>
  useSyncExternalStore(projectIssues.subscribe, () => projectIssues.get(host))
