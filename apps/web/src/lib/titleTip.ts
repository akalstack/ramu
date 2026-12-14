// Spacing says nothing here, and a name cut in the middle is laid out as two boxes, which read as two lines.
const plain = (text: string) => text.replace(/\s+/g, '').toLowerCase()

const POPUPS =
  '[data-slot="popover-content"], [data-slot="dropdown-menu-content"], [data-slot="dropdown-menu-sub-content"], [data-slot="select-content"], .menu'

/**
 * The picker or menu row `target` is in. Those lists keep their width and cut long names, so a cut row shows all of
 * itself in a card beside the list, as a thread row does, with or without a `title` of its own.
 */
export function popupRow(target: Element): HTMLElement | null {
  const row = target.closest<HTMLElement>('[role="option"], [role^="menuitem"]')
  return row?.closest(POPUPS) ? row : null
}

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
