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

export type TipSide = 'bottom' | 'right' | 'left' | 'top'
/** What a tip would lie over on a side: nothing in use, a control, or a field someone may be about to type in. */
export type TipCover = 'free' | 'control' | 'field'

/**
 * Where a tip hangs so it covers no field: below, unless one is there, then the first side with nothing in use. With no
 * such side, a control that already says what it is goes without its tip; an icon has only the tip to say it.
 */
export function tipSide(covers: Record<TipSide, TipCover>, named: boolean): TipSide | null {
  if (covers.bottom !== 'field') return 'bottom'
  return (['right', 'left', 'top'] as const).find((side) => covers[side] === 'free') ?? (named ? null : 'bottom')
}

const FIELD = 'input, textarea, [contenteditable="true"]'
const CONTROL = 'button, a[href], [role="tab"], [role="button"]'
/** The tip's widest text line, its padding and its line height (see TitleTooltips). */
const TIP = { text: 302, x: 18, y: 10, line: 16, letter: 6.2 }

/** What a tip with this text would lie over on each side of `anchor`, read from what is on screen there. */
export function tipCovers(anchor: HTMLElement, text: string, offset: number): Record<TipSide, TipCover> {
  const box = anchor.getBoundingClientRect()
  const lines = text.split('\n').map((line) => line.length * TIP.letter)
  const width = Math.min(TIP.text, Math.max(...lines)) + TIP.x
  const height = lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line / TIP.text)), 0) * TIP.line + TIP.y
  const middle = { x: box.left + box.width / 2 - width / 2, y: box.top + box.height / 2 - height / 2 }
  // Pushed back into the window along its side, as the tip itself is.
  const x = Math.max(0, Math.min(window.innerWidth - width, middle.x))
  const y = Math.max(0, Math.min(window.innerHeight - height, middle.y))
  const cover = (left: number, top: number): TipCover => {
    if (left < 0 || top < 0 || left + width > window.innerWidth || top + height > window.innerHeight) return 'control'
    let found: TipCover = 'free'
    for (let column = 0; column <= 8; column++)
      for (let row = 0; row <= 4; row++) {
        const hit = document.elementFromPoint(left + (width * column) / 8, top + (height * row) / 4)
        if (!hit || anchor.contains(hit)) continue
        if (hit.closest(FIELD)) return 'field'
        if (hit.closest(CONTROL)) found = 'control'
      }
    return found
  }
  return {
    bottom: cover(x, box.bottom + offset),
    right: cover(box.right + offset, y),
    left: cover(box.left - offset - width, y),
    top: cover(x, box.top - offset - height),
  }
}
