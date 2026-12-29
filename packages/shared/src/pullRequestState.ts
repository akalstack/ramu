import type {
  PullRequestCounts,
  PullRequestGlanceGroup,
  PullRequestReviewStage,
  PullRequestStage,
  PullRequestSummary,
  ReviewVerdict,
  TaskPullRequest,
  TaskPullRequestOther,
} from './types'
import { repliedText, reviewTurn } from './pullRequestAnswers'
import {
  holdsForReviewers,
  PULL_REQUEST_REVIEW_STAGE_LABEL,
  PULL_REQUEST_REVIEW_STAGE_TONE,
  pullRequestReviewFollowUp,
  pullRequestStageDetail,
  type PullRequestRow,
  type PullRequestTone,
} from './pullRequests'

/**
 * The one mark each badge is drawn with, named so both apps pick their own icon for it. A mark always comes with the
 * badge's words, so no state is told by colour alone.
 */
export type PullRequestStateIcon =
  | 'open'
  | 'draft'
  | 'merged'
  | 'closed'
  | 'reply'
  | 'agent'
  | 'eye'
  | 'comment'
  | 'approved'
  | 'updated'
  | 'running'
  | 'failed'
  | 'conflict'
  | 'behind'
  | 'ready'
  | 'blocked'
  | 'queued'
  | 'auto'

/**
 * The one status a pull request has: what has to happen next. Anything else true of it (its approvals, passed checks,
 * open conversations) is told by the readiness section of its page, not by a second badge.
 */
export type PullRequestStatusKey =
  | 'needs-review'
  | 'replies-ready'
  | 'conflicts'
  | 'checks-failed'
  | 'needs-changes'
  | 'ready'
  | 'waiting'
  | 'draft'
  | 'merged'
  | 'closed'

/**
 * Colour follows the status alone, so it means one thing everywhere: red is broken, amber is the person's move, green
 * can merge, violet is merged, and grey waits on someone else or on nothing.
 */
export const PULL_REQUEST_STATUS_TONE: Record<PullRequestStatusKey, PullRequestTone> = {
  'needs-review': 'warn',
  'replies-ready': 'warn',
  conflicts: 'bad',
  'checks-failed': 'bad',
  'needs-changes': 'warn',
  ready: 'ok',
  waiting: 'muted',
  draft: 'muted',
  merged: 'accent',
  closed: 'muted',
}

/** Why a pull request has its status, which the badge words. Each cause belongs to one status. */
type PullRequestCause =
  | 'draft'
  | 'open'
  | 'merged'
  | 'closed'
  | 'replies-ready'
  | 'agent-working'
  | 'review-waiting'
  | 'replied'
  | 'review-requested'
  | 'changes-requested'
  | 'conversations'
  | 'waiting-on-author'
  | 're-review-requested'
  | 'new-commits'
  | 'new-replies'
  | 'checks-running'
  | 'checks-failed'
  | 'checks-cancelled'
  | 'conflicts'
  | 'behind'
  | 'ready'
  | 'blocked'
  | 'queued'
  | 'auto-merge'
  | 'stacked'

export type PullRequestBadgeKey = PullRequestCause | `review:${PullRequestReviewStage}`

/** What a surface needs to draw one badge, the same on the desktop and the phone. */
export interface PullRequestBadge {
  key: PullRequestBadgeKey
  /** English source string for `t()`; `values` fill its placeholders. */
  label: string
  values?: Record<string, string | number>
  icon: PullRequestStateIcon
  /** The theme role it is drawn in. */
  tone: PullRequestTone
  /** Checks or an agent are running now, so the mark moves. */
  running: boolean
}

/** Every cause's status, words and mark: the table both apps and every surface read. */
export const PULL_REQUEST_BADGE: Record<
  PullRequestCause,
  { status: PullRequestStatusKey; label: string; icon: PullRequestStateIcon }
