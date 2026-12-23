import type { TranscriptItem } from './types'

type Row = TranscriptItem | { kind: string; id: string }

/**
 * The disclosures a row and the steps inside it are opened by, as the transcript names them: a turn's "Worked for", a
 * run of calls, a call and a thought.
 */
export function openKeysOf(row: Row): string[] {
  const item = row as TranscriptItem
  switch (item.kind) {
    case 'tool':
      return [`tool:${item.id}`]
    case 'thinking':
      return [`thinking:${item.id}`]
    case 'note':
      return item.command?.id ? [`command:${item.command.id}`] : []
    case 'tools':
      return [`tools:${item.tools[0]?.id ?? item.id}`, ...item.entries.flatMap((entry) => openKeysOf(entry as Row))]
    case 'events':
      return [`events:${item.id}`]
    case 'summary':
      return [
        `summary:${item.id}`,
        // The line its older steps folded into while the turn ran.
        ...(item.id.startsWith('summary-') ? [`summary:${item.id.replace('summary-', 'earlier-')}`] : []),
        ...item.items.flatMap(openKeysOf),
      ]
    default:
      return []
  }
}

/** The newest turn of a chat, named by the message that started it. */
export const newestTurn = (items: readonly Row[]): string | undefined =>
  items.findLast((item) => item.kind === 'user' && !(item as { steered?: boolean }).steered)?.id

/** The rows of the turn `key` names: its message and everything up to the next turn's. */
export function turnRows<T extends Row>(rows: readonly T[], key: string): T[] {
  const start = rows.findIndex((row) => row.id === key)
  if (start < 0) return []
  const next = rows.findIndex((row, at) => at > start && row.kind === 'user' && !(row as { steered?: boolean }).steered)
  return rows.slice(start, next < 0 ? undefined : next)
}
