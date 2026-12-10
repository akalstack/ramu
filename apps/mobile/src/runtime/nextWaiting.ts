// The order a thread's Next waiting steps through: the threads Waiting's items are about, from the same items the tab's
// badge counts. No React Native in here, so it is unit tested.
import { isHostRow } from '@ramu/shared/needsYou'
import { waitingThreads, type NeedsYouPlace, type WaitingThread } from '@ramu/shared/needsYouOrder'
import type { TriageItem } from './needsYouItems'

/**
 * The thread each item is about, with its place. A host's memory or disk, a pinned page, a notice or gone quiet item
 * with no thread, and a thread stranded on an offline host (opened by continuing it elsewhere) are left out.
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
      return item.place === 'pages' ? null : at(item.notice.taskId)
    case 'quiet':
      return at(item.item.taskId)
    case 'stranded':
      return null
  }
}

/** The threads waiting on the person, across hosts, in Waiting's order and each once. */
export const waitingOrder = (items: readonly TriageItem[]): WaitingThread[] =>
  waitingThreads(items.flatMap((item) => waitingEntry(item) ?? []))
