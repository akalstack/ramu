import type { ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { quoteSource, withoutQuotes } from '@ramu/shared/chat/quoteSource'
import type { AgentEvent } from '@ramu/shared/types'

/** Sequence IDs survive snapshot gaps; request links select the latest reuse of that exact ID. */
export function sourceEvent(
  events: AgentEvent[],
  sequences: Map<AgentEvent, number>,
  target: { sourceSeq?: number; focusRequestId?: string; focusFailure?: boolean },
): AgentEvent | undefined {
  if (target.focusRequestId)
    return events.findLast(
      (event) =>
        'requestId' in event &&
        event.requestId === target.focusRequestId &&
        ['question', 'permission-request', 'elicitation', 'secret-request'].includes(event.kind),
    )
  if (target.focusFailure)
    return events.findLast(
      (event) => (event.kind === 'error' || (event.kind === 'result' && event.isError)) && !event.agentId,
    )
  const seq = target.sourceSeq
  if (seq === undefined) return undefined
  return (
    events.find((event) => sequences.get(event) === seq) ??
    // Work left on the host is found at the row it opens from.
    events.find((event) => event.kind === 'earlier-work' && event.from <= seq && seq <= event.to)
  )
}

/** The message a quote was said in, among those before `beforeSeq`; what a message quotes is not where it was said. */
export function quotedEvent(
  events: AgentEvent[],
  sequences: Map<AgentEvent, number>,
  quote: string,
  beforeSeq?: number,
): AgentEvent | undefined {
  const messages = events.flatMap((event) => {
    if ((event.kind !== 'user' && event.kind !== 'text') || event.agentId) return []
    if (beforeSeq !== undefined && (sequences.get(event) ?? Infinity) >= beforeSeq) return []
    return [{ event, text: event.kind === 'user' ? withoutQuotes(event.text) : event.text }]
  })
  return quoteSource(messages, quote)?.event
}

/** The block that shows `source`, or the one it falls within when it is not drawn itself (a turn's result). */
export function blockOf(blocks: Block[], sequences: Map<AgentEvent, number>, source: AgentEvent): number {
  const index = blocks.findIndex((b) =>
    b.kind === 'event'
      ? b.event === source
      : b.tools.some((t) => t === source || (source.kind === 'tool-result' && t.toolUseId === source.toolUseId)),
  )
  if (index >= 0) return index
  const seq = sequences.get(source) ?? 0
  return blocks.findLastIndex((b) => {
    const start = b.kind === 'event' ? b.event : b.tools[0]
    return !!start && (sequences.get(start) ?? Infinity) <= seq
  })
}
