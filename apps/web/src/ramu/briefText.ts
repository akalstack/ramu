import type { BriefItem } from '@ramu/shared/morningBrief'
import type { CleanupWeek, HeldThread } from '@ramu/shared/threadCleanup'
import { formatSize } from '@ramu/shared/formatSize'
import type { BriefAccountItem } from '@ramu/shared/briefAccounts'
import { briefAccountWhy as whyIn } from '@ramu/shared/briefAccountText'
import { t } from '../i18n'

/** What a brief row says about its thread: how it finished, or what it waits on. */
export function briefItemDetail(item: BriefItem): string {
  switch (item.kind) {
    case 'finished':
      return t('Finished')
    case 'failed':
      return t('Failed')
    case 'running':
      return t('Running')
    case 'pull-request':
      return t('Pull request')
    case 'waiting':
      switch (item.blocker) {
        case 'approval':
          return t('Needs approval')
        case 'connector':
          return t('Needs sign-in')
        case 'verification-failed':
          return t('Goal check failed')
        case 'goal-blocked':
          return t('Goal blocked')
        case 'turn-limit':
          return t('Goal reached its turn limit')
        case 'goal-paused':
          return t('Goal paused')
        default:
          return t('Has a question')
      }
  }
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
