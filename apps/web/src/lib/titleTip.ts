/** How long the pointer rests on a control before its first tooltip shows. */
export const TIP_OPEN_DELAY_MS = 500

/** How long after a tip closes the next one still opens at once. */
export const TIP_WARM_MS = 300

const plain = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase()

/** Whether the element or anything in it is cut off: an ellipsis, a fade or a line clamp hides some of its text. */
export function isTruncated(element: Element): boolean {
  return [element, ...Array.from(element.querySelectorAll('*'))].some(
    (node) => node.scrollWidth - node.clientWidth > 1 || node.scrollHeight - node.clientHeight > 1,
  )
}

/**
 * What hovering an element with this `title` shows, or null when the tooltip would only repeat what is on screen: the
 * element already shows the whole text and none of its text is cut off. A truncated row title or path therefore shows
 * its full text only while it is cut, and a button whose label says it all shows nothing.
 */
export function tipText(element: HTMLElement, title: string | null | undefined): string | null {
  const text = title?.trim()
  if (!text) return null
  const visible = plain(element.innerText ?? element.textContent ?? '')
  return visible && visible.includes(plain(text)) && !isTruncated(element) ? null : text
}
