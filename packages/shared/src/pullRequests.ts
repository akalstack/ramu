import type {
  ForgeService,
  MergeRules,
  PullRequestChecksState,
  PullRequestFile,
  PullRequestGroup,
  PullRequestReviewStage,
  PullRequestStage,
  PullRequestSummary,
  PullRequestThread,
  PullRequestViewerReview,
  PullRequestWaiting,
  RepositoryPullRequests,
  ReviewVerdict,
  TaskPullRequest,
} from './types'

/** Ramu's own facts about a pull request that the hosting service does not know. */
export interface PullRequestLocalState {
  /** Drafted replies or a drafted review are waiting for the person. */
  draftsReady?: boolean
  /** An agent is working on the pull request's feedback now. */
  agentWorking?: boolean
}

/** The one stage a pull request is in, most pressing first, so every surface names it the same way. */
export function pullRequestStage(
  pr: Pick<PullRequestSummary, 'state' | 'draft' | 'checks' | 'reviewDecision' | 'mergeable' | 'openThreads'>,
  local: PullRequestLocalState = {},
): PullRequestStage {
  if (pr.state === 'merged') return 'merged'
  if (pr.state === 'closed') return 'closed'
  if (local.draftsReady) return 'replies-ready'
  if (local.agentWorking) return 'agent-working'
  if (pr.mergeable === 'conflicts') return 'conflicts'
  if (pr.checks === 'failure') return 'checks-failing'
  if (pr.reviewDecision === 'changes-requested') return 'changes-requested'
  if (pr.draft) return 'draft'
  if (pr.checks === 'pending') return 'checks-pending'
  if (pr.reviewDecision === 'approved' && !pr.openThreads && pr.mergeable !== 'blocked') return 'ready'
  return 'review-required'
}

/**
 * What an open pull request waits on people for, from what the service reports of it and, when known, the rules of the
 * branch it merges into. Null when it waits on nobody: it is approved with nothing left to resolve, or not open.
 */
export function pullRequestWaiting(
  pr: Pick<
    PullRequestSummary,
    'state' | 'reviewDecision' | 'openThreads' | 'requestedReviewers' | 'approvedBy' | 'changesRequestedBy'
  >,
  rules: MergeRules | null = null,
): PullRequestWaiting | null {
  if (pr.state !== 'open') return null
  const approved = pr.approvedBy?.length ?? 0
  // The count still missing when the rules say how many; "someone" when the service only says review is required.
  const approvals =
    rules?.approvals !== undefined
      ? Math.max(0, rules.approvals - approved)
      : pr.reviewDecision === 'review-required'
        ? null
        : 0
  const conversations = rules?.conversations ? (pr.openThreads ?? 0) : 0
  const changesBy = pr.reviewDecision === 'changes-requested' ? (pr.changesRequestedBy ?? []) : []
  const needsReview = approvals !== 0 || pr.reviewDecision === 'review-required'
  // Every required approval is in and review is still required: the missing one is a code owner's.
  const codeOwner = !!rules?.codeOwners && pr.reviewDecision === 'review-required' && approvals === 0
  if (!needsReview && !conversations && pr.reviewDecision !== 'changes-requested') return null
  // Some services keep a reviewer listed after they approved; only those still to answer are waited on.
  const answered = new Set((pr.approvedBy ?? []).map((name) => name.toLowerCase()))
  return {
    approvals: codeOwner ? 1 : approvals,
    from: needsReview || codeOwner ? pr.requestedReviewers.filter((name) => !answered.has(name.toLowerCase())) : [],
    codeOwner,
    conversations,
    changesBy,
    queue: !!rules?.queue,
  }
}

/**
 * Reviewers who approved at the last look and no longer do, with those already known: the service dropped their
 * approval, as it does after a push where the repository asks for a fresh one. Someone who approved again or asked for
 * changes has answered and is no longer listed.
 */
export function dismissedApprovals(
  before: { approvedBy?: string[]; dismissed?: string[] },
  pr: Pick<PullRequestSummary, 'approvedBy' | 'changesRequestedBy'>,
): string[] {
  if (!pr.approvedBy) return before.dismissed ?? []
  const answered = new Set([...pr.approvedBy, ...(pr.changesRequestedBy ?? [])].map((name) => name.toLowerCase()))
  return [...new Set([...(before.dismissed ?? []), ...(before.approvedBy ?? [])])].filter(
    (name) => !answered.has(name.toLowerCase()),
  )
}

/** A list row with what it waits on people for, when it waits on anyone; drafts are not up for review yet. */
export function withPullRequestWaiting(pr: PullRequestSummary, rules: MergeRules | null = null): PullRequestSummary {
  const waiting = pr.draft ? null : pullRequestWaiting(pr, rules)
  return waiting ? { ...pr, waiting } : pr
}

/**
 * Why a pull request waits, in one line, the same on every device: "needs 1 more approval from @ana", "changes
 * requested by @bo", "2 conversations to resolve". Reviewers are named as the service names them.
 */
export function pullRequestWaitingLine(
  waiting: PullRequestWaiting,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  const names = (list: string[]) => list.map((name) => `@${name}`).join(', ')
  const parts: string[] = []
  if (waiting.changesBy.length) parts.push(t('changes requested by {0}', { 0: names(waiting.changesBy) }))
  else if (waiting.codeOwner)
    parts.push(
      waiting.from.length
        ? t('needs a code owner’s approval from {0}', { 0: names(waiting.from) })
        : t('needs a code owner’s approval'),
    )
  else if (waiting.approvals === null)
    parts.push(
      waiting.from.length ? t('waiting on review from {0}', { 0: names(waiting.from) }) : t('no reviewer asked yet'),
    )
  else if (waiting.approvals > 0) {
    const need =
      waiting.approvals === 1 ? t('needs 1 more approval') : t('needs {0} more approvals', { 0: waiting.approvals })
    parts.push(waiting.from.length ? t('{0} from {1}', { 0: need, 1: names(waiting.from) }) : need)
  }
  if (waiting.conversations)
    parts.push(
      waiting.conversations === 1
        ? t('1 conversation to resolve')
        : t('{0} conversations to resolve', { 0: waiting.conversations }),
    )
  if (waiting.dismissed?.length)
    parts.push(
      waiting.dismissed.length === 1
        ? t('{0}’s approval no longer stands', { 0: names(waiting.dismissed) })
        : t('approvals from {0} no longer stand', { 0: names(waiting.dismissed) }),
    )
  return parts.join(' · ')
}

