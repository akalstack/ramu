import type { BriefItem } from '@ramu/shared/morningBrief'
import type { CleanupWeek, HeldThread } from '@ramu/shared/threadCleanup'
import { formatSize } from '@ramu/shared/formatSize'
import { daysAgo, type BriefAccountItem } from '@ramu/shared/briefAccounts'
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

/** How long ago, in days, as the brief says it: today, yesterday, or a number of days. */
function ageText(at: number, now: number): string {
  const days = daysAgo(at, now)
  return days === 0 ? t('today') : days === 1 ? t('yesterday') : t('{0} days ago', { 0: days })
}

/** Why the brief flagged a mail or meeting row, in one short line. */
export function briefAccountWhy(item: BriefAccountItem, now: number): string {
  if (item.kind === 'meeting')
    return item.reason === 'conflict'
      ? t('Overlaps {0}', { 0: item.overlaps ?? '' })
      : t(item.people === 1 ? '1 other person, no agenda yet' : '{0} people, no agenda yet', { 0: item.people })
  const age = ageText(item.at, now)
  switch (item.reason) {
    case 'request':
      return t('You were asked to do something {0}', { 0: age })
    case 'decision':
      return t('You were asked to decide {0}', { 0: age })
    default:
      return t('You were asked a question {0}', { 0: age })
  }
}

/** The sender's name, or their address when the message gives no name. */
export function senderName(from: string): string {
  const name = from
    .replace(/<[^>]*>/, '')
    .replace(/"/g, '')
    .trim()
  return name || from
}
