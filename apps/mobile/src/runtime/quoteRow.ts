import { quoteSource, withoutQuotes } from '@ramu/shared/chat/quoteSource'
import type { TranscriptItem } from './types'

/**
 * The row a quote was said in, and its place among `rows`. A quote in a sent message (`before`) came from before it, and
 * what other messages quote is not where it was said. Null when none of these rows holds it.
 */
export function quoteRow(
  rows: readonly TranscriptItem[],
  quote: string,
  before?: string,
): { id: string; index: number } | null {
  const end = before === undefined ? -1 : rows.findIndex((row) => row.id === before)
  const messages = (end < 0 ? rows : rows.slice(0, end)).flatMap((row, index) =>
    row.kind === 'text'
      ? [{ id: row.id, index, text: row.text }]
      : row.kind === 'report'
        ? [{ id: row.id, index, text: row.body }]
        : row.kind === 'user'
          ? [{ id: row.id, index, text: withoutQuotes(row.text) }]
          : [],
  )
  return quoteSource(messages, quote)
}