> = {
  'replies-ready': { status: 'replies-ready', label: 'Replies ready', icon: 'reply' },
  conflicts: { status: 'conflicts', label: 'Has conflicts', icon: 'conflict' },
  'checks-failed': { status: 'checks-failed', label: 'Checks failed', icon: 'failed' },
  'changes-requested': { status: 'needs-changes', label: 'Changes requested', icon: 'comment' },
  conversations: { status: 'needs-changes', label: '{0} conversations to resolve', icon: 'comment' },
  behind: { status: 'needs-changes', label: 'Behind its base branch', icon: 'behind' },
  'review-requested': { status: 'needs-review', label: 'Review requested', icon: 'eye' },
  're-review-requested': { status: 'needs-review', label: 'Re-review requested', icon: 'eye' },
  'new-commits': { status: 'needs-review', label: 'New commits', icon: 'updated' },
  'new-replies': { status: 'needs-review', label: '{0} new replies', icon: 'reply' },
  'agent-working': { status: 'waiting', label: 'Agent working', icon: 'agent' },
  'checks-running': { status: 'waiting', label: 'Checks running', icon: 'running' },
  'checks-cancelled': { status: 'waiting', label: 'Checks cancelled', icon: 'blocked' },
  'review-waiting': { status: 'waiting', label: 'Waiting on review', icon: 'eye' },
  replied: { status: 'waiting', label: 'Replied · waiting on {0}', icon: 'reply' },
  'waiting-on-author': { status: 'waiting', label: 'Waiting on author', icon: 'eye' },
  stacked: { status: 'waiting', label: 'Waiting on stack', icon: 'queued' },
  blocked: { status: 'waiting', label: 'Blocked', icon: 'blocked' },
  queued: { status: 'waiting', label: 'In the merge queue', icon: 'queued' },
  'auto-merge': { status: 'waiting', label: 'Auto-merge on', icon: 'auto' },
  open: { status: 'waiting', label: 'Open', icon: 'open' },
  ready: { status: 'ready', label: 'Ready to merge', icon: 'ready' },
  draft: { status: 'draft', label: 'Draft', icon: 'draft' },
  merged: { status: 'merged', label: 'Merged', icon: 'merged' },
  closed: { status: 'closed', label: 'Closed', icon: 'closed' },
}

const REVIEW_STAGE_ICON: Record<PullRequestReviewStage, PullRequestStateIcon> = {
  reviewing: 'eye',
  'review-sent': 'comment',
  approved: 'approved',
  'changes-requested': 'comment',
  'updated-since-review': 'updated',
}

/** Which of a thread's linked pull requests its row shows: the most urgent cause first. */
const LINKED_PRIORITY: readonly PullRequestBadgeKey[] = [
  'replies-ready',
  'conflicts',
  'checks-failed',
  'changes-requested',
  'conversations',
  'agent-working',
  'checks-running',
  'checks-cancelled',
  'review-waiting',
  'waiting-on-author',
  'ready',
]

/** The colour of the pull request's shape where no status is known. */
export const PULL_REQUEST_GLYPH_TONE = {
  open: 'ok',
  draft: PULL_REQUEST_STATUS_TONE.draft,
  merged: PULL_REQUEST_STATUS_TONE.merged,
  closed: PULL_REQUEST_STATUS_TONE.closed,
} as const satisfies Record<'open' | 'draft' | 'merged' | 'closed', PullRequestTone>

function badge(key: PullRequestCause, count?: number): PullRequestBadge {
  const { status, label, icon } = PULL_REQUEST_BADGE[key]
  const made: PullRequestBadge = {
    key,
    label,
    icon,
    tone: PULL_REQUEST_STATUS_TONE[status],
    running: key === 'checks-running' || key === 'agent-working',
  }
  if (count === undefined) return made
  if (count === 1) return { ...made, label: key === 'new-replies' ? '1 new reply' : '1 conversation to resolve' }
  return { ...made, values: { 0: count } }
}

/** The author answered every review comment and waits on these reviewers. */
const repliedBadge = (waitingOn: readonly string[]): PullRequestBadge => ({
  ...badge('replied'),
  ...repliedText(waitingOn),
})

/** A pull request's one status, with the badge that says it. */
export interface PullRequestStatus {
  key: PullRequestStatusKey
  badge: PullRequestBadge
}

