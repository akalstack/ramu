// Hermes, the phone app's engine, has no Intl.Segmenter; there whole code points still keep surrogate pairs together.
const graphemes =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null

function characters(text: string): string[] {
  return graphemes ? Array.from(graphemes.segment(text), ({ segment }) => segment) : Array.from(text)
}

/**
 * Whether a cut at `at` falls between two characters for sure: both sides are ASCII, and not the one pair of those that
 * belongs together. Finding it out by segmenting costs far more, and shortened lines are nearly always plain there.
 */
function plainCut(text: string, at: number): boolean {
  const before = text.charCodeAt(at - 1)
  const after = text.charCodeAt(at)
  return before < 0x80 && after < 0x80 && !(before === 0x0d && after === 0x0a)
}

/**
 * Shortens `text` to at most `max` UTF-16 units without cutting through a character: a plain `slice` can leave half of
 * a surrogate pair (shown as "�") or split an emoji sequence such as 👨‍👩‍👧‍👦 into its parts.
 */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text
  if (plainCut(text, max)) return text.slice(0, max)
  let clipped = ''
  // Segmenting a megabyte of text just to keep forty characters would be wasted work.
  for (const segment of characters(text.slice(0, max * 2 + 64))) {
    if (clipped.length + segment.length > max) break
    clipped += segment
  }
  return clipped
}

/** The last `max` UTF-16 units of `text`, starting on a whole character, for keeping the end of a long transcript. */
export function clipTextEnd(text: string, max: number): string {
  if (text.length <= max) return text
  if (plainCut(text, text.length - max)) return text.slice(text.length - max)
  const parts = characters(text.slice(-(max * 2 + 64)))
  let clipped = ''
  for (let index = parts.length - 1; index >= 0; index--) {
    if (clipped.length + parts[index]!.length > max) break
    clipped = parts[index]! + clipped
  }
  return clipped
}

// Control characters, and the characters that reorder text (U+202A–202E, U+2066–2069, marks U+200E/F): they make a
// label read differently from what it is, e.g. "report‮gnp.txt" displays as "reporttxt.png".
// eslint-disable-next-line no-control-regex -- matches control characters on purpose
const MISLEADING = /[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

/** A single-line label that cannot disguise itself: line breaks collapse to spaces, the rest of the invisible characters go. */
export function cleanLabel(text: string): string {
  return text
    .replace(LONE_SURROGATE, '�')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(MISLEADING, '')
    .replace(/ {2,}/g, ' ')
    .trim()
}

/** For names Ramu does not own (files already on disk): show the disguise instead of hiding it, like a code editor does. */
export function visibleName(name: string): string {
  return name.replace(
    MISLEADING,
    (character) => `‹U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}›`,
  )
}

const TITLE_MAX = 80

/** The first sentence of a text, cut to a line: a title for something started from it. */
export function firstSentenceTitle(text: string): string {
  const flat = text.trim().replace(/\s+/g, ' ')
  const sentence = (/^(.+?[.!?])(?:\s|$)/.exec(flat)?.[1] ?? flat).replace(/[.]$/, '')
  if (sentence.length <= TITLE_MAX) return sentence
  const cut = clipText(sentence, TITLE_MAX - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** Text to match as it is inside a regular expression. */
export const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
