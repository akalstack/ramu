import { useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SummaryRowName } from '@ramu/shared/chat/threadSummary'
import { useSummaryKey } from './summaryPane'

/**
 * Where the open thread summary card keeps the thread's own controls. The chat draws them, since it holds their state,
 * and each lands in its own place in the card through a portal while the card is open: the card decides the order, the
 * chat only the content.
 */
export type SummarySlotName = Extract<
  SummaryRowName,
  'agent' | 'goal' | 'progress' | 'agents' | 'results' | 'origin' | 'checkpoint'
>

/** Each place by its conversation too, since a project and the thread beside it can both have their card open. */
const slots = new Map<string, HTMLElement>()
const listeners = new Set<() => void>()
const placeOf = (key: string, name: SummarySlotName) => `${key}\n${name}`

function slotRef(place: string) {
  return (element: HTMLElement | null) => {
    if (!element) return
    slots.set(place, element)
    listeners.forEach((listener) => listener())
    // The card and the popover trade places while one still leaves, so only the place that is still in use is given up.
    return () => {
      if (slots.get(place) !== element) return
      slots.delete(place)
      listeners.forEach((listener) => listener())
    }
  }
}

/** Ref callbacks for the elements that hold a conversation's slots; stable, so the card registers them once. */
export function useSummarySlotRefs(taskId: string) {
  const key = useSummaryKey(taskId)
  return useMemo(() => {
    const ref = (name: SummarySlotName) => slotRef(placeOf(key, name))
    return {
      agent: ref('agent'),
      goal: ref('goal'),
      progress: ref('progress'),
      agents: ref('agents'),
      results: ref('results'),
      origin: ref('origin'),
      checkpoint: ref('checkpoint'),
    } satisfies Record<SummarySlotName, unknown>
  }, [key])
}

function useSummarySlot(place: string): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => slots.get(place) ?? null,
  )
}

/** Draws `children` in the named place of the conversation's own summary while it is open and `shown`; else nowhere. */
export function InSummary({
  taskId,
  slot,
  shown,
  children,
}: {
  taskId: string | undefined
  slot: SummarySlotName
  shown: boolean
  children: ReactNode
}) {
  const target = useSummarySlot(placeOf(useSummaryKey(taskId), slot))
  return shown && target ? createPortal(children, target) : null
}
