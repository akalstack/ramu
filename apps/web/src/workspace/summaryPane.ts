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

/** Below this window width the card has no room beside a readable chat, so it steps aside (see TaskPane). */
const NARROW = '(max-width: 900px)'

/** Whether the window is too narrow for the summary card; what it holds then moves into the title menu. */
export function useNarrowForSummary(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(NARROW)
      query.addEventListener('change', listener)
      return () => query.removeEventListener('change', listener)
    },
    () => window.matchMedia(NARROW).matches,
  )
}
