import { chatReferences } from './chatReferences'
import { SECRET_REFERENCE } from '../secrets'
import { COMMAND_AT_START } from './composerCommands'
import { linkChips } from './linkChips'

export interface DraftChip {
  kind: 'skill' | 'file' | 'model' | 'command' | 'quote' | 'secret' | 'thread' | 'pull-request'
  start: number
  end: number
  source: string
  label: string
  target?: string
}
export type DraftSegment = { kind: 'text'; source: string } | DraftChip

/** Completed references become inline atoms; their source text is preserved for the agent. */
export function composerDraft(value: string) {
  const chips: DraftChip[] = []
  const code = [...value.matchAll(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g)].map((match) => ({
    start: match.index!,
    end: match.index! + match[0].length,
  }))
  for (const match of value.matchAll(/^(?:>[^\n]*\n)+(?:\n)?(?: (?=\S))?/gm)) {
    if (code.some((block) => match.index! >= block.start && match.index! < block.end)) continue
    // The blank line that ends a quote belongs to it, so what is typed next sits beside the quote, not lines below it,
    // while the message keeps the line break Markdown needs to end the quote. So does one space typed after it: the gap
    // beside a quote is the chip's own, the same whether or not a space was typed.
    chips.push({
      kind: 'quote',
      start: match.index!,
      end: match.index! + match[0].length,
      source: match[0],
      label: match[0].replace(/^> ?/gm, '').trim(),
    })
  }
  // A saved secret shows as its name; the reference it stands for tells the agent where the value is.
  for (const match of value.matchAll(SECRET_REFERENCE)) {
    const start = match.index
    if ([...code, ...chips].some((chip) => start >= chip.start && start < chip.end)) continue
    chips.push({
      kind: 'secret',
      start,
      end: start + match[0].length,
      source: match[0],
      label: match[1]!,
      target: match[2]!,
    })
  }
  // A thread or pull request link is complete at its closing parenthesis, so it is a chip wherever it ends, except as
  // code, which shows what was written.
  const inlineCode = [...value.matchAll(/`[^`\n]*`/g)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }))
  for (const link of linkChips(value)) {
    if ([...code, ...inlineCode, ...chips].some((chip) => link.start < chip.end && chip.start < link.end)) continue
    chips.push(link)
  }
  let offset = 0
  for (const part of chatReferences(value)) {
    const start = offset,
      end = start + part.text.length
    offset = end
    if (
      part.kind === 'text' ||
      !/\s/.test(value[end] ?? '') ||
      chips.some((chip) => start >= chip.start && start < chip.end)
    )
      continue
    chips.push({
      kind: part.kind,
      start,
      end,
      source: part.text,
      label: part.kind === 'file' ? part.target.split('/').at(-1)! : part.target,
      target: part.target,
    })
  }
  // Every command the pickers offer; one is complete at the end of the draft too, as `/clear` and `/compact` are inserted.
  const command = value.match(COMMAND_AT_START)
  if (command)
    chips.push({ kind: 'command', start: 0, end: command[0].length, source: command[0], label: command[0].slice(1) })
  chips.sort((a, b) => a.start - b.start)
  const segments: DraftSegment[] = []
  let cursor = 0
  for (const chip of chips) {
    if (cursor < chip.start) segments.push({ kind: 'text', source: value.slice(cursor, chip.start) })
    segments.push(chip)
    cursor = chip.end
  }
  if (cursor < value.length) segments.push({ kind: 'text', source: value.slice(cursor) })
  return { chips, segments }
}

/** Where an atom sits in the text a person edits: the draft itself on the desktop, the field's shown text on the phone. */
type DraftAtom = Pick<DraftChip, 'kind' | 'start' | 'end'>

/**
 * The range a deletion takes so that no atom is left in part. A selection grows to cover every atom it touches. With a
 * bare caret, Backspace takes the atom that ends at it (or just before the space after it) and Delete the one that
 * starts at it (or just after the space before it), as do both keys inside an atom. The space that kept an atom apart
 * goes with it, so the words on either side meet with one space, unless `replacing` because something is typed over it.
 * Null when ordinary text is deleted.
 */
export function atomDeletion(
  text: string,
  atoms: readonly DraftAtom[],
  start: number,
  end: number,
  key: 'Backspace' | 'Delete',
  replacing = false,
): { start: number; end: number } | null {
  let from = start,
    to = end
  if (start === end) {
    // A quote ends its own line; the line break after it is part of it.
    const spaced = (atom: DraftAtom) => atom.kind !== 'quote'
    const atom =
      atoms.find((entry) => entry.start < start && start < entry.end) ??
      (key === 'Backspace'
        ? (atoms.find((entry) => entry.end === start) ??
          atoms.find((entry) => spaced(entry) && entry.end === start - 1 && text[entry.end] === ' '))
        : (atoms.find((entry) => entry.start === start) ??
          atoms.find((entry) => spaced(entry) && entry.start === start + 1 && text[start] === ' ')))
    if (!atom) return null
    from = Math.min(start, atom.start)
    to = Math.max(start, atom.end)
  } else {
    let touched = false
    for (const atom of atoms)
      if (atom.start < to && atom.end > from) {
        touched = true
        from = Math.min(from, atom.start)
        to = Math.max(to, atom.end)
      }
    if (!touched) return null
  }
  if (!replacing && text[to] === ' ' && (from === 0 || /\s/.test(text[from - 1]!))) to++
  return { start: from, end: to }
}

/**
 * What typing `typed` at `caret` writes so it does not join an atom: right after a reference, with text already after
 * it, a space comes first; right before one, a space comes after. A reference at the very end is still being written,
 * so typing there carries on its name. Null when nothing needs to be added.
 */
export function atomTyping(
  text: string,
  atoms: readonly DraftAtom[],
  caret: number,
  typed: string,
): { text: string; caret: number } | null {
  if (!typed || /^\s/.test(typed) || /\s$/.test(typed)) return null
  const joinable = (atom: DraftAtom) => atom.kind !== 'quote' && atom.kind !== 'secret'
  // A link ends at its parenthesis, so it is never still being written: words typed after it start apart from it.
  const closed = (atom: DraftAtom) => atom.kind === 'thread' || atom.kind === 'pull-request'
  if (
    atoms.some(
      (atom) =>
        joinable(atom) && atom.end === caret && (/\s/.test(text[caret] ?? '') || (closed(atom) && !text[caret])),
    )
  )
    return { text: ` ${typed}`, caret: caret + typed.length + 1 }
  if (atoms.some((atom) => joinable(atom) && atom.kind !== 'command' && atom.start === caret))
    return { text: `${typed} `, caret: caret + typed.length }
  return null
}

/** Where an arrow key puts a caret at or inside an atom: across it as one step. Null when the key moves as usual. */
export function atomStep(atoms: readonly DraftAtom[], caret: number, direction: 'left' | 'right'): number | null {
  const atom = atoms.find((entry) =>
    direction === 'left' ? entry.start < caret && caret <= entry.end : entry.start <= caret && caret < entry.end,
  )
  if (!atom) return null
  return direction === 'left' ? atom.start : atom.end
}

/** Backspace or Delete on the draft, taking whole atoms; `end` is the end of a selection. Null for ordinary text. */
export function deleteDraftAtom(value: string, caret: number, key: 'Backspace' | 'Delete', end = caret) {
  const range = atomDeletion(value, composerDraft(value).chips, caret, end, key)
  return range ? { value: value.slice(0, range.start) + value.slice(range.end), caret: range.start } : null
}
