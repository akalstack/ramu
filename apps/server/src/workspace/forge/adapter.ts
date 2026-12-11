import type {
  PullRequestTimelineEvent,
  PullRequestFile,
  ForgeAccessReport,
  ForgeCheck,
  ForgeRepositoryAccount,
  ForgeRepositorySummary,
  ForgeStatus,
  IssueLink,
  IssueChoices,
  MergeOptions,
  MergeQueueRemoval,
  MergeQueueStatus,
  PublishRepositoryInput,
  PullRequestAction,
  PullRequestList,
  ReviewCommentDraft,
  PullRequestThread,
  ReviewVerdict,
  PullRequestDraft,
  PullRequestInput,
  PullRequestConversationComment,
  PullRequestReaction,
  PullRequestThreadStatus,
  PullRequestUpdate,
  PullRequestCandidates,
  PullRequestPerson,
  PullRequestSummary,
  MergedPullRequest,
} from '@ramu/shared/types'

/**
 * An open pull request that involves the signed-in account in a repository on GitLab, Bitbucket or Azure DevOps, found
 * by searching the whole account rather than one checkout, with the remote that reaches its repository.
 */
export interface InvolvedPullRequest {
  service: 'gitlab' | 'bitbucket' | 'azure'
  /** The service's server, such as `gitlab.com`. */
  origin: string
  /** `group/project` on GitLab, `workspace/repo` on Bitbucket, `organization/project/repo` on Azure DevOps. */
  repository: string
  /** The HTTPS clone address of the repository. */
  remote: string
  viewer: string | null
  pr: PullRequestSummary
}

/**
 * One CI run on a branch (a GitHub workflow run, a GitLab or Bitbucket pipeline, an Azure build), in the same shape for
 * every host, for the "Check failed" routine trigger.
 */
export interface CiRun {
  /** The host's id for the run, unique in its repository. A GitHub rerun is a new attempt with an id of its own. */
  id: string
  /** The workflow, pipeline or build definition's name. */
  name: string
  sha: string
  url: string | null
  status: import('@ramu/shared/ciOutage').CiJob['status']
  /** Lowercase, in GitHub's words (`success`, `failure`, `cancelled`…); null until it is completed. */
  conclusion: string | null
  /** When it finished, or when it was queued while it has not. */
  at: number
  /** Its jobs; read only for a completed run that did not pass, empty otherwise. */
  jobs: import('@ramu/shared/ciOutage').CiJob[]
}

/** The hosting services with an adapter. */
export type ForgeProviderId = import('@ramu/shared/types').ForgeService

/**
 * What a hosting provider must do for a checkout (`cwd`). Everything provider-specific lives behind this: how the
 * account is found, which API or CLI is called, how a pull request and its checks are read. Callers pass a checkout
 * and get the shared shapes back, so a second provider does not change them.
 */
