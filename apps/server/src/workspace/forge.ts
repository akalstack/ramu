// The forge boundary the rest of the server imports. Each hosting service has an adapter (`forge/github.ts` with its
// direct API client in `forge/githubApi.ts`, `forge/gitlab.ts`, `forge/bitbucket.ts`, `forge/azure.ts`);
// `forge/route.ts` picks one from a checkout's remote.
// The operations below dispatch through it; GitHub's account and connection helpers are exported as they are.
import { mapBounded } from '@ramu/shared/mapBounded'
import {
  listInvolvedPullRequests as githubInvolved,
  listPullRequests as githubPullRequests,
  listPullRequestsAcross as githubPullRequestsAcross,
  pullRequestPage as githubPullRequestPage,
} from './forge/githubPulls'
import type { ListCursor } from '@ramu/shared/listPages'
import type {
  ForgeCheck,
  ForgeRepositorySummary,
  ForgeStatus,
  IssueLink,
  MergeQueueRemoval,
  PullRequestFile,
  PullRequestInfo,
  PublishRepositoryInput,
  PullRequestAction,
  ReviewCommentDraft,
  ReviewVerdict,
  PullRequestFeedbackKind,
  PullRequestInput,
  PullRequestReaction,
  PullRequestThreadStatus,
  PullRequestUpdate,
  PullRequestCandidates,
  PullRequestPerson,
} from '@ramu/shared/types'
import { forgeAdapter, type CiRun, type InvolvedPullRequest } from './forge/adapter'
import { gitlabInvolvedPullRequests } from './forge/gitlab'
import { bitbucketInvolvedPullRequests } from './forge/bitbucket'
import { problemSentence } from './forge/problems'
import { azureInvolvedPullRequests } from './forge/azure'
import { adapterFor, adapterForOrigin } from './forge/route'
import { reviewThreadsPrompt } from './forge/reviewPrompt'
import { PullRequestStatusCache } from './forge/statusCache'
import { currentBranch } from './git'

export * from './forge/github'
export { githubPullRequestsAcross as listGithubPullRequestsAcross }
export { forgeAdapter }

export const repositoryAccount = async (cwd: string) => (await adapterFor(cwd)).repositoryAccount(cwd)
export const checkAccess = async (cwd: string) => (await adapterFor(cwd)).checkAccess(cwd)
const statuses = new PullRequestStatusCache()
/** The checkout's pull request, shared by every caller for a few seconds (see PullRequestStatusCache). */
export const pullRequestStatus = async (cwd: string, url?: string, fresh = false): Promise<ForgeStatus> =>
  statuses.read(
    cwd,
    await currentBranch(cwd),
    url,
    async () => (await adapterFor(cwd)).pullRequestStatus(cwd, url),
    fresh,
  )
/** Drops the kept status of a checkout's pull requests, after anything that may have changed them. */
export const forgetPullRequestStatus = (cwd?: string) => statuses.forget(cwd)
/** Runs a change to a checkout's pull request; the next status read asks the service again. */
const changing = async <T>(cwd: string, change: Promise<T>): Promise<T> => {
  try {
    return await change
  } finally {
    statuses.forget(cwd)
    candidates.delete(cwd)
  }
}

/** How long a checkout's people, labels and milestones are kept, so opening a picker twice asks the service once. */
const CANDIDATES_TTL = 60_000
const candidates = new Map<string, Map<string, { at: number; value: Promise<PullRequestCandidates> }>>()
/**
 * Who can review or be assigned, the labels and open milestones, and what `url` has now. Kept a minute per checkout
 * and pull request; any change through this module, or `force`, reads again. A failed read, or one with a list that
 * failed to arrive, is never kept.
 */
