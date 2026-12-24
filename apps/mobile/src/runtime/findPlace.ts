/** Room left around a match, so it does not sit against the find bar or the message box. */
const PAD = 8

type Line = { top: number; height: number }

/**
 * How far the transcript scrolls to put the current match in clear view, between the find bar and whatever covers the
 * end of the list. Zero when it shows there already; otherwise it lands in the upper part of that area.
 */
export function placeShift(line: Line, clear: { top: number; bottom: number }): number {
  const area = clear.bottom - clear.top
  if (area <= 0) return 0
  const pad = line.height > area ? PAD : Math.min(PAD, (area - line.height) / 2)
  if (line.top >= clear.top + pad && line.top + line.height <= clear.bottom - pad) return 0
  // A block taller than the area only needs to start in its upper part.
  if (line.height > area && line.top >= clear.top && line.top <= clear.top + area / 2) return 0
  const lands = clear.top + Math.max(pad, Math.min((area - line.height) / 2, area / 4))
  const shift = line.top - lands
  return Math.abs(shift) < 1 ? 0 : shift
}

const occurrences = (source: string, needle: string): number[] => {
  const text = source.toLowerCase()
  const word = needle.trim().toLowerCase()
  const found: number[] = []
  if (!word) return found
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) found.push(at)
  return found
}

/** Whether the text shows occurrence `nth` of the needle, so a shortened message need not open for it. */
export const holdsOccurrence = (source: string, needle: string, nth: number) => occurrences(source, needle).length > nth

/**
 * Which of a message's drawn parts holds occurrence `nth` of the needle, and which occurrence it is inside that part.
 * A count the parts do not reach is the last one there is; null when none holds the needle.
 */
export function partHolding(
  parts: readonly string[],
  needle: string,
  nth: number,
): { part: number; nth: number } | null {
  let left = nth
  let last: { part: number; nth: number } | null = null
  for (let part = 0; part < parts.length; part++) {
    const count = occurrences(parts[part]!, needle).length
    if (left < count) return { part, nth: left }
    if (count) last = { part, nth: count - 1 }
    left -= count
  }
  return last
}

/**
 * The Markdown up to and including the word that holds occurrence `nth`: drawn at the same width, its height is where
 * that word's line ends. A link's target the cut would fall inside is kept whole.
 */
export function sourceThrough(source: string, needle: string, nth: number): string {
  const found = occurrences(source, needle)
  const at = found[Math.min(nth, found.length - 1)]
  if (at === undefined) return source
  let end = at + needle.trim().length
  for (const link of source.matchAll(/\]\([^)\n]*\)|\[[^\]\n]*\]\([^)\n]*\)/g))
    if (link.index < end && end < link.index + link[0].length) end = link.index + link[0].length
  const rest = /^[^\s|]*/.exec(source.slice(end))![0]
  return source.slice(0, end + rest.length)
}

/** The line, counted from 0, of occurrence `nth` in code, and the column it starts at. */
export function codeLineOf(source: string, needle: string, nth: number): { line: number; column: number } | null {
  const found = occurrences(source, needle)
  const at = found[Math.min(nth, found.length - 1)]
  if (at === undefined) return null
  const lines = source.slice(0, at).split('\n')
  return { line: lines.length - 1, column: lines.at(-1)!.length }
}
