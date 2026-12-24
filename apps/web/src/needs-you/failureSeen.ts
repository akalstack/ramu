import { useSyncExternalStore } from 'react'

// Which failures this device has opened. Each remembers the activity time it was seen at, so a retry that fails again
// asks for the person once more.
const KEY = 'ramu.failures-seen'
const LIMIT = 300

type Seen = Record<string, number>
const listeners = new Set<() => void>()
const read = (): Seen => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Seen
  } catch {
    return {}
  }
}
let seen = read()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const keyOf = (hostId: string, taskId: string) => JSON.stringify([hostId, taskId])

// The failures opened and still on screen. Seeing one takes it off the count, but its thread goes on saying why it was
// opened until the person moves on, so the reason is not gone the moment they arrive.
let onScreen: ReadonlySet<string> = new Set()

/** The person left the thread, sent it something or closed its line: it no longer says why it stopped. */
export function dropFailureLine(hostId: string, taskId: string) {
  const key = keyOf(hostId, taskId)
  if (!onScreen.has(key)) return
  onScreen = new Set([...onScreen].filter((entry) => entry !== key))
  for (const listener of listeners) listener()
}

/** Whether the thread on screen was opened with a failure the person had not seen. */
export const useFailureLine = (hostId: string, taskId: string) =>
  useSyncExternalStore(subscribe, () => onScreen.has(keyOf(hostId, taskId)))

export function markFailureSeen(hostId: string, taskId: string, lastActiveAt: number) {
  const key = keyOf(hostId, taskId)
  if (seen[key] === lastActiveAt) return
  onScreen = new Set([...onScreen, key])
  const kept = Object.entries(seen)
    .filter(([entry]) => entry !== key)
    .sort((a, b) => b[1] - a[1])
    .slice(0, LIMIT - 1)
  seen = { ...Object.fromEntries(kept), [key]: lastActiveAt }
  try {
    localStorage.setItem(KEY, JSON.stringify(seen))
  } catch {
    /* The mark still holds for this session. */
  }
  for (const listener of listeners) listener()
}

/** A stable predicate that changes whenever a failure is marked, for `buildNeedsYou`. */
export function useFailureSeen() {
  const snapshot = useSyncExternalStore(subscribe, () => seen)
  return (chat: { computerId: string; taskId: string; lastActiveAt: number }) =>
    snapshot[keyOf(chat.computerId, chat.taskId)] === chat.lastActiveAt
}
