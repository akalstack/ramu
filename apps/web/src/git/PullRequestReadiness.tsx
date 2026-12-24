import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, ExternalLink, MessageSquare, RefreshCw, Users } from '@/icons'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import type { StatusKind } from '@ramu/shared/tokens'
import type { ChecksRerun, PullRequestSummary } from '@ramu/shared/types'
import type { PullRequestNextStep } from '@ramu/shared/pullRequestState'
import {
  READINESS_ACTION,
  READINESS_WAITING,
  pullRequestReadiness,
  type ReadinessRow,
} from '@ramu/shared/pullRequestReadiness'
import { t } from '../i18n'

/** What taking the step does, beside its button, so the one primary action says where it leads. */
const EFFECT: Partial<Record<PullRequestNextStep, string>> = {
  'fix-checks': 'An agent reads the failing checks and pushes a fix to this branch.',
  'resolve-conflicts': 'The thread working on it merges the base branch in, so you can resolve the conflicts there.',
  'update-branch': 'Merges the base branch into this branch.',
  'address-comments': 'An agent reads the open review threads and pushes the fixes to this branch.',
  'mark-ready': 'Its reviewers are asked once it is ready.',
  review: 'An agent reviews it in a new thread and drafts comments for you to check.',
}

const glyphOf = (row: ReadinessRow, running: boolean): StatusKind =>
  running ? 'running' : row.tone === 'bad' ? 'failed' : row.tone === 'warn' ? 'needs-you' : 'idle'

function Line({
  status,
  children,
  meta,
  action,
}: {
  status: StatusKind
  children: string
  meta?: ReactNode
  action?: ReactNode
}) {
  return (
    <li className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2.5 text-control">
      <StatusGlyph status={status} size={14} label={null} />
      {/* A long list of reviewers is cut off; the tip gives the whole line while it is. */}
      <span className="min-w-24 flex-1 truncate text-foreground" title={children}>
        {children}
      </span>
      {meta && <span className="flex-none text-caption text-(--text-3) tabular-nums">{meta}</span>}
      {action && <span className="ml-auto flex flex-none items-center gap-1">{action}</span>}
    </li>
  )
}

/**
 * Where an open pull request stands and what to do about it, in one place: what still holds it in full, everything
 * already in place on one line, then the one next step. Merging is that step once nothing holds it, with its choices
 * beside the button; while something else comes first the same choices wait behind Merge options.
 */
