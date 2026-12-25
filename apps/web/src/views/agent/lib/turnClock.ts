/**
 * Whether the line that counts the running turn's time, at its top, is in view. The line at the end of the chat counts
 * only while it is not (`statusLine`). One per conversation.
 */
export interface TurnClock {
  /** The counting line's ref. A row the list takes off the page is out of view. */
  row: (element: Element | null) => (() => void) | undefined
  shown: () => boolean
  subscribe: (listener: () => void) => () => void
}

export function createTurnClock(): TurnClock {
  let shown = false
  const listeners = new Set<() => void>()
  const set = (next: boolean) => {
    if (shown === next) return
    shown = next
    listeners.forEach((listener) => listener())
  }
  return {
    row(element) {
      if (!element) return undefined
      // In view until the observer says otherwise, so a turn that just started is not counted twice for a frame.
      set(true)
      const observer = new IntersectionObserver((entries) => set(entries.at(-1)!.isIntersecting))
      observer.observe(element)
      return () => {
        observer.disconnect()
        set(false)
      }
    },
    shown: () => shown,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}
