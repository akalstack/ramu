/**
 * Code, link targets and inline HTML or autolinks: a highlight marker inside them would show as literal `==` or break
 * the link, so only the text between them is marked.
 */
const PROTECTED = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|\]\([^)\n]*\)|<[^>\n]+>)/g

/** The link the current match is drawn as, so it takes its own colours. */
export const FIND_SCHEME = 'ramu-find:'

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The Markdown source with every occurrence of the needles wrapped in `==` highlight markers, so the words a search or
 * quote led to light up rather than the whole message. Case is ignored and any run of spaces in a needle matches any
 * run in the text. `current` is the occurrence a find is on, counted from 0 as `findInRows` counts them; it is marked
 * apart from the others. Null when nothing could be marked, so the caller can light up the whole row instead.
 */
export function markSource(source: string, needles: readonly string[], current?: number): string | null {
  const patterns = needles
    .map((needle) => needle.trim())
    .filter((needle) => needle.length > 0)
    .map((needle) => needle.split(/\s+/).map(escape).join('\\s+'))
  if (!patterns.length) return null
  // Longest first, so a needle inside another does not split the longer one's highlight.
  patterns.sort((a, b) => b.length - a.length)
  const match = new RegExp(`(?:${patterns.join('|')})`, 'gi')
  let marked = false
  const target = current === undefined ? undefined : [...source.matchAll(match)][current]?.index
  let start = 0
  const result = source
    .split(PROTECTED)
    .map((part, index) => {
      const from = start
      start += part.length
      // `split` with a capturing group puts the protected parts at odd indices.
      if (index % 2) return part
      return part.replace(match, (found: string, offset: number) => {
        if (/\n\s*\n/.test(found)) return found
        marked = true
        // A link cannot hold another, so the current match inside a link's words is marked as the others are.
        const inLink = /^[^[\]]*\]\(/.test(source.slice(from + offset + found.length))
        return from + offset === target && !inLink ? `==[${found}](${FIND_SCHEME})==` : `==${found}==`
      })
    })
    .join('')
  return marked ? result : null
}

/**
 * The lines of a quote worth finding in its message: a quote is copied from rendered text, so each line is looked for on
 * its own, without the list or quote marks it may carry, and lines too short to tell apart are left out.
 */
export function quoteNeedles(quote: string): string[] {
  return quote
    .split('\n')
    .map((line) => line.replace(/^\s*(?:>\s?|[-*+]\s+|\d+[.)]\s+)/, '').trim())
    .filter((line) => line.length >= 3)
}
