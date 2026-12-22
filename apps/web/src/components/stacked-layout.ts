/** A folded section is just its heading. */
export const HEADER_PX = 32
/** The least an open section keeps, so dragging a divider never squeezes one to nothing. */
export const MIN_PX = 88

export interface LayoutSection {
  id: string
  folded: boolean
  /** Its share of the room open sections divide, against the other open ones. */
  share: number
  /** The height below its heading when it needs no more than that, such as one line saying it is empty. */
  fit?: number
  /** Rests on the pane's bottom edge even when nothing above it is open. */
  bottom?: boolean
}

const divides = (section: LayoutSection) => !section.folded && section.fit === undefined
const fixedHeight = (section: LayoutSection) => HEADER_PX + (section.folded ? 0 : (section.fit ?? 0))

/**
 * The section that takes the room nobody divides, so a pane is always filled to its bottom edge: the last open one, or
 * with all of them folded the one above those that rest at the bottom.
 */
function filler(sections: readonly LayoutSection[]): number {
  if (sections.some(divides)) return -1
  const open = sections.findLastIndex((section) => !section.folded)
  if (open >= 0) return open
  const bottom = sections.findIndex((section) => section.bottom)
  return bottom > 0 ? bottom - 1 : sections.length - 1
}

/** The least and most each section may be: a fixed height unless it divides the open room or fills what is left. */
export function sectionLimits(sections: readonly LayoutSection[]): { min: number; max: number | '100%' }[] {
  const filling = filler(sections)
  return sections.map((section, index) => {
    if (divides(section)) return { min: MIN_PX, max: '100%' }
    const height = fixedHeight(section)
    return { min: height, max: index === filling ? '100%' : height }
  })
}

/** Each section's height in a pane `height` tall. Open sections divide what the fixed ones leave by their shares. */
export function sectionHeights(sections: readonly LayoutSection[], height: number): number[] {
  const filling = filler(sections)
  const heights = sections.map((section) => (divides(section) ? 0 : fixedHeight(section)))
  let room = height - heights.reduce((sum, value) => sum + value, 0)
  if (filling >= 0) {
    heights[filling]! += Math.max(0, room)
    return heights
  }
  let open = sections.map((_, index) => index).filter((index) => divides(sections[index]!))
  // A share too small to use gets the least height, and the others divide the rest.
  for (;;) {
    const total = open.reduce((sum, index) => sum + sections[index]!.share, 0)
    const small = open.filter((index) => (room * sections[index]!.share) / total < MIN_PX)
    if (!small.length || small.length === open.length) {
      for (const index of open)
        heights[index] = small.length ? Math.max(MIN_PX, room / open.length) : (room * sections[index]!.share) / total
      return heights
    }
    for (const index of small) heights[index] = MIN_PX
    room -= small.length * MIN_PX
    open = open.filter((index) => !small.includes(index))
  }
}

/** Whether the divider above a section has an open section on both sides to resize; folded ones between are passed over. */
export const canDrag = (sections: readonly LayoutSection[], index: number) =>
  sections.slice(0, index).some(divides) && sections.slice(index).some(divides)

/**
 * The shares after a drag left the sections at `sizes`. Only those that divide the room changed; a folded one keeps
 * its share, so it opens at the height it had.
 */
export function draggedShares(
  sections: readonly LayoutSection[],
  sizes: Readonly<Record<string, number>>,
): Record<string, number> {
  const open = sections.filter(divides)
  const shares = open.reduce((sum, section) => sum + section.share, 0)
  const dragged = open.reduce((sum, section) => sum + (sizes[section.id] ?? 0), 0)
  return Object.fromEntries(
    sections.map((section) => [
      section.id,
      divides(section) && dragged > 0 ? ((sizes[section.id] ?? 0) / dragged) * shares : section.share,
    ]),
  )
}
