import { useMemo, useRef } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { transcriptArrivals } from '../lib/transcriptArrival'

export function useTranscriptArrival(sequences: Map<AgentEvent, number>, hydrating: boolean) {
  const arrivals = useRef<ReturnType<typeof transcriptArrivals> | null>(null)
  arrivals.current ??= transcriptArrivals()
  arrivals.current.sync(sequences.values(), hydrating)
  // The same functions until the rows change, so a turn given them is not drawn again for nothing.
  return useMemo(
    () => ({
      claim: (event: AgentEvent) => event.kind !== 'user' && arrivals.current!.claim(sequences.get(event)),
      fresh: (event: AgentEvent) => arrivals.current!.fresh(sequences.get(event)),
    }),
    [sequences],
  )
}
