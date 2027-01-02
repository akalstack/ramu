import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { keepsOpen, openByAnyName, type Inside, type OpenMemory } from '@ramu/shared/chat/openFolds'

/** The disclosures of the conversation on screen (see `openRowsOf`). */
export const OpenRows = createContext<OpenMemory | null>(null)

/** Names the conversation whose rows are drawn when it is not the chat's own: a sub-agent's, whose rows share ids with it. */
export const RowsConversation = createContext<string | undefined>(undefined)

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

/**
 * A fold Ramu closes by itself, known by any of `names` (see `openByAnyName`): open as the person left it, or while
 * something `inside` it is open (`keepsOpen`). Once held open that way it stays so when that is closed again. `before` are
 * names it may have gone by earlier, read while it has no choice under its own.
 */
export function useFold(
  names: readonly string[],
  inside: readonly Inside[],
  before: readonly string[] = [],
): [boolean, (open: boolean) => void] {
  const memory = useContext(OpenRows)
  const [local, setLocal] = useState(false)
  const subscribe = memory ? memory.subscribe : silent
  const left = () => openByAnyName(memory, names) ?? openByAnyName(memory, before)
  const chosen = useSyncExternalStore(subscribe, left, left)
  const held = () => keepsOpen(memory, names, inside)
  const kept = useSyncExternalStore(subscribe, held, held)
  useEffect(() => {
    if (!memory) return
    // A step that joined since goes by the choice too, whichever of the names the fold keeps.
    if (chosen !== undefined && [...names, ...before].some((name) => memory.has(name))) memory.set(names, chosen)
    else if (kept) memory.openByItself(names[0]!)
  })
  return [memory ? (chosen ?? kept) : local, (next) => (memory ? memory.set(names, next) : setLocal(next))]
}
