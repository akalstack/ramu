import { useMemo } from 'react'
import { useComputers } from '../workspace/computers'
import { useHostThreads } from '../work/hostThreads'
import { runningThreads, type MentionThread } from './threadMentions'

const NONE: never[] = []

/** Every host's running threads for `@` in Ramu's message box; none (and no host read) where it is off. */
export function useRunningThreads(enabled: boolean): MentionThread[] {
  const computers = useComputers()?.computers ?? NONE
  const shown = enabled ? computers : NONE
  const sources = useHostThreads(shown)
  const threads = runningThreads(sources, shown)
  const key = JSON.stringify(threads)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the list is rebuilt every render; its content is the key
  return useMemo(() => threads, [key])
}
