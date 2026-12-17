import { useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Where the open thread summary card keeps the thread's own controls (goal, origin, commit and push, checkpoint, cost).
 * The chat draws them, since it holds their state, and they land here through a portal while the card is open.
 */
let slot: HTMLElement | null = null
const listeners = new Set<() => void>()

export function setSummarySlot(element: HTMLElement | null) {
  if (slot === element) return
  slot = element
  listeners.forEach((listener) => listener())
}

function useSummarySlot(): HTMLElement | null {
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

/** Draws `children` in the summary card while it is open and `shown`; nowhere otherwise. */
export function InSummary({ shown, children }: { shown: boolean; children: ReactNode }) {
  const target = useSummarySlot()
  return shown && target ? createPortal(children, target) : null
}
