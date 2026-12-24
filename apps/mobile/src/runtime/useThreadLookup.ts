import { useCallback, useEffect, useRef, useState } from 'react'
import { useLatestStore } from './store'
import { shouldLookUpThread, type ThreadLookup } from './conversationOpen'
import type { ComputerStatus } from './types'

/**
 * Reads a thread the phone does not hold from its host once the host can answer: an archived thread or an old finished
 * one is left out of the list the phone reads, yet a link, a notification or a tab left open still opens it. `deleted`
 * once the host says it has no such thread, `failed` when the read did not work; `again` asks once more.
 */
export function useThreadLookup(
  id: string,
  held: boolean,
  status: ComputerStatus | undefined,
  read: string | undefined,
): { lookup: ThreadLookup; again: () => void } {
  const latest = useLatestStore()
  const [lookup, setLookup] = useState<{ id: string; state: 'reading' | 'found' | 'deleted' | 'failed' } | null>(null)
  // The newest question asked. Asking redraws this hook, so the effect's own cleanup cannot tell an answer to an
  // older question from the one being waited for.
  const question = useRef(0)
  const asked = lookup?.id === id
  const ready = !held && !asked && shouldLookUpThread(status, read)
  useEffect(() => {
    if (!ready) return
    const split = id.indexOf(':')
    if (split <= 0) return setLookup({ id, state: 'deleted' })
    const mine = ++question.current
    const answer = (state: 'found' | 'deleted' | 'failed') => {
      if (question.current === mine) setLookup({ id, state })
    }
    setLookup({ id, state: 'reading' })
    latest()
      .openThread(id.slice(0, split), id.slice(split + 1))
      .then(
        (found) => answer(found ? 'found' : 'deleted'),
        () => answer('failed'),
      )
  }, [ready, id, latest])
  useEffect(
    () => () => {
      question.current++
    },
    [],
  )
  // A read that failed is asked again the next time the host's list is read, not taken as a deletion.
  useEffect(() => {
    if (lookup?.state === 'failed') setLookup(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new read of the host's list retries
  }, [read])
  const again = useCallback(() => {
    question.current++
    setLookup(null)
  }, [])
  const state = !asked || held ? null : lookup.state === 'found' ? 'reading' : lookup.state
  return { lookup: state, again }
}
