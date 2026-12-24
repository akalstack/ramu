// What the line above a thread's message box says it needs, from the items Needs you lists. No React Native in here, so
// it is unit tested.
import type { NeedsYouChat, ThreadBriefRow } from '@ramu/shared/needsYou'
import { isHostRow } from '@ramu/shared/needsYou'
import { byUrgency } from '@ramu/shared/needsYouOrder'
import { rowReasons, type NeedsYouReason } from '@ramu/shared/needsYouReasons'
import type { TriageItem } from './needsYouItems'

/** A reason beside what its step acts on. */
export type LineReason =
  | { reason: NeedsYouReason; row: ThreadBriefRow }
  | { reason: NeedsYouReason; item: Extract<TriageItem, { kind: 'held' | 'notice' }> }

/**
 * Everything the thread needs, most urgent first. An open request is left out while its own chip stands in the row
 * above the message box (`asked`). `opened` is the failure the thread was opened with: seeing it took it off the count,
 * and its line stays until the person moves on.
 */
export function lineReasons({
  items,
  host,
  taskId,
  asked,
  opened,
}: {
  items: readonly TriageItem[]
  host: string
  taskId: string
  asked: boolean
  opened: NeedsYouChat | null
}): LineReason[] {
  const listed = items.flatMap((item): LineReason[] => {
    if (item.kind === 'held')
      return item.host === host && item.held.taskId === taskId
        ? [{ reason: { kind: 'held', held: item.held }, item }]
        : []
    if (item.kind === 'notice')
      return item.host === host && item.notice.taskId === taskId
        ? [{ reason: { kind: 'reminder', notice: item.notice }, item }]
        : []
    if (item.kind !== 'row' || isHostRow(item.row)) return []
    if (item.row.chat.computerId !== host || item.row.chat.taskId !== taskId) return []
    const { rest = [], ...row } = item.row
    return [row, ...rest].flatMap((own) => rowReasons(own).map((reason) => ({ reason, row: own })))
  })
  const failure: ThreadBriefRow | null = opened && { kind: 'failure', chat: opened }
  return [
    ...(failure ? rowReasons(failure).map((reason) => ({ reason, row: failure })) : []),
    ...listed.filter(({ reason }) => reason.kind !== 'failure' && !(asked && reason.kind === 'request')),
  ].sort((a, b) => byUrgency(a.reason, b.reason))
}
