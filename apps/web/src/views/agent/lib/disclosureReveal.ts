/**
 * Bringing what a disclosure opened into view. The reader pressed a tool call, a thought, a command's output or a
 * "Worked for" fold near the end of the view: what opens grows below the row they pressed, often wholly below the
 * view. The view moves down by the least that shows it, and never so far that the row they pressed leaves the view.
 */

/** The space kept between what opened and the view's edge, so it does not sit in the edge's fade. */
export const REVEAL_PAD_PX = 16
/** How fast the glide closes the distance left: about a quarter of a second to arrive. */
const GLIDE_MS = 70
const MOVED_PX = 0.5
/** How far up from the pressed disclosure the part it opened is looked for, when it does not name that part. */
const MAX_DEPTH = 4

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

/**
 * How much of `left` the view moves in a frame `elapsed` ms long. Each frame closes a share of what is left, so the
 * glide slows into its place and takes up a target that moves (the part still loading, a row above folding) without
 * a jump. With motion reduced, or less than a pixel left, it is all of it.
 */
export function glideStep(left: number, elapsed: number, reduced: boolean) {
  if (reduced || Math.abs(left) <= 1) return left
  const step = left * (1 - Math.exp(-Math.max(0, elapsed) / GLIDE_MS))
  // A share smaller than a pixel would never arrive.
  return Math.abs(step) < 1 ? Math.sign(left) : step
}

/** What finding the opened part needs of an element; every DOM element has it. */
export type RevealNode<T> = {
  readonly parentElement: T | null
  readonly children: ArrayLike<T>
  getBoundingClientRect(): { top: number; bottom: number }
}

const heightOf = (node: RevealNode<unknown>) => {
  const { top, bottom } = node.getBoundingClientRect()
  return bottom - top
}

/**
 * The heights around a disclosure as it is pressed: its nearest ancestors and their children, up to `within` (the
 * transcript row). `openedBottom` reads what grew against it.
 */
export function heightsAround<T extends RevealNode<T>>(trigger: T, within: T): Map<T, number> {
  const heights = new Map<T, number>()
  let node = trigger.parentElement
  for (let depth = 0; node && depth < MAX_DEPTH; depth++) {
    heights.set(node, heightOf(node))
    for (let i = 0; i < node.children.length; i++) heights.set(node.children[i]!, heightOf(node.children[i]!))
    if (node === within) break
    node = node.parentElement
  }
  return heights
}

/**
 * The bottom of what a disclosure opened, for one that does not name its part (no `aria-controls`): the nearest
 * ancestor that grew since `before` holds it, and inside that ancestor the parts that are new or taller are it.
 * Undefined while nothing near the disclosure has grown.
 */
export function openedBottom<T extends RevealNode<T>>(trigger: T, before: ReadonlyMap<T, number>): number | undefined {
  let node = trigger.parentElement
  for (let depth = 0; node && depth < MAX_DEPTH; depth++) {
    const was = before.get(node)
    if (was === undefined) return undefined
    if (heightOf(node) > was + MOVED_PX) {
      let bottom: number | undefined
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i]!
        const box = child.getBoundingClientRect()
        if (box.bottom - box.top <= (before.get(child) ?? 0) + MOVED_PX) continue
        bottom = Math.max(bottom ?? -Infinity, box.bottom)
      }
      // Text of its own grew, not a part: the ancestor's end is what opened.
      return bottom ?? node.getBoundingClientRect().bottom
    }
    node = node.parentElement
  }
  return undefined
}
