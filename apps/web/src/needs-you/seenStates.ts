import { useSyncExternalStore } from 'react'
import { withSeenStates } from '@ramu/shared/chat/threadStates'

// Which finished states (a merged pull request, a thread marked done) this device has shown or closed, so the strip
// above the message box stops saying them. Kept on the device, as what one person has seen on one screen.
const KEY = 'ramu.states-seen'

const listeners = new Set<() => void>()
const read = (): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}
let seen: ReadonlySet<string> = new Set(read())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const keyOf = (hostId: string, taskId: string, seenKey: string) => JSON.stringify([hostId, taskId, seenKey])

export function markStatesSeen(hostId: string, taskId: string, seenKeys: readonly string[]) {
  const fresh = seenKeys.map((entry) => keyOf(hostId, taskId, entry)).filter((entry) => !seen.has(entry))
  if (!fresh.length) return
  const next = withSeenStates([...seen], fresh)
  seen = new Set(next)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* The mark still holds for this session. */
  }
  for (const listener of listeners) listener()
}

/** Whether a thread's finished state was seen; a new function whenever that changes. */
export function useStateSeen(hostId: string, taskId: string) {
  const snapshot = useSyncExternalStore(subscribe, () => seen)
  return (seenKey: string) => snapshot.has(keyOf(hostId, taskId, seenKey))
}
