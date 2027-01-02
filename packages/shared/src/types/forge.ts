// Pull requests and issues on the repository's hosting service (GitHub through the `gh` CLI).
import type { AdministerBlock } from '../devicePermissions'

/** Why forge features are unavailable for a checkout, or `ready` when they work. */
export type ForgeAvailability = 'ready' | 'no-cli' | 'signed-out' | 'not-github' | 'no-remote' | 'choose-account'

export type ForgeCheckState = 'pending' | 'success' | 'failure' | 'skipped'

export interface ForgeCheck {
  name: string
  state: ForgeCheckState
  url: string | null
  /** Stopped before it could give a verdict, on a service whose own state says so (Bitbucket). */
  cancelled?: boolean
}

export type PullRequestReviewDecision = 'approved' | 'changes-requested' | 'review-required' | null

export interface PullRequestInfo {
  number: number
  title: string
  url: string
  state: 'open' | 'closed' | 'merged'
  draft: boolean
  baseBranch: string
  headBranch: string
  headCommit?: string
  /** When it last changed (a push, a comment, a review), where the status read says. */
  updatedAt?: number
  /** Who opened it, as the service's own login, where it says. */
  author?: string | null
  /** Whether it merges cleanly, where the status read says; absent where the service reports it elsewhere. */
  mergeable?: PullRequestMergeability
  /** The service merges it by itself once it can, where the status read says. */
  autoMerge?: boolean
  reviewDecision: PullRequestReviewDecision
  /** The latest run of each check; re-runs replace earlier results. */
  checks: ForgeCheck[]
  /** Reads the service refused or failed, such as its checks, so what is shown may be incomplete. */
  problems?: ForgeProblem[]
}

/** What a watch does by itself, each switched in Settings and per pull request. */
export type PullRequestAutomation = 'fixChecks' | 'addressReviews'

/** Why Ramu stopped fixing checks: the same check kept failing, or the run of fixes was spent. */
export type PullRequestFixReason = 'same-check' | 'attempts'

export interface PullRequestWatchStatus {
  sessionId: string | null
  /** Threads in this checkout that can receive feedback. */
  threads: { id: string; title: string }[]
  /** Absent on a host from before the switches. */
  fixChecks?: {
    on: boolean
    /** `fixing`: the thread is working on a round; `waiting`: a round is out and the checks are not green yet. */
    state: 'watching' | 'fixing' | 'waiting' | 'gave-up'
    attempts: number
    limit: number
    reason?: PullRequestFixReason
  }
  addressReviews?: {
    on: boolean
    /** The day's rounds are spent; new comments wait until the person asks or the day passes. */
    paused: boolean
  }
  /** Where its review stands as the host last read it, watched or not; absent before a read and on older hosts. */
  review?: PullRequestReviewFacts
}

/** A hosting service with its own adapter. */
export type ForgeService = 'github' | 'gitlab' | 'bitbucket' | 'azure'

/** One GitHub repository's live pull request updates: a webhook on it tells the host when anything changes. */
export interface LivePullRequestRepo {
  /** `owner/repo`. */
  name: string
  slug: string
  /** `pending`: on, and neither source is ready yet. */
  state: 'off' | 'pending' | 'live' | 'problem'
  /** Where its live updates come from: the Ramu GitHub App through Ramu Link, or a webhook on the repository. */
  source?: 'app' | 'webhook'
  /** What the App's relay says: installed there, not installed, or the host's GitHub account cannot read it. */
  app?: 'live' | 'not-installed' | 'no-access'
  /** Why its webhook is not live: the account is not an admin there, the host has no public address, or GitHub refused. */
  problem?: 'needs-admin' | 'no-address' | 'failed'
  /** When GitHub last reached the host for it. */
  lastDelivery: number | null
}

export interface LivePullRequestStatus {
  enabled: boolean
  /** Whether the host has a public https address GitHub can reach, for webhooks. */
  reachable: boolean
  /** The connection to Ramu Link that carries the GitHub App's events. */
  app: 'off' | 'connecting' | 'connected' | 'signed-out' | 'unavailable'
  repos: LivePullRequestRepo[]
}

export interface ForgeStatus {
  availability: ForgeAvailability
  /** The hosting service, so a sign-in hint names the right one. Absent means GitHub. */
  service?: ForgeService
  /** The pull request for the checked-out branch, if one exists. */
  pullRequest: PullRequestInfo | null
}

export interface PullRequestDraft {
  title: string
  body: string
  base: string
  /** Set when the checkout is on the base branch: the name suggested for the new branch that will carry its commits. */
  branch: string | null
  /** The issue this checkout's chats were started from, which the body closes. */
  issue: IssueLink | null
  /** The commit and branch the draft was written from; absent from older hosts. */
  head?: string
  from?: string
}

export interface PublishRepositoryInput {
  /** `name` for the signed-in account, or `owner/name`. */
  name: string
  visibility: 'private' | 'public'
}

export interface PullRequestInput {
  title: string
  body: string
  base: string
  draft: boolean
  /** Required on the base branch: the branch created at HEAD to hold the commits. */
  branch?: string
  /** The draft's `head` and `from`: commits made after them are not pushed, and another branch is refused. */
  head?: string
  from?: string
  /** Asked once it is open, where the service has them; see `PullRequestCandidates`. */
  reviewers?: string[]
  assignees?: string[]
  labels?: string[]
  milestone?: string
}

/**
 * A pull request a host is opening for a person who pressed Create, kept with everything they typed until it opens or
 * they dismiss it.
 */
export interface PullRequestCreation {
  id: string
  taskId: string
  repoId: string
  input: PullRequestInput
  state: 'running' | 'failed' | 'done'
  /** What a running one is doing: publishing the branch (with the person's git hooks), or asking the service. */
  step: 'publishing' | 'opening'
  startedAt: number
  /** Why it failed. */
  error?: string
  /** Where it is, once it exists. */
  url?: string
  number?: number
  /** One was already open for the branch, so nothing new was made. */
  existed?: boolean
  /** The pull request is open, but the service refused its reviewers, assignees, labels or milestone. */
  setupError?: string
}

