/**
 * Moves an element to another place in the page with every scroll position inside it kept. Taking an element out and
 * putting it back sets them all to 0 without a scroll event, so a virtualized list went on drawing the rows of the
 * place it had been at, out of view, until the reader scrolled.
 *
 * `moveBefore` gives a scroll position back only once its box is laid out again, and drops it when the box is skipped
 * first (`content-visibility: hidden`, as a kept view is). Reading each one after the move lays its box out in time.
 *
 * The page is laid out after every such move, also with nothing scrolled: Chromium crashes the whole window when the
 * place an element was moved out of leaves the page before that, as it does when its chat gives way to another page.
 */
export function moveInPage(element: HTMLElement, parent: HTMLElement) {
  if (element.parentElement === parent) return
  // Not on the page yet, there is nothing to keep, and `moveBefore` refuses.
  if (!element.isConnected || !parent.isConnected) return parent.append(element)
  const scrolled = [...element.querySelectorAll('*')]
    .map((inner) => ({ inner, top: inner.scrollTop, left: inner.scrollLeft }))
    .filter(({ top, left }) => top || left)
  if (parent.moveBefore) {
    parent.moveBefore(element, null)
    void parent.offsetWidth
  } else parent.append(element)
  for (const { inner, top, left } of scrolled) {
    if (inner.scrollTop !== top) inner.scrollTop = top
    if (inner.scrollLeft !== left) inner.scrollLeft = left
  }
}
