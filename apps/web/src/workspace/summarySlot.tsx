import { useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Where the open thread summary card keeps the thread's own controls. The chat draws them, since it holds their state,
 * and each lands in its own place in the card through a portal while the card is open: the card decides the order and
 * the headings, the chat only the content.
 */
export type SummarySlotName = 'agent' | 'agents' | 'goal' | 'origin'

const slots = new Map<SummarySlotName, HTMLElement>()
const listeners = new Set<() => void>()

function slotRef(name: SummarySlotName) {
  return (element: HTMLElement | null) => {
    if ((slots.get(name) ?? null) === element) return
    if (element) slots.set(name, element)
    else slots.delete(name)
    listeners.forEach((listener) => listener())
  }
}

/** Ref callbacks for the elements that hold the slots; stable, so the card does not re-register on every render. */
export const summarySlotRefs: Record<SummarySlotName, (element: HTMLElement | null) => void> = {
  agent: slotRef('agent'),
  agents: slotRef('agents'),
  goal: slotRef('goal'),
  origin: slotRef('origin'),
}

function useSummarySlot(name: SummarySlotName): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => slots.get(name) ?? null,
  )
}

/** Draws `children` in the named place of the summary card while it is open and `shown`; nowhere otherwise. */
export function InSummary({ slot, shown, children }: { slot: SummarySlotName; shown: boolean; children: ReactNode }) {
  const target = useSummarySlot(slot)
  return shown && target ? createPortal(children, target) : null
}
