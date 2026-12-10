import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
const request = (event: AgentEvent) =>
  ['question', 'permission-request', 'elicitation', 'secret-request'].includes(event.kind) && 'requestId' in event
    ? event.requestId
    : null
const requestIds = (events: AgentEvent[]) => new Set(events.map(request).filter((id): id is string => !!id))
const sameIds = (a: Set<string>, b: Set<string>) => a.size === b.size && [...b].every((id) => a.has(id))
/**
 * New request cards wait for a quiet second; existing requests and all agent output stay live. Typing is heard through
 * `subscribeDraft`, so a key typed redraws nothing here unless a card is waiting to show.
 */
export function useDeferredRequests(
  events: AgentEvent[],
  subscribeDraft: (listener: () => void) => () => void,
): AgentEvent[] {
  const [allowed, setAllowed] = useState<Set<string>>(() => requestIds(events))
  const lastTyped = useRef(0)
  const next = useMemo(() => requestIds(events), [events])
  useEffect(() => {
    const waiting = !sameIds(allowed, next)
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      const remaining = 1000 - (Date.now() - lastTyped.current)
      if (remaining <= 0) setAllowed(next)
      else timer = setTimeout(() => setAllowed(next), remaining)
    }
    if (waiting) schedule()
    const unsubscribe = subscribeDraft(() => {
      lastTyped.current = Date.now()
      if (waiting) schedule()
    })
    return () => {
      unsubscribe()
      clearTimeout(timer)
    }
  }, [next, allowed, subscribeDraft])
  // With no card waiting, the events themselves, so the transcript reads on from the list it read last.
  return useMemo(
    () =>
      [...next].every((id) => allowed.has(id))
        ? events
        : events.filter((event) => {
            const id = request(event)
            return !id || allowed.has(id)
          }),
    [events, next, allowed],
  )
}