/** What the status is read from: a list row, or a detail page's pull request with its stage. */
export type PullRequestStatusRow = Pick<PullRequestRow, 'pr' | 'stage' | 'stacked' | 'handled'>

/** The review asked of the person that they still owe, by what brought it back to them; null when they owe none. */
function owedReview(pr: PullRequestSummary): PullRequestBadge | null {
  if (pr.group !== 'review') return null
  const followUp = pullRequestReviewFollowUp(pr)
  switch (followUp?.kind) {
    case 'waiting':
      return null
    case 're-requested':
      return badge('re-review-requested')
    case 'commits':
      return badge('new-commits')
    case 'replies':
      return badge('new-replies', followUp.count)
    default:
      return badge('review-requested')
  }
}

/** Whether a review still has to come in: one is required, or people were asked and none has approved. */
export function awaitsReview(pr: PullRequestSummary): boolean {
  if (pr.reviewDecision === 'review-required') return true
  if (pr.waiting && pr.waiting.approvals !== 0) return true
  return pr.reviewDecision === null && !pr.approvedBy?.length && pr.requestedReviewers.length > 0
}

export const isApproval = (verdict: ReviewVerdict) => verdict === 'approve' || verdict === 'approve-with-suggestions'

function statusBadge({ pr, stage, stacked }: PullRequestStatusRow): PullRequestBadge {
  if (pr.state !== 'open') return badge(pr.state)
  const mine = pr.group === 'mine'
  if (stage === 'replies-ready') return badge('replies-ready')
  const owed = owedReview(pr)
  if (owed) return owed
  if (stage === 'agent-working') return badge('agent-working')
  // A draft someone else is still writing is not up for anyone else, whatever its checks say.
  if (pr.draft && !mine) return badge('draft')
  if (pr.mergeable === 'conflicts') return badge('conflicts')
  if (pr.checks === 'failure' && !pr.checksCancelled) return badge('checks-failed')
  const turn = reviewTurn(pr)
  if (pr.reviewDecision === 'changes-requested') {
    if (turn.waitingOn) return mine ? repliedBadge(turn.waitingOn) : badge('review-waiting')
    return badge(mine ? 'changes-requested' : 'waiting-on-author')
  }
  if (pr.draft) return badge('draft')
  if (pr.merging === 'queued') return badge('queued')
  if (mine && turn.left) return badge('conversations', turn.left)
  // Answered comments leave an approved pull request free to merge, unless the service wants them resolved first.
  if (mine && turn.waitingOn && (pr.reviewDecision !== 'approved' || holdsForReviewers(pr)))
    return repliedBadge(turn.waitingOn)
  if (pr.checks === 'pending') return badge('checks-running')
  if (pr.checksCancelled) return badge('checks-cancelled')
  // The person answered without approving and nothing is new since: the author moves next.
  if (!mine && !turn.waitingOn && pr.viewerReview?.current && !isApproval(pr.viewerReview.verdict)) {
    return badge('waiting-on-author')
  }
  if (awaitsReview(pr)) return badge('review-waiting')
  if (!mine && turn.left) return badge('waiting-on-author')
  if (!mine && turn.waitingOn && holdsForReviewers(pr)) return badge('review-waiting')
  if (stacked) return badge('stacked')
  if (pr.mergeable === 'behind') return badge(mine ? 'behind' : 'waiting-on-author')
  if (pr.mergeable === 'blocked') return badge('blocked')
  if (pr.merging === 'auto') return badge('auto-merge')
  return badge('ready')
}

/**
 * The one place a pull request's status is chosen, from the fields its service reports and Ramu's own work on it. The
 * list, its groups, the detail page and the phone all read it, so they cannot disagree.
 */
export function pullRequestStatusOf(row: PullRequestStatusRow): PullRequestStatus {
  const made = statusBadge(row)
  return { key: PULL_REQUEST_BADGE[made.key as PullRequestCause].status, badge: made }
}

