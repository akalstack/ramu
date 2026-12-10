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
