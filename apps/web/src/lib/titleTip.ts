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

/** What a click acts on. Text in one keeps its short tip, or none: the click is what opens the rest. */
const OPENS =
  'button, a[href], input, textarea, select, summary, label, [contenteditable="true"], [role="button"], [role="link"], [role="tab"], [role="option"], [role^="menuitem"], [role="treeitem"], [role="checkbox"], [role="switch"], [role="radio"], [role="combobox"], [data-slot="tooltip-trigger"], [data-slot="hover-card-trigger"], [data-opens-whole]'

/** Whether nothing opens when this text is clicked, so its whole text has to come to the pointer. */
export const opensNothing = (element: Element): boolean => !element.closest(OPENS)

/** Whether this element itself ends its text in an ellipsis, on one line or after several, with some of it hidden now. */
function cutsText(element: Element): boolean {
  const wide = element.scrollWidth - element.clientWidth > 1
  const tall = element.scrollHeight - element.clientHeight > 1
  if (!wide && !tall) return false
  const style = getComputedStyle(element)
  return (wide && style.textOverflow === 'ellipsis') || (tall && !['', 'none'].includes(style.webkitLineClamp))
}

/** The whole element a cut one belongs to, where a name is laid out in two parts so its end stays (`MiddleCut`). */
const PARTS = '[data-cut-words]'

/** How far up from the pointer a cut text is looked for: past the marks and emphasis inside it. */
const DEPTH = 4

/** The cut text the pointer is on: the nearest element that hides some of its own words. */
export function cutAt(target: Element | null): HTMLElement | null {
  let node = target
  for (let step = 0; node && step < DEPTH; step++, node = node.parentElement)
    if (node instanceof HTMLElement && cutsText(node)) return node.closest<HTMLElement>(PARTS) ?? node
  return null
}

/** All the words of a cut text. */
export const wholeText = (cut: HTMLElement): string => cut.getAttribute('data-cut-words') ?? cut.innerText.trim()

const titled = (element: Element) => !!element.closest('[title], [data-tip-title]')

/** Marks a cut text the keyboard can reach while it is cut. */
const REACHED = 'data-cut-reached'

/**
 * Lets Tab stop at each text that is cut now and opens nothing, and no longer at one that fits. Read when Tab is
 * pressed, so it is right after any resize and costs nothing until then.
 */
export function reachCutText(root: ParentNode) {
  const found = [
    ...root.querySelectorAll<HTMLElement>(`.truncate, .text-ellipsis, [class*="line-clamp"], [${REACHED}]`),
  ]
  // Measured together before anything changes, so the page is laid out once.
  const cut = new Set(
    found
      .filter((element) => opensNothing(element) && !titled(element) && !popupRow(element) && cutsText(element))
      .map((element) => element.closest<HTMLElement>(PARTS) ?? element),
  )
  for (const element of new Set([...found, ...cut])) {
    if (cut.has(element) && !element.hasAttribute('tabindex')) {
      element.tabIndex = 0
      element.setAttribute(REACHED, '')
    } else if (!cut.has(element) && element.hasAttribute(REACHED)) {
      element.removeAttribute('tabindex')
      element.removeAttribute(REACHED)
    }
  }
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