/** The one thing to do next on a pull request, which its page offers first. */
export type PullRequestNextStep =
  | 'merge'
  | 'fix-checks'
  | 'resolve-conflicts'
  | 'update-branch'
  | 'address-comments'
  | 'send-replies'
  | 'mark-ready'
  | 'review'
  | 'wait-checks'
  | 'wait-review'
  | 'wait-author'
  | 'wait-agent'
  | 'none'

/**
 * What comes next, read from the status so the button and the badge ask for the same thing: on one's own pull request
 * the fixes are one's own, on someone else's the review is.
 */
export function pullRequestNextStep(row: PullRequestStatusRow): PullRequestNextStep {
  const { key, badge: shown } = pullRequestStatusOf(row)
  const mine = row.pr.group === 'mine'
  switch (key) {
    case 'replies-ready':
      return 'send-replies'
    case 'needs-review':
      return 'review'
    case 'conflicts':
    case 'checks-failed':
      if (mine) return key === 'conflicts' ? 'resolve-conflicts' : 'fix-checks'
      return row.pr.viewerReview?.current ? 'wait-author' : 'review'
    case 'needs-changes':
      if (shown.key === 'behind') return 'update-branch'
      // Changes requested without a word leave nothing to hand over.
      return reviewTurn(row.pr).canAddress ? 'address-comments' : 'none'
    case 'ready':
      return 'merge'
    case 'draft':
      return mine ? 'mark-ready' : 'none'
    case 'waiting':
      if (shown.key === 'agent-working') return 'wait-agent'
      if (shown.key === 'checks-running') return 'wait-checks'
      if (shown.key === 'waiting-on-author') return 'wait-author'
      if (shown.key === 'replied') return 'wait-review'
      if (shown.key === 'review-waiting') return mine || row.pr.viewerReview?.current ? 'wait-review' : 'review'
      return 'none'
    default:
      return 'none'
  }
}

/** The badge each stage stands for, for a pull request known only by its stage, such as a thread's. */
const STAGE_BADGE: Record<PullRequestStage, PullRequestCause> = {
  'replies-ready': 'replies-ready',
  'agent-working': 'agent-working',
  conflicts: 'conflicts',
  'checks-failing': 'checks-failed',
  'changes-requested': 'changes-requested',
  draft: 'draft',
  'checks-pending': 'checks-running',
  'review-required': 'review-waiting',
  ready: 'ready',
  merged: 'merged',
  closed: 'closed',
}

/** The badge for a pull request known only by its stage: the same words, mark and colour its list row has. */
export function pullRequestStageBadge(stage: PullRequestStage): PullRequestBadge {
  // A newer host may name a stage this app does not know yet: it reads as an open pull request until it updates.
  return badge(STAGE_BADGE[stage] ?? 'open')
}

/** The badge of a pull request only known to be open, merged or closed, such as one linked to an issue. */
export const pullRequestLinkBadge = (state: PullRequestSummary['state']): PullRequestBadge => badge(state)

/**
 * The badge of the pull request a thread works on, as its row shows it. Its author's thread reads its stage; a thread
 * reviewing someone else's reads the person's review stage.
 */
export function taskPullRequestState(
  pr: Pick<TaskPullRequest, 'stage' | 'reviewStage' | 'role' | 'waiting' | 'replied' | 'checksCancelled'>,
): PullRequestBadge {
  if (pr.reviewStage && pr.stage !== 'merged' && pr.stage !== 'closed') {
    return {
      key: `review:${pr.reviewStage}`,
      label: PULL_REQUEST_REVIEW_STAGE_LABEL[pr.reviewStage],
      icon: REVIEW_STAGE_ICON[pr.reviewStage],
      tone: PULL_REQUEST_REVIEW_STAGE_TONE[pr.reviewStage],
      running: false,
    }
  }
  if (pr.role === 'reviewer' && pr.stage === 'changes-requested') return badge('waiting-on-author')
  if (pr.replied && pr.stage === 'review-required') return repliedBadge(pr.replied)
  // Approved with conversations left: what it waits on is the author, not another review.
  if (pr.stage === 'review-required' && pr.waiting?.approvals === 0 && pr.waiting.conversations > 0) {
    return pr.role === 'reviewer' ? badge('waiting-on-author') : badge('conversations', pr.waiting.conversations)
  }
  if (pr.checksCancelled && pr.stage === 'checks-failing') return badge('checks-cancelled')
  return pullRequestStageBadge(pr.stage)
}

