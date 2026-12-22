import { atomDeletion, atomTyping, composerDraft } from '@ramu/shared/chat/composerDraft'
import { pastedThreadLink } from '@ramu/shared/chat/linkChips'
import { shortQuote } from './nativeMarkdownSource'

// How the phone's message box holds quotes and references inline. A native text field can only show text, so a quote
// (`> …` lines) is shown as a short token in the line, a saved secret as its name, a thread as its title and a pull
// request as its number and title, each standing for its whole source in the draft, and a finished reference is one
// unit a backspace takes away whole, as the desktop's chips are.
// No React Native imports.

/** A quote or finished reference in the shown text; `start` and `end` are offsets in that text. */
export interface ShownAtom {
  kind: 'quote' | 'secret' | 'file' | 'skill' | 'model' | 'command' | 'thread' | 'pull-request'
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

type StandIn = 'quote' | 'secret' | 'thread' | 'pull-request'
/** Atoms shown as something other than their source, which every edit keeps or takes whole. */
const standsIn = (atom: Pick<ShownAtom, 'kind'>): atom is Pick<ShownAtom, 'kind'> & { kind: StandIn } =>
  atom.kind === 'quote' || atom.kind === 'secret' || atom.kind === 'thread' || atom.kind === 'pull-request'

/** What the box shows for an atom that stands in for its source. */
function standIn(kind: StandIn, label: string): string {
  // What is written after a quote sits beside it, one space away, as on the desktop and in a sent message.
  if (kind === 'quote') return `“${shortQuote(label)}” `
  if (kind === 'secret') return `🔑 ${label}`
  return shortQuote(label)
}

export function shownDraft(draft: string): ShownDraft {
  const atoms: ShownAtom[] = []
  let text = ''
  let cursor = 0
  for (const chip of composerDraft(draft).chips) {
    if (!standsIn(chip)) continue
    text += draft.slice(cursor, chip.start)
    const shown = standIn(chip.kind, chip.label)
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
  // A quote's words, a secret's name and a title name no file: they are masked before references are looked for.
  let masked = text
  for (const atom of atoms)
    masked = masked.slice(0, atom.start) + ' '.repeat(atom.end - atom.start) + masked.slice(atom.end)
  for (const chip of composerDraft(masked).chips)
    if (!standsIn(chip))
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
 * The draft after the field changed from `shown.text` to `next`. A deletion that touches a quote, a secret or a reference
 * takes it whole (one backspace at its end or after the space behind it takes it, with that space), typing inside a quote
 * or a secret goes after it, and typing right beside a reference keeps a space between them. `caret` (in the new shown
 * text) is set when the field shows something else than `next` and must be redrawn. A bare link to one of `threads` put
 * in alone becomes that thread's chip.
 */
export function editShown(
  shown: ShownDraft,
  next: string,
  threads: Parameters<typeof pastedThreadLink>[1] = [],
): { draft: string; caret?: number } {
  const before = shown.text
  const limit = Math.min(before.length, next.length)
  let start = 0
  while (start < limit && before[start] === next[start]) start++
  let tail = 0
  while (tail < limit - start && before[before.length - 1 - tail] === next[next.length - 1 - tail]) tail++
  let end = before.length - tail
  let inserted = next.slice(start, next.length - tail)
  inserted = pastedThreadLink(inserted, threads) ?? inserted
  let caret: number | undefined
  if (!inserted && end > start) {
    // A field reports a backspace only as one character gone, so that is read as a backspace where it was.
    const range =
      end - start === 1
        ? atomDeletion(before, shown.atoms, end, end, 'Backspace')
        : atomDeletion(before, shown.atoms, start, end, 'Backspace')
    if (range) ({ start, end } = range)
  } else {
    for (const atom of shown.atoms) {
      if (!standsIn(atom)) continue
      if (end > start) {
        if (atom.start < end && atom.end > start) {
          start = Math.min(start, atom.start)
          end = Math.max(end, atom.end)
        }
      } else if (start > atom.start && start < atom.end) start = end = atom.end
    }
    const typed = end === start ? atomTyping(before, shown.atoms, start, inserted) : null
    if (typed) {
      // The caret goes after the words as shown: a pasted link is written longer than its chip.
      caret = typed.caret - inserted.length + shownDraft(inserted).text.length
      inserted = typed.text
    }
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
  // Text put in that holds a quote, a thread or a pull request shows shorter than it was written; the caret goes after it.
  return shownDraft(draft).text === next
    ? { draft }
    : { draft, caret: caret ?? start + shownDraft(inserted).text.length }
}