/**
 * What an open pull request still waits on people for, read from the hosting service's own rules: nothing here is a
 * policy of Ramu's. Absent when the pull request waits on no one, or the service does not say.
 */
export interface PullRequestWaiting {
  /** Approvals still needed; null when someone must approve and the service does not say how many. */
  approvals: number | null
  /** People and teams asked to review who have not answered. */
  from: string[]
  /** A code owner's approval is required and missing. */
  codeOwner: boolean
  /** Conversations the repository requires resolved before merging. */
  conversations: number
  /** Reviewers who requested changes and have not approved since. */
  changesBy: string[]
  /** The service merges it in a queue once it is ready. */
  queue: boolean
  /** Reviewers whose earlier approval no longer stands (a later push dismissed it) and who have not answered since. */
  dismissed?: string[]
}

/** What a repository's own rules require before a merge into one branch; a field is absent when not required or unknown. */
export interface MergeRules {
  approvals?: number
  codeOwners?: boolean
  conversations?: boolean
  queue?: boolean
}

/** Whether the pull request merges cleanly into its base, as the hosting service last computed it. */
export type PullRequestMergeability = 'clean' | 'conflicts' | 'behind' | 'blocked' | 'unknown'

/** The rolled-up state of a pull request's checks; null when it has none. */
export type PullRequestChecksState = 'failure' | 'pending' | 'success' | null

/** Which part of the list a pull request belongs to for the account in use. */
export type PullRequestGroup = 'mine' | 'review' | 'other'

/**
 * The person's own latest sent review on a pull request and any activity since, where the hosting service reports it.
 * When `reviewedAt` is absent the service could not check post-review activity, so callers fall back to treating a
 * requested review as still needing attention rather than hiding it.
 */
export interface PullRequestViewerReview {
  verdict: ReviewVerdict
  /** True while no new commits were pushed since this review, as the service reports it. */
  current: boolean
  /** When the person's latest review was submitted (ms since epoch), when known. */
  reviewedAt?: number
  /** Latest commit time on the pull request (ms since epoch), when known. */
  latestCommitAt?: number
  /** Latest reply or comment from someone else on the person's threads after their review (ms since epoch). */
  latestReplyAt?: number
  /** Count of new replies or comments from someone else on the person's threads after their review. */
  replyCount?: number
  /** Latest time review was requested of the person (ms since epoch), when known. */
  reRequestedAt?: number
}

/** Someone a pull request is assigned to. */
export interface PullRequestAssignee {
  login: string
  /** Their picture on the service, shown through the host (`forge.avatar`). */
  avatarUrl?: string
}

/** Where a pull request's open conversations stand between its author and its reviewers; see `reviewAnswers`. */
export interface PullRequestAnswers {
  /** Open conversations whose newest comment is not the author's. */
  waiting: number
  /** People whose open conversations the author answered last. */
  on: string[]
  /** When the author last replied; absent when they never did. */
  repliedAt?: number
}

/** What a pull request's list says of its review, for a view that read the pull request alone. */
export type PullRequestReviewFacts = Pick<
  PullRequestSummary,
  'reviewDecision' | 'openThreads' | 'answers' | 'changesRequestedAt' | 'changesRequestedBy'
>

/** One row of a repository's pull request list. */
export interface PullRequestSummary {
  number: number
  title: string
  url: string
  state: 'open' | 'closed' | 'merged'
  draft: boolean
  baseBranch: string
  headBranch: string
  headCommit?: string
  author: string | null
  /** The author's picture on the service, shown through the host (`forge.avatar`); absent where the service gives none. */
  authorAvatarUrl?: string
  /** Who the service assigned it to, with their pictures where it gives them; absent where it has no assignees. */
  assignees?: PullRequestAssignee[]
  /** Opened from a fork: its branch is not on this repository's remote, so it cannot be pushed to from here. */
  fork: boolean
  reviewDecision: PullRequestReviewDecision
  checks: PullRequestChecksState
  /** With `checks: 'failure'`: nothing failed, the service only cancelled some. Absent where it cannot tell. */
  checksCancelled?: true
  mergeable: PullRequestMergeability
  /** It merges by itself: waiting in the service's merge queue, or set to merge once its checks and reviews pass. */
  merging?: 'queued' | 'auto'
  /** Review threads nobody has resolved yet; null when the service does not say. */
  openThreads: number | null
  requestedReviewers: string[]
  /** Reviewers whose latest review approves, where the service lists them. */
  approvedBy?: string[]
  /** Reviewers whose latest review requests changes, where the service lists them. */
  changesRequestedBy?: string[]
  /** When the changes still asked for were last requested, where the service says. */
  changesRequestedAt?: number
  /**
   * When someone other than the author last reviewed or answered in a thread, without approving. Given where the list
   * does not read the threads themselves (GitHub), so answers read earlier are known to be out of date.
   */
  lastReviewAt?: number
  /** Whose turn its conversations are, once something read them; see `reviewTurn`. */
  answers?: PullRequestAnswers
  /** The person's own latest sent review and any post-review activity, where the service reports it. */
  viewerReview?: PullRequestViewerReview
  /** What it still waits on people for; see `PullRequestWaiting`. */
  waiting?: PullRequestWaiting
  group: PullRequestGroup
  updatedAt: number
  /** Lines added and removed, where the service reports them. */
  additions?: number
  deletions?: number
  /** The service's labels on it, where it reports them. */
  labels?: string[]
}

export interface PullRequestList {
  availability: ForgeAvailability
  /** Every list from this version's hosts says it; absent from some of an older host's, and from one not read yet. */
  service?: ForgeService
  /** The account the list was read with, so "yours" can be explained. */
  viewer: string | null
  pullRequests: PullRequestSummary[]
  /** Threads already working on each pull request, by URL, so a row can open them instead of starting another. */
  threads?: Record<string, { taskId: string; title: string }[]>
  /** The thread resolving a pull request's conflicts now, by URL. Absent from older hosts. */
  resolving?: Record<string, import('../pullRequestConflicts').ConflictWorker>
  /** Where the open and the closed list continue past the rows given; a list with no cursor was read to its end. */
  more?: import('../listPages').ListMore
  /**
   * Lists the host cannot page, by state, with how many rows they hold: the page says it shows the first ones instead
   * of offering more.
   */
  capped?: Partial<Record<import('../listPages').ListState, number>>
}

