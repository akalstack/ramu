import type { Token } from './highlight'

/** One occurrence in a file: its line and column, both from 0, and how many characters it covers. */
export type FileMatch = { line: number; column: number; length: number }

/** The desktop's editor counts no further than this either; past it the count says nothing useful. */
export const MAX_FILE_MATCHES = 19_999

/** Every occurrence of the words as typed, spaces included, as the desktop's editor finds them. */
export function findInLines(lines: readonly string[], query: string, matchCase = false): FileMatch[] {
  if (!query) return []
  // A pattern rather than lower-cased copies, which can be longer than the text and put every later match off its place.
  const needle = new RegExp(query.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), matchCase ? 'g' : 'gi')
  const matches: FileMatch[] = []
  for (let line = 0; line < lines.length; line++)
    for (const found of lines[line]!.matchAll(needle)) {
      matches.push({ line, column: found.index, length: found[0].length })
      if (matches.length === MAX_FILE_MATCHES) return matches
    }
  return matches
}

/** The matches of each line that has any, so a line is drawn again only when its own marks change. */
export function matchesByLine(matches: readonly FileMatch[]): Map<number, FileMatch[]> {
  const lines = new Map<number, FileMatch[]>()
  for (const match of matches) {
    const held = lines.get(match.line)
    if (held) held.push(match)
    else lines.set(match.line, [match])
  }
  return lines
}

/** Where a match starts in the whole text. */
export function matchOffset(lines: readonly string[], match: FileMatch): number {
  let offset = match.column
  for (let line = 0; line < match.line; line++) offset += lines[line]!.length + 1
  return offset
}

/** The first match at or after a place in the text, or the first of all when none follows it. */
export function matchFrom(lines: readonly string[], matches: readonly FileMatch[], offset: number): number {
  let line = 0
  let column = offset
  while (line < lines.length - 1 && column > lines[line]!.length) column -= lines[line++]!.length + 1
  return Math.max(
    0,
    matches.findIndex((match) => match.line > line || (match.line === line && match.column >= column)),
  )
}

/** A line's coloured pieces cut where its matches start and end, each match marked, `current` (its column) apart. */
export function markTokens(tokens: readonly Token[], matches: readonly FileMatch[], current?: number): Token[] {
  const marked: Token[] = []
  let at = 0
  let next = 0
  for (const token of tokens) {
    const end = at + token.text.length
    while (at < end) {
      while (next < matches.length && matches[next]!.column + matches[next]!.length <= at) next++
      const match = matches[next]
      const inside = !!match && match.column <= at
      const stop = Math.min(end, match ? (inside ? match.column + match.length : match.column) : end)
      const text = token.text.slice(token.text.length - (end - at), token.text.length - (end - stop))
      marked.push({
        text,
        scope: token.scope,
        ...(inside ? { mark: match.column === current ? ('current' as const) : ('match' as const) } : {}),
      })
      at = stop
    }
  }
  return marked
}
