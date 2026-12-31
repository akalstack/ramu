import type { ForgeService, PullRequestSummary, ReviewVerdict } from './types'
import { supportsPullRequest, VERDICT_CAPABILITY } from './pullRequestSupport'
import { awaitsReview, isApproval, pullRequestStatusOf, type PullRequestNextStep } from './pullRequestState'
import { repliedText, reviewTurn } from './pullRequestAnswers'
import { REVIEW_OPTIONAL } from './mergeWait'
import { pullRequestWaitingLine } from './pullRequests'

export type ReadinessTone = 'ok' | 'warn' | 'bad' | 'muted'

/** One thing an open pull request still waits for, worded for the person looking. */
export interface ReadinessRow {
  key: 'checks' | 'review' | 'merge' | 'conversations'
  tone: ReadinessTone
  text: string
}

/** What stands between an open pull request and merging, and what no longer does. */
export interface PullRequestReadiness {
  /** Shown in full, what is broken first. */
  open: ReadinessRow[]
  /** Short words for one line, such as "Checks passed · Approved by ana · No conflicts". */
  settled: string[]
}

/** The person reviewed it and it is still not decided. Only an approval or requested changes decide on the service. */
const YOU_REVIEWED: Record<ReviewVerdict, string> = {
  comment: 'You reviewed with comments · still needs an approval',
  approve: 'You approved · still needs another approval',
  'approve-with-suggestions': 'You approved with suggestions · still needs another approval',
  'request-changes': 'You requested changes',
  reject: 'You voted to reject',
}

const TONE_ORDER: readonly ReadinessTone[] = ['bad', 'warn', 'muted', 'ok']

type Translate = (key: string, values?: Record<string, string | number>) => string

/** The review line: who asked for changes and who approved, else who is still asked, else that none is needed. */
function reviewReadiness(pr: PullRequestSummary, t: Translate, optional: boolean): ReadinessRow {
  const row = (tone: ReadinessTone, text: string): ReadinessRow => ({ key: 'review', tone, text })
  const names = (list: string[]) => list.join(', ')
  const approvedBy = pr.approvedBy ?? []
  const mine = pr.group === 'mine'
  if (pr.reviewDecision === 'changes-requested') {
    const by = pr.changesRequestedBy?.length
      ? t('Changes requested by {0}', { 0: names(pr.changesRequestedBy) })
      : t('Changes requested')
    const approved = approvedBy.length ? t('approved by {0}', { 0: names(approvedBy) }) : ''
    const { waitingOn } = reviewTurn(pr)
    if (waitingOn && mine) {
      const { label, values } = repliedText(waitingOn)
      // Answering does not lift the request: only the reviewer does, so what still holds is said beside it.
      const held =
        pr.mergeable === 'blocked' ? 'requested changes still hold the merge' : 'requested changes still stand'
      return row('muted', [t(label, values), t(held), approved].filter(Boolean).join(' · '))
    }
    if (waitingOn) return row('muted', [by, t('its author replied'), approved].filter(Boolean).join(' · '))
    return row(mine ? 'warn' : 'muted', [by, approved].filter(Boolean).join(' · '))
  }
  if (pullRequestStatusOf({ pr, stage: 'review-required' }).key === 'needs-review')
    return row('warn', t('Review requested'))
  const waits = awaitsReview(pr)
  if (!mine && pr.viewerReview?.current && (waits || !isApproval(pr.viewerReview.verdict)))
    return row('muted', t(YOU_REVIEWED[pr.viewerReview.verdict]))
  if (waits) {
    // Conversations have their own row, so they are not said here a second time.
    const line = pr.waiting ? pullRequestWaitingLine({ ...pr.waiting, conversations: 0 }, t) : ''
    const asked = pr.requestedReviewers.length
      ? t('Waiting on review from {0}', { 0: names(pr.requestedReviewers) })
      : t('Waiting on review')
    const wait = line ? line[0]!.toUpperCase() + line.slice(1) : asked
    return row('muted', optional ? `${wait} · ${t(REVIEW_OPTIONAL)}` : wait)
  }
  if (approvedBy.length) return row('ok', t('Approved by {0}', { 0: names(approvedBy) }))
  return row('ok', pr.reviewDecision === 'approved' ? t('Approved') : t('No review required'))
}

/**
 * Where an open pull request stands: only what still holds it is a row of its own, and everything already in place
 * folds into one line. Both apps draw this, so neither says a wait the other does not. `reviewOptional` is what the
 * service said of its rules, false when it did not.
 */