export function PullRequestReadiness({
  pr,
  openThreads,
  step,
  busy,
  onStep,
  merge,
  notice,
  onRerunChecks,
  rerun,
  onCancelRerun,
  onViewChecks,
  onRequestReviewers,
  askAgain = [],
  onAskAgain,
  onViewConversations,
}: {
  pr: PullRequestSummary
  openThreads: number
  step: PullRequestNextStep
  busy: boolean
  onStep: (step: PullRequestNextStep) => void
  /** Draws how it merges, with its button as strong as asked; absent while it cannot be merged from here. */
  merge?: (button: 'default' | 'outline') => ReactNode
  /** A merge the host already holds, in place of the choices. */
  notice?: ReactNode
  /** Re-runs failed checks on the hosting service when supported. */
  onRerunChecks?: () => void
  /** A re-run waiting for its run to end, or why it stopped. */
  rerun?: ChecksRerun | null
  onCancelRerun?: () => void
  /** Opens the service's checks view so CI logs are one click away. */
  onViewChecks?: () => void
  /** Opens the reviewers picker directly when nobody has been asked yet. */
  onRequestReviewers?: () => void
  /** Reviewers who were answered and can be asked to look again. */
  askAgain?: readonly string[]
  onAskAgain?: () => void
  /** Scrolls straight to the Review threads section when conversations are unresolved. */
  onViewConversations?: () => void
}) {
  const [mergeOpen, setMergeOpen] = useState(false)
  if (pr.state !== 'open') return null
  const { open, settled } = pullRequestReadiness(pr, openThreads, t)
  const approvals =
    pr.waiting && typeof pr.waiting.approvals === 'number' && pr.waiting.approvals > 0 && pr.approvedBy
      ? t('{0} of {1} approvals', {
          '0': pr.approvedBy.length,
          '1': pr.approvedBy.length + pr.waiting.approvals,
        })
      : undefined
  const action = step === 'merge' ? undefined : READINESS_ACTION[step]
  const waiting = READINESS_WAITING[step]
  const note = action ? EFFECT[step] : waiting
  const nobodyAsked =
    !pr.draft && !pr.requestedReviewers.length && !pr.approvedBy?.length && pr.reviewDecision !== 'changes-requested'
  const actionOf = (row: ReadinessRow): ReactNode => {
    if (row.key === 'checks')
      return (
        <>
          {rerun?.state === 'waiting' && onCancelRerun && (
            <Button variant="ghost" size="xs" disabled={busy} onClick={onCancelRerun}>
              {t('Cancel re-run')}
            </Button>
          )}
          {pr.checks === 'failure' && rerun?.state !== 'waiting' && onRerunChecks && (
            <Button variant="ghost" size="xs" disabled={busy} onClick={onRerunChecks}>
              <RefreshCw size={12} aria-hidden="true" />
              {t('Re-run')}
            </Button>
          )}
          {onViewChecks && (
            <Button variant="ghost" size="xs" onClick={onViewChecks}>
              <ExternalLink size={12} aria-hidden="true" />
              {t('View checks')}
            </Button>
          )}
        </>
      )
    if (row.key === 'review' && nobodyAsked && onRequestReviewers)
      return (
        <Button variant="ghost" size="xs" disabled={busy} onClick={onRequestReviewers}>
          <Users size={12} aria-hidden="true" />
          {t('Request reviewers')}
        </Button>
      )
    if (row.key === 'review' && askAgain.length > 0 && onAskAgain)
      return (
        <Button
          variant="ghost"
          size="xs"
          disabled={busy}
          title={t('Ask {0} to review again', { '0': askAgain.join(', ') })}
          onClick={onAskAgain}
        >
          <Users size={12} aria-hidden="true" />
          {t('Ask to review again')}
        </Button>
      )
    if (row.key === 'conversations' && onViewConversations)
      return (
        <Button variant="ghost" size="xs" onClick={onViewConversations}>
          {t('View conversations')}
        </Button>
      )
    return undefined
  }
  // The choices show on their own where merging is the step, or where nothing else is: leaving it to merge once its
  // checks pass is then the useful thing left to do.
  const leads = step === 'merge'
  const choices = merge && !notice && (!action || mergeOpen) ? merge(leads ? 'default' : 'outline') : null
  return (
    <section
      aria-label={t('Readiness')}
      className="flex flex-col gap-2.5 rounded-(--radius-m) bg-card px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]"
    >
      <ul className="m-0 flex list-none flex-col p-0">
        {open.map((row) => (
          <Line
            key={row.key}
            status={glyphOf(row, row.key === 'checks' && pr.checks === 'pending')}
            meta={row.key === 'review' ? approvals : undefined}
            action={actionOf(row)}
          >
            {row.text}
          </Line>
        ))}
        {settled.length > 0 && (
          <li className="flex min-h-7 min-w-0 items-start gap-2.5 py-1 text-caption text-muted-foreground">
            <span className="mt-px flex-none">
              <StatusGlyph status="done" size={14} label={null} />
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{settled.join(' · ')}</span>
          </li>
        )}
      </ul>
      {rerun && (
        <p role="status" className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">
          {t(rerun.note.text, rerun.note.values)}
          {rerun.state === 'waiting' && ` ${t('Keep this computer on until then.')}`}
        </p>
      )}
      {notice}
      {(action || note) && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-(--line) pt-2.5">
          {action && (
            <Button variant="default" className="flex-none" disabled={busy} onClick={() => onStep(step)}>
              {step === 'address-comments' && <MessageSquare size={13} />}
              {t(action)}
            </Button>
          )}
          {note && <span className="min-w-0 flex-1 basis-48 text-caption text-(--text-3)">{t(note)}</span>}
          {action && merge && !notice && (
            <Button
              variant="ghost"
              className="flex-none"
              aria-expanded={mergeOpen}
              onClick={() => setMergeOpen(!mergeOpen)}
            >
              {t('Merge options')}
              {mergeOpen ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
            </Button>
          )}
        </div>
      )}
      {choices && <div className="border-t border-(--line) pt-2.5">{choices}</div>}
    </section>
  )
}
