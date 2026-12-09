import { useSyncExternalStore } from 'react'
import type { RamuTopic } from '@ramu/shared/types'
import { shownRamuChat } from '../ramu/shownChat'

/**
 * The chat each host's new-thread screen puts its thread in: a topic by id, or null for the main chat. Every thread
 * belongs to one chat; the entry that opened the screen chooses it, and the screen's In chip changes it.
 */
const chosen = new Map<string, string | null>()
const listeners = new Set<() => void>()

export function setNewThreadChat(hostId: string, topicId: string | null): void {
  if ((chosen.get(hostId) ?? null) === topicId) return
  chosen.set(hostId, topicId)
  for (const listener of listeners) listener()
}

export const newThreadChat = (hostId: string): string | null => chosen.get(hostId) ?? null

export function useNewThreadChat(hostId: string): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => newThreadChat(hostId),
  )
}

/** The topic a host shows in the center now, or null when it shows the main chat or no chat. */
export function shownTopic(hostId: string, topics: readonly Pick<RamuTopic, 'id' | 'taskId'>[]): string | null {
  const shown = shownRamuChat(hostId)
  return (shown && topics.find((topic) => topic.taskId === shown)?.id) || null
}

/** The chosen chat while that topic is still open; a closed or unknown one is the main chat. */
export function openChat(topicId: string | null, topics: readonly Pick<RamuTopic, 'id'>[]): string | null {
  return topicId && topics.some((topic) => topic.id === topicId) ? topicId : null
}