/** One repository's pull requests on the Pull requests page, with the project it belongs to. */
export interface RepositoryPullRequests extends PullRequestList {
  projectId: string
  projectName: string
  repoId: string
  repoName: string
  /** Why this repository could not be read this time; the rest of the page still shows. */
  error?: string
  /** When Ramu will ask this repository's service again after a rate limit (epoch ms). */
  retryAt?: number
  /**
   * Ramu's own state per pull request URL: replies drafted, an agent working on its feedback, or a thread at work on
   * its conflicts or failed checks (`handled`, absent from older hosts).
   */
  local: Record<string, { draftsReady?: boolean; agentWorking?: boolean; handled?: boolean }>
  /**
   * A repository in no project, listed for the pull requests that involve the person there (theirs, or a review asked of
   * them). Ramu has no checkout of it, so its pull requests are read and acted on through the service alone, as the
   * account that found them.
   */
  outside?: boolean
  /**
   * With `outside`: the project here that does hold the repository, whose own account cannot read its pull requests now.
   * Absent from older hosts.
   */
  heldBy?: string
  /** Still being read: its rows are the ones kept from the last read, or none yet. */
  reading?: boolean
}

/** What of the Pull requests page arrived since the part asked after; each repository settles on its own. */
export interface PullRequestListsPart {
  /** Every repository listed so far, in the page's order. */
  order: string[]
  /** The repositories that changed since that part. */
  repositories: RepositoryPullRequests[]
  /** Asks for the next part; null once every repository has answered. */
  next: string | null
}

/** The next page of one repository's list on the Pull requests page: its cursor as the last page left it. */
export interface PullRequestPageRequest {
  repoId: string
  cursor: import('../listPages').ListCursor
}

/** One repository's next page, with Ramu's own state for its rows, and where its list continues (null at its end). */
export interface PullRequestPage
  extends
    Pick<RepositoryPullRequests, 'repoId' | 'pullRequests' | 'local'>,
    Required<Pick<PullRequestList, 'threads'>> {
  cursor: import('../listPages').ListCursor | null
  /** Why this page could not be read; the cursor is the one asked with, so Load more can try again. */
  error?: string
}

/** One file a pull request changes, as its full view lists them. */
export interface PullRequestFile {
  path: string
  /** Where a renamed file came from. */
  previousPath?: string
  status: 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'changed' | 'unchanged'
  additions: number
  deletions: number
  /** The unified diff hunks; null for a binary file or one too large for the service to diff. */
  patch: string | null
  /** The patch was cut at Ramu's limit. */
  truncated?: boolean
  /**
   * Whether the account marked it viewed on the service, where the service keeps that (GitHub). Absent elsewhere, where
   * Ramu keeps the ticks itself. A file that changed since it was marked reads as not viewed.
   */
  viewed?: boolean
}

/** One step in a pull request's history, oldest first in its timeline. */
export interface PullRequestTimelineEvent {
  kind:
    'commit' | 'review' | 'comment' | 'review-requested' | 'force-pushed' | 'ready' | 'merged' | 'closed' | 'reopened'
  /** Who did it, where the service names them. */
  actor: string | null
  at: number
  /** A commit's first line, a review's verdict, a comment's opening, or whom a review was asked of. */
  text?: string
  /** A review's verdict, for its colour. */
  verdict?: 'approved' | 'changes-requested' | 'commented' | 'dismissed'
  url?: string
}

/** What opening a pull request in a thread needs: the thread already on it, or how to start one. */
export interface PullRequestHandoff {
  existing: { taskId: string; title: string } | null
  /** The worktree's branch; null when the pull request cannot be checked out here (a fork on a service without pull refs). */
  checkout: { repoId: string; branch: string; fetchRef?: string } | null
  title: string
  prompt: string
}

/**
 * Where a pull request stands for the person, most pressing first: one word for the row, the chip and the phone.
 * `replies-ready` and `agent-working` come from Ramu's own state; the rest from the hosting service.
 */
export type PullRequestStage =
  | 'replies-ready'
  | 'agent-working'
  | 'conflicts'
  | 'checks-failing'
  | 'changes-requested'
  | 'draft'
  | 'checks-pending'
  | 'review-required'
  | 'ready'
  | 'merged'
  | 'closed'

/** Where the person's review stands on an open pull request this thread is reviewing rather than authoring. */
export type PullRequestReviewStage =
  'reviewing' | 'review-sent' | 'approved' | 'changes-requested' | 'updated-since-review'

/** What a thread's pull requests are counted by where they are shown small. */
export type PullRequestGlanceGroup =
  | 'replies-ready'
  | 'conflicts'
  | 'checks-failed'
  | 'needs-changes'
  | 'needs-review'
  | 'review-waiting'
  | 'agent-working'
  | 'checks-running'
  | 'ready'
  | 'open'
  | 'draft'
  | 'merged'
  | 'closed'
export type PullRequestCounts = Partial<Record<PullRequestGlanceGroup, number>>

