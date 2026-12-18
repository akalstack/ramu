/** Pure rules for the hidden sidebar's hover peek; the DOM wiring lives in SidebarPeek. */

/** How long the pointer rests on the window's left edge before the sidebar slides in. */
export const PEEK_OPEN_DELAY_MS = 120
/** How long the pointer may be outside the panel before it slides away. */
export const PEEK_CLOSE_DELAY_MS = 300
/** The slide-and-fade; the panel stays mounted this long after it starts closing. */
export const PEEK_ANIMATION_MS = 180

export type PeekPhase = 'closed' | 'open' | 'closing'

/** Only a resting mouse opens it: a held button means a drag, a text selection or a resize; touch never does. */
export function mayOpenPeek(input: { enabled: boolean; pointerType: string; buttons: number }): boolean {
  return input.enabled && input.pointerType === 'mouse' && input.buttons === 0
}

/** The panel stays while the pointer is on it, a menu, popover or dialog it opened is up, or a drag is running. */
export function mayClosePeek(input: { pointerInside: boolean; menuOpen: boolean; dragging: boolean }): boolean {
  return !input.pointerInside && !input.menuOpen && !input.dragging
}

export function nextPeekPhase(phase: PeekPhase, event: 'open' | 'close' | 'finished' | 'dock'): PeekPhase {
  if (event === 'dock') return 'closed'
  if (event === 'open') return 'open'
  if (event === 'close') return phase === 'open' ? 'closing' : phase
  return phase === 'closing' ? 'closed' : phase
}
