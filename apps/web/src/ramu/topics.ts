import { useEffect, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RamuTopic, Task } from '@ramu/shared/types'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { onHostEvent } from '../workspace/workspace'
import { discardTopicDraft } from './topicDraft'

/** A topic untouched this long offers to close itself. */
export const TOPIC_STALE_MS = 7 * 24 * 60 * 60_000

/** The tab chosen on each host's Ramu page: a topic by id, or null for the main chat. Kept while the app runs. */
const chosen = new Map<string, string | null>()
const listeners = new Set<() => void>()

/** Opens a chat on a host's Ramu page; a New topic draft open there is let go. */
export function selectTopic(hostId: string, topicId: string | null): void {
  discardTopicDraft()
  chosen.set(hostId, topicId)
  for (const listener of listeners) listener()
}

/** The chat chosen on a host's Ramu page, read outside React (when a thread is opened from it). */
export const selectedTopic = (hostId: string): string | null => chosen.get(hostId) ?? null

export function useSelectedTopic(hostId: string): string | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => selectedTopic(hostId),
  )
}

/** The open topics of a host's Ramu chat, read again whenever its threads change. */
export function useRamuTopics(hostId: string, enabled = true) {
  const query = useQuery({
    queryKey: ipcQueryKeyOn(hostId, 'ramuChat.topics'),
    queryFn: () => queryInvokerFor(hostId)('ramuChat.topics'),
    enabled,
    staleTime: 30_000,
  })
  const { refetch } = query
  useEffect(
    () => (enabled ? onHostEvent(hostId, 'workspace:changed', () => void refetch()) : undefined),
    [enabled, hostId, refetch],
  )
  return query
}

/** The folders of a host's Ramu list, read again whenever its workspace changes. */
export function useTopicFolders(hostId: string, enabled = true) {
  const query = useQuery({
    queryKey: ipcQueryKeyOn(hostId, 'ramuChat.topicFolders'),
    queryFn: () => queryInvokerFor(hostId)('ramuChat.topicFolders'),
    enabled,
    staleTime: 30_000,
  })
  const { refetch } = query
  useEffect(
    () => (enabled ? onHostEvent(hostId, 'workspace:changed', () => void refetch()) : undefined),
    [enabled, hostId, refetch],
  )
  return query
}

/** When a topic was last worked in: its own chat or any of its threads. */
export function topicLastActive(topic: RamuTopic, task: (taskId: string) => Task | undefined): number {
  return Math.max(
    topic.createdAt,
    ...[topic.taskId, ...topic.threadIds].map((taskId) => task(taskId)?.lastActiveAt ?? 0),
  )
}
