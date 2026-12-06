// The Ramu chat (main chat or a topic's) each host's Ramu page has on screen. Kept apart from the workspace store, which
// reads it to tell whether a reply there is already in view.

const shown = new Map<string, string>()
const listeners = new Set<() => void>()

/** The Ramu page puts its chat here while it is on screen, and null when it leaves. */
export function setShownRamuChat(hostId: string, taskId: string | null): void {
  if ((shown.get(hostId) ?? null) === taskId) return
  if (taskId) shown.set(hostId, taskId)
  else shown.delete(hostId)
  for (const listener of listeners) listener()
}

export function shownRamuChat(hostId: string): string | null {
  return shown.get(hostId) ?? null
}

export function subscribeShownRamuChat(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
