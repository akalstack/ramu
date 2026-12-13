import type { AgentEvent } from '../types/agent'

export type ThreadQuestionEvent = Extract<AgentEvent, { kind: 'thread-question' }>

/**
 * A started thread's question as one card where it was first shown: that event stands for the question with its newest
 * state (still open, or how it ended), and the later events of the same question draw nothing.
 */
export function foldThreadQuestions(events: readonly AgentEvent[]): Map<AgentEvent, ThreadQuestionEvent | null> {
  const folded = new Map<AgentEvent, ThreadQuestionEvent | null>()
  const cards = new Map<string, ThreadQuestionEvent>()
  for (const event of events) {
    if (event.kind !== 'thread-question') continue
    const key = `${event.sessionId}:${event.request.requestId}`
    const card = cards.get(key)
    if (card) {
      card.open = event.open
      if (event.outcome) card.outcome = event.outcome
      else delete card.outcome
      folded.set(event, null)
      continue
    }
    const first: ThreadQuestionEvent = { ...event }
    cards.set(key, first)
    folded.set(event, first)
  }
  return folded
}

/** How a shown question that no longer waits ended, as an English copy key. */
export function threadQuestionEnd(outcome: string | undefined): string {
  if (outcome === 'answered') return 'Answered'
  if (outcome === 'dismissed') return 'Dismissed'
  if (outcome === 'obsolete') return 'No longer needed'
  return 'No longer waiting'
}
