/** What the reading anchor needs of an element; every DOM element has it. */
export type AnchorCandidate<T> = {
  readonly children: ArrayLike<T>
  readonly scrollHeight: number
  readonly clientHeight: number
  getBoundingClientRect(): { top: number; bottom: number }
}

/** How deep the anchor is looked for: a paragraph or a tool row is deep enough, and the walk stays a few reads long. */
const MAX_DEPTH = 24
const MOVED_PX = 0.5

const boxed = (node: AnchorCandidate<unknown>) => {
  const { top, bottom } = node.getBoundingClientRect()
  return bottom > top ? { top, bottom } : null
}

/**
 * The element the reader is looking at: the deepest one under the view's top edge (`line`), or the first that starts
 * below it. A transcript row is a whole turn, so keeping the row's top still, as the list does, still let a reply
 * streaming, an image loading or work steps folding inside that row move the words being read. An element that
 * scrolls by itself (a tool's output, a thought) is not entered: its lines move as it follows its own end.
 */
export function readingNode<T extends AnchorCandidate<T>>(rows: Iterable<T>, line: number): T | undefined {
  let below: { node: T; top: number } | undefined
  for (const row of rows) {
    const box = boxed(row)
    if (!box || box.bottom <= line) continue
    if (box.top <= line) return deepest(row, line)
    if (!below || box.top < below.top) below = { node: row, top: box.top }
  }
  return below?.node
}

function deepest<T extends AnchorCandidate<T>>(row: T, line: number): T {
  let node = row
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const box = boxed(node)
    if (!box || box.top >= line || node.scrollHeight > node.clientHeight + 1) return node
    let next: T | undefined
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]!
      const childBox = boxed(child)
      if (childBox && childBox.bottom > line) {
        next = child
        break
      }
    }
    if (!next) return node
    node = next
  }
  return node
}

/**
 * How far the view moves so what the reader was looking at is back where they saw it: it was `was` below the view's
 * top and is `now`. Zero when it has not moved.
 */
export const anchorShift = (was: number, now: number) => (Math.abs(now - was) > MOVED_PX ? now - was : 0)
