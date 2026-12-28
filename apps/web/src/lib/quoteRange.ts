import { pageRange, pageText } from './pageText'

const MARKS = /[*_`~#>|]/g

/**
 * Where a quote sits in a rendered message, as a DOM range over just that text. Null when the message does not hold it
 * word for word; a quote trimmed at its end still matches the part it kept. Case, spacing and Markdown marks a quote
 * may still carry do not count.
 */
export function quoteRange(element: HTMLElement, quote: string): Range | null {
  const needle = quote.replace(/^>\s?/gm, '').replace(MARKS, '').replace(/\s+/g, ' ').toLowerCase().trim()
  if (!needle) return null
  const page = pageText([element])
  const at = page.text.indexOf(needle)
  return at < 0 ? null : pageRange(page, at, needle.length)
}
