/**
 * Whether a thread's header row is compact: its secondary actions in the More menu and its chips down to their icons
 * and counts, so the row stays one line however narrow the thread is (beside a diff, say).
 *
 * The full row's width is noted when it stops fitting, and the row stays compact until there is room for that width
 * again: measured only while compact, the row would always fit and switch back and forth.
 */
export interface HeaderFit {
  compact: boolean
  /** The full row's width the last time it overflowed. */
  needed: number
}

export const newHeaderFit = (): HeaderFit => ({ compact: false, needed: 0 })

/** `content` is what the row's items take side by side, with their gaps and the row's padding; `width` is the row's own. */
export function nextHeaderFit(fit: HeaderFit, row: { content: number; width: number }): HeaderFit {
  if (!fit.compact) return row.content > row.width + 1 ? { compact: true, needed: row.content } : fit
  return row.width >= fit.needed ? { compact: false, needed: fit.needed } : fit
}

/**
 * The width a row's shown items take side by side. The row is aligned to its end, so what does not fit spills past its
 * start, where it adds nothing to `scrollWidth`.
 */
export function rowContentWidth(row: HTMLElement): number {
  const style = getComputedStyle(row)
  const items = Array.from(row.children).filter((item) => getComputedStyle(item).display !== 'none')
  const gaps = (parseFloat(style.columnGap) || 0) * Math.max(0, items.length - 1)
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
  return items.reduce((sum, item) => sum + item.getBoundingClientRect().width, gaps + padding)
}