/** What a thread row shows of the pull request for its branch. */
export interface TaskPullRequest {
  repoId: string
  number: number
  title: string
  url: string
  state: PullRequestSummary['state']
  draft: boolean
  stage: PullRequestStage
  /** Its checks rolled into one; absent without checks and from older hosts. */
  checks?: 'success' | 'failure' | 'pending'
  /** With `checks: 'failure'`: nothing failed, the service only cancelled some. Absent from older hosts. */
  checksCancelled?: true
  /** Whether this thread opened the pull request (`author`) or is reviewing someone else's (`reviewer`). */
  role?: PullRequestRole
  /** Where the person's review stands, set for open pull requests in review flow. */
  reviewStage?: PullRequestReviewStage
  /** Work an agent prepared that waits for the person to check and send: drafted replies, or a drafted review. */
  prepared?: { kind: 'replies'; count: number } | { kind: 'review' }
  /** What it waits on people for, when its stage is waiting on review or on requested changes. */
  waiting?: PullRequestWaiting
  /** The reviewers its author answered and now waits on; absent while something needs the author. */
  replied?: string[]
  /**
   * It merges by itself: in the service's merge queue, or once its checks pass (`auto`, held by the service or by Ramu).
   * `refused` once Ramu gave up on a merge it held. Absent otherwise and from older hosts.
   */
  merging?: 'queued' | 'auto' | 'refused'
  /** Why the merge that waits is on hold, and who is at it. Absent otherwise and from older hosts. */
  onHold?: Pick<MergeHold, 'reason' | 'worker' | 'others'>
  /** The thread resolving its conflicts now; it may be this one. Absent otherwise and from older hosts. */
  resolving?: import('../pullRequestConflicts').ConflictWorker
  /**
   * How many other pull requests this thread links, when more than one. Absent on a thread with one and on older
   * hosts, so an app reads absent as none.
   */
  otherCount?: number
  /** How all of this thread's pull requests stand, counted, when it links more than one. Absent from older hosts. */
  counts?: PullRequestCounts
  /** The other linked pull requests, most urgent first, at most `TASK_PULL_REQUEST_OTHERS_SHOWN`; `otherCount` has the rest. */
  others?: TaskPullRequestOther[]
}

/** One of a thread's other linked pull requests, as the hover card and the details list it. */
export type TaskPullRequestOther = Omit<TaskPullRequest, 'otherCount' | 'others' | 'counts'>

export type MergeMethod = 'merge' | 'squash' | 'rebase'

/** Why a check gave no verdict: the service cancelled it, or never found a machine to run it on. */
export type CheckNoVerdict = 'cancelled' | 'no-runner'

/** What merging needs: the methods the repository allows and what still blocks it. */
export interface MergeOptions {
  methods: MergeMethod[]
  /** Reasons the merge cannot happen yet, as sentences; empty when it can. */
  blockers: string[]
  /** The service can delete the head branch after merging. */
  canDeleteBranch: boolean
  /** The service has not worked out yet whether it merges, so empty blockers say nothing. */
  undecided?: boolean
  /** The branch merges through a queue: merging adds the pull request to it and the service merges it in turn. */
  queue?: boolean
  /** Reads the service refused or failed, so the methods or blockers may be incomplete. */
  problems?: ForgeProblem[]
  /** Set when a missing review is all that holds the merge. Absent from older hosts. */
  missingReview?: MissingReview
  /**
   * Reviewers who were asked and have not answered, while nobody approved and no rule requires them: the service would
   * merge without them. Read also while checks run. Absent for Bitbucket, where Ramu holds the merge for them itself.
   */
  asked?: string[]
}

/** A review nobody gave yet, where everything else a merge needs is in place. */
export interface MissingReview {
  /** Who was asked and has not approved, as the service names them; empty when it names nobody. */
  from: string[]
  /** The service says the branch's rules require it. Absent when a reviewer only has not answered. */
  required?: true
  /** The service was asked and wants no approval. Absent when its rules could not be read, and from older hosts. */
  optional?: true
  /** Why this account cannot merge without it, as a sentence; absent when it can. */
  refused?: string
  base: string
  /** The commit this was read for: merging without the review merges only this one. */
  head: string
}

/** A catalog sentence and the values it names. */
export interface MergeWaitNote {
  text: string
  values?: Record<string, string>
}

/** What keeps a merge on hold. It goes ahead by itself once that is over; nobody asks for it again. */
export type MergeHoldReason =
  | 'checks'
  /** A check was cancelled or never ran, so nothing judged the commit. */
  | 'no-result'
  | 'conflicts'
  | 'behind'
  | 'draft'
  | 'account'
  | 'permission'
  /** Someone else's pull request got commits the person has not seen: merging those needs a new yes. */
  | 'moved'

export interface MergeHold {
  reason: MergeHoldReason
  /** The checks it is about, each with the page of its log where the service gave one. */
  checks?: { name: string; url: string | null }[]
  /** The thread at work on it now; absent when it waits for the person. */
  worker?: import('../pullRequestConflicts').ConflictWorker
  /** Someone else's pull request, which Ramu offers no changes to. */
  others?: boolean
}

/** A merge waiting until the checks pass, held by Ramu where the hosting service will not. */
export interface MergeWait {
  id: string
  url: string
  /** The thread or project it was asked from, whose account acts. Absent from older hosts. */
  taskId?: string
  /** Set while something has to change before it can merge; it still waits. Absent from older hosts. */
  hold?: MergeHold
  /** The hosting service merges it, so this computer may be off. Absent where Ramu does. */
  by?: 'service'
  state: 'waiting' | 'merged' | 'failed' | 'cancelled'
  method: MergeMethod
  deleteBranch: boolean
  /** What it waits for, or why it stopped. */
  note: MergeWaitNote
  /** False when it stopped for something trying again cannot change. */
  retry?: boolean
  /** Set while a missing review is all it waits for. Absent from older hosts. */
  missingReview?: MissingReview
}

/** Failed checks someone asked to run again: restarted, waiting for their run to end, or why not. */
export interface ChecksRerun {
  id: string
  url: string
  /** `waiting`: a failed run is still going, and Ramu restarts it once it ends. */
  state: 'waiting' | 'done' | 'failed' | 'cancelled'
  note: MergeWaitNote
  /** False when asking again cannot change the answer. */
  retry?: boolean
  /** Failed checks that cannot be re-run from Ramu, with the page where they can. */
  checks?: { name: string; url: string | null }[]
}

export type PullRequestAction =
  /**
   * `head`: merge only if this is still the newest commit, where the service can check it. `withoutReview`: the person
   * chose to merge `head` although a review is missing; nothing else is skipped.
   */
  | { kind: 'merge'; method: MergeMethod; deleteBranch: boolean; head?: string; withoutReview?: true }
  | { kind: 'close' }
  | { kind: 'reopen' }
  | { kind: 'ready' }
  /** Back to a draft, where the service has drafts. */
  | { kind: 'draft' }
  | { kind: 'update-branch' }
  /** Merge with `method` once required checks pass, where the service can. */
  | { kind: 'auto-merge'; method: MergeMethod; deleteBranch: boolean }

