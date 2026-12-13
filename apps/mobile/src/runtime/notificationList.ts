// More → Notifications: the notices each host keeps, worded and acted on as the desktop's notification list does.
// No React Native in here, so it is unit tested.
import { noticeAction, type NeedsYouNotice } from '@ramu/shared/chat/notices'
import { DEFAULT_NOTIFICATION_PREFERENCES, needsYouNoticeKind, type NoticeKind } from '@ramu/shared/chat/noticeRouting'
import { pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { providerName } from '@ramu/shared/providers/providers'
import { routineReminder } from '@ramu/shared/reminders'
import type { AppPreferences, RepositoryPullRequests } from '@ramu/shared/types'

type Say = (text: string, values?: Record<string, string | number>) => string

/** What a notice opens: its pull request, Usage, Models settings, its artifact, its thread, or the routine a reminder came from. */
export type NoticeTarget =
  | { kind: 'pull-request'; url: string }
  | { kind: 'usage' }
  | { kind: 'models' }
  | { kind: 'artifact'; artifactId: string }
  | { kind: 'thread'; taskId: string }
  | { kind: 'routine'; routineId: string }

export function noticeTarget(notice: NeedsYouNotice): NoticeTarget | null {
  if (!notice.taskId && notice.url) return { kind: 'pull-request', url: notice.url }
  if (notice.kind === 'usage') return { kind: 'usage' }
  if (notice.kind === 'model') return { kind: 'models' }
  if (notice.kind === 'artifact' && notice.artifactId) return { kind: 'artifact', artifactId: notice.artifactId }
  if (notice.taskId) return { kind: 'thread', taskId: notice.taskId }
  return notice.kind === 'reminder' && notice.routineId ? { kind: 'routine', routineId: notice.routineId } : null
}

export interface NotificationRow {
  /** Unique across hosts. */
  key: string
  host: string
  notice: NeedsYouNotice
  title: string
  /** The second line, or empty when the title says it all. */
  detail: string
  mark: 'question' | 'reminder' | 'model' | 'error' | 'success' | 'info'
  target: NoticeTarget | null
  /** What opening it is called, as an English copy key. */
  openLabel: string
  /** **Fix it** asks a thread to fix a failing check or a live app that is down. */
  fix: boolean
  /** A routine's reminder, which offers **Done** and **Snooze 1 hour**. */
  reminder: boolean
  /** The kind **Don't tell me about this** mutes, or null for what cannot be muted from here. */
  mutes: NoticeKind | null
}

function row(host: string, notice: NeedsYouNotice, say: Say): NotificationRow {
  const target = noticeTarget(notice)
  const pullRequest = target?.kind === 'pull-request'
  const action = noticeAction(notice)
  const reminder = routineReminder(notice)
  return {
    key: `${host}:${notice.id}`,
    host,
    notice,
    title:
      notice.kind === 'model'
        ? say('New model: {0}', { 0: notice.title })
        : !pullRequest
          ? notice.title
          : say(notice.kind === 'check' ? 'Checks failed: {0}' : 'Review requested: {0}', { 0: notice.title }),
    detail:
      notice.kind === 'model'
        ? notice.provider
          ? say('{0} offers it now. It is tagged New in the model list.', { 0: providerName(notice.provider) })
          : notice.body
        : pullRequest || notice.body === notice.title
          ? ''
          : notice.body,
    mark:
      notice.kind === 'failed' || notice.kind === 'check' || notice.kind === 'incident'
        ? 'error'
        : notice.kind === 'done'
          ? 'success'
          : notice.kind === 'input'
            ? 'question'
            : notice.kind === 'reminder'
              ? 'reminder'
              : notice.kind === 'model'
                ? 'model'
                : 'info',
    target,
    openLabel:
      action === 'usage'
        ? 'Open Usage'
        : notice.kind === 'model'
          ? 'Open Models'
          : pullRequest
            ? 'Open pull request'
            : notice.kind === 'reminder' || notice.kind === 'artifact'
              ? 'Open'
              : 'Open thread',
    fix: action === 'fix',
    reminder,
    mutes: reminder ? null : needsYouNoticeKind(notice.kind),
  }
}

/** Every paired host's notices as one list, newest first. */
export function notificationRows(
  notices: Readonly<Record<string, readonly NeedsYouNotice[] | undefined>>,
  hosts: readonly string[],
  say: Say,
): NotificationRow[] {
  return hosts
    .flatMap((host) => (notices[host] ?? []).map((notice) => row(host, notice, say)))
    .sort((a, b) => b.notice.at - a.notice.at)
}

/** How many notices the paired hosts keep, for More's row. */
export const notificationCount = (
  notices: Readonly<Record<string, readonly NeedsYouNotice[] | undefined>>,
  hosts: readonly string[],
): number => hosts.reduce((count, host) => count + (notices[host]?.length ?? 0), 0)

/**
 * A host's saved preferences with one kind of notice muted or not, or null when they already say so. The host that
 * raised a notice decides where its kind goes, so muting is saved there.
 */
export function withNoticeKindMuted(saved: AppPreferences, kind: NoticeKind, muted: boolean): AppPreferences | null {
  const current = { ...DEFAULT_NOTIFICATION_PREFERENCES, ...saved.notifications }
  if (current.muted.includes(kind) === muted) return null
  const next = muted ? [...current.muted, kind] : current.muted.filter((entry) => entry !== kind)
  return { ...saved, notifications: { ...current, muted: next } }
}

export type PullRequestPlace = { computer: string; project: string; repoId: string; url: string }

/** Where a host lists the pull request a link names, for Ramu's own view of it; null when it lists none. */
export function pullRequestPlace(
  repositories: readonly RepositoryPullRequests[] | null | undefined,
  computer: string,
  url: string,
): PullRequestPlace | null {
  const key = pullRequestLinkKey(url)
  if (!key) return null
  for (const repo of repositories ?? []) {
    const found = repo.pullRequests.find((pr) => pullRequestLinkKey(pr.url) === key)
    if (found) return { computer, project: repo.projectId, repoId: repo.repoId, url: found.url }
  }
  return null
}
