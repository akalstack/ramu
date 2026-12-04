import type { ReactNode } from 'react'

/** Draws an open viewer; `close` takes it down. */
type WindowViewer = (close: () => void) => ReactNode

/*
 * A row of the conversation is drawn again whenever it moves on: a message from sending to queued to the host's copy,
 * a turn as the list keeps only the rows near the view. A viewer that belonged to the row closed with it, so a picture
 * opened while its message was still on its way closed under the person. The window draws the one open viewer instead,
 * apart from the row it was opened from.
 */
/** `key` tells one opening from the next, so a viewer never starts with the last one's state. */
let shown: { key: number; view: WindowViewer } | null = null
let opened = 0
let layers = 0
const listeners = new Set<() => void>()

function set(next: typeof shown) {
  shown = next
  for (const listener of listeners) listener()
}

export function subscribeWindowViewer(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const shownWindowViewer = () => shown

export function closeWindowViewer() {
  set(null)
}

/** Marks the window's viewer layer as drawn; returns the call that unmarks it. */
export function attachWindowViewer() {
  layers++
  return () => {
    layers--
    if (!layers) set(null)
  }
}

/**
 * Opens `view` in the window's viewer layer. False when the opener must keep its own viewer: no layer is drawn (a
 * window of its own, such as an artifact's), or the opener sits in a dialog, whose viewer opens on top of it rather
 * than beside it.
 */
export function showInWindow(opener: Element | null, view: WindowViewer): boolean {
  if (!layers || opener?.closest('[role="dialog"]')) return false
  set({ key: ++opened, view })
  return true
}
