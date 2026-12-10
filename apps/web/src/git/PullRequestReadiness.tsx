import type { ReactNode } from 'react'
import { ExternalLink, GitMerge, MessageSquare, RefreshCw, Users } from '@/icons'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import type { StatusKind } from '@ramu/shared/tokens'
import type { PullRequestSummary } from '@ramu/shared/types'
import { pullRequestWaitingLine, type PullRequestNextStep } from '@ramu/shared/pullRequests'
import { YOU_REVIEWED } from '@ramu/shared/pullRequestReadiness'
import { t } from '../i18n'

/** The action each next step offers, with its English copy key; waiting steps offer none and only say why. */
const ACTION: Partial<Record<PullRequestNextStep, string>> = {
  'fix-checks': 'Fix failing checks',
  'resolve-conflicts': 'Resolve conflicts',
  'update-branch': 'Update branch',
  'address-comments': 'Address review comments',
  'mark-ready': 'Ready for review',
  review: 'Review with agent',
}

/** What taking the step does, beside its button, so the one primary action says where it leads. */
const EFFECT: Partial<Record<PullRequestNextStep, string>> = {
  merge: 'Merges it with the choices under Merge below.',
  'fix-checks': 'An agent reads the failing checks and pushes a fix to this branch.',
  'resolve-conflicts': 'The thread working on it merges the base branch in, so you can resolve the conflicts there.',
  'update-branch': 'Merges the base branch into this branch.',
  'address-comments': 'An agent reads the open review threads and pushes the fixes to this branch.',
  'mark-ready': 'Its reviewers are asked once it is ready.',
  review: 'An agent reviews it in a new thread and drafts comments for you to check.',
}

const WAITING: Partial<Record<PullRequestNextStep, string>> = {
  'send-replies': 'Replies are drafted below, waiting for you to check and send them.',
  'wait-checks': 'Waiting for checks to finish.',
  'wait-review': 'Waiting for a review.',
  'wait-agent': 'An agent is working on the feedback.',
}

function Line({
  status,
  children,
  meta,
  action,
}: {
  status: StatusKind
  children: ReactNode
  meta?: ReactNode
  action?: ReactNode
}) {
  return (
    <li className="flex h-7 min-w-0 items-center gap-2.5 text-control">
      <StatusGlyph status={status} size={14} label={null} />
      {/* A long list of reviewers is cut off; the tip gives the whole line while it is. */}
      <span
        className="min-w-0 flex-1 truncate text-muted-foreground"
        title={typeof children === 'string' ? children : undefined}
      >
        {children}
      </span>
      {meta && <span className="flex-none text-caption text-(--text-3) tabular-nums">{meta}</span>}
      {action && <span className="flex flex-none items-center gap-1">{action}</span>}
    </li>
  )
}

const names = (list: string[]) => list.join(', ')

/** The review line: who asked for changes and who approved, else who is still asked, else that it waits. */
function reviewLine(pr: PullRequestSummary): { status: StatusKind; text: string } {
  const approvedBy = pr.approvedBy ?? []
  const approved = approvedBy.length ? t('approved by {0}', { '0': names(approvedBy) }) : ''
  if (pr.reviewDecision === 'changes-requested') {
    const by = pr.changesRequestedBy?.length
      ? t('Changes requested by {0}', { '0': names(pr.changesRequestedBy) })
      : t('Changes requested')
    return { status: 'needs-you', text: [by, approved].filter(Boolean).join(' · ') }
  }
  if (pr.reviewDecision === 'approved')
    return {
      status: 'done',
      text: approvedBy.length ? t('Approved by {0}', { '0': names(approvedBy) }) : t('Approved'),
    }
  if (pr.group !== 'mine' && pr.viewerReview?.current)
    return { status: 'idle', text: t(YOU_REVIEWED[pr.viewerReview.verdict]) }
  // Worded as the stage badge reads, so the pane never says the same wait two ways.
  if (pr.group === 'review') return { status: 'needs-you', text: t('Review requested') }
  const waiting = pr.waiting ? pullRequestWaitingLine(pr.waiting, t) : ''
  return {
    status: 'idle',
    text:
      waiting ||
      (pr.requestedReviewers.length
        ? t('Waiting on review from {0}', { '0': names(pr.requestedReviewers) })
        : t('Waiting on review')),
  }
}

/**
 * Where a pull request stands before anything else, as GitHub's Overview page leads with it: checks, reviews, whether
 * it merges cleanly and what is still unresolved, each with its status glyph, then the one thing to do next as the
 * pane's primary action with what it does beside it.
 */