/**
 * What a merged pull request put on its base branch, read from its service so it can be reverted: the commit the merge
 * made (a merge commit, the squashed commit, or the last of the rebased ones) and the titles of the pull request's
 * commits, oldest first, which tell a rebase merge's run of commits apart from a single squashed one.
 */
export interface MergedPullRequest {
  number: number
  title: string
  url: string
  baseBranch: string
  mergeCommit: string
  commitTitles: string[]
}

/**
 * How opening a revert went: the new pull request; a revert that conflicts with what the base branch has now, handed to
 * a new thread on a branch made from the base; or a permission the account lacks, named.
 */
export type PullRequestRevert =
  | { kind: 'opened'; url: string; number: number; title: string; branch: string; native: boolean }
  | {
      kind: 'conflicts'
      title: string
      branch: string
      base: string
      files: string[]
      /** The new thread resolving them, once one was started. */
      taskId?: string
    }
  | { kind: 'missing-permission'; problem: Extract<ForgeProblem, { kind: 'missing-permission' }> }

/** One pull request of a stack, as the stack strip and the stack tools show it. */
export type PullRequestStackLayer = Pick<
  PullRequestSummary,
  'number' | 'title' | 'url' | 'state' | 'draft' | 'checks' | 'baseBranch' | 'headBranch' | 'fork' | 'headCommit'
>

/**
 * Pull requests built on one another: each one's base branch is the head branch of the one below it, in the same
 * repository. Bottom first; a merged or closed layer at the bottom is the one the open layers above still sit on.
 */
export interface PullRequestStack {
  layers: PullRequestStackLayer[]
  /** Where in `layers` the pull request asked about is. */
  current: number
  /**
   * The branch the bottom layer targets when no pull request of its own carries it and it is not the trunk: a middle
   * layer that was closed long ago or never opened. Null when the bottom targets the trunk, or the trunk is unknown.
   */
  missing: string | null
  /** Other open pull requests stacked on the top layer, which the strip, following one line, leaves out. */
  branchesAbove: number
}

/** Where one layer is in a running or finished stack rebase or merge. */
export type PullRequestStackStep =
  | 'waiting'
  | 'running'
  /** Waiting for its checks (and required checks) on the new base. */
  | 'checks'
  /** In the service's merge queue. */
  | 'queued'
  | 'done'
  | 'up-to-date'
  | 'failed'
  | 'conflicts'

/** A stack rebase or merge the host is running or last ran on a stack, so the strip can show each layer's step. */
export interface PullRequestStackOperation {
  kind: 'rebase' | 'merge'
  state: 'running' | 'done' | 'failed'
  layers: { number: number; url: string; step: PullRequestStackStep }[]
  /** Why it stopped, as an English copy key with its values; absent while it runs and once it succeeds. */
  reason?: { text: string; values: Record<string, string> }
  /** A permission the account lacks, which stopped it. */
  problem?: Extract<ForgeProblem, { kind: 'missing-permission' }>
  /** The thread resolving a rebase's conflicts. */
  taskId?: string
  startedAt: number
  finishedAt?: number
}

/** A pull request's stack as the host reads it, with the layers a rebase would move and what runs on it. */
export interface PullRequestStackView {
  stack: PullRequestStack | null
  /** Open layers whose branch does not contain the layer below as it is now (or sit on a merged one). */
  stale: number[]
  operation: PullRequestStackOperation | null
}

/**
 * How rebasing a stack went: every open layer rebased onto the one below and force-pushed (or already on it); the first
 * layer that conflicts, handed to a new thread with its files; or a permission the account lacks, named.
 */
export type PullRequestStackRebase =
  | { kind: 'rebased'; rebased: number[]; current: number[] }
  | {
      kind: 'conflicts'
      number: number
      branch: string
      files: string[]
      /** Layers rebased and pushed before it. */
      rebased: number[]
      /** The new thread resolving them, once one was started. */
      taskId?: string
    }
  | { kind: 'missing-permission'; problem: Extract<ForgeProblem, { kind: 'missing-permission' }> }

/** One review thread, the same shape on every hosting service. */
export interface PullRequestThread {
  id: string
  path: string | null
  line: number | null
  outdated: boolean
  resolved: boolean
  /** Whether Ramu can mark it resolved on this service. */
  resolvable: boolean
  /** The line it was written on, where the service keeps it; differs from `line` once the code moved. */
  originalLine?: number | null
  /** The commit it was written on, where the service says, so an outdated thread can be found in today's file. */
  originalCommit?: string
  /**
   * For a comment the service gives no thread, such as a review's own text: when the author last wrote anything on the
   * pull request, which answers it. One that asks for nothing, such as an approval, is answered when it was written.
   */
  answeredAt?: number
  comments: PullRequestComment[]
}

/** Which side of a pull request the person is on; see `pullRequestRoles`. */
export type PullRequestRole = 'author' | 'reviewer'

/** Who wrote a comment: the person by hand, Ramu as them, or someone else; see `pullRequestRoles`. */
export type CommentSource = 'you' | 'ramu' | 'other'

export interface PullRequestComment {
  id: string
  author: string | null
  /** A bot or service account, shown as such. */
  bot: boolean
  /** Has write access, was asked to review, or opened the pull request. Others never start a round on their own. */
  trusted: boolean
  body: string
  createdAt: number
  /** The author's picture on the service, shown through the host (`forge.avatar`); absent where it needs a sign-in. */
  avatarUrl?: string
  /** Who wrote it from the person's view, where the host could tell: them by hand, Ramu as them, or someone else. */
  source?: CommentSource
}

/**
 * What the agent decided about one thread. On the person's own pull request: `fixed`, `no-change` or `question`. On
 * someone else's, as its reviewer: `resolved` (the author addressed it; the thread is resolved), `follow-up` (it is not
 * addressed yet; reopened when resolved) or `question`. `skipped` posts nothing.
 */
export type ReviewReplyOutcome = 'fixed' | 'no-change' | 'question' | 'skipped' | 'resolved' | 'follow-up'

export interface ReviewReplyDraft {
  threadId: string
  outcome: ReviewReplyOutcome
  reply: string
  /** The commit that addressed it, linked in the reply after the push. */
  commit: string | null
  /** Set once posted, so a retry never posts it twice. */
  postedId?: string | null
  error?: string | null
}

