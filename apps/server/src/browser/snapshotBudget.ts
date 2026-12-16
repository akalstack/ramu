/**
 * Keeps a page snapshot to a size an agent can afford to read. The numbered controls are what it acts on, so they are
 * the last thing cut: links are shortened first, then page text, then link addresses and long option lists.
 */
export const SNAPSHOT_BUDGET = 24_000
const HREF_LENGTH = 160
const TEXT_FLOOR = 3_000
const OPTIONS_KEPT = 10

type Element = { href?: string; options?: unknown[] }
type Snapshot = { text: string; elements: Element[]; truncated?: boolean }

const isSnapshot = (value: unknown): value is Snapshot =>
  !!value &&
  typeof value === 'object' &&
  typeof (value as Snapshot).text === 'string' &&
  Array.isArray((value as Snapshot).elements)

export function budgetSnapshot(value: unknown, budget = SNAPSHOT_BUDGET): unknown {
  if (!isSnapshot(value)) return value
  const omitted: string[] = []
  let page: Snapshot & { omitted?: string[] } = {
    ...value,
    elements: value.elements.map((element) =>
      element.href && element.href.length > HREF_LENGTH
        ? { ...element, href: `${element.href.slice(0, HREF_LENGTH)}…` }
        : element,
    ),
  }
  const size = () => JSON.stringify(page).length
  const cutText = (floor: number) => {
    const over = size() - budget
    if (over <= 0 || page.text.length <= floor) return
    // A newline takes two characters in JSON, so keep cutting until it fits.
    let kept = page.text.length
    while (kept > floor && JSON.stringify({ ...page, text: page.text.slice(0, kept) }).length > budget)
      kept = Math.max(floor, kept - Math.max(500, over))
    page = { ...page, text: page.text.slice(0, kept) }
    omitted.push(`page text after ${kept} characters`)
  }
  cutText(TEXT_FLOOR)
  if (size() > budget) {
    page = { ...page, elements: page.elements.map(({ href: _href, ...element }) => element) }
    omitted.push('link addresses')
  }
  if (size() > budget && page.elements.some((element) => (element.options?.length ?? 0) > OPTIONS_KEPT)) {
    page = {
      ...page,
      elements: page.elements.map((element) =>
        element.options ? { ...element, options: element.options.slice(0, OPTIONS_KEPT) } : element,
      ),
    }
    omitted.push(`select options after the first ${OPTIONS_KEPT}`)
  }
  if (size() > budget) {
    let kept = page.elements.length
    const all = page.elements
    while (kept > 1 && JSON.stringify({ ...page, elements: all.slice(0, kept) }).length > budget)
      kept = Math.floor(kept * 0.9)
    page = { ...page, elements: all.slice(0, kept) }
    omitted.push(`controls after ref ${kept} (scroll and read again)`)
  }
  return omitted.length ? { ...page, truncated: true, omitted } : page
}
