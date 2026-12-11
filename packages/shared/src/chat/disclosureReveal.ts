/**
 * Bringing what a transcript disclosure opened into view, the same on the desktop and the phone. The reader pressed a
 * tool call, a thought, a command's output or a "Worked for" fold near the end of the view: what opens grows below the
 * row they pressed, often wholly below the view. The view moves down by the least that shows it, and never so far
 * that the row they pressed leaves the view.
 */

/** The space kept between what opened and the view's edge, so it does not sit in the edge's fade. */
export const REVEAL_PAD_PX = 16
const MOVED_PX = 0.5

/**
 * How far down the view moves to show what opened. `header` is the pressed disclosure's top and `bottom` the opened
 * part's bottom, both from the view's top; `height` is the view's. A part that fits shows its last line just above
 * the edge. One taller than the view puts the disclosure at the top, so it is read from its start. Zero when it all
 * shows already; never upward.
 */
export function revealShift(header: number, bottom: number, height: number, pad = REVEAL_PAD_PX) {
  const over = bottom + pad - height
  if (over <= MOVED_PX) return 0
  return Math.max(0, Math.min(over, header - pad))
}
