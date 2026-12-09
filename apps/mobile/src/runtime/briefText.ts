// The morning brief's words, as the desktop's card says them. No React Native in here, so it is unit tested.
import type { CleanupWeek, HeldThread } from '@ramu/shared/threadCleanup'
import { formatSize } from '@ramu/shared/formatSize'
import type { BriefAccountItem } from '@ramu/shared/briefAccounts'
import { briefAccountWhy, senderName } from '@ramu/shared/briefAccountText'

export { briefItemMeta } from '@ramu/shared/briefItemText'

export type Say = (text: string, values?: Record<string, string | number>) => string

/** The week's cleanup as one line, with the low-disk note when the disk made it run sooner. */
export function cleanupLine(week: CleanupWeek, say: Say): string {
  const line = say('Cleaned {0} threads, {1} worktrees, {2}', {
    0: week.archived + week.deleted,
    1: week.worktrees,
    2: formatSize(week.bytes),
  })
  return week.lowDisk ? `${line} · ${say('The disk was low, so cleanup ran sooner.')}` : line
}

/**
 * A mail or meeting row's detail line: why it is there, then who sent it, its account and, with several hosts, its
 * host, as the desktop's row reads.
 */
export function briefAccountMeta(item: BriefAccountItem, now: number, say: Say, hostName?: string): string {
  return [briefAccountWhy(item, now, say), item.kind === 'reply' ? senderName(item.from) : '', item.account, hostName]
    .filter(Boolean)
    .join(' · ')
}

/** Why cleanup held a thread and what it would have done, as the desktop's row says it. */
export function heldDetail(held: HeldThread, say: Say): string {
  return [
    held.reason === 'uncommitted' ? say('Uncommitted changes') : say('Commits not pushed'),
    held.due === 'archive' ? say('Due to be archived') : say('Due to be deleted'),
  ].join(' · ')
}
