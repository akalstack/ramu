import { createContext, useContext, useState, useSyncExternalStore } from 'react'
import { keepsOpen, OpenMemory } from '@ramu/shared/chat/openFolds'

/**
 * Which rows of each chat the reader opened or closed, for as long as the app runs. A row leaves the list once it
 * scrolls far enough away, and a call becomes a group when the next one joins it, so state kept in the row alone was
 * lost and the row closed again.
 */
const openRowsByChat = new Map<string, OpenMemory>()
export const OpenRows = createContext<OpenMemory | null>(null)

/** The disclosures open in a chat, which the chat screen folds and opens as its turns move on and Find leads in. */
export function openRowsOf(chatId: string) {
  let rows = openRowsByChat.get(chatId)
  if (!rows) openRowsByChat.set(chatId, (rows = new OpenMemory()))
  return rows
}

const silent = () => () => {}

/**
 * Whether a row is open, as the reader last left it; until they choose, `initial` decides. A row with no `key`, or
 * outside a chat, remembers only while it is drawn.
 */
export function useRememberedOpen(
  key: string | undefined,
  initial = false,
): [boolean, (open: boolean | ((open: boolean) => boolean)) => void] {
  const chat = useContext(OpenRows)
  const memory = key === undefined ? null : chat
  // The list reuses a drawn row for another item, whose own choice it then is.
  const [local, setLocal] = useState<{ key: string | undefined; open: boolean }>()
  const read = () => (key === undefined ? undefined : memory?.get(key))
  const remembered = useSyncExternalStore(memory ? memory.subscribe : silent, read, read)
  const open = (memory ? remembered : local?.key === key ? local?.open : undefined) ?? initial
  const setOpen = (next: boolean | ((open: boolean) => boolean)) => {
    const value = typeof next === 'function' ? next(open) : next
    if (memory && key !== undefined) memory.set(key, value)
    else setLocal({ key, open: value })
  }
  return [open, setOpen]
}

/** Whether a fold Ramu closes by itself stays open for something the person opened inside it (see `keepsOpen`). */
export function useKeptOpen(own: string, inside: readonly string[]) {
  const memory = useContext(OpenRows)
  const kept = () => keepsOpen(memory, own, inside)
  return useSyncExternalStore(memory ? memory.subscribe : silent, kept, kept)
}
