/** Less than this past an edge counts as at the edge, so rounding never leaves a hint showing on a row that fits. */
const SLACK = 2

/**
 * Which ends of a sideways row have pills out of sight: before the first one shown, after the last one shown, or both.
 * `offset` is how far the row is scrolled, `content` its full width and `viewport` the width on screen.
 */
export function rowOverflow({ offset, content, viewport }: { offset: number; content: number; viewport: number }): {
  before: boolean
  after: boolean
} {
  if (!(viewport > 0) || content <= viewport + SLACK) return { before: false, after: false }
  return { before: offset > SLACK, after: offset + viewport < content - SLACK }
}

/** Where a tap on an edge hint scrolls: most of a screen further that way, never past either end. */
export function rowStep(
  { offset, content, viewport }: { offset: number; content: number; viewport: number },
  toward: 'before' | 'after',
): number {
  const step = Math.max(viewport * 0.8, 1)
  const end = Math.max(0, content - viewport)
  return Math.min(end, Math.max(0, offset + (toward === 'after' ? step : -step)))
}
