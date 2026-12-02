import type { Chat, TranscriptItem } from './types'

/** Rows that read the rest of the chat: an error offers Retry only while it ended the thread; helper cards read it whole. */
const READS_ITEMS = new Set<TranscriptItem['kind']>(['error', 'agents'])
/** Rows whose tools offer moving a running command to the background, which depends on the thread running. */
const READS_STATUS = new Set<TranscriptItem['kind']>(['tool', 'tools'])

/** What a row of this kind reads from its chat. No React Native imports, so Node tests cover it. */
const rowChatKey = (chat: Chat, kind: TranscriptItem['kind']) =>
  [
    chat.id,
    chat.computerId,
    chat.sessionId,
    chat.taskId,
    READS_STATUS.has(kind) ? chat.status : '',
    chat.provider,
    chat.model,
  ].join('\u0000')

/**
 * Whether a row of this kind is drawn the same from both chats. Any other change to the chat leaves it as drawn: the
 * thread starting or ending a turn redraws only the rows that read that, not every message on screen.
 */
export function sameRowChat(previous: Chat, next: Chat, kind: TranscriptItem['kind']): boolean {
  return previous === next || (!READS_ITEMS.has(kind) && rowChatKey(previous, kind) === rowChatKey(next, kind))
}
