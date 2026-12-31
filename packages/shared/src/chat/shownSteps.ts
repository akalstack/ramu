/** The thought a turn is on, among the steps on the page (see `ShownSteps`). */
export const SHOWN_THOUGHT = 'thinking'

/**
 * Which steps of the turn at work have a row on the page right now: calls by tool use id, and the thought it is on. With
 * tool calls hidden the line at the end of the chat says the latest one, with its "Run in background", unless a row does.
 */
export interface ShownSteps {
  has(id: string): boolean
  /** Counts a row in until the returned function is called. */
  show(id: string): () => void
  subscribe(listener: () => void): () => void
}

export function createShownSteps(): ShownSteps {
  const shown = new Map<string, number>()
  const listeners = new Set<() => void>()
  const add = (id: string, by: number) => {
    const count = (shown.get(id) ?? 0) + by
    if (count > 0) shown.set(id, count)
    else shown.delete(id)
    listeners.forEach((listener) => listener())
  }
  return {
    has: (id) => shown.has(id),
    show(id) {
      add(id, 1)
      return () => add(id, -1)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
