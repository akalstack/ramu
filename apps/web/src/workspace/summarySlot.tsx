import { useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SummaryRowName } from '@ramu/shared/chat/threadSummary'
import { useSummaryPopover } from './summaryPane'

/**
 * Where the open thread summary card keeps the thread's own controls. The chat draws them, since it holds their state,
 * and each lands in its own place in the card through a portal while the card is open: the card decides the order, the
 * chat only the content.
 */
export type SummarySlotName = Extract<
  SummaryRowName,
  'agent' | 'goal' | 'progress' | 'agents' | 'results' | 'origin' | 'checkpoint'
>

const slots = new Map<SummarySlotName, HTMLElement>()
const listeners = new Set<() => void>()

function slotRef(name: SummarySlotName) {
  return (element: HTMLElement | null) => {
    if (!element) return
    slots.set(name, element)
    listeners.forEach((listener) => listener())
    // The card and the popover trade places while one still leaves, so only the place that is still in use is given up.
    return () => {
      if (slots.get(name) !== element) return
      slots.delete(name)
      listeners.forEach((listener) => listener())
    }
  }
}

/** Ref callbacks for the elements that hold the slots; stable, so the card does not re-register on every render. */
export const summarySlotRefs: Record<SummarySlotName, (element: HTMLElement | null) => (() => void) | undefined> = {
  agent: slotRef('agent'),
  goal: slotRef('goal'),
  progress: slotRef('progress'),
  agents: slotRef('agents'),
  results: slotRef('results'),
  origin: slotRef('origin'),
  checkpoint: slotRef('checkpoint'),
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

/**
 * Whether the summary card is on screen and holds this row. What the card lists is not shown by the message box too, so
 * the chat's chip asks the same thing the row does and the two are never both there or both gone. The popover is there
 * only for a look, so the message box keeps its chips and nothing moves under it.
 */
export function useInSummary(slot: SummarySlotName, shown: boolean): boolean {
  const popover = useSummaryPopover()
  return useSummarySlot(slot) !== null && shown && !popover
}

/** Draws `children` in the named place of the summary card while it is open and `shown`; nowhere otherwise. */
export function InSummary({ slot, shown, children }: { slot: SummarySlotName; shown: boolean; children: ReactNode }) {
  const target = useSummarySlot(slot)
  return shown && target ? createPortal(children, target) : null
}