/**
 * What a thread's several pull requests are counted by, in the order that matters now: what is broken, what waits on
 * people, what runs, what can merge, and then the ones that are only counted.
 */
const GLANCE_GROUPS = [
  'replies-ready',
  'conflicts',
  'checks-failed',
  'needs-changes',
  'needs-review',
  'review-waiting',
  'agent-working',
  'checks-running',
  'ready',
  'open',
  'draft',
  'merged',
  'closed',
] as const satisfies readonly PullRequestGlanceGroup[]
/** The groups whose pull requests are named; the rest are only counted. */
const GLANCE_NAMED = GLANCE_GROUPS.indexOf('ready')

/** Each group's words for several and for one, and the badge whose mark and colour it has. */
const GLANCE_WORDS: Record<PullRequestGlanceGroup, { many: string; one?: string; badge: PullRequestCause }> = {
  'replies-ready': { many: '{0} with replies ready', badge: 'replies-ready' },
  conflicts: { many: '{0} with conflicts', badge: 'conflicts' },
  'checks-failed': { many: '{0} failed', badge: 'checks-failed' },
  'needs-changes': { many: '{0} changes requested', one: '1 with changes requested', badge: 'changes-requested' },
  'needs-review': { many: '{0} to review', badge: 'review-requested' },
  'review-waiting': { many: '{0} waiting on review', badge: 'review-waiting' },
  'agent-working': { many: '{0} with an agent working', badge: 'agent-working' },
  'checks-running': { many: '{0} checks running', one: '1 with checks running', badge: 'checks-running' },
  ready: { many: '{0} ready to merge', badge: 'ready' },
  open: { many: '{0} open', badge: 'open' },
  draft: { many: '{0} draft', badge: 'draft' },
  merged: { many: '{0} merged', badge: 'merged' },
  closed: { many: '{0} closed', badge: 'closed' },
}

const GLANCE_GROUP: Partial<Record<PullRequestBadgeKey, PullRequestGlanceGroup>> = {
  'replies-ready': 'replies-ready',
  conflicts: 'conflicts',
  'checks-failed': 'checks-failed',
  'changes-requested': 'needs-changes',
  conversations: 'needs-changes',
  'review:updated-since-review': 'needs-review',
  'review-waiting': 'review-waiting',
  replied: 'review-waiting',
  'agent-working': 'agent-working',
  'checks-running': 'checks-running',
  ready: 'ready',
  draft: 'draft',
  merged: 'merged',
  closed: 'closed',
}

const glanceGroupOf = (pr: TaskPullRequestOther): PullRequestGlanceGroup =>
  GLANCE_GROUP[taskPullRequestState(pr).key] ?? 'open'
const glanceRank = (pr: TaskPullRequestOther) => GLANCE_GROUPS.indexOf(glanceGroupOf(pr))
const byGlance = <T extends TaskPullRequestOther>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => glanceRank(a) - glanceRank(b))

function countGroups(links: readonly TaskPullRequestOther[]): PullRequestCounts {
  const counts: PullRequestCounts = {}
  for (const pr of links) counts[glanceGroupOf(pr)] = (counts[glanceGroupOf(pr)] ?? 0) + 1
  return counts
}

/** How many other linked pull requests a thread's payload lists; the count says how many there are in all. */
export const TASK_PULL_REQUEST_OTHERS_SHOWN = 5

function urgencyOf(pr: TaskPullRequestOther): number {
  const at = LINKED_PRIORITY.indexOf(pullRequestStageBadge(pr.stage).key)
  return at < 0 ? LINKED_PRIORITY.length : at
}

/**
 * Orders a thread's linked pull requests (oldest link first) for its row: open ones before merged or closed, the most
 * urgent first, the latest link first among equals.
 */