export async function pullRequestCandidates(cwd: string, url: string | null, force = false) {
  const kept = candidates.get(cwd) ?? new Map<string, { at: number; value: Promise<PullRequestCandidates> }>()
  candidates.set(cwd, kept)
  const key = url ?? ''
  const found = kept.get(key)
  if (found && !force && Date.now() - found.at < CANDIDATES_TTL) return found.value
  const value = adapterFor(cwd).then((adapter) => adapter.pullRequestCandidates(cwd, url))
  kept.set(key, { at: Date.now(), value })
  // A list that failed to arrive is asked for again next time; a refused permission stays refused until it changes.
  value.then(
    (found) => {
      if (found.problems?.some((problem) => problem.kind === 'unavailable') && kept.get(key)?.value === value)
        kept.delete(key)
    },
    () => {
      if (kept.get(key)?.value === value) kept.delete(key)
    },
  )
  return value
}
/** People whose name matches `query`, for a reviewer or assignee picker; none where the service cannot search. */
export async function searchPeople(cwd: string, url: string | null, query: string): Promise<PullRequestPerson[]> {
  const adapter = await adapterFor(cwd)
  return adapter.searchPeople ? adapter.searchPeople(cwd, url, query) : []
}
export const pullRequestDraft = async (cwd: string, issue: IssueLink | null) =>
  (await adapterFor(cwd)).pullRequestDraft(cwd, issue)
/**
 * Opens a pull request, then asks its reviewers and sets its assignees, labels and milestone where given. The pull
 * request stands even when one of those is refused; the refusal is returned for the person to see.
 */
export async function createPullRequest(
  cwd: string,
  input: PullRequestInput,
): Promise<ForgeStatus & { setupError?: string }> {
  const { reviewers, assignees, labels, milestone, ...open } = input
  const status = await changing(cwd, (await adapterFor(cwd)).createPullRequest(cwd, open))
  const url = status.pullRequest?.url
  if (!url) return status
  const update: PullRequestUpdate = {
    ...(labels?.length ? { labels: { add: labels, remove: [] } } : {}),
    ...(assignees?.length ? { assignees: { add: assignees, remove: [] } } : {}),
    ...(milestone ? { milestone } : {}),
  }
  const errors: string[] = []
  if (reviewers?.length)
    await requestReviews(cwd, url, reviewers).catch((e: unknown) =>
      errors.push(String(e instanceof Error ? e.message : e)),
    )
  if (Object.keys(update).length)
    await updatePullRequest(cwd, url, update).catch((e: unknown) =>
      errors.push(String(e instanceof Error ? e.message : e)),
    )
  return errors.length ? { ...status, setupError: errors.join('\n') } : status
}
/**
 * The prompt that hands a pull request's failing checks or open review threads to an agent. Review threads read the
 * same on every service, so their prompt is built here from the shared shape.
 */
