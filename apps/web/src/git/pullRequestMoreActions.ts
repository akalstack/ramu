import type { PullRequestPickerKind } from '@ramu/shared/pullRequestPickers'
import { canWithdrawReview, supportsPullRequest, withdrawReviewLabel } from '@ramu/shared/pullRequestSupport'
import type { ForgeService, PullRequestSummary } from '@ramu/shared/types'
import type { MenuEntry } from '../Menu'
import { t } from '../i18n'

/** A pull request's rarer actions, offered only where its service has them, in the service's own words. */
export function moreActions({
  service,
  pr,
  onDraft,
  onRerun,
  onWithdraw,
  onClose,
  onPeople,
}: {
  service: ForgeService
  pr: PullRequestSummary
  onDraft: () => void
  onRerun: () => void
  onWithdraw: () => void
  onClose: () => void
  onPeople: (kind: PullRequestPickerKind) => void
}): MenuEntry[] {
  const review = pr.viewerReview
  // Closing ends the menu, set apart and marked, so it is never taken for one of the edits above it.
  return [
    ...(supportsPullRequest(service, 'reviewers')
      ? [{ key: 'reviewers', label: t('Reviewers…'), onSelect: () => onPeople('reviewers') }]
      : []),
    ...(supportsPullRequest(service, 'labels')
      ? [{ key: 'labels', label: t('Labels…'), onSelect: () => onPeople('labels') }]
      : []),
    ...(supportsPullRequest(service, 'assignees')
      ? [{ key: 'assignees', label: t('Assignees…'), onSelect: () => onPeople('assignees') }]
      : []),
    ...(supportsPullRequest(service, 'milestone')
      ? [{ key: 'milestone', label: t('Milestone…'), onSelect: () => onPeople('milestone') }]
      : []),
    ...(review && canWithdrawReview(service, pr.group === 'mine', review)
      ? [{ key: 'withdraw', label: t(withdrawReviewLabel(service, review.verdict)), onSelect: onWithdraw }]
      : []),
    ...(supportsPullRequest(service, 'rerun-checks') && pr.checks === 'failure'
      ? [{ key: 'rerun', label: t('Re-run failed checks'), onSelect: onRerun }]
      : []),
    ...(supportsPullRequest(service, 'draft') && !pr.draft
      ? [{ key: 'draft', label: t('Back to draft'), onSelect: onDraft }]
      : []),
    { key: 'close-separator', separator: true },
    { key: 'close', label: t('Close pull request'), danger: true, onSelect: onClose },
  ]
}
