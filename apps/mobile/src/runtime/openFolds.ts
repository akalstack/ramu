import { OpenMemories, type Inside, type OpenStorage, type TurnMark } from '@ramu/shared/chat/openFolds'
import type { TranscriptItem } from './types'

type Row = TranscriptItem | { kind: string; id: string }

/** The draft that keeps what the person opened and closed in their chats, so it survives closing the app. */
export const TRANSCRIPT_FOLDS_KEY = 'transcript-folds'

let saved: OpenStorage = { read: () => null, write() {} }
const openRowsByChat = new OpenMemories({ read: () => saved.read(), write: (value) => saved.write(value) })

/** Where the phone keeps the choices, given once its store is up. */
export function keepOpenRowsIn(storage: OpenStorage) {
  saved = storage
}

/**
 * Which rows of each chat, or of a sub-agent's conversation in it, the reader opened or closed. A row leaves the list
 * once it scrolls far enough away, and a call becomes a group when the next one joins it, so state kept in the row alone
 * was lost and the row closed again. The chat screen folds and opens them too, as its turns move on and Find leads in.
 */
export const openRowsOf = (chatId: string) => openRowsByChat.of(chatId)

/** How many of a run's calls name it: enough to know it again when its first calls failed and stand apart. */
const RUN_NAMES = 12

/** The names of a run of calls. */
export const runNames = (item: { id: string; tools: readonly { id: string }[] }) =>
  item.tools.length ? item.tools.slice(0, RUN_NAMES).map((tool) => `tools:${tool.id}`) : [`tools:${item.id}`]

/** The disclosures a row and the steps inside it are opened by, as the transcript names them. */
export function openKeysOf(row: Row): Inside[] {
  const item = row as TranscriptItem
  switch (item.kind) {
    case 'tool':
    case 'thinking':
    case 'plan':
    case 'question':
    case 'elicitation':
    case 'secret':
    case 'agents':
      return [`${item.kind}:${item.id}`]
    case 'permission':
      return [`approval:${item.id}`]
    case 'earlier-work':
      return [`work:${item.from}`]
    case 'note':
      return [item.command?.id ? `command:${item.command.id}` : `note:${item.id}`]
    case 'tools':
      return [{ names: runNames(item), inside: item.entries.flatMap((entry) => openKeysOf(entry as Row)) }]
    case 'events':
      return [`events:${item.id}`]
    case 'summary':
      return [{ names: [`summary:${item.id}`], inside: item.items.flatMap(openKeysOf) }]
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