export async function pullRequestFeedback(cwd: string, kind: PullRequestFeedbackKind, url?: string): Promise<string> {
  const adapter = await adapterFor(cwd)
  if (kind === 'checks') return adapter.checksFeedback(cwd, url)
  const { pullRequest: pr } = await adapter.pullRequestStatus(cwd, url)
  if (!pr) throw new Error('This branch has no pull request.')
  const threads = (await adapter.reviewThreads(cwd, pr.url)).filter((thread) => !thread.resolved)
  const prompt = reviewThreadsPrompt(pr, threads)
  if (!prompt) throw new Error(`Pull request #${pr.number} has no open review comments.`)
  return prompt
}
/** The checks on one commit, or null where the repository's service is not followed. */
export async function commitChecks(cwd: string, sha: string): Promise<ForgeCheck[] | null> {
  const adapter = await adapterFor(cwd)
  return adapter.commitChecks ? adapter.commitChecks(cwd, sha) : null
}
/** The live address of the production deployment the repository's Git host recorded, where the service keeps one. */
export async function productionAddress(cwd: string): Promise<string | null> {
  const adapter = await adapterFor(cwd)
  return adapter.productionAddress ? adapter.productionAddress(cwd).catch(() => null) : null
}
/** Whether Ramu reads the checks on a commit pushed to this repository, so it can follow CI on main. */
export async function followsCommitChecks(cwd: string): Promise<boolean> {
  return !!(await adapterFor(cwd).catch(() => null))?.commitChecks
}
/** The CI jobs on one commit, or null where the service does not say whether they got a runner. */
export async function ciJobs(cwd: string, sha: string) {
  const adapter = await adapterFor(cwd)
  return adapter.ciJobs ? adapter.ciJobs(cwd, sha) : null
}
/** The newest CI runs on a branch of the checkout's repository, or null where its service's CI is not read. */
export async function branchCiRuns(cwd: string, branch: string): Promise<CiRun[] | null> {
  const adapter = await adapterFor(cwd)
  return adapter.branchCiRuns ? adapter.branchCiRuns(cwd, branch) : null
}
/** The end of each failed job's log in one run `branchCiRuns` read. */
export async function ciRunLogs(cwd: string, run: CiRun): Promise<string[]> {
  const adapter = await adapterFor(cwd)
  return adapter.ciRunLogs ? adapter.ciRunLogs(cwd, run) : []
}
/** Runs a commit's CI again; false where the service cannot be asked to. */
export async function retryCi(cwd: string, sha: string): Promise<boolean> {
  const adapter = await adapterFor(cwd)
  if (!adapter.retryCi) return false
  await adapter.retryCi(cwd, sha)
  return true
}
export async function commitChecksFeedback(cwd: string, sha: string, branch: string): Promise<string> {
  const adapter = await adapterFor(cwd)
  if (!adapter.commitChecksFeedback) throw new Error('Ramu does not follow this repository’s checks.')
  return adapter.commitChecksFeedback(cwd, sha, branch)
}
/** When `url` last left its merge queue and why; null where the service has none or it never did. */
export async function mergeQueueRemoval(cwd: string, url: string): Promise<MergeQueueRemoval | null> {
  const adapter = await adapterFor(cwd)
  return adapter.mergeQueueRemoval ? adapter.mergeQueueRemoval(cwd, url) : null
}
/** Whether `branch` takes changes only through a merge queue Deliver can hand work to; false on other services. */
export async function requiresMergeQueue(cwd: string, branch: string): Promise<boolean> {
  const adapter = await adapterFor(cwd)
  return adapter.requiresMergeQueue ? adapter.requiresMergeQueue(cwd, branch) : false
}

/** The service's merge queue for a checkout whose base branch requires one; throws where it has none. */
async function queueAdapter(cwd: string) {
  const adapter = await adapterFor(cwd)
  if (!adapter.enqueuePullRequest || !adapter.dequeuePullRequest || !adapter.mergeQueueStatus)
    throw new Error('This hosting service has no merge queue Ramu can use.')
  return adapter as typeof adapter &
    Required<Pick<typeof adapter, 'enqueuePullRequest' | 'dequeuePullRequest' | 'mergeQueueStatus'>>
}

export const enqueuePullRequest = async (cwd: string, url: string) =>
  (await queueAdapter(cwd)).enqueuePullRequest(cwd, url)
export const dequeuePullRequest = async (cwd: string, url: string) =>
  (await queueAdapter(cwd)).dequeuePullRequest(cwd, url)
export const mergeQueueStatus = async (cwd: string, url: string) => (await queueAdapter(cwd)).mergeQueueStatus(cwd, url)

/** Whether a pull request conflicts with its base: from its status where that says, else asked of the service. */
export async function pullRequestConflicts(cwd: string, pr: PullRequestInfo): Promise<boolean> {
  if (pr.mergeable) return pr.mergeable === 'conflicts'
  const adapter = await adapterFor(cwd)
  return adapter.hasConflicts ? adapter.hasConflicts(cwd, pr.url) : false
}
export const listPullRequests = async (cwd: string, options: { includeClosed: boolean }) =>
  (await adapterFor(cwd)).listPullRequests(cwd, options)
/** The pull requests after a list's cursor; `elsewhere` (`owner/repo`) reads another GitHub repository. */
export const pullRequestPage = async (cwd: string, cursor: ListCursor, elsewhere?: string) =>
  elsewhere ? githubPullRequestPage(cwd, cursor, elsewhere) : (await adapterFor(cwd)).pullRequestPage(cwd, cursor)
export const mergeOptions = async (cwd: string, url: string) => (await adapterFor(cwd)).mergeOptions(cwd, url)
export const pullRequestAction = async (cwd: string, url: string, action: PullRequestAction) =>
  changing(cwd, (await adapterFor(cwd)).pullRequestAction(cwd, url, action))
