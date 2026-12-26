import { quoteSource, withoutQuotes } from '@ramu/shared/chat/quoteSource'
import { findInRows } from './chatFind'
import type { TranscriptItem } from './types'

/** A message as drawn: the top-level row that holds it, and the folds to open to show it (outermost first). */
type Said = { id: string; row: string; index: number; text: string; folds: string[] }

/** What people and agents said in `row`, in order, including what a finished turn keeps folded. */
function said(row: TranscriptItem, top: string, index: number, folds: string[]): Said[] {
  const message = (text: string) => [{ id: row.id, row: top, index, text, folds }]
  switch (row.kind) {
    case 'text':
      return row.step
        ? [{ id: row.id, row: top, index, text: row.text, folds: [...folds, `said:${row.id}`] }]
        : message(row.text)
    case 'tools':
      return row.entries.flatMap((entry) =>
        entry.kind === 'text' ? said(entry, top, index, [...folds, `tools:${row.tools[0]?.id ?? row.id}`]) : [],
      )
    case 'report':
      return message(row.body)
    case 'user':
      return message(withoutQuotes(row.text))
    case 'summary':
      return row.items.flatMap((item) => said(item, top, index, [...folds, `summary:${row.id}`]))
    default:
      return []
  }
}

/**
 * The row a quote was said in, its place among `rows`, and the folds that hide it there. A quote in a sent message
 * (`before`) came from before it, and what other messages quote is not where it was said. Words quoted from something
 * other than a message (reasoning, a plan, a step) are found where Find would find them. Null when none of these rows
 * holds it.
 */
export function quoteRow(
  rows: readonly TranscriptItem[],
  quote: string,
  before?: string,
): { id: string; index: number; folds: string[] } | null {
  const all = rows.flatMap((row, index) => said(row, row.id, index, []))
  const end = before === undefined ? -1 : all.findIndex((message) => message.id === before)
  const source = quoteSource(end < 0 ? all : all.slice(0, end), quote)
  if (source) return { id: source.row, index: source.index, folds: source.folds }
  const line = quote.split('\n').find((part) => part.trim())
  if (!line) return null
  const last = end < 0 ? rows.length : all[end]!.index
  const other = findInRows(rows.slice(0, last), line.trim().slice(0, 80)).findLast(
    (match) => rows[match.index]!.kind !== 'user',
  )
  return other ? { id: other.id, index: other.index, folds: other.folds } : null
}

/**
 * How many of a thread's latest turns to draw so the row at `index` is among them; `turns` are the rows that start
 * each turn.
 */
export const turnsToReach = (turns: readonly number[], index: number) =>
  turns.length - turns.findLastIndex((start) => start <= index)
