import { useSyncExternalStore } from 'react'

/**
 * Whether the thread summary is open; one choice for the window, not saved. It is a card that lies over the top right of
 * the conversation (`card`): in a wide chat in the empty margin beside the messages, in a narrow one over them, and
 * nothing under it moves. It stays until the person closes it, whatever the workspace panel does. Only while the panel
 * covers the whole conversation is there no place for it: it waits, and its title bar button opens it over the panel
 * (`popover`) meanwhile.
 */
let state = { card: false, popover: false, covered: false }
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function set(next: Partial<typeof state>) {
  const merged = { ...state, ...next }
  if (merged.card === state.card && merged.popover === state.popover && merged.covered === state.covered) return
  state = merged
  listeners.forEach((listener) => listener())
}

/** Opens the summary where this window has a place for it, or closes it there. */
export function setSummaryPane(open: boolean) {
  set(state.covered ? { popover: open } : { card: open })
}

/** Closes the summary only where it lies over the panel, which is about to show what a row opened. */
export const closeSummaryPopover = () => set({ popover: false })

/** Said by the shown thread, which knows whether its panel covers the conversation (see TaskPane). */
export function setChatCovered(covered: boolean) {
  if (state.covered !== covered) set({ covered, popover: false })
}

/** Whether the summary's card is wanted over the conversation; it is drawn only while that is on screen. */
export const useSummaryCard = (): boolean => useSyncExternalStore(subscribe, () => state.card)

export const useSummaryPopover = (): boolean => useSyncExternalStore(subscribe, () => state.popover)

/** Whether the panel covers the conversation; what the summary says about the thread is then over the title's menu. */
export const useChatCovered = (): boolean => useSyncExternalStore(subscribe, () => state.covered)
