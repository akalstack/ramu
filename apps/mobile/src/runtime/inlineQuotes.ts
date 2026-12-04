import { composerDraft } from '@ramu/shared/chat/composerDraft'
import { shortQuote } from './nativeMarkdownSource'

// How the phone's message box holds quotes and references inline. A native text field can only show text, so a quote
// (`> …` lines) is shown as a short token on its own line and stands for its whole source in the draft, and a finished
// reference is one unit a backspace takes away whole, as the desktop's chips are. No React Native imports.

/** A quote or finished reference in the shown text; `start` and `end` are offsets in that text. */
export interface ShownAtom {
  kind: 'quote' | 'file' | 'skill' | 'command'
  start: number
  end: number
  /** What it stands for in the draft. */
  source: string
  label: string
  target?: string
}

/** The draft as the message box shows it. */
export interface ShownDraft {
  text: string
  atoms: ShownAtom[]
}

export function shownDraft(draft: string): ShownDraft {
  const atoms: ShownAtom[] = []
  let text = ''
  let cursor = 0
  for (const quote of composerDraft(draft).chips) {
    if (quote.kind !== 'quote') continue
    text += draft.slice(cursor, quote.start)
    // Its own line, so what is written after it starts below it, as in a sent message.
    const shown = `“${shortQuote(quote.label)}”\n`
    atoms.push({
      kind: 'quote',
      start: text.length,
      end: text.length + shown.length,
      source: quote.source,
      label: quote.label,
    })
    text += shown
    cursor = quote.end
  }
  text += draft.slice(cursor)
  // A quote's words name no file: they are masked before references are looked for.
  let masked = text
  for (const atom of atoms)
    masked = masked.slice(0, atom.start) + ' '.repeat(atom.end - atom.start) + masked.slice(atom.end)
  for (const chip of composerDraft(masked).chips)
    if (chip.kind === 'file' || chip.kind === 'skill' || chip.kind === 'command')
      atoms.push({
        kind: chip.kind,
        start: chip.start,
        end: chip.end,
        source: chip.source,
        label: chip.label,
        ...(chip.target ? { target: chip.target } : {}),
      })
  atoms.sort((a, b) => a.start - b.start)
  return { text, atoms }
}

/**
 * The draft after the field changed from `shown.text` to `next`. A change that touches a quote takes the whole quote, a
 * backspace at the end of a reference takes the reference, and typing inside a quote goes after it. `caret` (in the new
 * shown text) is set when the field shows something else than `next` and must be redrawn.
 */
export function editShown(shown: ShownDraft, next: string): { draft: string; caret?: number } {
  const before = shown.text
  const limit = Math.min(before.length, next.length)
  let start = 0
  while (start < limit && before[start] === next[start]) start++
  let tail = 0
  while (tail < limit - start && before[before.length - 1 - tail] === next[next.length - 1 - tail]) tail++
  let end = before.length - tail
  const inserted = next.slice(start, next.length - tail)
  for (const atom of shown.atoms) {
    if (end > start) {
      const backspace = !inserted && end - start === 1 && end === atom.end
      if (atom.start < end && atom.end > start && (atom.kind === 'quote' || backspace)) {
        start = Math.min(start, atom.start)
        end = Math.max(end, atom.end)
      }
    } else if (atom.kind === 'quote' && start > atom.start && start < atom.end) start = end = atom.end
  }
  let draft = ''
  // Copies shown text into the draft; the range never cuts a quote, and a quote always starts its own line.
  const copy = (from: number, to: number) => {
    let at = from
    for (const atom of shown.atoms) {
      if (atom.kind !== 'quote' || atom.start < from || atom.end > to) continue
      draft += before.slice(at, atom.start)
      if (draft && !draft.endsWith('\n')) draft += '\n'
      draft += atom.source
      at = atom.end
    }
    draft += before.slice(at, to)
  }
  copy(0, start)
  draft += inserted
  copy(end, before.length)
  return shownDraft(draft).text === next ? { draft } : { draft, caret: start + inserted.length }
}
