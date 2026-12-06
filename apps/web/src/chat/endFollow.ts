/** How close to its end a box counts as read there, so new lines keep it in view. */
const END_PX = 8
const MOVED_PX = 0.5

type Box = Pick<HTMLElement, 'scrollTop' | 'scrollHeight' | 'clientHeight'>

/**
 * Whether a box that grows while a tool runs (its output, a thought) keeps its newest line in view. It lets go the moment
 * the reader moves up, however little: deciding from the distance to the end alone would snap a small wheel or
 * trackpad move straight back on the next line, so the box could not be scrolled while it streams. Reaching the end
 * again follows again.
 */
export function endFollow() {
  let following = true
  let lastTop = 0
  return {
    get following() {
      return following
    },
    /** A wheel turned over the box: upward lets go before its scroll is even heard, if the box can move up. */
    wheel(box: Box, deltaY: number) {
      if (deltaY < 0 && box.scrollTop > 0) following = false
    },
    /** The box scrolled, by the reader or by following. */
    scrolled(box: Box) {
      const top = box.scrollTop
      const below = box.scrollHeight - top - box.clientHeight
      // Content that shrank moves the box up too, but leaves it at the very end; the reader's move does not.
      if (top < lastTop - MOVED_PX && below > 1) following = false
      else if (below <= 1 || (top > lastTop + MOVED_PX && below <= END_PX)) following = true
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
