/**
 * Which running commands have their "Run in background" on a row of their own right now, by tool use id. With tool calls
 * hidden the line at the end of the chat carries that button, unless the steps are open and the command's row does.
 */
export interface ShownButtons {
  has(id: string): boolean
  /** Counts a row's button in until the returned function is called. */
  show(id: string): () => void
  subscribe(listener: () => void): () => void
}

export function createShownButtons(): ShownButtons {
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
