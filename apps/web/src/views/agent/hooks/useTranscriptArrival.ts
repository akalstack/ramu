import { useRef, useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { transcriptArrivals } from '../lib/transcriptArrival'

export function useTranscriptArrival(sequences: Map<AgentEvent, number>, hydrating: boolean) {
  const arrivals = useRef<ReturnType<typeof transcriptArrivals> | null>(null)
  arrivals.current ??= transcriptArrivals()
  arrivals.current.sync(sequences.values(), hydrating)
  const latest = useRef(sequences)
  latest.current = sequences
  // The same functions for good: a row keeps its number, so what they answer for it never changes, and a turn given
  // them is not drawn again each time a row is added.
  const [steady] = useState(() => ({
    claim: (event: AgentEvent) => event.kind !== 'user' && arrivals.current!.claim(latest.current.get(event)),
    fresh: (event: AgentEvent) => arrivals.current!.fresh(latest.current.get(event)),
  }))
  return steady
}