export interface ForgeAdapter {
  readonly id: ForgeProviderId
  /** The account this checkout's pull requests, issues and publishing use, and why. */
  repositoryAccount(cwd: string): Promise<ForgeRepositoryAccount>
  /** API reads, writes and Git transport, reported separately; nothing is pushed. */
  checkAccess(cwd: string): Promise<ForgeAccessReport>
  pullRequestStatus(cwd: string, url?: string): Promise<ForgeStatus>
  pullRequestDraft(cwd: string, issue: IssueLink | null): Promise<PullRequestDraft>
  createPullRequest(cwd: string, input: PullRequestInput): Promise<ForgeStatus>
  /** The prompt for fixing failing checks, with the end of each failed job's log where the service has one. */
  checksFeedback(cwd: string, url?: string): Promise<string>
  /** The checks on one commit, for a push to the default branch; absent where the service is not followed. */
  commitChecks?(cwd: string, sha: string): Promise<ForgeCheck[]>
  /** The prompt for a default branch that a push broke, with the end of each failed job's log. */
  commitChecksFeedback?(cwd: string, sha: string, branch: string): Promise<string>
  /**
   * The CI jobs on one commit with whether each got a runner, so a run the host never ran is told from one that
   * failed; `host` names the service on the card. Absent where the service does not say.
   */
  ciJobs?(cwd: string, sha: string): Promise<{ host: string; jobs: import('@ramu/shared/ciOutage').CiJob[] }>
  /**
   * The newest CI runs on `branch`, newest first and at most ten, with the jobs of each completed run that did not pass.
   * Absent where the service has no CI Ramu reads.
   */
  branchCiRuns?(cwd: string, branch: string): Promise<CiRun[]>
  /** The end of each failed job's log in one run from `branchCiRuns`, bounded, as fenced sections. */
  ciRunLogs?(cwd: string, run: CiRun): Promise<string[]>
  /** Runs a commit's CI again after the host failed to run it. */
  retryCi?(cwd: string, sha: string): Promise<void>
  /** The live address of the newest successful production deployment the service recorded; null when it has none. */
  productionAddress?(cwd: string): Promise<string | null>
  /** The repository's open pull requests, and the latest closed and merged ones when asked. */
  listPullRequests(cwd: string, options: { includeClosed: boolean }): Promise<PullRequestList>
  /**
   * The pull requests after `cursor`, which a list read here gave, and where that list continues; null at its end.
   * `elsewhere` names another repository on the same server (`owner/repo`), read as the checkout's account.
   */
  pullRequestPage(
    cwd: string,
    cursor: import('@ramu/shared/listPages').ListCursor,
    elsewhere?: string,
  ): Promise<{
    viewer: string | null
    pullRequests: PullRequestSummary[]
    cursor: import('@ramu/shared/listPages').ListCursor | null
  }>
  /** The merge methods the repository allows and what still blocks merging `url`. */
  mergeOptions(cwd: string, url: string): Promise<MergeOptions>
  /** Merge (now or once checks pass), close, reopen, mark ready or draft, or update the branch of `url`. */
  pullRequestAction(cwd: string, url: string, action: PullRequestAction): Promise<void>
  /** What merged pull request `url` put on its base branch; throws when it is not merged. */
  mergedPullRequest(cwd: string, url: string): Promise<MergedPullRequest>
  /**
   * The service's own revert, where it has one: a branch `branch` from the base with the revert on it, opened as a pull
   * request. Null when the service cannot revert it cleanly, so the local revert runs and names the conflicts.
   */
  nativeRevert?(
    cwd: string,
    merged: MergedPullRequest,
    input: { branch: string; title: string; body: string },
  ): Promise<{ url: string; number: number } | null>
  /** The description of `url`, for the first message of a thread opened on it. */
  pullRequestBody(cwd: string, url: string): Promise<string>
  /**
   * When `url` was last taken out of its merge queue (a GitLab merge train) and why; null when it never was. Absent
   * where the service has no merge queue.
   */
  mergeQueueRemoval?(cwd: string, url: string): Promise<MergeQueueRemoval | null>
  /**
   * Whether `branch` takes changes only through a merge queue, so Deliver hands work to the queue instead of pushing.
   * Absent where Deliver does not use the service's queue (a GitLab merge train), which lands as before.
   */
  requiresMergeQueue?(cwd: string, branch: string): Promise<boolean>
  /** Adds `url` to its base branch's merge queue, or sets it to join once its own checks pass. */
  enqueuePullRequest?(cwd: string, url: string): Promise<void>
  /** Takes `url` out of its merge queue; throws once the queue has merged it. */
  dequeuePullRequest?(cwd: string, url: string): Promise<void>
  /** Where `url` stands with its base branch's merge queue. */
  mergeQueueStatus?(cwd: string, url: string): Promise<MergeQueueStatus>
  /**
   * Whether `url` conflicts with its base, for a service whose status read does not say (`PullRequestInfo.mergeable`).
   */
  hasConflicts?(cwd: string, url: string): Promise<boolean>
  /** Marks a file of `url` viewed or not for the account, where the service keeps that state (GitHub). */
  setFileViewed?(cwd: string, url: string, path: string, viewed: boolean): Promise<void>
  /** How many commits `head` has that `base` does not, on `url`'s repository; absent where the service cannot say. */
  commitsBetween?(cwd: string, url: string, base: string, head: string): Promise<number>
  /** The latest history of `url`, oldest first, for its full view. */
  pullRequestTimeline(cwd: string, url: string): Promise<PullRequestTimelineEvent[]>
  /** The files `url` changes with their diffs, for its full view; absent where not supported yet. */
  pullRequestFiles?(cwd: string, url: string): Promise<{ files: PullRequestFile[]; more: boolean }>
  /** Every review thread of `url`, resolved ones included, in one shape across services. */
  reviewThreads(cwd: string, url: string): Promise<PullRequestThread[]>
  /** Posts a reply under a thread and returns the new comment's id. */
  replyToThread(cwd: string, url: string, threadId: string, body: string): Promise<string>
  /**
   * Several replies sent together as one review, so people are told once; returns the new ids in order. Absent where
   * the service has no pending reviews, so the replies go one by one.
   */
  replyBatch?(cwd: string, url: string, replies: { threadId: string; body: string }[]): Promise<string[]>
  /** Marks a thread resolved; a no-op for threads the service cannot resolve. */
  resolveThread(cwd: string, url: string, threadId: string): Promise<void>
  /** Asks these reviewers (logins as the service names them) to review again. */
  requestReviews(cwd: string, url: string, reviewers: string[]): Promise<void>
  /** Posts one review of someone else's pull request with its inline comments and suggested changes. */
  submitReview(
    cwd: string,
    url: string,
    review: { verdict: ReviewVerdict; body: string; comments: ReviewCommentDraft[]; head?: string },
  ): Promise<void>
  /** Comments on the pull request itself, on no file, that `reviewThreads` does not already return. */
  conversation(cwd: string, url: string): Promise<PullRequestConversationComment[]>
  /** Posts a comment on the pull request itself and returns its id. */
  comment(cwd: string, url: string, body: string): Promise<string>
  /** Posts one comment on a line or range outside a review and returns its id. */
  lineComment(cwd: string, url: string, comment: Omit<ReviewCommentDraft, 'id'>): Promise<string>
  /** Changes a comment the account wrote; `commentId` is one this adapter returned or listed. */
  editComment(cwd: string, url: string, commentId: string, body: string): Promise<void>
  deleteComment(cwd: string, url: string, commentId: string): Promise<void>
  /** Resolves (`resolved` and Azure DevOps's other closed statuses) or reopens (`active`) a thread. */
  setThreadStatus(cwd: string, url: string, threadId: string, status: PullRequestThreadStatus): Promise<void>
  react(cwd: string, url: string, commentId: string, reaction: PullRequestReaction, remove: boolean): Promise<void>
  removeReviewers(cwd: string, url: string, reviewers: string[]): Promise<void>
  /** Takes back the account's own approval or change request. */
  withdrawReview(cwd: string, url: string): Promise<void>
  updatePullRequest(cwd: string, url: string, update: PullRequestUpdate): Promise<void>
  /**
   * Who can review or be assigned, the labels and open milestones, and what `url` has now (nothing for null, a pull
   * request not opened yet). A list is null where the service has no such thing.
   */
  pullRequestCandidates(cwd: string, url: string | null): Promise<PullRequestCandidates>
  /**
   * People whose name matches `query` beyond the first page `pullRequestCandidates` lists, never the author of `url`.
   * Absent where the service has no such search, so its pickers filter what they listed.
   */
  searchPeople?(cwd: string, url: string | null, query: string): Promise<PullRequestPerson[]>
  /** Runs the failed checks of the head commit again; returns how many runs were started. */
  rerunChecks(cwd: string, url: string): Promise<number>
  /** Open issues matching `search`, newest change first, up to `ISSUE_CHOICES`. */
  listIssues(cwd: string, search: string): Promise<IssueChoices>
  issueDetails(cwd: string, number: number): Promise<{ title: string; url: string; prompt: string }>
  publishRepository(cwd: string, input: PublishRepositoryInput): Promise<void>
  /** Repositories to clone from a server this host has access to; `origin` names an Enterprise server. */
  searchRepositories(search: string, cwd?: string, origin?: string): Promise<ForgeRepositorySummary[]>
}

