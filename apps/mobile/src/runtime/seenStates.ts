import { useSyncExternalStore } from 'react'
import { withSeenStates } from '@ramu/shared/chat/threadStates'
import { readStatesSeen, saveStatesSeen } from '../storage'

const listeners = new Set<() => void>()
let seen: ReadonlySet<string> | null = null
/** Read from the phone when a thread first asks, not while the app starts. */
const all = () => (seen ??= new Set(readStatesSeen()))
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const keyOf = (chatId: string, seenKey: string) => JSON.stringify([chatId, seenKey])

export function markStatesSeen(chatId: string, seenKeys: readonly string[]) {
  const fresh = seenKeys.map((entry) => keyOf(chatId, entry)).filter((entry) => !all().has(entry))
  if (!fresh.length) return
  const next = withSeenStates([...all()], fresh)
  seen = new Set(next)
  saveStatesSeen(next)
  for (const listener of listeners) listener()
}

/** Whether a thread's finished state was seen; a new function whenever that changes. */
export function useStateSeen(chatId: string) {
  const snapshot = useSyncExternalStore(subscribe, all, all)
  return (seenKey: string) => snapshot.has(keyOf(chatId, seenKey))
}
