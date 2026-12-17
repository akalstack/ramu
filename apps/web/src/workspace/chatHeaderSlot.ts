import { useSyncExternalStore } from 'react'

/**
 * The element at the top of the shown thread's chat column that the thread's title bar draws into, so the bar belongs
 * to the chat's own layout and the workspace panel beside it can use the window's full height. Null while no chat
 * column is on screen (a page, a thread starting, the chat hidden); the bar then spans the window as before.
 */
let slot: HTMLElement | null = null
const listeners = new Set<() => void>()

export function setChatHeaderSlot(next: HTMLElement | null) {
  if (slot === next) return
  slot = next
  listeners.forEach((listener) => listener())
}

export function useChatHeaderSlot(): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => slot,
  )
}