/** Files per page the services return at most; a pull request with more says so instead of paging on. */
export const FILES_PAGE = 100
/** A patch longer than this is cut, so one generated file cannot swamp the view or the connection. */
export const PATCH_LIMIT = 40_000

/** A file's patch cut at Ramu's limit, marked when it was cut. */
export function boundedPatch(patch: string | null): Pick<PullRequestFile, 'patch' | 'truncated'> {
  return patch && patch.length > PATCH_LIMIT ? { patch: patch.slice(0, PATCH_LIMIT), truncated: true } : { patch }
}

/** How many of the latest events a pull request's full view shows. */
export const TIMELINE_LENGTH = 50
/** A comment or commit line longer than this is cut to its opening. */
const TEXT_LIMIT = 200

/** The first line of a text, cut to the timeline's limit; undefined when there is nothing to show. */
export function opening(text: unknown): string | undefined {
  if (typeof text !== 'string') return undefined
  const line = text
    .trim()
    .split('\n')
    .find((entry) => entry.trim())
    ?.trim()
  if (!line) return undefined
  return line.length > TEXT_LIMIT ? `${line.slice(0, TEXT_LIMIT - 1)}…` : line
}

const adapters = new Map<ForgeProviderId, ForgeAdapter>()

/** Registers an adapter once, at module load. A second registration for the same id is a bug. */
export function registerForgeAdapter(adapter: ForgeAdapter): ForgeAdapter {
  if (adapters.has(adapter.id)) throw new Error(`A forge adapter for ${adapter.id} is already registered`)
  adapters.set(adapter.id, adapter)
  return adapter
}

/** The adapter for a provider; throws for one with no adapter so a caller never gets a silent no-op. */
export function forgeAdapter(id: ForgeProviderId): ForgeAdapter {
  const adapter = adapters.get(id)
  if (!adapter) throw new Error(`No forge adapter for ${id}`)
  return adapter
}