/** The colour a stage is drawn in: the theme's tokens, with merged in the accent like the hosting services do. */
export type PullRequestTone = 'ok' | 'warn' | 'bad' | 'muted' | 'accent'

export const PULL_REQUEST_STAGE_TONE: Record<PullRequestStage, PullRequestTone> = {
  'replies-ready': 'warn',
  'agent-working': 'accent',
  conflicts: 'bad',
  'checks-failing': 'bad',
  'changes-requested': 'warn',
  draft: 'muted',
  'checks-pending': 'muted',
  'review-required': 'ok',
  ready: 'ok',
  merged: 'accent',
  closed: 'bad',
}

export const PULL_REQUEST_REVIEW_STAGE_TONE: Record<PullRequestReviewStage, PullRequestTone> = {
  reviewing: 'accent',
  'review-sent': 'muted',
  approved: 'ok',
  'changes-requested': 'warn',
  'updated-since-review': 'warn',
}

/** English source strings for `t()`; both apps translate them through their own catalogs. */
export const PULL_REQUEST_STAGE_LABEL: Record<PullRequestStage, string> = {
  'replies-ready': 'Replies ready',
  'agent-working': 'Agent working',
  conflicts: 'Has conflicts',
  'checks-failing': 'Checks failing',
  'changes-requested': 'Changes requested',
  draft: 'Draft',
  'checks-pending': 'Checks running',
  'review-required': 'Waiting on review',
  ready: 'Ready to merge',
  merged: 'Merged',
  closed: 'Closed',
}

/** English source strings for `t()` on a thread reviewing someone else's pull request. */
export const PULL_REQUEST_REVIEW_STAGE_LABEL: Record<PullRequestReviewStage, string> = {
  reviewing: 'Reviewing',
  'review-sent': 'Review sent',
  approved: 'Approved',
  'changes-requested': 'Changes requested',
  'updated-since-review': 'Updated since your review',
}

export interface PullRequestReviewStageInput {
  state: PullRequestSummary['state']
  headCommit?: string
  viewerReview?: Pick<PullRequestViewerReview, 'verdict' | 'current' | 'reviewedAt' | 'latestCommitAt'>
  /** Commit SHA at the time a review was sent from Ramu, before the service's next read catches up. */
  reviewedCommit?: string
  /** Verdict sent from Ramu, before the service's next read catches up. */
  reviewedVerdict?: ReviewVerdict
  /** When the review was sent from Ramu (ms since epoch). */
  reviewedAt?: number
}

export interface PullRequestReviewLocalState extends PullRequestLocalState {
  /** A review draft batch exists for this pull request and has not been sent yet. */
  hasReviewDraft?: boolean
}

/**
 * Where the person's review stands on a pull request this thread is reviewing rather than authoring.
 * Returns undefined for merged or closed pull requests so they keep their terminal stage.
 */
export function pullRequestReviewStage(
  pr: PullRequestReviewStageInput,
  local: PullRequestReviewLocalState = {},
): PullRequestReviewStage | undefined {
  if (pr.state !== 'open') return undefined
  if (local.agentWorking || local.draftsReady || local.hasReviewDraft) return 'reviewing'
  const hasLocalReview =
    pr.reviewedVerdict !== undefined || pr.reviewedCommit !== undefined || pr.reviewedAt !== undefined
  const viewerReview = pr.viewerReview
  if (!hasLocalReview && !viewerReview) return 'reviewing'
  const forgeNewer =
    !!viewerReview &&
    (pr.reviewedAt === undefined ||
      (typeof viewerReview.reviewedAt === 'number' && viewerReview.reviewedAt > pr.reviewedAt))
  if (!forgeNewer && pr.reviewedCommit && pr.headCommit) {
    if (pr.headCommit !== pr.reviewedCommit) return 'updated-since-review'
  } else if (viewerReview) {
    const newCommits =
      !viewerReview.current ||
      (typeof viewerReview.latestCommitAt === 'number' &&
        typeof viewerReview.reviewedAt === 'number' &&
        viewerReview.latestCommitAt > viewerReview.reviewedAt)
    if (newCommits) return 'updated-since-review'
  }
  const verdict = forgeNewer ? viewerReview?.verdict : (pr.reviewedVerdict ?? viewerReview?.verdict)
  if (verdict === 'approve' || verdict === 'approve-with-suggestions') return 'approved'
  if (verdict === 'request-changes' || verdict === 'reject') return 'changes-requested'
  return 'review-sent'
}

/**
 * Where a reviewed pull request stands for its reviewer, once they have already reviewed it:
 * - `unknown`: the hosting service could not check post-review activity (fall back to keeping it in Needs your review).
 * - `waiting`: nothing happened since their latest review ("Waiting on author", in Waiting on others).
 * - `re-requested`: review was re-requested after their latest review ("Re-review requested").
 * - `commits`: the author pushed new commits after their latest review ("New commits since your review").
 * - `replies`: someone else replied to or commented on their threads after their latest review ("1 new reply" / "{0} new replies").
 */
export type PullRequestReviewFollowUp =
  | { kind: 'unknown' }
  | { kind: 'waiting' }
  | { kind: 're-requested'; at: number }
  | { kind: 'commits'; at: number }
  | { kind: 'replies'; count: number; at: number }

/**
 * Post-review activity on a pull request where the person is a reviewer and has already reviewed it.
 * Precedence: re-request > new commits > replies. Null when the pull request is theirs, not a review request, or
 * has not been reviewed by them yet.
 */