/** A comment the agent drafted while reviewing someone's pull request. */
export interface ReviewCommentDraft {
  id: string
  path: string
  line: number
  /** Where a comment on a block of lines starts; GitHub keeps the range, other services place it on `line`. */
  startLine?: number
  /** The version the line is in: the pull request's (`new`, the default) or the base's (`old`). */
  side?: PullRequestSide
  body: string
  /** Replacement text for the lines, posted as the service's suggested change where it has them. */
  suggestion?: string
}

export type PullRequestSide = 'new' | 'old'

/** Something the hosting service can or cannot do with a pull request, for tools and for which buttons show. */
export type PullRequestCapability =
  | 'comment'
  | 'reply'
  | 'line-comment'
  | 'suggestion'
  | 'approve'
  | 'approve-with-suggestions'
  | 'request-changes'
  | 'reject'
  | 'withdraw-review'
  | 'resolve'
  | 'unresolve'
  | 'thread-status'
  | 'edit-comment'
  | 'delete-comment'
  | 'reactions'
  | 'reviewers'
  | 're-request-review'
  | 'remove-reviewers'
  | 'labels'
  | 'assignees'
  | 'draft'
  | 'auto-merge'
  | 'rerun-checks'
  | 'base-branch'
  | 'milestone'

/** Reactions by meaning; each service maps them to its own names, and Azure DevOps has only `thumbs-up` (a like). */
export type PullRequestReaction =
  'thumbs-up' | 'thumbs-down' | 'laugh' | 'hooray' | 'confused' | 'heart' | 'rocket' | 'eyes'

/** Azure DevOps's thread statuses beyond resolved and active. */
export type PullRequestThreadStatus = 'active' | 'resolved' | 'wont-fix' | 'by-design' | 'closed'

/** A change to a pull request's fields; anything left out stays as it is. */
export interface PullRequestUpdate {
  title?: string
  body?: string
  base?: string
  labels?: { add: string[]; remove: string[] }
  assignees?: { add: string[]; remove: string[] }
  /** A milestone's id from `PullRequestCandidates.milestones`, or null to take it off. */
  milestone?: string | null
}

/** Someone a pull request's reviewers or assignees are chosen from. */
export interface PullRequestPerson {
  /** The name the service's writes take: a login, or `org/team` for a GitHub team. */
  login: string
  /** A display name, where the service gives one that differs from the login. */
  name?: string
  avatarUrl?: string
  /** Suggested by the service for this pull request, from code owners or who changed these files before. */
  suggested?: boolean
  team?: boolean
}

export interface PullRequestLabelOption {
  name: string
  /** Six hex digits, without `#`, where the service colours its labels. */
  color?: string
  description?: string
}

export interface PullRequestMilestoneOption {
  id: string
  title: string
  /** When it is due, where it has a date. */
  dueOn?: number
}

/**
 * What a pull request's reviewers, assignees, labels and milestone are chosen from, read from the hosting service, and
 * what is chosen now. A list is null where the service has no such thing; people lists may be partial, so a name typed
 * by hand is still taken.
 */
export interface PullRequestCandidates {
  reviewers: PullRequestPerson[]
  assignees: PullRequestPerson[] | null
  labels: PullRequestLabelOption[] | null
  milestones: PullRequestMilestoneOption[] | null
  /** Empty for a pull request not opened yet. */
  current: { reviewers: string[]; assignees: string[]; labels: string[]; milestone: string | null }
  /** Lists the service refused or could not send, each shown above its picker instead of an empty list. */
  problems?: ForgeProblem[]
  /**
   * `recent-pull-requests` when the service would not list its people, so the people offered are the authors,
   * reviewers and participants of the repository's latest pull requests instead.
   */
  peopleFrom?: 'directory' | 'recent-pull-requests'
}

/** Something Ramu reads from or does on a hosting service, named so a refused permission says what it breaks. */
export type ForgeFeature =
  | 'account'
  | 'repositories'
  | 'push'
  | 'pull-requests'
  | 'write-pull-requests'
  | 'comments'
  | 'people'
  | 'people-search'
  | 'teams'
  | 'default-reviewers'
  | 'labels'
  | 'milestones'
  | 'merge-options'
  | 'checks'
  | 'check-logs'
  | 'rerun-checks'
  | 'issues'
  | 'workflows'

/**
 * Why a list or read came back without what it asked for. `missing-permission`: the service refused the token (401 or
 * 403), and `scope` names what to add. `unavailable`: the network or the service failed, so trying again may help.
 */
export type ForgeProblem =
  | {
      kind: 'missing-permission'
      host: ForgeService
      scope: string
      what: ForgeFeature
      /** The workspace, group, organization or repository the refused list belongs to. */
      place?: string
      /** The GitHub or GitLab server, or the Azure DevOps organization, for the link to make a new token. */
      origin?: string
    }
  | { kind: 'unavailable'; host: ForgeService; what: ForgeFeature }

/** A conversation comment, on no file, with what the account may do to it. */
export interface PullRequestConversationComment extends PullRequestComment {
  /** Written by the account in use, so it may edit or delete it. */
  own: boolean
  /**
   * The `threadId` a `reply` write answers it with. A service that threads no replies under it (GitHub) answers with
   * a new comment quoting it. Absent from hosts that cannot reply to it.
   */
  threadId?: string
}

/**
 * A review's outcome. `request-changes` is Azure DevOps's "Wait for author"; `approve-with-suggestions` and `reject`
 * are Azure DevOps votes no other service has.
 */
export type ReviewVerdict = 'comment' | 'approve' | 'approve-with-suggestions' | 'request-changes' | 'reject'

/**
 * Replies to open review threads, waiting to be checked and sent: answers to reviewers on the person's own pull
 * request, or as its reviewer, answers to the author on someone else's.
 */
