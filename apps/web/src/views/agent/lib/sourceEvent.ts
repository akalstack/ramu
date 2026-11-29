import type { AgentEvent } from '@ramu/shared/types'

/** Sequence IDs survive snapshot gaps; request links select the latest reuse of that exact ID. */
export function sourceEvent(
  events: AgentEvent[],
  sequences: Map<AgentEvent, number>,
  target: { sourceSeq?: number; focusRequestId?: string },
): AgentEvent | undefined {
  if (target.focusRequestId)
    return events.findLast(
      (event) =>
        'requestId' in event &&
        event.requestId === target.focusRequestId &&
        ['question', 'permission-request', 'elicitation', 'secret-request'].includes(event.kind),
    )
  const seq = target.sourceSeq
  if (seq === undefined) return undefined
  return (
    events.find((event) => sequences.get(event) === seq) ??
    // Work left on the host is found at the row it opens from.
    events.find((event) => event.kind === 'earlier-work' && event.from <= seq && seq <= event.to)
  )
}
