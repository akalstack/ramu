import { refreshScrollbars } from '../../../lib/floatingScrollbars'

/**
 * Keeps the height of a message box that lies over the foot of its conversation (`COMPOSER_OVER_CLASS`) in
 * `--composer-inset` on the column that holds both. Everything that has to clear the box reads that one length: the
 * space after the last message, the fade, where a found message is shown and the way back to the end. Used as the
 * box's ref, so the length is there before the first paint and follows the box in the frame it changes height.
 */
export function composerInset(dock: HTMLElement | null) {
  const column = dock?.parentElement
  // What lies over the whole chat (the thread summary) ends above the box too, whichever conversation is shown.
  const chat = dock?.closest<HTMLElement>('.main-chat')
  if (!dock || !column) return
  let inset = 0
  const measure = () => {
    const height = dock.offsetHeight
    // A conversation kept open behind another one is hidden and measures nothing: it keeps its room for when it shows.
    if (!height) return
    chat?.style.setProperty('--chat-foot', `${height}px`)
    if (height === inset) return
    inset = height
    column.style.setProperty('--composer-inset', `${height}px`)
    refreshScrollbars()
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(dock)
  return () => {
    observer.disconnect()
    column.style.removeProperty('--composer-inset')
  }
}

/** What the Next pill reaches above the message box beyond the 16px already kept there: 8px under it, its 30px and a gap. */
const NEXT_PILL_ROOM = '28px'

/**
 * Keeps room for the Next pill after the last row while it floats above the box, so at the end it covers no text. Used
 * as the pill's ref: a reader at the end stays there as it comes and goes, and one further up sees nothing move.
 */
export function nextPillRoom(pill: HTMLElement | null) {
  const column = pill?.closest('.composer-dock')?.parentElement
  if (!column) return
  column.style.setProperty('--next-pill-room', NEXT_PILL_ROOM)
  return () => void column.style.removeProperty('--next-pill-room')
}