export function pullRequestReviewFollowUp(
  pr: Pick<PullRequestSummary, 'group' | 'viewerReview' | 'updatedAt'>,
): PullRequestReviewFollowUp | null {
  if (pr.group !== 'review' || !pr.viewerReview) return null
  const review = pr.viewerReview
  const reviewedAt = review.reviewedAt
  if (typeof reviewedAt !== 'number' || reviewedAt <= 0) return { kind: 'unknown' }
  if (typeof review.reRequestedAt === 'number' && review.reRequestedAt > reviewedAt) {
    return { kind: 're-requested', at: review.reRequestedAt }
  }
  const hasNewCommits =
    (typeof review.latestCommitAt === 'number' && review.latestCommitAt > reviewedAt) || !review.current
  if (hasNewCommits) {
    const at =
      typeof review.latestCommitAt === 'number' && review.latestCommitAt > reviewedAt
        ? review.latestCommitAt
        : pr.updatedAt
    return { kind: 'commits', at }
  }
  if (typeof review.latestReplyAt === 'number' && review.latestReplyAt > reviewedAt) {
    return { kind: 'replies', count: Math.max(1, review.replyCount ?? 1), at: review.latestReplyAt }
  }
  return { kind: 'waiting' }
}

/**
 * The timestamp a pull request row shows: when post-review activity happened on a reviewed pull request that returned
 * to Needs your review, otherwise the pull request's `updatedAt`.
 */
export function pullRequestRowTime(
  pr: Pick<PullRequestSummary, 'state' | 'group' | 'viewerReview' | 'updatedAt'>,
): number {
  if (pr.state !== 'open') return pr.updatedAt
  const followUp = pullRequestReviewFollowUp(pr)
  if (
    followUp &&
    (followUp.kind === 're-requested' || followUp.kind === 'commits' || followUp.kind === 'replies') &&
    followUp.at > 0
  ) {
    return followUp.at
  }
  return pr.updatedAt
}

export interface PullRequestStageWord {
  label: string
  values?: Record<string, string | number>
  tone: PullRequestTone
  running: boolean
}

/**
 * A stage as the one coloured word a list row or header ends on (docs/contributing/ui.md): amber, red or green only while the next
 * step is the person's, quiet while it waits on others, with the running ring while checks run or an agent works. A
 * review asked of the person and still owed reads "Review requested"; once reviewed, it reads "Waiting on author" until
 * re-requested, new commits arrive, or someone replies to their threads (falling back to "You reviewed" when unknown).
 */
export function pullRequestStageWord(
  stage: PullRequestStage,
  {
    reviewed = false,
    asked = false,
    yours = true,
    followUp = null,
  }: {
    reviewed?: boolean
    asked?: boolean
    yours?: boolean
    followUp?: PullRequestReviewFollowUp | null
  } = {},
): PullRequestStageWord {
  if (
    stage !== 'merged' &&
    stage !== 'closed' &&
    stage !== 'replies-ready' &&
    stage !== 'agent-working' &&
    followUp &&
    followUp.kind !== 'unknown'
  ) {
    switch (followUp.kind) {
      case 'waiting':
        return { label: 'Waiting on author', tone: 'muted', running: false }
      case 're-requested':
        return { label: 'Re-review requested', tone: 'warn', running: false }
      case 'commits':
        return { label: 'New commits since your review', tone: 'warn', running: false }
      case 'replies':
        return {
          label: followUp.count === 1 ? '1 new reply' : '{0} new replies',
          ...(followUp.count === 1 ? {} : { values: { 0: followUp.count } }),
          tone: 'warn',
          running: false,
        }
    }
  }
  const requested = asked && !reviewed && stage === 'review-required'
  const own = PULL_REQUEST_STAGE_TONE[stage]
  // Violet is kept for running work, which the ring already shows; merged keeps the services' own colour.
  const tone: PullRequestTone =
    stage === 'merged' ? 'accent' : !yours || reviewed ? 'muted' : requested ? 'warn' : own === 'accent' ? 'muted' : own
  return {
    label: reviewed ? 'You reviewed' : requested ? 'Review requested' : PULL_REQUEST_STAGE_LABEL[stage],
    tone,
    running: stage === 'checks-pending' || stage === 'agent-working',
  }
}

/**
 * What a pull request waits on people for, as a line beside its stage; null when its stage is not a wait on people
 * or the service did not say. A stage badge stays short, and this says the rest.
 */
export function pullRequestWaitingDetail(
  stage: PullRequestStage,
  waiting: PullRequestWaiting | undefined,
  t: (key: string, values?: Record<string, string | number>) => string,
): string | null {
  if (!waiting || (stage !== 'review-required' && stage !== 'changes-requested')) return null
  return pullRequestWaitingLine(waiting, t) || null
}

/** Tone of a thread's pull request stage, using the reviewer's stage when this thread is reviewing it. */
export function pullRequestStageTone(pr: Pick<TaskPullRequest, 'stage' | 'reviewStage'>): PullRequestTone {
  return pr.reviewStage ? PULL_REQUEST_REVIEW_STAGE_TONE[pr.reviewStage] : PULL_REQUEST_STAGE_TONE[pr.stage]
}

/**
 * A stage in words, with the reason in its place when the pull request waits on people and the service said for what:
 * "needs 1 more approval from @ana" instead of "Waiting on review". Review threads show where the person's review stands.
 */
export function pullRequestStageDetail(
  pr: Pick<TaskPullRequest, 'stage' | 'waiting' | 'reviewStage'>,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  if (pr.reviewStage) return t(PULL_REQUEST_REVIEW_STAGE_LABEL[pr.reviewStage])
  return pullRequestWaitingDetail(pr.stage, pr.waiting, t) ?? t(PULL_REQUEST_STAGE_LABEL[pr.stage])
}

/**
 * How a pull request row reads where its next step is the person's: what an agent prepared, when it prepared
 * something, otherwise its stage. Both apps pass their own `t`.
 */
