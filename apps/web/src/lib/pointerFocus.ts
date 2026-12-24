import type { MouseEvent } from 'react'

/**
 * Lets go of the focus a mouse click left on a button that opens and closes a list. Otherwise the next key press, even a
 * shortcut's ⌘, draws the keyboard ring there and it stays. A click made with the keyboard has no `detail` and keeps its
 * focus and ring.
 */
export function releasePointerFocus(event: MouseEvent<HTMLElement>) {
  if (event.detail > 0) event.currentTarget.blur()
}