export function pullRequestsByUrgency<T extends TaskPullRequestOther>(links: readonly T[]): T[] {
  return links
    .map((pr, at) => ({ pr, at, open: pr.state === 'open' ? 0 : 1, urgency: pr.state === 'open' ? urgencyOf(pr) : 0 }))
    .sort((a, b) => a.open - b.open || a.urgency - b.urgency || b.at - a.at)
    .map((entry) => entry.pr)
}

/** The pull request a thread's row shows, with the others behind a count; null when it links none. */
export function taskPullRequestOf(links: readonly TaskPullRequestOther[]): TaskPullRequest | null {
  const [chosen, ...others] = pullRequestsByUrgency(links)
  if (!chosen) return null
  if (!others.length) return chosen
  return {
    ...chosen,
    otherCount: others.length,
    counts: countGroups(links),
    others: byGlance(others).slice(0, TASK_PULL_REQUEST_OTHERS_SHOWN),
  }
}

/** How many of a thread's several pull requests are named; the totals count them all. */
const GLANCE_ROWS = 3

/** One count of a thread's pull requests, with the mark and colour its badge has in the Pull requests list. */
export interface PullRequestTotal extends Pick<PullRequestBadge, 'label' | 'values' | 'icon' | 'tone'> {
  key: PullRequestGlanceGroup | 'unknown'
}

/** A thread's pull requests at a glance: the few that matter now, one line each, over how all of them stand. */
export interface PullRequestGlance {
  rows: { pr: TaskPullRequestOther; badge: PullRequestBadge }[]
  /** How all of them stand; empty for a thread with one, whose row says it. */
  totals: PullRequestTotal[]
  /** Open ones beyond `rows`. */
  moreOpen: number
}

/** Every pull request of a thread its payload carries, without what it says of the others. */
function carried(pr: TaskPullRequest): TaskPullRequestOther[] {
  const { otherCount: _count, others, counts: _counts, ...own } = pr
  return [own, ...(others ?? [])]
}

const openIn = (counts: PullRequestCounts) =>
  GLANCE_GROUPS.reduce((sum, key) => (key === 'merged' || key === 'closed' ? sum : sum + (counts[key] ?? 0)), 0)

/** A thread's pull requests for a small place: a hover card, the summary card or the phone's details. */
export function pullRequestGlance(pr: TaskPullRequest): PullRequestGlance {
  const all = carried(pr)
  if (!pr.otherCount) return { rows: [{ pr: all[0]!, badge: taskPullRequestState(all[0]!) }], totals: [], moreOpen: 0 }
  const counts = pr.counts ?? countGroups(all)
  const rows = byGlance(all)
    .filter((row) => glanceRank(row) <= GLANCE_NAMED)
    .slice(0, GLANCE_ROWS)
  // A host from before the counts names a few and says only how many more there are, not how they stand.
  const unknown = pr.counts ? 0 : pr.otherCount + 1 - all.length
  return {
    rows: rows.map((row) => ({ pr: row, badge: taskPullRequestState(row) })),
    totals: [
      ...GLANCE_GROUPS.flatMap((key): PullRequestTotal[] => {
        const count = counts[key]
        if (!count) return []
        const { many, one, badge: cause } = GLANCE_WORDS[key]
        const { icon, tone } = badge(cause)
        return [{ key, icon, tone, ...(count === 1 && one ? { label: one } : { label: many, values: { 0: count } }) }]
      }),
      ...(unknown > 0
        ? [
            {
              key: 'unknown' as const,
              icon: 'open' as const,
              tone: 'muted' as const,
              label: '{0} more',
              values: { 0: unknown },
            },
          ]
        : []),
    ],
    moreOpen: Math.max(0, openIn(counts) - rows.length),
  }
}

/** "2 failed · 4 checks running · 36 merged", for a row's tooltip and spoken words; empty for a thread with one. */
export const pullRequestTotalsText = (
  pr: TaskPullRequest,
  t: (key: string, values?: Record<string, string | number>) => string,
): string =>
  pullRequestGlance(pr)
    .totals.map(({ label, values }) => t(label, values))
    .join(' · ')

