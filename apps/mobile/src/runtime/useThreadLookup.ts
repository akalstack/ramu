import { useEffect, useState } from 'react'
import { useLatestStore } from './store'
import { shouldLookUpThread } from './conversationOpen'
import type { ComputerStatus } from './types'

/**
 * Reads a thread the phone does not hold from its host once the host can answer: an archived thread or an old finished
 * one is left out of the list the phone reads, yet a link, a notification or a tab left open still opens it. `deleted`
 * once the host says it has no such thread.
 */
export function useThreadLookup(
  id: string,
  held: boolean,
  status: ComputerStatus | undefined,
  read: string | undefined,
): 'reading' | 'deleted' | null {
  const latest = useLatestStore()
  const [lookup, setLookup] = useState<{ id: string; state: 'reading' | 'found' | 'deleted' | 'failed' } | null>(null)
  const asked = lookup?.id === id
  const ready = !held && !asked && shouldLookUpThread(status, read)
  useEffect(() => {
    if (!ready) return
    const split = id.indexOf(':')
    if (split <= 0) return setLookup({ id, state: 'deleted' })
    setLookup({ id, state: 'reading' })
    let current = true
    latest()
      .openThread(id.slice(0, split), id.slice(split + 1))
      .then(
        (found) => current && setLookup({ id, state: found ? 'found' : 'deleted' }),
        // A failed read is asked again the next time the host's list is read, not taken as a deletion.
        () => current && setLookup({ id, state: 'failed' }),
      )
    return () => {
      current = false
    }
  }, [ready, id, latest])
  // A thread found and then held needs nothing more; one that failed to read tries again after the next list read.
  useEffect(() => {
    if (lookup?.state === 'failed') setLookup(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new read of the host's list retries
  }, [read])
  if (!asked || held) return null
  return lookup.state === 'deleted' ? 'deleted' : 'reading'
}
