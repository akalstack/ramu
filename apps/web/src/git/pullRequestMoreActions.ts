import type { PullRequestPickerKind } from '@ramu/shared/pullRequestPickers'
import { canWithdrawReview, supportsPullRequest, withdrawReviewLabel } from '@ramu/shared/pullRequestSupport'
import type { ForgeService, PullRequestCapability, PullRequestSummary } from '@ramu/shared/types'
import type { MenuEntry } from '../Menu'
import { t } from '../i18n'

/** What the menu can do, left out where it does not apply or where the page already offers it as its main action. */
interface MoreActionHandlers {
  onRefresh: () => void
  onCopyLink: () => void
  onPeople: (kind: PullRequestPickerKind) => void
  onDraft: () => void
  onRerun?: () => void
  onWithdraw: () => void
  onClose: () => void
  /** An agent reviews it in a new thread. */
  onReview?: () => void
  /** Hands the open conversations to an agent once more, though all are answered. */
  onAddress?: () => void
  /** Marks a draft ready for review. */
  onReady?: () => void
  /** Merges the base branch in, or starts resolving the conflicts that would cause. */
  onUpdate?: () => void
  onRevert?: () => void
  onReopen?: () => void
  /** Shows it on the Pull requests page, where it is not there already. */
  onOpenPage?: () => void
}

const PEOPLE: [PullRequestPickerKind, string][] = [
  ['reviewers', 'Reviewers…'],
  ['labels', 'Labels…'],
  ['assignees', 'Assignees…'],
  ['milestone', 'Milestone…'],
]

/**
 * Everything about a pull request besides its one main action, offered only where it applies and its service has it, in
 * the service's own words. Working on it comes first, then how it is filed, then the page itself; closing ends the menu,
 * set apart and marked, so it is never taken for one of the edits above it.
 */
export function moreActions({
  service,
  pr,
  on,
}: {
  service: ForgeService
  pr: PullRequestSummary
  on: MoreActionHandlers
}): MenuEntry[] {
  const open = pr.state === 'open'
  const review = pr.viewerReview
  const entry = (key: string, label: string, onSelect: (() => void) | undefined, when = true): MenuEntry[] =>
    onSelect && when ? [{ key, label: t(label), onSelect }] : []
  const work = [
    ...entry('review', 'Review with agent', on.onReview, open),
    ...entry('address', 'Address review comments again', on.onAddress, open),
    ...entry('ready', 'Ready for review', on.onReady, open && pr.draft),
    ...entry(
      'update',
      pr.mergeable === 'conflicts' ? 'Resolve conflicts' : 'Update branch',
      on.onUpdate,
      open && (pr.mergeable === 'conflicts' || pr.mergeable === 'behind'),
    ),
    ...entry('rerun', 'Re-run failed checks', on.onRerun, open && pr.checks === 'failure' && has('rerun-checks')),
    ...(open && review && canWithdrawReview(service, pr.group === 'mine', review)
      ? entry('withdraw', withdrawReviewLabel(service, review.verdict), on.onWithdraw)
      : []),
    ...entry('draft', 'Back to draft', on.onDraft, open && !pr.draft && has('draft')),
    ...entry('revert', 'Revert', on.onRevert, pr.state === 'merged'),
    ...entry('reopen', 'Reopen', on.onReopen, pr.state === 'closed'),
  ]
  const people = PEOPLE.flatMap(([kind, label]) => entry(kind, label, () => on.onPeople(kind), open && has(kind)))
  const page = [
    ...entry('open-page', 'Open in Pull requests', on.onOpenPage),
    ...entry('copy-link', 'Copy link', on.onCopyLink),
    ...entry('refresh', 'Refresh', on.onRefresh),
  ]
  const close: MenuEntry[] = open
    ? [{ key: 'close', label: t('Close pull request'), danger: true, onSelect: on.onClose }]
    : []
  return [work, people, page, close]
    .filter((section) => section.length > 0)
    .flatMap((section, index) =>
      index ? [{ key: `separator-${index}`, separator: true as const }, ...section] : section,
    )

  function has(capability: PullRequestCapability) {
    return supportsPullRequest(service, capability)
  }
}
