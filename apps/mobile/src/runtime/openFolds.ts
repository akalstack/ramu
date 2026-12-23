import type { TurnMark } from '@ramu/shared/chat/openFolds'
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
      return [`summary:${item.id}`, ...item.items.flatMap(openKeysOf)]
    default:
      return []
  }
}

/**
 * The newest turn of a chat, named by the message that started it: running, stopped (the agent's last result after it
 * was interrupted) or done.
 */
export function newestTurn(items: readonly Row[], running: boolean): TurnMark | undefined {
  const start = items.findLastIndex((item) => item.kind === 'user' && !(item as { steered?: boolean }).steered)
  const head = items[start]
  if (!head) return undefined
  if (running) return { key: head.id, state: 'running' }
  const end = items.slice(start).findLast((item) => item.kind === 'end') as { interrupted?: boolean } | undefined
  return { key: head.id, state: end?.interrupted ? 'stopped' : 'done' }
}

/** The rows of the turn `key` names: its message and everything up to the next turn's. */
export function turnRows<T extends Row>(rows: readonly T[], key: string): T[] {
  const start = rows.findIndex((row) => row.id === key)
  if (start < 0) return []
  const next = rows.findIndex((row, at) => at > start && row.kind === 'user' && !(row as { steered?: boolean }).steered)
  return rows.slice(start, next < 0 ? undefined : next)
}
