import { OpenMemories, type Inside, type OpenStorage } from '@ramu/shared/chat/openFolds'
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
    case 'text':
      return item.step ? [`said:${item.id}`] : []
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
    case 'updates':
      return [{ names: [item.id], inside: item.items.flatMap(openKeysOf) }]
    case 'summary':
      return [
        {
          names: [`summary:${item.id}`],
          inside: [
            // The line its older steps folded into while the turn ran.
            ...(item.id.startsWith('summary-') ? [`summary:${item.id.replace('summary-', 'earlier-')}`] : []),
            ...item.items.flatMap(openKeysOf),
          ],
        },
      ]
    default:
      return []
  }
}

/** The newest turn of a chat, named by the message that started it. */
export const newestTurn = (items: readonly Row[]): string | undefined =>
  items.findLast((item) => item.kind === 'user' && !(item as { steered?: boolean }).steered)?.id
