import { useLayoutEffect, useSyncExternalStore } from 'react'

/**
 * What the person just picked in a group (the sidebar, a tab strip), marked before what it opens is drawn. Opening a
 * thread or a large file can hold the main thread for several frames; the row or tab answers the click in the next one,
 * already filled, and the content follows.
 */
type Pick = { key: string; opened: boolean; frame: number; timer?: ReturnType<typeof setTimeout> }
const picks = new Map<string, Pick>()
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((listener) => listener())
/** A pick that never becomes the selection, such as a thread that cannot open, gives the highlight back. */
const GIVE_BACK_MS = 1000

function release(group: string) {
  const pick = picks.get(group)
  if (!pick) return
  cancelAnimationFrame(pick.frame)
  clearTimeout(pick.timer)
  picks.delete(group)
  changed()
}

/** Marks `key` as chosen at once, then runs `open` when that has been painted. A later pick takes its place. */
export function pickThen(group: string, key: string, open: () => void) {
  release(group)
  // Nothing is painted in a window nobody sees, so there is no frame to wait for.
  if (document.hidden) return open()
  const pick: Pick = { key, opened: false, frame: 0 }
  const run = () => {
    if (picks.get(group) !== pick || pick.opened) return
    pick.opened = true
    clearTimeout(pick.timer)
    pick.timer = setTimeout(() => picks.get(group) === pick && release(group), GIVE_BACK_MS)
    open()
  }
  // A task after the frame's callback runs once that frame is on its way to the screen.
  pick.frame = requestAnimationFrame(() => (pick.timer = setTimeout(run)))
  picks.set(group, pick)
  changed()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** Whether to draw `key` as chosen: what was just picked, or `active` once that is open. */
export function useChosen(group: string | undefined, key: string, active: boolean): boolean {
  // Read as the answer itself, so a click draws the two rows it changes and not every other one of the list as well.
  const chosen = useSyncExternalStore(
    subscribe,
    () => {
      const pick = group === undefined ? undefined : picks.get(group)
      return pick ? pick.key === key : active
    },
    () => active,
  )
  useLayoutEffect(() => {
    // The selection has landed, here or wherever else the app went since.
    if (active && group !== undefined && picks.get(group)?.opened) release(group)
  }, [active, group])
  return chosen
}