/** How many open pull requests a thread has beside the one its row shows. All others for a host that does not say. */
export function otherOpenPullRequests(pr: TaskPullRequest): number {
  if (!pr.counts) return pr.otherCount ?? 0
  return Math.max(0, openIn(pr.counts) - (pr.state === 'open' ? 1 : 0))
}

/** Whether a status asks for someone's move or is broken, so a small place says it in words beside its mark. */
export const pullRequestNeedsWords = ({ tone }: Pick<PullRequestBadge, 'tone'>) => tone === 'bad' || tone === 'warn'

/** The small checks chip shown beside an open pull request on thread rows and summaries. */
export interface PullRequestChecksChip {
  state: 'pending' | 'success' | 'failure' | 'cancelled'
  /** English catalog key, the same words as the Pull requests list. */
  label: 'Checks running' | 'Checks passed' | 'Checks failed' | 'Checks cancelled'
  /** Reuses the PR status tones: muted (neutral), ok (quiet/green), bad (red). */
  tone: PullRequestTone
}

/**
 * Maps a thread's pull request check state to the small chip shown beside its number on desktop and phone rows, reusing
 * the Pull requests list's words and colours. Returns null when the pull request is merged or closed, or when `checks`
 * is absent (no checks, or an older host).
 */
export function pullRequestChecksChip(
  pr: Pick<TaskPullRequest, 'state' | 'checks' | 'checksCancelled'> | null | undefined,
): PullRequestChecksChip | null {
  if (!pr || pr.state !== 'open') return null
  if (pr.checks === 'pending')
    return {
      state: 'pending',
      label: PULL_REQUEST_BADGE['checks-running'].label as 'Checks running',
      tone: PULL_REQUEST_STATUS_TONE.waiting,
    }
  if (pr.checks === 'failure' && pr.checksCancelled)
    return {
      state: 'cancelled',
      label: PULL_REQUEST_BADGE['checks-cancelled'].label as 'Checks cancelled',
      tone: PULL_REQUEST_STATUS_TONE.waiting,
    }
  if (pr.checks === 'failure')
    return {
      state: 'failure',
      label: PULL_REQUEST_BADGE['checks-failed'].label as 'Checks failed',
      tone: PULL_REQUEST_STATUS_TONE['checks-failed'],
    }
  if (pr.checks === 'success')
    return {
      state: 'success',
      label: 'Checks passed',
      tone: PULL_REQUEST_STATUS_TONE.ready,
    }
  return null
}

const CHECKS_ICON = {
  success: 'approved',
  failure: 'failed',
  cancelled: PULL_REQUEST_BADGE['checks-cancelled'].icon,
  pending: 'running',
} as const satisfies Record<PullRequestChecksChip['state'], PullRequestStateIcon>

/**
 * The one mark after a pull request's number in a list of threads, where words would take the room of the project's
 * name: its status when that asks for something or says it can merge, else how its checks stand. Null where the
 * pull request's own shape says it all, as for a merged one.
 */
export function pullRequestRowMark(
  pr: Parameters<typeof taskPullRequestState>[0] & Pick<TaskPullRequest, 'state' | 'checks' | 'checksCancelled'>,
): Pick<PullRequestBadge, 'label' | 'values' | 'icon' | 'tone' | 'running'> | null {
  if (pr.state !== 'open') return null
  const status = taskPullRequestState(pr)
  if (status.tone !== 'muted' || status.key === 'agent-working') return status
  const checks = pullRequestChecksChip(pr)
  if (checks) {
    const { state, label, tone } = checks
    return { label, tone, icon: CHECKS_ICON[state], running: state === 'pending' }
  }
  return status.key === 'open' || status.key === 'draft' ? null : status
}

/** A row's pull request in words, for its tooltip and a screen reader: where it stands, and its mark when that is more. */
export function pullRequestRowText(
  pr: TaskPullRequest,
  say: (key: string, values?: Record<string, string | number>) => string,
): string {
  const stands = pullRequestStageDetail(pr, say)
  const mark = pullRequestRowMark(pr)
  const word = mark && say(mark.label, mark.values)
  return word && !stands.toLowerCase().includes(word.toLowerCase()) ? `${stands} · ${word}` : stands
}