export const pullRequestBody = async (cwd: string, url: string) => (await adapterFor(cwd)).pullRequestBody(cwd, url)
export const pullRequestTimeline = async (cwd: string, url: string) =>
  (await adapterFor(cwd)).pullRequestTimeline(cwd, url)
/**
 * The files a pull request changes, with the head commit they were read at, or null where its service is not supported
 * yet. The head is read first: a push landing between the two reads leaves the files newer than the head they name,
 * never older, so the reviewer is offered the push again instead of approving a head they did not see.
 */
export const pullRequestFiles = async (
  cwd: string,
  url: string,
): Promise<{ files: PullRequestFile[]; more: boolean; head?: string } | null> => {
  const adapter = await adapterFor(cwd)
  if (!adapter.pullRequestFiles) return null
  const head = (await pullRequestStatus(cwd, url, true).catch(() => null))?.pullRequest?.headCommit
  const read = await adapter.pullRequestFiles(cwd, url)
  return head ? { ...read, head } : read
}
/** Marks a file viewed on the service; refused where Ramu keeps the ticks itself. */
export async function setFileViewed(cwd: string, url: string, path: string, viewed: boolean): Promise<void> {
  const adapter = await adapterFor(cwd)
  if (!adapter.setFileViewed) throw new Error('This service keeps no viewed state; Ramu keeps the tick on this device.')
  return adapter.setFileViewed(cwd, url, path, viewed)
}
/** How many commits a pull request gained from `since` to `head`; null where its service cannot say. */
export async function newCommits(cwd: string, url: string, since: string, head: string): Promise<number | null> {
  if (since === head) return 0
  const adapter = await adapterFor(cwd)
  return adapter.commitsBetween ? adapter.commitsBetween(cwd, url, since, head).catch(() => null) : null
}
/** Open pull requests involving the signed-in account across the service; GitHub only, empty elsewhere. */
export const listInvolvedPullRequests = async (cwd: string) =>
  (await adapterFor(cwd)).id === 'github' ? githubInvolved(cwd) : []
/** What the last search of Bitbucket could not read, as logged. */
let bitbucketProblems = new Set<string>()
/**
 * Open pull requests involving the signed-in account on GitLab, Bitbucket and Azure DevOps, across each account rather
 * than one checkout; `azureOrganizations` adds organizations to search beside the one Azure DevOps' connection names,
 * and `bitbucketRepositories` (`workspace/slug`) the repositories whose workspaces Bitbucket is searched in when its
 * token may not list them. A service that cannot be read is left out; what a search could not read is logged with the
 * permission it lacks.
 */
export async function listInvolvedElsewhere(
  azureOrganizations: readonly string[],
  bitbucketRepositories: readonly string[] = [],
): Promise<InvolvedPullRequest[]> {
  const settled = await Promise.allSettled([
    gitlabInvolvedPullRequests(),
    bitbucketInvolvedPullRequests({ repositories: bitbucketRepositories }).then(({ rows, problems }) => {
      // The search runs every few minutes: a problem is logged when it starts, not again while it lasts.
      const now = new Set(problems.map(problemSentence))
      for (const problem of now) if (!bitbucketProblems.has(problem)) console.error('Bitbucket pull requests:', problem)
      bitbucketProblems = now
      return rows
    }),
    azureInvolvedPullRequests(azureOrganizations),
  ])
  return settled.flatMap((result) => {
    if (result.status === 'fulfilled') return result.value
    console.error('Pull requests elsewhere:', result.reason instanceof Error ? result.reason.message : result.reason)
    return []
  })
}
/** Pull requests of `repository` (`owner/repo`), a GitHub repository with no checkout, read as `cwd`'s account. */
export const listRepositoryPullRequests = (cwd: string, repository: string) =>
  githubPullRequests(cwd, { includeClosed: true }, repository)
export const reviewThreads = async (cwd: string, url: string) => (await adapterFor(cwd)).reviewThreads(cwd, url)
export const replyToThread = async (cwd: string, url: string, threadId: string, body: string) =>
  (await adapterFor(cwd)).replyToThread(cwd, url, threadId, body)
