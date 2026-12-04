import { composerDraft } from '@ramu/shared/chat/composerDraft'
import { shortQuote } from './nativeMarkdownSource'

// How the phone's message box holds quotes and references inline. A native text field can only show text, so a quote
// (`> …` lines) is shown as a short token on its own line and a saved secret as its name, each standing for its whole
// source in the draft, and a finished reference is one unit a backspace takes away whole, as the desktop's chips are.
// No React Native imports.

/** A quote or finished reference in the shown text; `start` and `end` are offsets in that text. */
export interface ShownAtom {
  kind: 'quote' | 'secret' | 'file' | 'skill' | 'command'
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

/** Atoms shown as something other than their source, which every edit keeps or takes whole. */
const standsIn = (atom: ShownAtom) => atom.kind === 'quote' || atom.kind === 'secret'

export function shownDraft(draft: string): ShownDraft {
  const atoms: ShownAtom[] = []
  let text = ''
  let cursor = 0
  for (const chip of composerDraft(draft).chips) {
    if (chip.kind !== 'quote' && chip.kind !== 'secret') continue
    text += draft.slice(cursor, chip.start)
    // A quote takes its own line, so what is written after it starts below it, as in a sent message.
    const shown = chip.kind === 'quote' ? `“${shortQuote(chip.label)}”\n` : `🔑 ${chip.label}`
    atoms.push({
      kind: chip.kind,
      start: text.length,
      end: text.length + shown.length,
      source: chip.source,
      label: chip.label,
      ...(chip.target ? { target: chip.target } : {}),
    })
    text += shown
    cursor = chip.end
  }
  text += draft.slice(cursor)
  // A quote's words and a secret's name name no file: they are masked before references are looked for.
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
 * The draft after the field changed from `shown.text` to `next`. A change that touches a quote or a secret takes it
 * whole, a backspace at the end of a reference takes the reference, and typing inside a quote or a secret goes after it. `caret` (in the new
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
      if (atom.start < end && atom.end > start && (standsIn(atom) || backspace)) {
        start = Math.min(start, atom.start)
        end = Math.max(end, atom.end)
      }
    } else if (standsIn(atom) && start > atom.start && start < atom.end) start = end = atom.end
  }
  let draft = ''
  // Copies shown text into the draft; the range never cuts a quote or a secret, and a quote always starts its own line.
  const copy = (from: number, to: number) => {
    let at = from
    for (const atom of shown.atoms) {
      if (!standsIn(atom) || atom.start < from || atom.end > to) continue
      draft += before.slice(at, atom.start)
      if (atom.kind === 'quote' && draft && !draft.endsWith('\n')) draft += '\n'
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
