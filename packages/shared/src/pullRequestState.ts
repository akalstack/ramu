import type {
  PullRequestReviewStage,
  PullRequestStage,
  PullRequestSummary,
  TaskPullRequest,
  TaskPullRequestOther,
} from './types'
import {
  PULL_REQUEST_REVIEW_STAGE_LABEL,
  PULL_REQUEST_REVIEW_STAGE_TONE,
  pullRequestGroupOf,
  pullRequestReviewFollowUp,
  pullRequestStage,
  reviewedByYou,
  type PullRequestLocalState,
  type PullRequestReviewFollowUp,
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
  | 'passed'
  | 'conflict'
  | 'behind'
  | 'ready'
  | 'blocked'
  | 'queued'
  | 'auto'

/**
 * The sides of a pull request that each say one thing at a time. A pull request is in several states at once (open,
 * checks failed, has conflicts, changes requested), so each side gets its own badge rather than one word for all.
 * `ramu` is Ramu's own work on it: replies an agent drafted, or an agent working on its feedback.
 */
export type PullRequestDimension = 'lifecycle' | 'ramu' | 'review' | 'checks' | 'merge'

/** The order a detail header lays its badges out in: where it is in its life first, then review, checks and merging. */
export const PULL_REQUEST_DIMENSION_ORDER: readonly PullRequestDimension[] = [
  'lifecycle',
  'ramu',
  'review',
  'checks',
  'merge',
]

export type PullRequestBadgeKey =
  | 'draft'
  | 'open'
  | 'merged'
  | 'closed'
  | 'replies-ready'
  | 'agent-working'
  | 'review-waiting'
  | 'review-requested'
  | 'you-reviewed'
  | 'changes-requested'
  | 'approved'
  | 'waiting-on-author'
  | 're-review-requested'
  | 'new-commits'
  | 'new-replies'
  | 'checks-running'
  | 'checks-failed'
  | 'checks-passed'
  | 'conflicts'
  | 'behind'
  | 'ready'
  | 'blocked'
  | 'queued'
  | 'auto-merge'
  | `review:${PullRequestReviewStage}`

/** What a surface needs to draw one badge, the same on the desktop and the phone. */
export interface PullRequestBadge {
  key: PullRequestBadgeKey
  dimension: PullRequestDimension
  /** English source string for `t()`; `values` fill its placeholders. */
  label: string
  values?: Record<string, string | number>
  icon: PullRequestStateIcon
  /** The theme role it is drawn in. */
  tone: PullRequestTone
  /** Checks or an agent are running now, so the mark moves. */
  running: boolean
}

interface BadgeLook {
  dimension: PullRequestDimension
  label: string
  icon: PullRequestStateIcon
  tone: PullRequestTone
}

/**
 * Every badge's words, mark and colour: the table both apps and every surface read. Colours follow the hosting
 * services: open green, draft grey, merged violet, closed red; amber is something to look at, red something broken.
 */
export const PULL_REQUEST_BADGE: Record<Exclude<PullRequestBadgeKey, `review:${string}`>, BadgeLook> = {
  draft: { dimension: 'lifecycle', label: 'Draft', icon: 'draft', tone: 'muted' },
  open: { dimension: 'lifecycle', label: 'Open', icon: 'open', tone: 'ok' },
  merged: { dimension: 'lifecycle', label: 'Merged', icon: 'merged', tone: 'accent' },
  closed: { dimension: 'lifecycle', label: 'Closed', icon: 'closed', tone: 'bad' },
  'replies-ready': { dimension: 'ramu', label: 'Replies ready', icon: 'reply', tone: 'warn' },
  'agent-working': { dimension: 'ramu', label: 'Agent working', icon: 'agent', tone: 'accent' },
  'review-waiting': { dimension: 'review', label: 'Waiting on review', icon: 'eye', tone: 'muted' },
  'review-requested': { dimension: 'review', label: 'Review requested', icon: 'eye', tone: 'warn' },
  'you-reviewed': { dimension: 'review', label: 'You reviewed', icon: 'eye', tone: 'muted' },
  'changes-requested': { dimension: 'review', label: 'Changes requested', icon: 'comment', tone: 'warn' },
  approved: { dimension: 'review', label: 'Approved', icon: 'approved', tone: 'ok' },
  'waiting-on-author': { dimension: 'review', label: 'Waiting on author', icon: 'eye', tone: 'muted' },
  're-review-requested': { dimension: 'review', label: 'Re-review requested', icon: 'eye', tone: 'warn' },
  'new-commits': { dimension: 'review', label: 'New commits since your review', icon: 'updated', tone: 'warn' },
  'new-replies': { dimension: 'review', label: '{0} new replies', icon: 'reply', tone: 'warn' },
  'checks-running': { dimension: 'checks', label: 'Checks running', icon: 'running', tone: 'warn' },
  'checks-failed': { dimension: 'checks', label: 'Checks failed', icon: 'failed', tone: 'bad' },
  'checks-passed': { dimension: 'checks', label: 'Checks passed', icon: 'passed', tone: 'ok' },
  conflicts: { dimension: 'merge', label: 'Has conflicts', icon: 'conflict', tone: 'bad' },
  behind: { dimension: 'merge', label: 'Behind its base branch', icon: 'behind', tone: 'warn' },
  ready: { dimension: 'merge', label: 'Ready to merge', icon: 'ready', tone: 'ok' },
  blocked: { dimension: 'merge', label: 'Blocked', icon: 'blocked', tone: 'warn' },
  queued: { dimension: 'merge', label: 'In the merge queue', icon: 'queued', tone: 'accent' },
  'auto-merge': { dimension: 'merge', label: 'Auto-merge on', icon: 'auto', tone: 'accent' },
}

const REVIEW_STAGE_ICON: Record<PullRequestReviewStage, PullRequestStateIcon> = {
  reviewing: 'eye',
  'review-sent': 'comment',
  approved: 'approved',
  'changes-requested': 'comment',
  'updated-since-review': 'updated',
}

/**
 * Which badge a list row shows beside its lifecycle when it has room for one: the most urgent first. A list row shows
 * the lifecycle badge, the first of these that applies, and "+N" for the rest; its detail shows them all.
 */
export const PULL_REQUEST_BADGE_PRIORITY: readonly PullRequestBadgeKey[] = [
  'replies-ready',
  'conflicts',
  'checks-failed',
  'changes-requested',
  'review-requested',
  're-review-requested',
  'new-replies',
  'new-commits',
  'agent-working',
  'checks-running',
  'review-waiting',
  'waiting-on-author',
  'you-reviewed',
  'behind',
  'blocked',
  'queued',
  'auto-merge',
  'ready',
  'approved',
  'checks-passed',
]

/** Closest to merging first; the order the Pull requests list sorts by readiness. */
export const PULL_REQUEST_STAGE_RANK: Record<PullRequestStage, number> = {
  ready: 0,
  'checks-pending': 1,
  'review-required': 2,
  'replies-ready': 3,
  'agent-working': 4,
  'changes-requested': 5,
  'checks-failing': 6,
  conflicts: 7,
  draft: 8,
  merged: 9,
  closed: 10,
}

/** The colour of the pull request's shape, as the hosting services draw it: the lifecycle badge's own colour. */
export const PULL_REQUEST_GLYPH_TONE = {
  open: PULL_REQUEST_BADGE.open.tone,
  draft: PULL_REQUEST_BADGE.draft.tone,
  merged: PULL_REQUEST_BADGE.merged.tone,
  closed: PULL_REQUEST_BADGE.closed.tone,
} as const satisfies Record<'open' | 'draft' | 'merged' | 'closed', PullRequestTone>

/** Who is looking and what they have already done, which decides how some badges read. */
export interface PullRequestStateView {
  /** The person reviewed it as it stands (`reviewedByYou`). */
  reviewed?: boolean
  /** Their review was asked for and is still owed. */
  asked?: boolean
  /**
   * Whether its next step is the person's. Someone else's pull request reads quietly: its badges say the same words
   * in grey, since nothing there waits on the person.
   */
  yours?: boolean
  /** Post-review activity on a reviewed pull request, when known. */
  followUp?: PullRequestReviewFollowUp | null
}

/** The fields a pull request's badges are read from: what every service reports, plus what some add. */
export type PullRequestBadgeFields = Pick<
  PullRequestSummary,
  'state' | 'draft' | 'checks' | 'reviewDecision' | 'mergeable' | 'merging'
>

function badge(key: Exclude<PullRequestBadgeKey, `review:${string}`>, view: PullRequestStateView): PullRequestBadge {
  const look = PULL_REQUEST_BADGE[key]
  // Merged keeps the services' violet and a lifecycle its own colour; the rest is quiet on someone else's.
  const quiet = view.yours === false && look.dimension !== 'lifecycle' && look.tone !== 'accent'
  return {
    key,
    dimension: look.dimension,
    label: look.label,
    icon: look.icon,
    tone: quiet ? 'muted' : look.tone,
    running: key === 'checks-running' || key === 'agent-working',
  }
}

function reviewKey(
  pr: PullRequestBadgeFields,
  view: PullRequestStateView,
): Exclude<PullRequestBadgeKey, `review:${string}`> | null {
  const followUp = view.followUp
  if (followUp && followUp.kind !== 'unknown') {
    switch (followUp.kind) {
      case 'waiting':
        return 'waiting-on-author'
      case 're-requested':
        return 're-review-requested'
      case 'commits':
        return 'new-commits'
      case 'replies':
        return 'new-replies'
    }
  }
  if (view.reviewed) return 'you-reviewed'
  if (pr.reviewDecision === 'changes-requested') return 'changes-requested'
  if (pr.reviewDecision === 'approved') return 'approved'
  if (view.asked) return 'review-requested'
  if (pr.reviewDecision === 'review-required') return 'review-waiting'
  return null
}

function mergeKey(pr: PullRequestBadgeFields): Exclude<PullRequestBadgeKey, `review:${string}`> | null {
  if (pr.merging === 'queued') return 'queued'
  if (pr.mergeable === 'conflicts') return 'conflicts'
  if (pr.merging === 'auto') return 'auto-merge'
  if (pr.mergeable === 'behind') return 'behind'
  const reviewed = pr.reviewDecision === 'approved' || pr.reviewDecision === null
  const checked = pr.checks === 'success' || pr.checks === null
  // A service reports "blocked" while review or checks hold it too; it is its own badge only once neither does.
  if (pr.mergeable === 'blocked') return reviewed && checked ? 'blocked' : null
  if (pr.mergeable === 'clean' && reviewed && checked && !pr.draft) return 'ready'
  return null
}

/**
 * Every badge a pull request has, in `PULL_REQUEST_DIMENSION_ORDER`: one per side that has something to say. A merged
 * or closed pull request has only its lifecycle, since its review, checks and merging no longer matter.
 */
export function pullRequestBadges(
  pr: PullRequestBadgeFields,
  local: PullRequestLocalState = {},
  view: PullRequestStateView = {},
): PullRequestBadge[] {
  if (pr.state === 'merged') return [badge('merged', view)]
  if (pr.state === 'closed') return [badge('closed', view)]
  const keys: Exclude<PullRequestBadgeKey, `review:${string}`>[] = [pr.draft ? 'draft' : 'open']
  if (local.draftsReady) keys.push('replies-ready')
  else if (local.agentWorking) keys.push('agent-working')
  const review = reviewKey(pr, view)
  if (review) keys.push(review)
  if (pr.checks)
    keys.push(pr.checks === 'failure' ? 'checks-failed' : pr.checks === 'pending' ? 'checks-running' : 'checks-passed')
  const merge = mergeKey(pr)
  if (merge) keys.push(merge)
  return keys.map((key) => {
    const made = badge(key, view)
    if (key !== 'new-replies' || view.followUp?.kind !== 'replies') return made
    const count = view.followUp.count
    return count === 1 ? { ...made, label: '1 new reply' } : { ...made, values: { 0: count } }
  })
}

/** How a list row shows a pull request's badges: its lifecycle, the most urgent other one, and the rest behind "+N". */
export interface PullRequestBadgeSummary {
  lifecycle: PullRequestBadge
  urgent: PullRequestBadge | null
  /** The other badges, shown on hover or long-press and in the detail. */
  more: PullRequestBadge[]
}

export function pullRequestBadgeSummary(badges: PullRequestBadge[]): PullRequestBadgeSummary {
  const [lifecycle, ...others] = badges
  if (!lifecycle) throw new Error('A pull request always has a lifecycle badge')
  const rank = (b: PullRequestBadge) => {
    const at = PULL_REQUEST_BADGE_PRIORITY.indexOf(b.key)
    return at < 0 ? PULL_REQUEST_BADGE_PRIORITY.length : at
  }
  const urgent = others.reduce<PullRequestBadge | null>((best, b) => (!best || rank(b) < rank(best) ? b : best), null)
  return { lifecycle, urgent, more: others.filter((b) => b !== urgent) }
}

/** A pull request's full state as a list row or its detail shows it. */
export interface PullRequestState extends PullRequestBadgeSummary {
  stage: PullRequestStage
  /** Lower sorts first: closest to merging. */
  rank: number
  /** Every badge, in `PULL_REQUEST_DIMENSION_ORDER`. */
  badges: PullRequestBadge[]
}

/** Whose pull request it is and what the person did on it, from the same helpers the list groups by. */
function viewOf(pr: PullRequestSummary, stage: PullRequestStage): PullRequestStateView {
  const group = pullRequestGroupOf({ pr, stage })
  return {
    reviewed: reviewedByYou(pr, stage),
    asked: pr.group === 'review',
    yours: group === 'review' || group === 'yours',
    followUp: pullRequestReviewFollowUp(pr),
  }
}

/**
 * The one place a pull request's state is named, marked and coloured, from the fields the service reports and Ramu's
 * own. Both apps' list rows and detail headers read this, so a row and its detail cannot disagree.
 */
export function pullRequestStateOf(
  pr: PullRequestSummary,
  local: PullRequestLocalState = {},
  stage: PullRequestStage = pullRequestStage(pr, local),
): PullRequestState {
  // A stage handed in already says Ramu's own work on it, which a caller may not pass again.
  const own = {
    draftsReady: !!local.draftsReady || stage === 'replies-ready',
    agentWorking: !!local.agentWorking || stage === 'agent-working',
  }
  const badges = pullRequestBadges(pr, own, viewOf(pr, stage))
  return {
    stage,
    rank: PULL_REQUEST_STAGE_RANK[stage] ?? PULL_REQUEST_STAGE_RANK['review-required'],
    badges,
    ...pullRequestBadgeSummary(badges),
  }
}

/** The badge each stage stands for: the one a list row shows beside its lifecycle for a pull request in that stage. */
const STAGE_BADGE: Record<PullRequestStage, Exclude<PullRequestBadgeKey, `review:${string}`>> = {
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

/**
 * The single badge for a pull request known only by its stage, such as a thread's: the same words, mark and colour a
 * list row shows as its most urgent badge for it.
 */
export function pullRequestStageBadge(stage: PullRequestStage, view: PullRequestStateView = {}): PullRequestBadge {
  // A wait on review reads as the person's own side of it, as a list row's review badge does.
  if (stage === 'review-required' && (view.reviewed || view.asked)) {
    return badge(view.reviewed ? 'you-reviewed' : 'review-requested', view)
  }
  // A newer host may name a stage this app does not know yet: it reads as an open pull request until it updates.
  return badge(STAGE_BADGE[stage] ?? 'open', view)
}

/**
 * The badge of the pull request a thread works on, as its row shows it. Its author's thread reads its stage; a thread
 * reviewing someone else's reads the person's review stage.
 */
export function taskPullRequestState(pr: Pick<TaskPullRequest, 'stage' | 'reviewStage' | 'role'>): PullRequestBadge {
  if (pr.reviewStage && pr.stage !== 'merged' && pr.stage !== 'closed') {
    return {
      key: `review:${pr.reviewStage}`,
      dimension: 'review',
      label: PULL_REQUEST_REVIEW_STAGE_LABEL[pr.reviewStage],
      icon: REVIEW_STAGE_ICON[pr.reviewStage],
      tone: PULL_REQUEST_REVIEW_STAGE_TONE[pr.reviewStage],
      running: false,
    }
  }
  return pullRequestStageBadge(pr.stage, { yours: pr.role !== 'reviewer' })
}

/** How many other linked pull requests a thread's payload lists; the count says how many there are in all. */
export const TASK_PULL_REQUEST_OTHERS_SHOWN = 5

function urgencyOf(pr: TaskPullRequestOther): number {
  const at = PULL_REQUEST_BADGE_PRIORITY.indexOf(pullRequestStageBadge(pr.stage, { yours: pr.role !== 'reviewer' }).key)
  return at < 0 ? PULL_REQUEST_BADGE_PRIORITY.length : at
}

/**
 * Orders a thread's linked pull requests (oldest link first) for its row: open ones before merged or closed, the most
 * urgent of the shared badge priority first, the latest link first among equals.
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
  return { ...chosen, otherCount: others.length, others: others.slice(0, TASK_PULL_REQUEST_OTHERS_SHOWN) }
}

/** One line of a thread's list of linked pull requests: its lifecycle badge and, when it has one, its most urgent. */
export interface LinkedPullRequest {
  pr: TaskPullRequestOther
  /** The one the thread's row shows. */
  chosen: boolean
  lifecycle: PullRequestBadge
  urgent: PullRequestBadge | null
}

/**
 * Every linked pull request a thread's payload carries, the row's own first, for the hover card and the details sheet,
 * and how many more the host left out of the list.
 */
export function linkedPullRequests(pr: TaskPullRequest): { items: LinkedPullRequest[]; hidden: number } {
  const { otherCount, others, ...own } = pr
  const rows = [own, ...(others ?? [])]
  return {
    items: rows.map((row, at) => {
      const state = taskPullRequestState(row)
      return {
        pr: row,
        chosen: at === 0,
        lifecycle: lifecycleBadge(row),
        urgent: state.dimension === 'lifecycle' ? null : state,
      }
    }),
    hidden: Math.max(0, (otherCount ?? 0) - (others?.length ?? 0)),
  }
}

function lifecycleBadge(pr: Pick<TaskPullRequestOther, 'state' | 'draft'>): PullRequestBadge {
  return badge(pr.state === 'merged' ? 'merged' : pr.state === 'closed' ? 'closed' : pr.draft ? 'draft' : 'open', {})
}
