import { useLayoutEffect, useState, useSyncExternalStore } from 'react'

/**
 * Where the thread summary is shown; one choice for the window, not saved. Where the chat has room for it beside the
 * conversation it is a card there (`card`), which stays until it is closed. In a narrower chat it is a popover from its
 * title bar button (`popover`), which goes with the next press elsewhere, so it never stays over the text. The card
 * waits meanwhile and is back once there is room.
 */
let state = { card: false, popover: false, narrow: false }
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function set(next: Partial<typeof state>) {
  const merged = { ...state, ...next }
  if (merged.card === state.card && merged.popover === state.popover && merged.narrow === state.narrow) return
  state = merged
  listeners.forEach((listener) => listener())
}

/** Opens the summary the way this chat has room for, or closes it whichever way it is open. */
export function setSummaryPane(open: boolean) {
  if (!open) set({ card: false, popover: false })
  else set(state.narrow ? { popover: true } : { card: true })
}

/** Closes the summary only where it lies over the conversation; a card beside it stays. */
export const closeSummaryPopover = () => set({ popover: false })

/** Said by the shown thread, which knows how wide its chat is (see TaskPane). */
export function setNarrowForSummary(narrow: boolean) {
  if (state.narrow !== narrow) set({ narrow, popover: false })
}

/** Whether the summary's card is wanted beside the chat; it is drawn only while it has room. */
export const useSummaryCard = (): boolean => useSyncExternalStore(subscribe, () => state.card)

export const useSummaryPopover = (): boolean => useSyncExternalStore(subscribe, () => state.popover)

/** Whether the chat is too narrow for the summary card; what it holds then moves into the title menu. */
export const useNarrowForSummary = (): boolean => useSyncExternalStore(subscribe, () => state.narrow)

/**
 * Closes the summary when the workspace panel opens in view, which shows the same things in full; the button brings it
 * back beside the panel. True from the very render the panel opens in, so the chat gives up the card's room in the same
 * step as it makes the panel's.
 */
export function useSummaryStepsAside(panelOpen: boolean, visible: boolean): boolean {
  const open = useSyncExternalStore(subscribe, () => state.card || state.popover)
  const [last, setLast] = useState({ panelOpen, aside: false })
  let now = last
  if (last.panelOpen !== panelOpen || (last.aside && !(open && visible))) {
    now = { panelOpen, aside: open && visible && panelOpen && !last.panelOpen }
    setLast(now)
  }
  useLayoutEffect(() => {
    if (now.aside) setSummaryPane(false)
  }, [now.aside])
  return now.aside
}
