import { useSyncExternalStore } from 'react'

/** Whether the thread summary pane is shown beside the chat; one choice for the window, not saved. */
let open = false
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setSummaryPane(next: boolean) {
  if (open === next) return
  open = next
  listeners.forEach((listener) => listener())
}

export function useSummaryPane(): boolean {
  return useSyncExternalStore(subscribe, () => open)
}

let narrow = false

/** Said by the shown thread, which knows how wide its chat is (see TaskPane). */
export function setNarrowForSummary(next: boolean) {
  if (narrow === next) return
  narrow = next
  listeners.forEach((listener) => listener())
}

/** Whether the chat is too narrow for the summary card; what it holds then moves into the title menu. */
export function useNarrowForSummary(): boolean {
  return useSyncExternalStore(subscribe, () => narrow)
}
