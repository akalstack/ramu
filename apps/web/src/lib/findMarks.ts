import { occurrencesIn } from '@ramu/shared/chat/readText'
import { pageRange, pageText } from './pageText'

declare global {
  // The CSS Custom Highlight API is in Electron's Chromium but not yet in the TypeScript DOM types.
  interface Window {
    Highlight?: new (...ranges: Range[]) => unknown
  }
}

/** The most places marked at once. */
const MOST = 2000

/** Every place `needle` stands in what `roots` draw. */
export function foundIn(roots: Iterable<Element>, needle: string, skip?: string): Range[] {
  const page = pageText(roots, skip)
  return occurrencesIn(page.text, needle)
    .slice(0, MOST)
    .map((at) => pageRange(page, at, needle.length))
}

const marks = () => (CSS as unknown as { highlights?: Map<string, unknown> }).highlights

/** Colours what Find found, and its current match more strongly; without ranges both go. */
export function markFound(found: readonly Range[], current: Range | null | undefined) {
  const highlights = marks()
  if (!highlights || !window.Highlight) return
  const mark = (name: string, ranges: readonly Range[]) =>
    ranges.length ? highlights.set(name, new window.Highlight!(...ranges)) : highlights.delete(name)
  mark('chat-find', found)
  mark('chat-find-current', current ? [current] : [])
}
