/** How close to its end a box counts as read there, so new lines keep it in view. */
const END_PX = 8
const MOVED_PX = 0.5

type Box = Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>

/**
 * Whether a box that grows while a tool runs (its output, a thought) keeps its newest line in view. It lets go the moment
 * the reader moves up, however little: deciding from the distance to the end alone would snap a small wheel or
 * trackpad move straight back on the next line, so the box could not be scrolled while it streams. Reaching the end
 * again follows again. A box that opens on something finished starts with `following` off, at its first line.
 */
export function endFollow(following = true) {
  let lastTop = 0
  return {
    get following() {
      return following
    },
    /** A wheel turned over the box: upward lets go before its scroll is even heard, if the box can move up. */
    wheel(box: Box, deltaY: number) {
      if (deltaY < 0 && box.scrollTop > 0) following = false
    },
    /** Something in the box was opened to be read: stays there until the reader goes to the end. */
    hold(box: Box) {
      following = false
      lastTop = box.scrollTop
    },
    /** What was opened is closed again: follows on if that left the box at its end. */
    resume(box: Box) {
      if (box.scrollHeight - box.scrollTop - box.clientHeight <= 1) following = true
    },
    /** The box scrolled, by the reader or by following. */
    scrolled(box: Box) {
      const top = box.scrollTop
      const below = box.scrollHeight - top - box.clientHeight
      // Content that shrank moves the box up too, but leaves it at the very end; the reader's move does not.
      if (top < lastTop - MOVED_PX && below > 1) following = false
      else if (Math.abs(top - lastTop) > MOVED_PX && below <= (top > lastTop ? END_PX : 1)) following = true
      lastTop = top
    },
    /** Shows the newest line, while following. */
    follow(box: Box) {
      if (!following) return
      box.scrollTop = box.scrollHeight
      lastTop = box.scrollTop
    },
  }
}