export function pullRequestRowDetail(
  pr: Pick<TaskPullRequest, 'number' | 'stage' | 'prepared' | 'waiting' | 'reviewStage'>,
  t: (key: string, values?: Record<string, string | number>) => string,
): string {
  const what =
    pr.stage === 'replies-ready' && pr.prepared
      ? pr.prepared.kind === 'review'
        ? t('Review drafted')
        : t(pr.prepared.count === 1 ? '1 reply drafted' : '{0} replies drafted', { 0: pr.prepared.count })
      : pullRequestStageDetail(pr, t)
  return `#${pr.number} · ${what}`
}

/** Stages where the next step is the person's, so Needs you and the phone can surface them. */
export function stageNeedsYou(stage: PullRequestStage): boolean {
  return stage === 'replies-ready' || stage === 'ready' || stage === 'conflicts'
}

/** Ready for review with nobody asked to review it: the wait cannot end until the person asks someone. */
export function pullRequestNeedsReviewer(
  pr: Pick<TaskPullRequest, 'stage' | 'waiting' | 'role' | 'reviewStage'>,
): boolean {
  if (pr.role === 'reviewer' || pr.reviewStage) return false
  return pr.stage === 'review-required' && !!pr.waiting && pr.waiting.approvals !== 0 && pr.waiting.from.length === 0
}

/** Which icon a pull request uses: the hosting services' shapes for open, draft, merged and closed. */
export function pullRequestGlyph(pr: { state: PullRequestSummary['state']; draft: boolean }) {
  if (pr.state === 'merged') return 'merged' as const
  if (pr.state === 'closed') return 'closed' as const
  return pr.draft ? ('draft' as const) : ('open' as const)
}

const GROUP_ORDER: PullRequestGroup[] = ['mine', 'review', 'other']

/** Rows split into Yours, Review requested and Other, each newest first; empty groups are left out. */
export function groupPullRequests<T extends Pick<PullRequestSummary, 'group' | 'updatedAt'>>(
  rows: T[],
): { group: PullRequestGroup; rows: T[] }[] {
  return GROUP_ORDER.map((group) => ({
    group,
    rows: rows.filter((row) => row.group === group).sort((a, b) => b.updatedAt - a.updatedAt),
  })).filter((entry) => entry.rows.length)
}