/** Several replies together: one review where the service has pending reviews, one by one elsewhere. */
export async function replyBatch(cwd: string, url: string, replies: { threadId: string; body: string }[]) {
  const adapter = await adapterFor(cwd)
  if (adapter.replyBatch) return adapter.replyBatch(cwd, url, replies)
  // Replies to separate threads do not wait on each other; a few at a time stay inside the service's rate limits.
  return mapBounded(replies, 4, (reply) => adapter.replyToThread(cwd, url, reply.threadId, reply.body))
}
export const resolveThread = async (cwd: string, url: string, threadId: string) =>
  (await adapterFor(cwd)).resolveThread(cwd, url, threadId)
export const requestReviews = async (cwd: string, url: string, reviewers: string[]) =>
  changing(cwd, (await adapterFor(cwd)).requestReviews(cwd, url, reviewers))
/** A review that names the head it read is refused once the pull request has moved past it. */
export const STALE_REVIEW =
  'This pull request has new commits since you loaded it. Load them, look them over, and submit again.'
export async function submitReview(
  cwd: string,
  url: string,
  review: { verdict: ReviewVerdict; body: string; comments: ReviewCommentDraft[]; head?: string },
) {
  if (review.head) {
    const current = (await pullRequestStatus(cwd, url, true)).pullRequest?.headCommit
    if (current && current !== review.head) throw new Error(STALE_REVIEW)
  }
  return changing(cwd, (await adapterFor(cwd)).submitReview(cwd, url, review))
}
export const pullRequestConversation = async (cwd: string, url: string) =>
  (await adapterFor(cwd)).conversation(cwd, url)
export const commentOnPullRequest = async (cwd: string, url: string, body: string) =>
  (await adapterFor(cwd)).comment(cwd, url, body)
export const lineComment = async (cwd: string, url: string, comment: Omit<ReviewCommentDraft, 'id'>) =>
  (await adapterFor(cwd)).lineComment(cwd, url, comment)
export const editComment = async (cwd: string, url: string, commentId: string, body: string) =>
  (await adapterFor(cwd)).editComment(cwd, url, commentId, body)
export const deleteComment = async (cwd: string, url: string, commentId: string) =>
  (await adapterFor(cwd)).deleteComment(cwd, url, commentId)
export const setThreadStatus = async (cwd: string, url: string, threadId: string, status: PullRequestThreadStatus) =>
  (await adapterFor(cwd)).setThreadStatus(cwd, url, threadId, status)
export const reactToComment = async (
  cwd: string,
  url: string,
  commentId: string,
  reaction: PullRequestReaction,
  remove: boolean,
) => (await adapterFor(cwd)).react(cwd, url, commentId, reaction, remove)
export const removeReviewers = async (cwd: string, url: string, reviewers: string[]) =>
  changing(cwd, (await adapterFor(cwd)).removeReviewers(cwd, url, reviewers))
export const withdrawReview = async (cwd: string, url: string) =>
  changing(cwd, (await adapterFor(cwd)).withdrawReview(cwd, url))
export const updatePullRequest = async (cwd: string, url: string, update: PullRequestUpdate) =>
  changing(cwd, (await adapterFor(cwd)).updatePullRequest(cwd, url, update))
export const rerunChecks = async (cwd: string, url: string) =>
  changing(cwd, (await adapterFor(cwd)).rerunChecks(cwd, url))
/** The service a checkout's remote is on, so callers can word things for it. */
export const serviceOf = async (cwd: string) => (await adapterFor(cwd)).id
export const listIssues = async (cwd: string, search: string) => (await adapterFor(cwd)).listIssues(cwd, search)
export const issueDetails = async (cwd: string, number: number) => (await adapterFor(cwd)).issueDetails(cwd, number)
/** Publishing a folder with no remote creates a GitHub repository; Ramu's publish dialog names GitHub accounts. */
export const publishRepository = async (cwd: string, input: PublishRepositoryInput) =>
  forgeAdapter('github').publishRepository(cwd, input)
export const searchRepositories = async (
  search: string,
  cwd?: string,
  origin?: string,
): Promise<ForgeRepositorySummary[]> => (await adapterForOrigin(origin)).searchRepositories(search, cwd, origin)
