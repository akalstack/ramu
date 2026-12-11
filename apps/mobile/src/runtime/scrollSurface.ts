/** Native inset-adjusted scroll views rest at -contentInset.top, ordinary lists at zero. */
export function pastScrollEdge(offset: number, insetTop = 0, threshold = 8): boolean {
  return offset + insetTop > threshold
}

/** Where a page is put back when it is shown again: only one left resting at its top; one read further down stays. */
export const returnOffset = (offset: number | null): number | null => (offset !== null && offset <= 0 ? offset : null)

/** About a pop's length: after it, every move is the person's own. */
export const RETURN_SETTLE_MS = 600

/** The most the bar moves a page as it comes back (a large title folding); a bigger move is the person scrolling. */
const BAR_SHIFT = 64

/**
 * Where to hold a page that has just come back, given a scroll it reports `sinceReturnMs` after it was shown again, or
 * null to leave it. iOS moves a page left at its top as the bar animates back in; holding it on each report keeps it
 * still through the pop instead of putting it back once the pop has ended, which showed as a jump.
 */
export function returnHold(leftAt: number | null, reported: number, sinceReturnMs: number): number | null {
  if (leftAt === null || sinceReturnMs > RETURN_SETTLE_MS || reported === leftAt) return null
  return Math.abs(reported - leftAt) <= BAR_SHIFT ? leftAt : null
}