export interface ReviewReplyBatch {
  kind: 'replies'
  id: string
  /** The person's side; absent on rounds saved before reviewers had rounds, which were all the author's. */
  role?: PullRequestRole
  url: string
  number: number
  repoId: string
  branch: string
  sessionId: string
  /** The threads as they were given to the agent, for showing the comment beside its draft. */
  threads: PullRequestThread[]
  drafts: ReviewReplyDraft[]
  /** Reviewers who requested changes; review is asked of them again on send. */
  reviewers: string[]
  /** The session whose thread shows the card that opens these drafts, so revising them adds no second card. */
  cardedIn?: string
  createdAt: number
}

/** A review of someone else's pull request, drafted by an agent, waiting to be checked and posted. */
export interface ReviewDraftBatch {
  kind: 'review'
  id: string
  url: string
  number: number
  repoId: string
  sessionId: string
  verdict: ReviewVerdict
  body: string
  comments: ReviewCommentDraft[]
  /**
   * Review threads already on the pull request that the review answers, as a reviewer settles them: each reply is
   * posted in its own thread with the review, so a second review follows up on or resolves the first one's threads
   * instead of repeating them as new comments.
   */
  threads?: PullRequestThread[]
  replies?: ReviewReplyDraft[]
  createdAt: number
  /** The session whose thread shows the card that opens this draft, so revising it adds no second card. */
  cardedIn?: string
}

export type PullRequestDraftBatch = ReviewReplyBatch | ReviewDraftBatch

/** One write an agent asked for on a pull request, as its card shows it. */
export type PullRequestWrite =
  | { kind: 'comment'; body: string }
  | { kind: 'reply'; threadId: string; body: string }
  /** Several replies sent together: one review where the service has pending reviews, one by one elsewhere. */
  | { kind: 'replies'; replies: { threadId: string; body: string }[] }
  | { kind: 'line-comment'; comment: Omit<ReviewCommentDraft, 'id'> }
  | { kind: 'review'; verdict: ReviewVerdict; body: string; comments: ReviewCommentDraft[] }
  /** `active` reopens a thread; the rest close it, Azure DevOps keeping which status. */
  | { kind: 'thread-status'; threadId: string; status: PullRequestThreadStatus }
  | { kind: 'edit-comment'; commentId: string; body: string }
  | { kind: 'delete-comment'; commentId: string }
  | { kind: 'react'; commentId: string; reaction: PullRequestReaction; remove: boolean }
  | { kind: 'reviewers'; add: string[]; remove: string[] }
  | { kind: 'withdraw-review' }
  | { kind: 'update'; update: PullRequestUpdate }
  | { kind: 'action'; action: PullRequestAction }
  | { kind: 'rerun-checks' }

export type PullRequestWriteState = 'waiting' | 'posted' | 'failed' | 'dismissed' | 'undone'

export interface PullRequestWriteItem {
  id: string
  write: PullRequestWrite
  /** Approvals, merges and the like wait for the person in every mode. */
  decision: boolean
  state: PullRequestWriteState
  /** The id the service gave a posted comment: what Undo deletes, and proof it is never posted twice. */
  postedId?: string
  /** Every id a batch of replies got, so Ramu knows them as its own. */
  postedIds?: string[]
  /** Posted, and the service can take it back. */
  undoable?: boolean
  error?: string
  /** False when the failure cannot change on another try. */
  retry?: boolean
  /** Where Ramu holds this item's merge until the checks pass. */
  merge?: MergeWait
  /** What came of re-running failed checks, once asked. */
  rerun?: ChecksRerun
  at: number
}

/** The writes one agent turn asked for on one pull request, waiting for the person or showing what went out. */
export interface PullRequestWriteCard {
  id: string
  sessionId: string
  repoId: string
  url: string
  number: number
  title: string
  service: ForgeService
  /** The account it posts as; null when the service did not say. */
  account: string | null
  /** The person's side of this pull request, so the card says when it posts on someone else's. */
  role?: PullRequestRole
  items: PullRequestWriteItem[]
  createdAt: number
}

export interface SendRepliesInput {
  push: boolean
  resolveFixed: boolean
  requestReview: boolean
  /** Edited replies and outcomes by thread id; a thread left out keeps the agent's draft. */
  edits: { threadId: string; outcome: ReviewReplyOutcome; reply: string }[]
  /** When the push is rejected because the remote branch has new commits: merge them in, then push once more. */
  updateFirst?: boolean
}

/** Why a push stopped before anything was posted, for the card to offer a way on. */
export interface PushRejection {
  /** `behind`: the remote branch has commits this one lacks. `conflicts`: merging them in conflicts; nothing changed. */
  reason: 'behind' | 'conflicts'
  /** What Git said, for a Details expander. */
  details: string
}

export interface SendRepliesResult {
  pushed: boolean
  posted: number
  failed: { threadId: string; error: string }[]
  /** Set when the push was rejected; `failed` then carries a plain sentence for apps that do not know this field. */
  pushRejected?: PushRejection
}

/** What to hand back to an agent from a pull request. */
export type PullRequestFeedbackKind = 'checks' | 'reviews'

/** The newest time a pull request was taken out of its merge queue (or GitLab merge train), and the service's reason. */
export interface MergeQueueRemoval {
  at: number
  reason: string
}

export interface IssueSummary {
  number: number
  title: string
  url: string
  labels: string[]
  updatedAt: number
}

/** Issues a picker offers at most; a repository with more says so, and its search finds the rest. */
export const ISSUE_CHOICES = 50

/** A picker's issues, and whether the repository has more than it lists. */
export interface IssueChoices {
  issues: IssueSummary[]
  truncated: boolean
}

/** The issue a chat was started from. */
export interface IssueLink {
  repoId: string
  number: number
  title: string
  url: string
}

/** One sign-in the GitHub CLI already holds on the execution host. Never carries the token itself. */
export interface ForgeCliAccount {
  host: string
  login: string
  /** The account `gh` uses for this host when several are signed in. */
  active: boolean
  /** `ok` when the stored token works; `invalid` when `gh` reports it expired or revoked. */
  state: 'ok' | 'invalid'
  protocol: string | null
  scopes: string[]
}

/**
 * Where a connection stands after its last check. A successful identity check does not prove repository or push access;
 * `forge.checkAccess` reports that per repository.
 */
export type ForgeConnectionState =
  'connected' | 'unverified' | 'expired' | 'missing-permission' | 'rate-limited' | 'offline' | 'unsupported-server'

