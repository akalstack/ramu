import type { CSSProperties } from 'react'

/**
 * How a view that stays mounted leaves the screen: a tab of the workspace panel, a thread's pane. `display: none` threw
 * its layout away, so every return laid out a long transcript or a large diff again before anything could be drawn.
 * Skipped contents keep their layout, scroll place and size, cost nothing while hidden, and cannot be focused, found or
 * read out. The parent needs `relative isolate`; the hidden view takes the same box there as when it is shown.
 */
export const keptView = (shown: boolean): CSSProperties =>
  shown
    ? { display: 'flex' }
    : { display: 'flex', position: 'absolute', inset: 0, zIndex: -1, contentVisibility: 'hidden' }
