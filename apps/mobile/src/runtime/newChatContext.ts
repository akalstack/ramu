import { useSyncExternalStore } from 'react'
import type { ChatContextItem } from '@ramu/shared/chat/chatContext'

/** The repositories and folders picked for the next chat, per host: kept while the app is open, like its text. */
const picked = new Map<string, readonly ChatContextItem[]>()
const NONE: readonly ChatContextItem[] = []
const listeners = new Set<() => void>()

export const newChatContext = (host: string) => picked.get(host) ?? NONE

export function setNewChatContext(host: string, items: readonly ChatContextItem[]) {
  if (items.length) picked.set(host, items)
  else picked.delete(host)
  listeners.forEach((listener) => listener())
}

export const useNewChatContext = (host: string) =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => newChatContext(host),
  )
