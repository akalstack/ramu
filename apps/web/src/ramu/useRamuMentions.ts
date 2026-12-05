import { useMemo } from 'react'
import { useComputers } from '../workspace/computers'
import { useHostThreads } from '../work/hostThreads'
import { mentionProjects, runningThreads, type MentionProject, type MentionThread } from './threadMentions'

const NONE: never[] = []

/**
 * Every host's running threads and projects for `@` in Ramu's message box; none (and no host read) where it is off.
 */
export function useRamuMentions(enabled: boolean): { threads: MentionThread[]; projects: MentionProject[] } {
  const computers = useComputers()?.computers ?? NONE
  const shown = enabled ? computers : NONE
  const sources = useHostThreads(shown)
  const threads = runningThreads(sources, shown)
  const projects = mentionProjects(sources, shown)
  const key = JSON.stringify([threads, projects])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the lists are rebuilt every render; their content is the key
  return useMemo(() => ({ threads, projects }), [key])
}