/** A credential Ramu saved on the execution host for one GitHub server. Never carries the token or its reference. */
export interface ForgeSavedConnection {
  id: string
  /** `github.com` or the configured Enterprise `host[:port]`. The token is only ever sent here. */
  origin: string
  login: string | null
  enabled: boolean
  /** The account used for this origin unless a repository overrides it. */
  selected: boolean
  state: ForgeConnectionState
  verifiedAt: number | null
  scopes: string[]
  /** Redacted explanation for a state other than `connected`. */
  detail: string | null
}

/** Where a repository's account comes from. */
export type ForgeAccountSource = 'saved' | 'cli' | 'none'

export interface ForgeSaveConnectionInput {
  origin: string
  /** Write-only. Never returned, logged or stored outside the host credential store. */
  token: string
  /** Replace this connection's credential; the old one stays until the new one verifies. */
  replaceId?: string
}

export interface ForgeCheckResult {
  state: 'ok' | 'denied' | 'failed' | 'unknown'
  detail: string | null
}

/** Per-repository diagnostics: API reads, writes and Git transport are reported separately and nothing is pushed. */
export interface ForgeAccessReport {
  origin: string | null
  /** The account that would be used, and why. `ambiguous` asks the person to choose in Settings. */
  account: { source: ForgeAccountSource; login: string | null; connectionId: string | null; ambiguous: boolean }
  api: { read: ForgeCheckResult; write: ForgeCheckResult }
  transport: ForgeCheckResult
  checkedAt: number
}

/** GitHub on one host, from its detected CLI sign-ins and the credentials saved on that host. */
export interface ForgeConnectionSummary {
  /** `no-cli`: `gh` is not installed. `signed-out`: installed with no account. */
  cli: 'no-cli' | 'signed-out' | 'signed-in'
  accounts: ForgeCliAccount[]
  checkedAt: number
  /** Saved credentials; empty on a host with no credential store. */
  saved: ForgeSavedConnection[]
  /** `unavailable` means a locked or missing OS credential store: saving is blocked, existing CLI use is unaffected. */
  credentialStore?: 'not-checked' | 'available' | 'unavailable'
  /** Only the machine running the host may add, replace or remove credentials. */
  canAdminister?: boolean
  /** Why not, when not: older hosts leave it out. */
  administerBlock?: AdministerBlock
  /** The choice per origin: a saved connection id, or `cli` to keep using the detected sign-in. */
  selection?: Record<string, string>
}

/** The hosting services besides GitHub that keep their own saved accounts on a host. */
export type ForgeTokenService = 'gitlab' | 'bitbucket' | 'azure'

/**
 * One account saved on the host for GitLab, Bitbucket Cloud or Azure DevOps; a service may hold several, such as a work
 * and a personal one. Never carries the secret.
 */
export interface ForgeServiceAccount {
  id: string
  /** The GitLab server, the Atlassian account email (null for an access token), or the Azure DevOps organization. */
  name: string | null
  /** Who the service said the credential belongs to at its last check; null before one. */
  login: string | null
  /** Used for its server or organization when several are saved there and no identity decides. */
  selected: boolean
  state: 'unchecked' | 'ok' | 'failed'
  error?: string
  /** Scopes Ramu uses that its last check found the token lacks; absent where the check could not tell. */
  missingScopes?: string[]
}

/** What `forge.saveServiceAccount` takes: a further account, or with `replaceId` a new token for a saved one. */
export type ForgeSaveServiceAccountInput =
  | { service: 'gitlab'; origin: string; token: string; replaceId?: string }
  | { service: 'bitbucket'; email?: string; token: string; replaceId?: string }
  | { service: 'azure'; organization: string; token: string; replaceId?: string }

/** GitLab on one host: the servers its `glab` sign-in or `GITLAB_TOKEN` covers. Tokens never leave the host. */
export interface GitlabSummary {
  /** `no-cli`: `glab` is not installed (a saved token or `GITLAB_TOKEN` still works). */
  cli: 'no-cli' | 'installed'
  accounts: {
    origin: string
    source: 'saved' | 'cli' | 'environment'
    /** Filled by a connection check; null before one. */
    login: string | null
    state: 'unchecked' | 'ok' | 'failed'
    error?: string
    /** Scopes Ramu uses that the check found the token lacks; absent where it could not tell. */
    missingScopes?: string[]
  }[]
  /** Each account saved on the host. Absent from a host that keeps only one. */
  saved?: ForgeServiceAccount[]
}

/** Bitbucket Cloud on one host: the credential saved in Settings or given in its environment. Never the secret. */
export interface BitbucketSummary {
  source: 'saved' | 'environment' | null
  /** The account email of an API token; null for an access token. */
  email: string | null
  login: string | null
  state: 'unchecked' | 'ok' | 'failed'
  error?: string
  /** Scopes Ramu uses that the check found the token lacks; absent where it could not tell. */
  missingScopes?: string[]
  /** Each account saved on the host; the fields above describe the first. Absent from a host that keeps only one. */
  saved?: ForgeServiceAccount[]
}

/** Azure DevOps Services on one host: the personal access token saved in Settings or given in its environment. */
export interface AzureSummary {
  source: 'saved' | 'environment' | null
  /** The organization repositories are browsed in; null when none was named. */
  organization: string | null
  login: string | null
  state: 'unchecked' | 'ok' | 'failed'
  error?: string
  /** Scopes Ramu uses that the check found the token lacks; absent where it could not tell. */
  missingScopes?: string[]
  /** Each account saved on the host; the fields above describe the first. Absent from a host that keeps only one. */
  saved?: ForgeServiceAccount[]
}

/** A GitHub repository the signed-in account can see, for choosing something to clone. */
export interface ForgeRepositorySummary {
  /** `owner/name`. */
  fullName: string
  description: string | null
  private: boolean
  /** HTTPS clone address. Never carries credentials. */
  cloneUrl: string
  updatedAt: number
}

/** The account a repository's pull requests, issues and publishing use on its host, and why. */
export interface ForgeRepositoryAccount {
  origin: string | null
  login: string | null
  source: ForgeAccountSource
  ambiguous: boolean
}
