import type { CleanupWeek, HeldThread } from '@ramu/shared/threadCleanup'
import { formatSize } from '@ramu/shared/formatSize'
import type { BriefAccountItem } from '@ramu/shared/briefAccounts'
import { briefAccountWhy as whyIn } from '@ramu/shared/briefAccountText'
import type { BriefItem } from '@ramu/shared/morningBrief'
import { briefItemMeta as metaIn } from '@ramu/shared/briefItemText'
import { t } from '../i18n'

/** A brief row's detail line: project, host when there are several, then its outcome or what it waits on. */
export function briefItemMeta(item: BriefItem, hostName?: string): string {
  return metaIn(item, t, hostName)
}

/** The week's cleanup as one line, with the low-disk note when the disk made it run sooner. */
export function cleanupLine(week: CleanupWeek): string {
  const line = t('Cleaned {0} threads, {1} worktrees, {2}', {
    0: week.archived + week.deleted,
    1: week.worktrees,
    2: formatSize(week.bytes),
  })
  return week.lowDisk ? `${line} · ${t('The disk was low, so cleanup ran sooner.')}` : line
}

/** Why cleanup held a thread and what it would have done. */
export function heldDetail(held: HeldThread): string {
  return [
    held.reason === 'uncommitted' ? t('Uncommitted changes') : t('Commits not pushed'),
    held.due === 'archive' ? t('Due to be archived') : t('Due to be deleted'),
  ].join(' · ')
}

/** Why the brief flagged a mail or meeting row, in one short line. */
export function briefAccountWhy(item: BriefAccountItem, now: number): string {
  return whyIn(item, now, t)
}
