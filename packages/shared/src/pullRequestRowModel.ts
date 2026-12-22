import { pullRequestRowBadge, type PullRequestRowGroup } from './pullRequestCategories'
import { pullRequestStatusOf, type PullRequestBadge } from './pullRequestState'
import { pullRequestRef, pullRequestRowTime, type MergedPullRequestRow } from './pullRequests'

export type PullRequestReviewerState = 'approved' | 'changes-requested' | 'requested'

export interface PullRequestRowReviewer {
  login: string
  state: PullRequestReviewerState
}

/** Most reviewer faces a row shows; the rest fold into "+N". */
export const PULL_REQUEST_ROW_REVIEWERS_MAX = 3

/** What the phone's list row draws, worked out once here so the component only lays it out. Absent data is absent here. */
export interface PullRequestRowModel {
  title: string
  draft: boolean
  /** When it last changed for the person (ms since epoch). */
  time: number
  /** Line two: repository, then number, then the secondary words. */
  repo: string
  ref: string
  author: { login: string; avatarUrl?: string } | null
  stack: { position: number; total: number } | null
  /** Its one status, which colours the lead mark. */
  status: PullRequestBadge
  /** The same status as a badge, left out where the section the row lists under already says it. */
  badge: PullRequestBadge | null
  reviewers: PullRequestRowReviewer[]
  moreReviewers: number
  /** Unresolved review threads; null when there are none or the service does not say. */
  openThreads: number | null
  diff: { additions: number; deletions: number } | null
  /** Whether a thread already works on it. */
  linked: boolean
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
  row: Pick<MergedPullRequestRow, 'pr' | 'stage' | 'stacked' | 'repoName' | 'service' | 'threads'>,
  options: {
    /** The section it lists under; without one the row says its status itself. */
    section?: PullRequestRowGroup<unknown>['kind']
    stack?: { position: number; total: number }
    showAuthor?: boolean
    showDiffSize?: boolean
  } = {},
): PullRequestRowModel {
  const { pr } = row
  const reviewers = pullRequestRowReviewers(pr)
  const sized = pr.additions !== undefined && pr.deletions !== undefined
  return {
    title: pr.title,
    draft: pr.draft,
    time: pullRequestRowTime(pr),
    repo: row.repoName,
    ref: pullRequestRef(row.service, pr.number),
    author: options.showAuthor !== false && pr.author ? { login: pr.author, avatarUrl: pr.authorAvatarUrl } : null,
    stack: options.stack ?? null,
    status: pullRequestStatusOf(row).badge,
    badge: pullRequestRowBadge(row, options.section ?? 'all'),
    reviewers: reviewers.slice(0, PULL_REQUEST_ROW_REVIEWERS_MAX),
    moreReviewers: Math.max(0, reviewers.length - PULL_REQUEST_ROW_REVIEWERS_MAX),
    openThreads: pr.openThreads ? pr.openThreads : null,
    diff: options.showDiffSize !== false && sized ? { additions: pr.additions!, deletions: pr.deletions! } : null,
    linked: row.threads.length > 0,
  }
}
