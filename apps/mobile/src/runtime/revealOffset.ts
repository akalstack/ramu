/**
 * Where a page scrolls to bring a message into view: null when the message already sits between `band.top` and
 * `band.bottom` (window coordinates, clear of the header and the floating action bar), otherwise the offset that puts
 * its top just under the header. `offset` is the page's current scroll position; a page never scrolls above 0.
 */
export function revealOffset(
  message: { top: number; height: number },
  band: { top: number; bottom: number },
  offset: number,
): number | null {
  const bottom = message.top + message.height
  if (message.top >= band.top && bottom <= band.bottom) return null
  // A message taller than the band shows from its top.
  return Math.max(0, offset + message.top - band.top)
}

/** Live geometry of a vertical scroll view, including iOS automatic top/bottom content insets. */
export interface ScrollMetrics {
  /** Current scroll position (`contentOffset.y`). */
  offset: number
  /** Visible scroll view height (`layoutMeasurement.height`). */
  viewport: number
  /** Total content height (`contentSize.height`). */
  content: number
  /** Top content inset (`contentInset.top` on iOS, 0 elsewhere). Resting top is `-insetTop`. */
  insetTop?: number
  /** Bottom content inset (`contentInset.bottom` on iOS, 0 elsewhere). */
  insetBottom?: number
}

/** Tolerance in points below which a scroll view is already at its target or fits without scrolling. */
const SCROLL_EPSILON = 1

/**
 * Valid vertical scroll range `[min, max]` without rubber-band overshoot. On iOS with automatic insets, `min` is
 * `-insetTop`; when `content` fits inside the visible area, `max === min` and `scrollable` is false.
 */
export function scrollRange(metrics: Pick<ScrollMetrics, 'viewport' | 'content' | 'insetTop' | 'insetBottom'>): {
  min: number
  max: number
  scrollable: boolean
} {
  const insetTop = Math.max(0, metrics.insetTop ?? 0)
  const insetBottom = Math.max(0, metrics.insetBottom ?? 0)
  const min = insetTop > 0 ? -insetTop : 0
  if (metrics.viewport <= 0 || metrics.content <= 0) return { min, max: min, scrollable: false }
  const max = Math.max(min, metrics.content + insetBottom - metrics.viewport)
  return { min, max, scrollable: max - min > SCROLL_EPSILON }
}

/**
 * Clamps a programmatic scroll target to `[min, max]`, returning null when content fits and the view is already at its
 * top, or when the view is already at the clamped position. Prevents `scrollToOverflowEnabled` views from overshooting
 * and bouncing back to the top.
 */
export function clampedScrollOffset(desired: number, metrics: ScrollMetrics): number | null {
  const { min, max, scrollable } = scrollRange(metrics)
  const clamped = Math.min(max, Math.max(min, desired))
  if (!scrollable && metrics.offset <= min + SCROLL_EPSILON) return null
  if (Math.abs(clamped - metrics.offset) <= SCROLL_EPSILON) return null
  return clamped
}

/**
 * Where a scroll view should move to reveal `item` inside `band`, bounded by its actual scrollable range. Returns null
 * when the content fits on screen (and is already at the top) or when the entire item is already inside `band`.
 */
export function boundedRevealOffset(
  item: { top: number; height: number },
  band: { top: number; bottom: number },
  metrics: ScrollMetrics,
): number | null {
  const { min, scrollable } = scrollRange(metrics)
  if (!scrollable) return metrics.offset > min + SCROLL_EPSILON ? min : null
  const bottom = item.top + item.height
  if (item.top >= band.top && bottom <= band.bottom) return null
  return clampedScrollOffset(metrics.offset + item.top - band.top, metrics)
}

/** Returns the top offset to reset to on a real file/run change, or null when already at the top. */
export function resetToTopOffset(metrics: ScrollMetrics): number | null {
  const { min } = scrollRange(metrics)
  return metrics.offset > min + SCROLL_EPSILON ? min : null
}
