// What the line above a thread's message box says it needs, from the items Needs you lists. No React Native in here, so
// it is unit tested.
import { cardGoesOn } from '@ramu/shared/chat/agentErrorView'
import type { NeedsYouChat } from '@ramu/shared/needsYou'
import { isHostRow } from '@ramu/shared/needsYou'
import { byUrgency } from '@ramu/shared/needsYouOrder'
import { rowReasons, type NeedsYouReason } from '@ramu/shared/needsYouReasons'
import type { TriageItem } from './needsYouItems'

/**
 * Everything the thread needs, most urgent first. An open request is left out while its own chip stands in the row
 * above the message box (`asked`). `failed` is the thread while its failure stands: seeing it took it off the count, and
 * the thread goes on saying why it stopped.
 */
export function lineReasons({
  items,
  host,
  taskId,
  asked,
  failed,
}: {
  items: readonly TriageItem[]
  host: string
  taskId: string
  asked: boolean
  failed: NeedsYouChat | null
}): NeedsYouReason[] {
  const listed = items.flatMap((item): NeedsYouReason[] => {
    if (item.kind === 'held')
      return item.host === host && item.held.taskId === taskId ? [{ kind: 'held', held: item.held }] : []
    if (item.kind === 'notice')
      return item.host === host && item.notice.taskId === taskId ? [{ kind: 'reminder', notice: item.notice }] : []
    if (item.kind !== 'row' || isHostRow(item.row)) return []
    if (item.row.chat.computerId !== host || item.row.chat.taskId !== taskId) return []
    const { rest = [], ...row } = item.row
    return [row, ...rest].flatMap(rowReasons)
  })
  return [
    ...(failed && !cardGoesOn(failed.failure) ? rowReasons({ kind: 'failure', chat: failed }) : []),
    ...listed.filter(({ kind }) => kind !== 'failure' && !(asked && kind === 'request')),
  ].sort(byUrgency)
}
