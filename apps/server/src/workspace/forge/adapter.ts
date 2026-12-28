import { mapBounded } from '@ramu/shared/mapBounded'
import type {
  PullRequestTimelineEvent,
  PullRequestFile,
  ForgeAccessReport,
  CheckNoVerdict,
  ForgeCheck,
  ForgeRepositoryAccount,
  ForgeRepositorySummary,
  ForgeStatus,
  IssueLink,
  IssueChoices,
  MergeOptions,
  MergeQueueRemoval,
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

/** A pull request as the service names it the moment it exists. */
export interface OpenedPullRequest {
  url: string
  number: number
}
/** `sourceBranch` is the branch that was pushed; the checkout's own where it is left out. */
export type PullRequestCreateInput = PullRequestInput & { sourceBranch?: string }

/**
 * What a hosting provider must do for a checkout (`cwd`). Everything provider-specific lives behind this: how the
 * account is found, which API or CLI is called, how a pull request and its checks are read. Callers pass a checkout
 * and get the shared shapes back, so a second provider does not change them.
 */
export interface ListOptions {
  includeClosed: boolean
  /** Told the rows as soon as they are here, when details of each (checks, open threads, rules) still take a while. */
  onRows?: (list: PullRequestList) => void
}

/**
 * The rows of a list of one: none when the service has no such number. A service answers "not found" for a repository
 * the account cannot see too, so `repository` is read then, and its failure is the one that counts.
 */
export async function oneOrNone<T>(read: Promise<T>, repository: () => Promise<unknown>): Promise<T[]> {
  try {
    return [await read]
  } catch (error) {
    if ((error as { status?: unknown }).status !== 404) throw error
    await repository()
    return []
  }
}

/** A pull request the service follows by itself, and the checkout whose account reads it. */
export interface PullRequestTarget {
  cwd: string
  url: string
}

/** How a pull request stands, as text that differs once anything its status is made of changed. */
export interface PullRequestMark {
  mark: string
  /** Whether the checks are part of it. Where they are not, they are still read. */
  checks: boolean
}
export type PullRequestMarks = Map<PullRequestTarget, PullRequestMark>

/** Targets that one request may ask about together. */
export function targetGroups<A, Id>(
  found: { target: PullRequestTarget; access: A; id: Id }[],
  /** Names the account and the place asked, so neither is ever mixed. */
  groupOf: (access: A) => string,
  size: number,
): { access: A; targets: Map<Id, PullRequestTarget[]> }[] {
  const groups = new Map<string, { access: A; targets: Map<Id, PullRequestTarget[]> }[]>()
  for (const { target, access, id } of found) {
    const key = groupOf(access)
    const parts = groups.get(key) ?? []
    groups.set(key, parts)
    let part = parts.find((one) => one.targets.has(id)) ?? parts.find((one) => one.targets.size < size)
    if (!part) parts.push((part = { access, targets: new Map() }))
    part.targets.set(id, [...(part.targets.get(id) ?? []), target])
  }
  return [...groups.values()].flat()
}

export interface ForgeAdapter {
  readonly id: ForgeProviderId
  /** The account this checkout's pull requests, issues and publishing use, and why. */
  repositoryAccount(cwd: string): Promise<ForgeRepositoryAccount>
  /** API reads, writes and Git transport, reported separately; nothing is pushed. */
  checkAccess(cwd: string): Promise<ForgeAccessReport>
  pullRequestStatus(cwd: string, url?: string): Promise<ForgeStatus>
  /**
   * Which of these changed, in as few requests as the service allows. One left out, for whatever reason, is read by
   * itself; one that failed never takes the others with it. Absent where the service has no grouped read.
   */
  pullRequestMarks?(targets: PullRequestTarget[]): Promise<PullRequestMarks>
  pullRequestDraft(cwd: string, issue: IssueLink | null): Promise<PullRequestDraft>
  /** Opens one and answers as soon as the service does; the caller reads its status when it wants it. */
  createPullRequest(cwd: string, input: PullRequestCreateInput): Promise<OpenedPullRequest>
  /** The open pull request from `branch` into `base`, or null. */
  findOpenPullRequest(cwd: string, branch: string, base: string): Promise<OpenedPullRequest | null>
  /** The prompt for fixing failing checks, with the end of each failed job's log where the service has one. */
  checksFeedback(cwd: string, url?: string): Promise<string>
  /** The checks on one commit, for a push to the default branch; absent where the service is not followed. */
  commitChecks?(cwd: string, sha: string): Promise<ForgeCheck[]>
  /** The prompt for a default branch that a push broke, with the end of each failed job's log. */
  commitChecksFeedback?(cwd: string, sha: string, branch: string): Promise<string>
  /**
   * The newest CI runs on `branch`, newest first and at most ten, with the jobs of each completed run that did not pass.
   * Absent where the service has no CI Ramu reads.
   */
  branchCiRuns?(cwd: string, branch: string): Promise<CiRun[]>
  /** The end of each failed job's log in one run from `branchCiRuns`, bounded, as fenced sections. */
  ciRunLogs?(cwd: string, run: CiRun): Promise<string[]>
  /** The repository's open pull requests, and the latest closed and merged ones when asked. */
  listPullRequests(cwd: string, options: ListOptions): Promise<PullRequestList>
  /**
   * The list of just the pull request `url` names, whatever its state: empty when the service says there is none with
   * that number. A repository the account cannot see, or a read that failed, throws instead.
   */
  onePullRequest(cwd: string, url: string): Promise<PullRequestList>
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
  /** Calls off a merge the service would make by itself; absent where it holds none. */
  cancelAutoMerge?(cwd: string, url: string): Promise<void>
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
   * Whether `url` conflicts with its base, for a service whose status read does not say (`PullRequestInfo.mergeable`).
   */
  hasConflicts?(cwd: string, url: string): Promise<boolean>
  /** Marks a file of `url` viewed or not for the account, where the service keeps that state (GitHub). */
  setFileViewed?(cwd: string, url: string, path: string, viewed: boolean): Promise<void>
  /**
   * How many commits `url` gained from `base` to `head`; null when `base` is no longer part of its history (a force push
   * or rebase), where counting would name commits the person already read. Absent where the service cannot say.
   */
  commitsBetween?(cwd: string, url: string, base: string, head: string): Promise<number | null>
  /** The latest history of `url`, oldest first, for its full view. */
  pullRequestTimeline(cwd: string, url: string): Promise<PullRequestTimelineEvent[]>
  /**
   * The files `url` changes with their diffs, for its full view; absent where not supported yet. `head` is the commit
   * the diff was made for, where the service's answer names it.
   */
  pullRequestFiles?(cwd: string, url: string): Promise<{ files: PullRequestFile[]; more: boolean; head?: string }>
  /** `pullRequestFiles` names its head itself, so the pull request is not read for it first. */
  filesNameHead?: boolean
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
  /**
   * Runs the failed checks of the head commit again, each run on its own so one refusal does not hide the others.
   * `only` limits it to runs a report's `later` named.
   */
  rerunChecks(cwd: string, url: string, only?: string[]): Promise<RerunReport>
  /**
   * Which of these checks never gave a verdict, so a held merge waits for one. Absent where the service does not
   * say so clearly: every failure is then a failure.
   */
  noVerdictChecks?(cwd: string, checks: ForgeCheck[]): Promise<{ check: ForgeCheck; why: CheckNoVerdict }[]>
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

/** What asking a service to run failed checks again did. */
export interface RerunReport {
  restarted: number
  /** Runs with a failed job that are still going, which the service only takes again once they end. */
  later: string[]
  /** Runs going with nothing failed in them, such as ones already restarted. */
  running: number
  /** Why the service refused the rest. */
  refused: unknown[]
}

/** Starts each run again on its own, keeping count of the ones the service refused. */
export async function restartEach<T>(
  runs: readonly T[],
  restart: (run: T) => Promise<unknown>,
): Promise<Pick<RerunReport, 'restarted' | 'refused'>> {
  const results = await mapBounded(runs, 4, async (run) => {
    try {
      await restart(run)
      return null
    } catch (error) {
      return { error }
    }
  })
  const refused = results.flatMap((result) => (result ? [result.error] : []))
  return { restarted: runs.length - refused.length, refused }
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
