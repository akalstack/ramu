import { occurrencesOf } from '@ramu/shared/chat/readText'

/**
 * Code, link targets and inline HTML or autolinks: a highlight marker inside them would show as literal `==` or break
 * the link, so only the text between them is marked.
 */
const PROTECTED = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|\]\([^)\n]*\)|<[^>\n]+>)/g

/** The link the current match is drawn as, so it takes its own colours. */
export const FIND_SCHEME = 'ramu-find:'

/**
 * The Markdown source with every occurrence of the needles wrapped in `==` highlight markers, so the words a search or
 * quote led to light up rather than the whole message. The words are found as they read on screen, so ones that
 * Markdown's own marks part, such as a bold word beside a plain one, are marked piece by piece. `current` is the
 * occurrence a find is on, counted from 0 as `findInRows` counts them; it is marked apart from the others. Null when
 * nothing could be marked, so the caller can light up the whole row instead.
 */
export function markSource(source: string, needles: readonly string[], current?: number): string | null {
  const kept = [...source.matchAll(PROTECTED)].map((part) => [part.index, part.index + part[0].length] as const)
  const isKept = (at: number) => kept.some(([from, to]) => at >= from && at < to)
  /** What to wrap: 1 for a match, 2 for the current one. */
  const marks = new Map<number, 1 | 2>()
  for (const needle of needles)
    for (const [nth, places] of occurrencesOf(source, needle).entries())
      for (const at of places) if (!isKept(at) && marks.get(at) !== 2) marks.set(at, nth === current ? 2 : 1)
  if (!marks.size) return null
  let result = ''
  for (let at = 0; at < source.length;) {
    const mark = marks.get(at)
    let end = at + 1
    if (!mark) {
      while (end < source.length && !marks.has(end)) end++
      result += source.slice(at, end)
    } else {
      while (marks.get(end) === mark) end++
      // A mark ends with its line's words: one that ran on past them would show as it was written.
      while (end > at + 1 && /\s/.test(source[end - 1]!)) end--
      const found = source.slice(at, end)
      // A link cannot hold another, so the current match inside a link's words is marked as the others are.
      const inLink = /^[^[\]]*\]\(/.test(source.slice(end))
      result += !found.trim() ? found : mark === 2 && !inLink ? `==[${found}](${FIND_SCHEME})==` : `==${found}==`
    }
    at = end
  }
  return result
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
