// The order a thread's Next waiting steps through: the threads Needs you's items are about, from the same items the
// tab's badge counts. No React Native in here, so it is unit tested.
import { isConversation } from '@ramu/shared/chat/conversations'
import { isHostRow } from '@ramu/shared/needsYou'
import { waitingThreads, type NeedsYouPlace, type WaitingThread } from '@ramu/shared/needsYouOrder'
import type { TriageItem } from './needsYouItems'

/**
 * The thread each item is about, with its place. A host's memory or disk, a learning review, a notice with no thread,
 * and a thread stranded on an offline host (opened by continuing it elsewhere) are left out.
 */
function waitingEntry(item: TriageItem): (WaitingThread & { place: NeedsYouPlace }) | null {
  const at = (taskId: string | undefined) => (taskId ? { host: item.host, taskId, place: item.place } : null)
  switch (item.kind) {
    case 'row':
      return isHostRow(item.row)
        ? null
        : { host: item.row.chat.computerId, taskId: item.row.chat.taskId, place: item.place }
    case 'held':
      return at(item.held.taskId)
    case 'notice':
      return at(item.notice.taskId)
    case 'learning':
    case 'stranded':
      return null
  }
}

/**
 * The threads waiting on the person, across hosts, in Needs you's order and each once, each marked when it is a chat
 * among `threads` (the phone's list).
 */
export function waitingOrder(
  items: readonly TriageItem[],
  threads: readonly (Parameters<typeof isConversation>[0] & { computerId: string; taskId: string })[] = [],
): WaitingThread[] {
  const chats = new Set(threads.filter(isConversation).map((thread) => `${thread.computerId}:${thread.taskId}`))
  return waitingThreads(
    items.flatMap((item) => {
      const entry = waitingEntry(item)
      return entry ? { ...entry, chat: chats.has(`${entry.host}:${entry.taskId}`) } : []
    }),
  )
}
