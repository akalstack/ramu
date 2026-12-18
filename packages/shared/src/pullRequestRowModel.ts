import { pullRequestStateOf, type PullRequestBadge } from './pullRequestState'
import { pullRequestRef, pullRequestRowTime, type MergedPullRequestRow } from './pullRequests'

/** The leading mark of a row: the pull request's lifecycle, or a conflict on an open one that cannot merge. */
export type PullRequestRowMark = 'open' | 'draft' | 'merged' | 'closed' | 'conflict'

export type PullRequestReviewerState = 'approved' | 'changes-requested' | 'requested'

export interface PullRequestRowReviewer {
  login: string
  state: PullRequestReviewerState
}

/** Most status pills a row's facts line shows; the rest fold into "+N". */
export const PULL_REQUEST_ROW_PILLS_MAX = 2
/** Most reviewer faces a row shows; the rest fold into "+N". */
export const PULL_REQUEST_ROW_REVIEWERS_MAX = 3

/** What the phone's list row draws, worked out once here so the component only lays it out. Absent data is absent here. */
export interface PullRequestRowModel {
  title: string
  draft: boolean
  mark: PullRequestRowMark
  /** When it last changed for the person (ms since epoch). */
  time: number
  /** Line two: repository, then number, then the secondary words. */
  repo: string
  ref: string
  author: { login: string; avatarUrl?: string } | null
  stack: { position: number; total: number } | null
  /** Line three: the status pills (never the lifecycle one, the lead mark says that), most urgent first. */
  pills: PullRequestBadge[]
  morePills: PullRequestBadge[]
  reviewers: PullRequestRowReviewer[]
  moreReviewers: number
  /** Unresolved review threads; null when there are none or the service does not say. */
  openThreads: number | null
  diff: { additions: number; deletions: number } | null
  /** Whether a thread already works on it. */
  linked: boolean
}

function pullRequestRowMark(pr: Pick<MergedPullRequestRow['pr'], 'state' | 'draft' | 'mergeable'>): PullRequestRowMark {
  if (pr.state !== 'open') return pr.state
  if (pr.mergeable === 'conflicts') return 'conflict'
  return pr.draft ? 'draft' : 'open'
}

/** Reviewers by what they said: those asking for changes first, then approvals, then those still asked. */
export function pullRequestRowReviewers(
  pr: Pick<MergedPullRequestRow['pr'], 'approvedBy' | 'changesRequestedBy' | 'requestedReviewers'>,
): PullRequestRowReviewer[] {
  const seen = new Set<string>()
  const out: PullRequestRowReviewer[] = []
  const add = (logins: readonly string[] | undefined, state: PullRequestReviewerState) => {
    for (const login of logins ?? []) {
      const key = login.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ login, state })
    }
  }
  add(pr.changesRequestedBy, 'changes-requested')
  add(pr.approvedBy, 'approved')
  add(pr.requestedReviewers, 'requested')
  return out
}

export function pullRequestRowModel(
  row: Pick<MergedPullRequestRow, 'pr' | 'stage' | 'repoName' | 'service' | 'threads'>,
  options: { stack?: { position: number; total: number }; showAuthor?: boolean; showDiffSize?: boolean } = {},
): PullRequestRowModel {
  const { pr } = row
  const state = pullRequestStateOf(pr, {}, row.stage)
  const [, ...others] = state.badges
  const urgent = state.urgent
  const ordered = urgent ? [urgent, ...others.filter((badge) => badge !== urgent)] : others
  // Passed checks and "waiting on review" are the quiet default; only what says something shows beside the urgent one.
  const pills = ordered.slice(0, PULL_REQUEST_ROW_PILLS_MAX)
  const reviewers = pullRequestRowReviewers(pr)
  const sized = pr.additions !== undefined && pr.deletions !== undefined
  return {
    title: pr.title,
    draft: pr.draft,
    mark: pullRequestRowMark(pr),
    time: pullRequestRowTime(pr),
    repo: row.repoName,
    ref: pullRequestRef(row.service, pr.number),
    author: options.showAuthor !== false && pr.author ? { login: pr.author, avatarUrl: pr.authorAvatarUrl } : null,
    stack: options.stack ?? null,
    pills,
    morePills: ordered.slice(PULL_REQUEST_ROW_PILLS_MAX),
    reviewers: reviewers.slice(0, PULL_REQUEST_ROW_REVIEWERS_MAX),
    moreReviewers: Math.max(0, reviewers.length - PULL_REQUEST_ROW_REVIEWERS_MAX),
    openThreads: pr.openThreads ? pr.openThreads : null,
    diff: options.showDiffSize !== false && sized ? { additions: pr.additions!, deletions: pr.deletions! } : null,
    linked: row.threads.length > 0,
  }
}