export function PullRequestReadiness({
  pr,
  openThreads,
  step,
  busy,
  onStep,
  mergeLabel,
  onRerunChecks,
  onViewChecks,
  onRequestReviewers,
  onViewConversations,
}: {
  pr: PullRequestSummary
  openThreads: number
  step: PullRequestNextStep
  busy: boolean
  onStep: (step: PullRequestNextStep) => void
  /** The merge step's button, as the Merge block names it (Merge, Merge when ready, Add to merge queue). */
  mergeLabel: string
  /** Re-runs failed checks on the hosting service when supported. */
  onRerunChecks?: () => void
  /** Opens the service's checks view so CI logs are one click away. */
  onViewChecks?: () => void
  /** Opens the reviewers picker directly when nobody has been asked yet. */
  onRequestReviewers?: () => void
  /** Scrolls straight to the Review threads section when conversations are unresolved. */
  onViewConversations?: () => void
}) {
  if (pr.state !== 'open') return null
  const checks: { status: StatusKind; text: string } =
    pr.checks === 'success'
      ? { status: 'done', text: t('All checks passed') }
      : pr.checks === 'failure'
        ? { status: 'failed', text: t('Checks failing') }
        : pr.checks === 'pending'
          ? { status: 'running', text: t('Checks running') }
          : { status: 'idle', text: t('No checks') }
  const review = reviewLine(pr)
  const approvals =
    pr.waiting && typeof pr.waiting.approvals === 'number' && pr.waiting.approvals > 0 && pr.approvedBy
      ? t('{0} of {1} approvals', {
          '0': pr.approvedBy.length,
          '1': pr.approvedBy.length + pr.waiting.approvals,
        })
      : undefined
  const merge: { status: StatusKind; text: string } | null =
    pr.mergeable === 'conflicts'
      ? { status: 'failed', text: t('Has conflicts with its base branch') }
      : pr.mergeable === 'behind'
        ? { status: 'needs-you', text: t('Behind its base branch') }
        : pr.mergeable === 'blocked'
          ? { status: 'needs-you', text: t('Blocked by the branch rules') }
          : pr.mergeable === 'clean'
            ? { status: 'done', text: t('No conflicts with its base branch') }
            : null
  const action = step === 'merge' ? mergeLabel : ACTION[step] ? t(ACTION[step]) : null
  const effect = EFFECT[step]
  const waiting = WAITING[step]
  const note = action ? effect : waiting
  const needsReviewer =
    !pr.draft &&
    pr.reviewDecision !== 'approved' &&
    !pr.requestedReviewers.length &&
    !(pr.approvedBy?.length ?? 0) &&
    !!onRequestReviewers
  return (
    <section aria-label={t('Readiness')} className="flex flex-col">
      <h3 className="m-0 flex h-6 items-center text-caption font-semibold text-(--text-3)">{t('Readiness')}</h3>
      <ul className="m-0 flex list-none flex-col p-0">
        <Line
          status={checks.status}
          action={
            <>
              {pr.checks === 'failure' && onRerunChecks && (
                <Button variant="ghost" size="xs" disabled={busy} onClick={onRerunChecks}>
                  <RefreshCw size={12} aria-hidden="true" />
                  {t('Re-run')}
                </Button>
              )}
              {(pr.checks === 'failure' || pr.checks === 'pending') && onViewChecks && (
                <Button variant="ghost" size="xs" onClick={onViewChecks}>
                  <ExternalLink size={12} aria-hidden="true" />
                  {t('View checks')}
                </Button>
              )}
            </>
          }
        >
          {checks.text}
        </Line>
        <Line
          status={review.status}
          meta={approvals}
          action={
            needsReviewer ? (
              <Button variant="ghost" size="xs" disabled={busy} onClick={onRequestReviewers}>
                <Users size={12} aria-hidden="true" />
                {t('Request reviewers')}
              </Button>
            ) : undefined
          }
        >
          {review.text}
        </Line>
        {/* Not known yet (the service is still working it out, or does not say): no line rather than an empty one. */}
        {merge && <Line status={merge.status}>{merge.text}</Line>}
        <Line
          status={openThreads ? 'needs-you' : 'done'}
          action={
            openThreads > 0 && onViewConversations ? (
              <Button variant="ghost" size="xs" onClick={onViewConversations}>
                {t('View conversations')}
              </Button>
            ) : undefined
          }
        >
          {openThreads ? t('{0} unresolved conversations', { '0': openThreads }) : t('All conversations resolved')}
        </Line>
      </ul>
      {(action || waiting) && (
        <div className="mt-1.5 flex items-center gap-2.5 border-t border-(--line) pt-2.5">
          {action && (
            <Button size="sm" variant="default" className="flex-none" disabled={busy} onClick={() => onStep(step)}>
              {step === 'merge' && <GitMerge size={13} />}
              {step === 'address-comments' && <MessageSquare size={13} />}
              {action}
            </Button>
          )}
          {note && <span className="min-w-0 text-caption text-(--text-3)">{t(note)}</span>}
        </div>
      )}
    </section>
  )
}
