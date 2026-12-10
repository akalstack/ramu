import { useSyncExternalStore } from 'react'

/**
 * Message box text held outside React state, so a key typed redraws only what reads the text (the box, its
 * suggestions, the saved copy) and not the thread around it. Actions such as Send read it when they run.
 */
export interface DraftState {
  get: () => string
  set: (next: string | ((current: string) => string)) => void
  subscribe: (listener: () => void) => () => void
}

export function createDraftState(initial: string): DraftState {
  let text = initial
  const listeners = new Set<() => void>()
  return {
    get: () => text,
    set: (next) => {
      const value = typeof next === 'function' ? next(text) : next
      if (value === text) return
      text = value
      for (const listener of [...listeners]) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export const useDraftText = (draft: DraftState): string => useSyncExternalStore(draft.subscribe, draft.get)
