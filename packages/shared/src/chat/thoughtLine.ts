import { replyPreview } from './replyPreview'
import type { WorkRow } from './workRow'

/**
 * A thought folded to one plain line, quoted under its row's title. A finished thought reads from its opening. While it
 * streams the line moves a paragraph at a time: it shows the newest paragraph the agent has finished, never the one
 * still being written, so a thought that has only just begun has no line yet.
 */
export function thoughtLine(text: string, live: boolean): string {
  if (!live) return replyPreview(text)
  const blocks = text.split(/\n\s*\n/)
  // The last piece is the paragraph in progress; text that ends on a break left an empty one there.
  return (
    blocks
      .slice(0, -1)
      .map((block) => replyPreview(block))
      .findLast((line) => line.length > 0) ?? ''
  )
}

/** The last paragraph of a thought that has ended, for a group still at work that keeps its latest thought in view. */
export function thoughtEnding(text: string): string {
  return (
    text
      .split(/\n\s*\n/)
      .map((block) => replyPreview(block))
      .findLast((line) => line.length > 0) ?? ''
  )
}

/** Which paragraph of a thought its live line shows, so the line changes a block at a time as a reply does. */
export function thoughtBlock(text: string): number {
  return text.split(/\n\s*\n/).filter((block) => replyPreview(block).length > 0).length
}

const SENTENCE_CHARS = 120

/** The first sentence of a line of plain text, or its opening cut at a word when the sentence runs long. */
function firstSentence(line: string): string {
  const end = line.search(/[.!?…](\s|$)/)
  const sentence = end >= 0 ? line.slice(0, end + 1) : line
  if (sentence.length <= SENTENCE_CHARS) return sentence
  const cut = sentence.slice(0, SENTENCE_CHARS)
  const space = cut.lastIndexOf(' ')
  return `${(space > SENTENCE_CHARS / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`
}

/**
 * A thought's row: one line in the tool rows' style, "Thought · <its first sentence>". While it streams it reads
 * "Thinking · <the newest paragraph the agent has finished>", and only "Thinking" until one is. `say` translates the
 * label.
 */
export function thoughtWorkRow(text: string, live: boolean, say: (label: 'Thinking' | 'Thought') => string): WorkRow {
  const label = say(live ? 'Thinking' : 'Thought')
  const sentence = firstSentence(live ? thoughtLine(text, true) : replyPreview(text))
  return {
    icon: 'think',
    title: sentence ? `${label} · ${sentence}` : label,
    state: live ? 'running' : 'done',
    shimmer: live,
  }
}