export function pullRequestReadiness(
  pr: PullRequestSummary,
  openThreads: number,
  t: Translate,
  reviewOptional = false,
): PullRequestReadiness {
  const mine = pr.group === 'mine'
  const rows: ReadinessRow[] = [
    pr.checksCancelled
      ? { key: 'checks', tone: 'muted', text: t('Checks cancelled') }
      : pr.checks === 'failure'
        ? { key: 'checks', tone: 'bad', text: t('Checks failed') }
        : pr.checks === 'pending'
          ? { key: 'checks', tone: 'muted', text: t('Checks running') }
          : { key: 'checks', tone: 'ok', text: pr.checks ? t('Checks passed') : t('No checks') },
    reviewReadiness(pr, t, reviewOptional),
  ]
  if (pr.mergeable === 'conflicts')
    rows.push({ key: 'merge', tone: 'bad', text: t('Has conflicts with its base branch') })
  else if (pr.mergeable === 'behind')
    rows.push({ key: 'merge', tone: mine ? 'warn' : 'muted', text: t('Behind its base branch') })
  else if (pr.mergeable === 'clean') rows.push({ key: 'merge', tone: 'ok', text: t('No conflicts') })
  if (openThreads) {
    const turn = reviewTurn({ ...pr, openThreads })
    rows.push({
      key: 'conversations',
      tone: mine && turn.left ? 'warn' : 'muted',
      text:
        turn.left && turn.left < openThreads
          ? t('{0} of {1} open conversations left to answer', { 0: turn.left, 1: openThreads })
          : !turn.left && turn.waitingOn
            ? openThreads === 1
              ? t('1 open conversation, answered')
              : t('{0} open conversations, all answered', { 0: openThreads })
            : openThreads === 1
              ? t('1 unresolved conversation')
              : t('{0} unresolved conversations', { 0: openThreads }),
    })
  } else rows.push({ key: 'conversations', tone: 'ok', text: t('No open conversations') })
  const open = rows.filter((row) => row.tone !== 'ok')
  // A service says "blocked" while checks or review hold it too, so it is news only when nothing else explains it.
  if (pr.mergeable === 'blocked' && !open.length)
    open.push({ key: 'merge', tone: 'muted', text: t('Blocked by the branch rules') })
  return {
    open: open.sort((a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone)),
    settled: rows.filter((row) => row.tone === 'ok').map((row) => row.text),
  }
}

/** The action each next step offers, as an English copy key; waiting steps offer none. */
export const READINESS_ACTION: Partial<Record<PullRequestNextStep, string>> = {
  merge: 'Merge…',
  'fix-checks': 'Fix failing checks',
  'resolve-conflicts': 'Resolve conflicts',
  'update-branch': 'Update branch',
  'address-comments': 'Address review comments',
  'mark-ready': 'Ready for review',
  review: 'Review with agent',
}

/**
 * Said before a review in a repository new to the host. It starts at Allow edits whatever the default, since the agent
 * may try the checks of code nobody here has looked at.
 */
export const OUTSIDE_REVIEW_NOTE =
  'The agent reviews it in its own worktree with Allow edits, so it asks before running commands where the provider supports it. Nothing is posted until you send the review.'

/**
 * The reviewers to offer asking again once the author has answered everything: those not asked already, on a service
 * whose API asks a second time. Nothing is sent until the person chooses it.
 */
export function reviewersToAskAgain(service: ForgeService, pr: PullRequestSummary): string[] {
  if (pr.state !== 'open' || pr.group !== 'mine' || !supportsPullRequest(service, 're-request-review')) return []
  // Azure DevOps lists its reviewers whether or not they answered; asking one again clears their vote.
  const asked = service === 'azure' ? [] : pr.requestedReviewers.map((name) => name.toLowerCase())
  return (reviewTurn(pr).waitingOn ?? []).filter((name) => !asked.includes(name.toLowerCase()))
}

/** What a waiting step says instead of offering an action. */
const READINESS_WAITING: Partial<Record<PullRequestNextStep, string>> = {
  'send-replies': 'Replies are drafted below, waiting for you to check and send them.',
  'wait-checks': 'Waiting for checks to finish.',
  'wait-review': 'Waiting for a review.',
  'wait-author': 'Waiting for its author.',
  'wait-agent': 'An agent is working on the feedback.',
}

/** What a waiting step says under the rows; nothing where one of them already says that very wait. */
export function readinessWaiting(step: PullRequestNextStep, open: readonly ReadinessRow[]): string | undefined {
  const said = step === 'wait-review' ? 'review' : step === 'wait-checks' ? 'checks' : null
  return open.some((row) => row.key === said) ? undefined : READINESS_WAITING[step]
}

/**
 * The next step a pull request offers here. A repository in no project has no checkout, so there is no thread to fix,
 * resolve or review in: those steps wait until it is cloned as a project.
 */
export function readinessStep(suggested: PullRequestNextStep, outside: boolean): PullRequestNextStep {
  return outside &&
    (suggested === 'review' ||
      suggested === 'fix-checks' ||
      suggested === 'address-comments' ||
      suggested === 'resolve-conflicts')
    ? 'none'
    : suggested
}

/** The verdicts the person's review can give: only a comment on their own pull request, and what the service has. */
export function reviewVerdicts(service: ForgeService, own: boolean): ReviewVerdict[] {
  if (own) return ['comment']
  return [
    'comment',
    ...(['approve', 'approve-with-suggestions', 'request-changes', 'reject'] as const).filter((verdict) =>
      supportsPullRequest(service, VERDICT_CAPABILITY[verdict]),
    ),
  ]
}

/**
 * Whether a review needs a summary or a line comment before it can go. A plain comment review has nothing else to
 * send anywhere, and GitHub refuses a request for changes without one; Bitbucket and Azure DevOps record a change
 * request as a status of its own, and an approval may say nothing on any service.
 */
export function reviewNeedsWords(service: ForgeService, verdict: ReviewVerdict): boolean {
  return verdict === 'comment' || (verdict === 'request-changes' && service === 'github')
}