/** Matches a search against number, title, author and branch. */
export function matchesPullRequest(
  pr: Pick<PullRequestSummary, 'number' | 'title' | 'author' | 'headBranch'>,
  search: string,
): boolean {
  const words = search.trim().toLowerCase().replace(/^#/, '').split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = `${pr.number} ${pr.title} ${pr.author ?? ''} ${pr.headBranch}`.toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/** Many checks as one state: any failure, else anything still running, else passed; null with none that count. */
export function checksRollup(
  checks: { state: 'pending' | 'success' | 'failure' | 'skipped' }[],
): PullRequestChecksState {
  if (checks.some((check) => check.state === 'failure')) return 'failure'
  if (checks.some((check) => check.state === 'pending')) return 'pending'
  return checks.some((check) => check.state === 'success') ? 'success' : null
}

/** The tabs of the Pull requests page, the same on the desktop and the phone. */
export type PullRequestFilter = 'needs-you' | 'mine' | 'review' | 'open' | 'closed'

export const PULL_REQUEST_FILTERS: PullRequestFilter[] = ['needs-you', 'mine', 'review', 'open', 'closed']

/** English source strings for `t()`. */
export const PULL_REQUEST_FILTER_LABEL: Record<PullRequestFilter, string> = {
  'needs-you': 'Needs you',
  mine: 'Yours',
  review: 'To review',
  open: 'All open',
  closed: 'Closed',
}

const OUTSIDE_REPO = /^outside:([A-Za-z0-9][A-Za-z0-9_-]{0,38})\/([A-Za-z0-9._-]{1,100})$/
/** `outside:<service>@<server>/<path>`: a repository on another service, named by where it lives. */
const OUTSIDE_ELSEWHERE =
  /^outside:(gitlab|bitbucket|azure)@([a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?::\d{1,5})?)\/(.{1,600})$/
/** Characters no service allows in a repository path part, and that would change what the id means. */
const REFUSED_IN_PART = /[/\\:@?#*"<>|;$,+=[\]{}\p{Cc}]/u
/** One part of a repository path: no separators or refused characters, no outer spaces, and never `.` or `..`. */
const pathPart = (part: string) =>
  part.length > 0 &&
  part.length <= 100 &&
  part.trim() === part &&
  part !== '.' &&
  part !== '..' &&
  !REFUSED_IN_PART.test(part)
/** How many parts each service's repository path has: GitLab nests groups, Azure DevOps names organization and project. */
const PATH_PARTS: Record<Exclude<ForgeService, 'github'>, [number, number]> = {
  gitlab: [2, 20],
  bitbucket: [2, 2],
  azure: [3, 3],
}

/** Where a repository no project holds lives, for one on a service other than GitHub. */
export interface OutsidePlace {
  service: Exclude<ForgeService, 'github'>
  /** The service's server, such as `gitlab.com` or a self-managed GitLab's host. */
  origin: string
  /** `group/project` on GitLab, `workspace/repo` on Bitbucket, `organization/project/repo` on Azure DevOps. */
  repository: string
}

/**
 * The repository id of a repository no project holds, listed for the pull requests that involve the person: a GitHub
 * one by `owner/repo` alone, as it always was, and one elsewhere with its service and server.
 */
export const outsideRepoId = (repository: string, place?: Omit<OutsidePlace, 'repository'>) =>
  place ? `outside:${place.service}@${place.origin.toLowerCase()}/${repository}` : `outside:${repository}`

/** The service, server and path an `outside:` id names on a service other than GitHub; null otherwise. */
export function outsidePlace(repoId: string): OutsidePlace | null {
  const match = OUTSIDE_ELSEWHERE.exec(repoId)
  if (!match) return null
  const service = match[1] as OutsidePlace['service']
  const parts = match[3]!.split('/')
  const [least, most] = PATH_PARTS[service]
  if (parts.length < least || parts.length > most) return null
  if (!parts.every(pathPart)) return null
  return { service, origin: match[2]!, repository: match[3]! }
}

/**
 * The repository path an `outside:` repository id names (`owner/repo` on GitHub, the service's own path elsewhere);
 * null for a project's repository or a malformed id.
 */
export function outsideRepository(repoId: string): string | null {
  const elsewhere = outsidePlace(repoId)
  if (elsewhere) return elsewhere.repository
  const match = OUTSIDE_REPO.exec(repoId)
  if (!match || match[2] === '.' || match[2] === '..') return null
  return `${match[1]}/${match[2]}`
}

/** The HTTPS address that clones the repository an `outside:` id names on a service other than GitHub. */
export function outsideCloneUrl(place: OutsidePlace): string {
  if (place.service !== 'azure') return `https://${place.origin}/${place.repository}.git`
  const [organization, project, repo] = place.repository.split('/').map(encodeURIComponent)
  return `https://${place.origin}/${organization}/${project}/_git/${repo}`
}

/**
 * Whether the pull request at `url` belongs to the repository an `outside:` id names on a service other than GitHub,
 * read from where each service puts it in the address.
 */
export function inOutsidePlace(place: OutsidePlace, url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' || parsed.host.toLowerCase() !== place.origin) return false
  let path: string
  try {
    path = decodeURIComponent(parsed.pathname)
  } catch {
    return false
  }
  const marker = { gitlab: '/-/merge_requests/', bitbucket: '/pull-requests/', azure: '/pullrequest/' }[place.service]
  const at = path.toLowerCase().indexOf(marker)
  if (at < 0) return false
  const before = path.slice(1, at)
  // Azure DevOps puts `_git` between the project and the repository.
  const repository = place.service === 'azure' ? before.replace(/^([^/]+\/[^/]+)\/_git\//, '$1/') : before
  return repository.toLowerCase() === place.repository.toLowerCase()
}

/** One row of the Pull requests page: a pull request with the repository it came from and where it stands. */
export interface PullRequestRow {
  pr: PullRequestSummary
  stage: PullRequestStage
  projectId: string
  projectName: string
  repoId: string
  repoName: string
  threads: { taskId: string; title: string }[]
  /** From a repository in no project: Ramu reads and acts on it through the service alone, with no checkout. */
  outside: boolean
  /** The hosting service it lives on. */
  service: ForgeService
}

/** Each hosting service's own name, as people know it. */
export const FORGE_NAMES: Record<ForgeService, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  azure: 'Azure DevOps',
}

/** A pull request's number the way its service writes it: GitLab and Azure DevOps use `!12`, the others `#12`. */
export function pullRequestRef(service: ForgeService, number: number): string {
  return `${service === 'gitlab' || service === 'azure' ? '!' : '#'}${number}`
}

/** Every repository's pull requests as one list, newest change first. */
export function pullRequestRows(repositories: RepositoryPullRequests[]): PullRequestRow[] {
  return repositories
    .flatMap((repo) =>
      repo.pullRequests.map((pr) => ({
        pr,
        stage: pullRequestStage(pr, repo.local[pr.url]),
        projectId: repo.projectId,
        projectName: repo.projectName,
        repoId: repo.repoId,
        repoName: repo.repoName,
        threads: repo.threads?.[pr.url] ?? [],
        outside: !!repo.outside,
        // A list without a service is GitHub's, as the type documents.
        service: repo.service ?? 'github',
      })),
    )
    .sort((a, b) => b.pr.updatedAt - a.pr.updatedAt)
}

/** A row of the Pull requests page as one host lists it. */
export interface HostPullRequestRow extends PullRequestRow {
  host: string
}

/**
 * A pull request on the Pull requests page across hosts: shown once however many hosts have a checkout of its
 * repository, and opened on the host in `host`. `sources` holds every host's row, that one first.
 */
export interface MergedPullRequestRow extends HostPullRequestRow {
  sources: HostPullRequestRow[]
}

/**
 * Every host's pull requests as one list, newest change first. A pull request listed by several hosts opens where the
 * work on it is: a host with a checkout before one without, then a host with a thread on it, then the earliest host in
 * `preferred` (the one on screen first), then the order of `hosts`.
 */
export function mergedPullRequestRows(
  hosts: { host: string; repositories: RepositoryPullRequests[] }[],
  preferred: readonly string[] = [],
): MergedPullRequestRow[] {
  const rank = (row: HostPullRequestRow) => {
    const index = preferred.indexOf(row.host)
    return [row.outside ? 1 : 0, row.threads.length ? 0 : 1, index < 0 ? preferred.length : index]
  }
  const before = (a: HostPullRequestRow, b: HostPullRequestRow) => {
    const [x, y] = [rank(a), rank(b)]
    const at = x.findIndex((value, i) => value !== y[i])
    return at < 0 ? 0 : x[at]! - y[at]!
  }
  const byUrl = new Map<string, HostPullRequestRow[]>()
  for (const { host, repositories } of hosts)
    for (const row of pullRequestRows(repositories)) {
      const list = byUrl.get(row.pr.url) ?? []
      list.push({ ...row, host })
      byUrl.set(row.pr.url, list)
    }
  return [...byUrl.values()]
    .map((list) => {
      const sources = [...list].sort(before)
      return { ...sources[0]!, sources }
    })
    .sort((a, b) => b.pr.updatedAt - a.pr.updatedAt)
}

/**
 * Names a repository the same on every host, for the page's repository filter: hosts with a checkout of one
 * repository list it under the same project and repository names.
 */
export const pullRequestRepoKey = (entry: { service?: ForgeService; projectName: string; repoName: string }) =>
  [entry.service ?? 'github', entry.projectName, entry.repoName].join('\n')

/**
 * Whether the next step on an open pull request is the person's: a review someone asked of them that they have not
 * reviewed yet (or that had new activity since their review, or whose post-review activity is unknown), or one of
 * their own that is ready to merge, has replies drafted, or is blocked on conflicts, failing checks or requested changes.
 */
export function pullRequestNeedsYou(row: Pick<PullRequestRow, 'pr' | 'stage'>): boolean {
  if (row.pr.state !== 'open') return false
  if (row.pr.group === 'review') {
    if (row.stage === 'replies-ready') return true
    const followUp = pullRequestReviewFollowUp(row.pr)
    return !followUp || followUp.kind !== 'waiting'
  }
  return (
    row.pr.group === 'mine' &&
    (stageNeedsYou(row.stage) || row.stage === 'checks-failing' || row.stage === 'changes-requested')
  )
}

/**
 * The groups of the Pull requests list: reviews asked of the person, their own pull requests whose next step is theirs,
 * then every other open one, which waits on someone else (checks, reviewers, its author).
 */
export const PULL_REQUEST_GROUPS = ['review', 'yours', 'waiting'] as const
export type PullRequestListGroup = (typeof PULL_REQUEST_GROUPS)[number]

/** English source strings for `t()`. */
export const PULL_REQUEST_GROUP_LABEL: Record<PullRequestListGroup, string> = {
  review: 'Needs your review',
  yours: 'Yours',
  waiting: 'Waiting on others',
}

/**
 * Which group an open pull request lists under. Reviews needing attention come first (unreviewed, with activity after
 * the person's latest review, or unknown); reviewed pull requests with no new activity move to Waiting on others.
 * Their own blocked or ready pull requests are Yours. The first two groups are exactly what `pullRequestNeedsYou`
 * counts. Null for merged and closed ones.
 */
export function pullRequestGroupOf(row: Pick<PullRequestRow, 'pr' | 'stage'>): PullRequestListGroup | null {
  if (row.pr.state !== 'open') return null
  if (!pullRequestNeedsYou(row)) return 'waiting'
  return row.pr.group === 'review' ? 'review' : 'yours'
}

export function inPullRequestFilter(row: Pick<PullRequestRow, 'pr' | 'stage'>, filter: PullRequestFilter): boolean {
  if (filter === 'closed') return row.pr.state !== 'open'
  if (row.pr.state !== 'open') return false
  if (filter === 'needs-you') return pullRequestNeedsYou(row)
  if (filter === 'mine') return row.pr.group === 'mine'
  if (filter === 'review') return row.pr.group === 'review'
  return true
}

/** The search on the Pull requests page also matches the project and repository a row came from. */
export function matchesPullRequestRow(row: PullRequestRow, search: string): boolean {
  const words = search.trim().toLowerCase().replace(/^#/, '').split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack =
    `${row.pr.number} ${row.pr.title} ${row.pr.author ?? ''} ${row.pr.headBranch} ${row.pr.baseBranch} ${row.projectName} ${row.repoName} ${FORGE_NAMES[row.service]} ${(row.pr.labels ?? []).join(' ')} ${row.pr.requestedReviewers.join(' ')}`.toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/** Open-state filters shared by the desktop toolbar and phone chips. */
export type PullRequestOpenFilter = Exclude<PullRequestFilter, 'closed'>

export const PULL_REQUEST_OPEN_FILTERS: readonly PullRequestOpenFilter[] = ['open', 'needs-you', 'mine', 'review']

/** A repository's display name: its project and repository, or just the name when both match. */
export const pullRequestRepoDisplay = (entry: Pick<PullRequestRow, 'projectName' | 'repoName'>): string =>
  entry.projectName === entry.repoName ? entry.repoName : `${entry.projectName} / ${entry.repoName}`

/** How the Pull requests page orders its rows. */
export type PullRequestSort = 'updated' | 'readiness' | 'oldest'

export const PULL_REQUEST_SORTS: readonly PullRequestSort[] = ['updated', 'readiness', 'oldest']

/** English source strings for `t()`. */
export const PULL_REQUEST_SORT_LABEL: Record<PullRequestSort, string> = {
  updated: 'Recently updated',
  readiness: 'Closest to merging',
  oldest: 'Oldest updated',
}

/** How the Pull requests list groups its rows. */
export type PullRequestGrouping = 'needs' | 'repo' | 'none'

export const PULL_REQUEST_GROUPINGS: readonly PullRequestGrouping[] = ['needs', 'repo', 'none']

/** English source strings for `t()`. */
export const PULL_REQUEST_GROUPING_LABEL: Record<PullRequestGrouping, string> = {
  needs: 'By what it needs',
  repo: 'By repository',
  none: 'None',
}

/** Per-device customization for the Pull requests list, shared by the desktop and the phone. */
export interface PullRequestListPrefs {
  sort: PullRequestSort
  grouping: PullRequestGrouping
  hideDrafts: boolean
  showDiffSize: boolean
  showAuthor: boolean
}

export const DEFAULT_PULL_REQUEST_LIST_PREFS: PullRequestListPrefs = {
  sort: 'updated',
  grouping: 'needs',
  hideDrafts: false,
  showDiffSize: true,
  showAuthor: true,
}

const isPullRequestSort = (value: unknown): value is PullRequestSort =>
  value === 'updated' || value === 'readiness' || value === 'oldest'

const isPullRequestGrouping = (value: unknown): value is PullRequestGrouping =>
  value === 'needs' || value === 'repo' || value === 'none'

/** Reads saved list preferences from JSON, falling back field by field when missing or invalid. */
export function parsePullRequestListPrefs(
  raw: string | null | undefined,
  fallback: Partial<PullRequestListPrefs> = {},
): PullRequestListPrefs {
  const base: PullRequestListPrefs = { ...DEFAULT_PULL_REQUEST_LIST_PREFS, ...fallback }
  if (!raw) return base
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return base
    const obj = parsed as Record<string, unknown>
    return {
      sort: isPullRequestSort(obj.sort) ? obj.sort : base.sort,
      grouping: isPullRequestGrouping(obj.grouping) ? obj.grouping : base.grouping,
      hideDrafts: typeof obj.hideDrafts === 'boolean' ? obj.hideDrafts : base.hideDrafts,
      showDiffSize: typeof obj.showDiffSize === 'boolean' ? obj.showDiffSize : base.showDiffSize,
      showAuthor: typeof obj.showAuthor === 'boolean' ? obj.showAuthor : base.showAuthor,
    }
  } catch {
    return base
  }
}

/** Whether any list preference differs from the defaults, so Customize can mark itself active. */
export function isCustomizedPullRequestListPrefs(prefs: PullRequestListPrefs): boolean {
  return (
    prefs.sort !== DEFAULT_PULL_REQUEST_LIST_PREFS.sort ||
    prefs.grouping !== DEFAULT_PULL_REQUEST_LIST_PREFS.grouping ||
    prefs.hideDrafts !== DEFAULT_PULL_REQUEST_LIST_PREFS.hideDrafts ||
    prefs.showDiffSize !== DEFAULT_PULL_REQUEST_LIST_PREFS.showDiffSize ||
    prefs.showAuthor !== DEFAULT_PULL_REQUEST_LIST_PREFS.showAuthor
  )
}

/** One section of a grouped Pull requests list. */
export interface PullRequestRowGroup<T> {
  key: string
  kind: PullRequestListGroup | 'repo' | 'all'
  /** English copy key for `needs` groups, repository display name for `repo`, empty for ungrouped. */
  label: string
  rows: T[]
}

/**
 * Splits already-sorted pull request rows according to the chosen grouping: by whose move it is (matching
 * `pullRequestGroupOf`), by repository alphabetically, or ungrouped. Merged and closed lists stay flat under `needs`.
 */
export function groupPullRequestRows<
  T extends Pick<PullRequestRow, 'pr' | 'stage' | 'projectName' | 'repoName' | 'service'>,
>(rows: readonly T[], grouping: PullRequestGrouping, closed = false): PullRequestRowGroup<T>[] {
  if (!rows.length) return []
  if (grouping === 'none' || (closed && grouping === 'needs')) {
    return [{ key: 'all', kind: 'all', label: '', rows: [...rows] }]
  }
  if (grouping === 'repo') {
    const byRepo = new Map<string, { label: string; rows: T[] }>()
    for (const row of rows) {
      const key = pullRequestRepoKey(row)
      const entry = byRepo.get(key)
      if (entry) entry.rows.push(row)
      else byRepo.set(key, { label: pullRequestRepoDisplay(row), rows: [row] })
    }
    return [...byRepo.entries()]
      .sort((a, b) => a[1].label.localeCompare(b[1].label))
      .map(([key, entry]) => ({ key, kind: 'repo' as const, label: entry.label, rows: entry.rows }))
  }
  return PULL_REQUEST_GROUPS.map((group) => ({
    key: group,
    kind: group,
    label: PULL_REQUEST_GROUP_LABEL[group],
    rows: rows.filter((row) => pullRequestGroupOf(row) === group),
  })).filter((entry) => entry.rows.length > 0)
}

/** Closest to merging first: ready, then waiting on checks or review, then blocked, drafts last. */
const READINESS: PullRequestStage[] = [
  'ready',
  'checks-pending',
  'review-required',
  'replies-ready',
  'agent-working',
  'changes-requested',
  'checks-failing',
  'conflicts',
  'draft',
  'merged',
  'closed',
]

/** Rows by most recent change, oldest change, or how close each is to merging (newest first within a stage). */
export function sortPullRequestRows<T extends Pick<PullRequestRow, 'pr' | 'stage'>>(
  rows: T[],
  sort: PullRequestSort,
): T[] {
  if (sort === 'oldest') return [...rows].sort((a, b) => pullRequestRowTime(a.pr) - pullRequestRowTime(b.pr))
  const sorted = [...rows].sort((a, b) => pullRequestRowTime(b.pr) - pullRequestRowTime(a.pr))
  if (sort === 'updated') return sorted
  return sorted.sort((a, b) => READINESS.indexOf(a.stage) - READINESS.indexOf(b.stage))
}

/** One line of a pull request file's diff, with the line numbers on either side where it has them. */
export interface PatchRow {
  kind: 'hunk' | 'add' | 'del' | 'context' | 'note'
  text: string
  /** The line in the base version; absent on an added line. */
  old?: number
  /** The line in the pull request's version, which inline comments attach to; absent on a removed line. */
  new?: number
}

/** A file's unified diff hunks as rows numbered from each hunk header, as the services' own diff views number them. */
export function patchRows(patch: string): PatchRow[] {
  const rows: PatchRow[] = []
  let oldLine = 0
  let newLine = 0
  for (const line of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (header) {
      oldLine = Number(header[1])
      newLine = Number(header[2])
      rows.push({ kind: 'hunk', text: line })
    } else if (line.startsWith('+')) rows.push({ kind: 'add', text: line.slice(1), new: newLine++ })
    else if (line.startsWith('-')) rows.push({ kind: 'del', text: line.slice(1), old: oldLine++ })
    // "\ No newline at end of file" belongs to the line above and has no number of its own.
    else if (line.startsWith('\\')) rows.push({ kind: 'note', text: line.slice(1).trim() })
    else rows.push({ kind: 'context', text: line.slice(1), old: oldLine++, new: newLine++ })
  }
  return rows
}

/** The one thing to do next on a pull request, which its Overview offers first, as GitHub's Overview page does. */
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
  | 'wait-agent'
  | 'none'

/**
 * What comes next, most pressing first: on one's own pull request the fixes are one's own (failing checks, requested
 * changes, conflicts); on someone else's, the review is.
 */
export function pullRequestNextStep(
  pr: Pick<PullRequestSummary, 'state' | 'draft' | 'mergeable' | 'checks' | 'viewerReview' | 'group' | 'updatedAt'>,
  stage: PullRequestStage,
  mine: boolean,
): PullRequestNextStep {
  const step = nextStep(pr, stage, mine)
  if (step !== 'review') return step
  const followUp = pullRequestReviewFollowUp(pr)
  if (followUp && (followUp.kind === 're-requested' || followUp.kind === 'commits' || followUp.kind === 'replies'))
    return 'review'
  // Already reviewed as it stands: what comes next is its author's, or another reviewer's.
  return pr.viewerReview?.current ? 'wait-review' : step
}

/**
 * The person reviewed someone else's pull request as it stands, and it still waits on review: a review sent as a
 * comment decides nothing, and an approval may not be the only one needed. Post-review activity (a re-request, new
 * commits or new replies) means their review is needed again.
 */
export const reviewedByYou = (
  pr: Pick<PullRequestSummary, 'group' | 'viewerReview'> & Partial<Pick<PullRequestSummary, 'updatedAt'>>,
  stage: PullRequestStage,
): boolean => {
  if (stage !== 'review-required' || pr.group === 'mine' || !pr.viewerReview?.current) return false
  const followUp = pullRequestReviewFollowUp({
    group: pr.group,
    viewerReview: pr.viewerReview,
    updatedAt: pr.updatedAt ?? 0,
  })
  return !followUp || followUp.kind === 'waiting' || followUp.kind === 'unknown'
}

function nextStep(
  pr: Pick<PullRequestSummary, 'state' | 'draft' | 'mergeable' | 'checks'>,
  stage: PullRequestStage,
  mine: boolean,
): PullRequestNextStep {
  if (pr.state !== 'open') return 'none'
  switch (stage) {
    case 'replies-ready':
      return 'send-replies'
    case 'agent-working':
      return 'wait-agent'
    case 'conflicts':
      return mine ? 'resolve-conflicts' : 'review'
    case 'checks-failing':
      return mine ? 'fix-checks' : 'review'
    case 'changes-requested':
      return mine ? 'address-comments' : 'wait-review'
    case 'draft':
      return mine ? 'mark-ready' : 'none'
    case 'checks-pending':
      return 'wait-checks'
    case 'ready':
      return 'merge'
    default:
      if (pr.mergeable === 'behind') return 'update-branch'
      return mine ? 'wait-review' : 'review'
  }
}

/** How Merge is offered: now, through the service's own automatic merge once it allows one, or not at all. */
export type PullRequestMergeOffer = 'now' | 'when-ready' | 'none'

/**
 * Whether the hosting service would take a merge now. Its own verdict decides; where it gives none, a missing approval
 * or a conversation its rules want resolved does. A held pull request can still be left to merge on its own where the
 * service has that, so the person does not come back for it.
 */
export function pullRequestMergeOffer(
  pr: Pick<PullRequestSummary, 'state' | 'draft' | 'mergeable' | 'waiting'>,
  autoMerge: boolean,
): PullRequestMergeOffer {
  if (pr.state !== 'open' || pr.draft || pr.mergeable === 'conflicts') return 'none'
  if (pr.mergeable === 'clean') return 'now'
  const held =
    pr.mergeable !== 'unknown' || (!!pr.waiting && (pr.waiting.approvals !== 0 || pr.waiting.conversations > 0))
  if (!held) return 'now'
  return autoMerge ? 'when-ready' : 'none'
}

export type ReviewThreadFilter = 'open' | 'resolved' | 'all'

/** The review threads a filter shows, in the order picked: by their latest comment, as GitHub's Overview sorts them. */
export function shownReviewThreads(
  threads: readonly PullRequestThread[],
  filter: ReviewThreadFilter,
  order: 'newest' | 'oldest',
  search = '',
): PullRequestThread[] {
  const last = (entry: PullRequestThread) => entry.comments.at(-1)?.createdAt ?? 0
  return threads
    .filter((entry) => (filter === 'all' ? true : filter === 'open' ? !entry.resolved : entry.resolved))
    .filter((entry) => matchesReviewThread(entry, search))
    .sort((a, b) => (order === 'newest' ? last(b) - last(a) : last(a) - last(b)))
}

const searchWords = (search: string) => search.trim().toLowerCase().split(/\s+/).filter(Boolean)

/** Whether every word of a search is in a review thread's file, its authors or what they wrote. */
export function matchesReviewThread(thread: PullRequestThread, search: string): boolean {
  const words = searchWords(search)
  if (!words.length) return true
  const haystack = [thread.path ?? '', ...thread.comments.map((comment) => `${comment.author ?? ''} ${comment.body}`)]
    .join('\n')
    .toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/** Whether every word of a search is in a changed file's path or its diff, so a file is found by name or by code. */
export function matchesPullRequestFile(file: Pick<PullRequestFile, 'path' | 'previousPath' | 'patch'>, search: string) {
  const words = searchWords(search)
  if (!words.length) return true
  const haystack = `${file.path}\n${file.previousPath ?? ''}\n${file.patch ?? ''}`.toLowerCase()
  return words.every((word) => haystack.includes(word))
}

/** Whether one diff line holds a word of the search, so the lines that made a file match can be marked. */
export function diffLineMatches(text: string, search: string): boolean {
  const words = searchWords(search)
  if (!words.length) return false
  const line = text.toLowerCase()
  return words.some((word) => line.includes(word))
}

/**
 * Whether a pull request moved past the diff being reviewed: both heads known and different. A diff read without its
 * head (from an older host) never says so, since nothing shows it is out of date.
 */
export function headMoved(loaded: string | undefined, latest: string | undefined): boolean {
  return !!loaded && !!latest && loaded !== latest
}

/** Whether the service keeps the account's viewed ticks for these files (GitHub), so Ramu sets and reads them there. */
export const viewedOnService = (files: readonly Pick<PullRequestFile, 'viewed'>[]): boolean =>
  files.length > 0 && files.every((file) => typeof file.viewed === 'boolean')

/**
 * A file's tick: the person's latest choice while it is being sent, else what the service says. A choice the service
 * refused is dropped by the caller, so the service's answer shows again.
 */
export const viewedNow = (file: Pick<PullRequestFile, 'path' | 'viewed'>, choices: ReadonlyMap<string, boolean>) =>
  choices.get(file.path) ?? file.viewed === true
