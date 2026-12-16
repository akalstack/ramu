import { useSyncExternalStore } from 'react'

/** Whether the thread summary pane is shown beside the chat; one choice for the window, not saved. */
let open = false
const listeners = new Set<() => void>()

export function setSummaryPane(next: boolean) {
  if (open === next) return
  open = next
  listeners.forEach((listener) => listener())
}

export function useSummaryPane(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => open,
  )
}
