import type { AgentEvent } from '../types/agent'

/** The ids a transcript entry stands for: its own message's, and those of the messages taken with it. */
export function messageIds(event: AgentEvent): string[] | undefined {
  if (event.kind !== 'user' || !event.messageId) return undefined
  return [event.messageId, ...(event.mergedIds ?? [])]
}

/**
 * Whether the host names its messages by id, going by the newest the person or another sender wrote. An older host does
 * not, so only the words can tell its copy of a message.
 */
export function recordsMessageIds(events: readonly AgentEvent[]): boolean {
  const last = events.findLast((event) => event.kind === 'user' && !event.agentId)
  return !last || !!messageIds(last)
}

/** Calls `once`, the send a host takes one time per id, and `older` on a host too old to have it. */
export async function sendOnce<T>(once: () => Promise<T>, older: () => Promise<T>): Promise<T> {
  try {
    return await once()
  } catch (error) {
    if (!/\bUnknown method\b/.test(String(error))) throw error
    return older()
  }
}
