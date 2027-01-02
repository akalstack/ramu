// The forge boundary the rest of the server imports. Each hosting service has an adapter (`forge/github.ts` with its
// direct API client in `forge/githubApi.ts`, `forge/gitlab.ts`, `forge/bitbucket.ts`, `forge/azure.ts`);
// `forge/route.ts` picks one from a checkout's remote.
// The operations below dispatch through it; GitHub's account and connection helpers are exported as they are.
import { threadsToAddress } from '@ramu/shared/pullRequestAnswers'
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
  PullRequestList,
  PullRequestReaction,
  PullRequestThreadStatus,
  PullRequestUpdate,
  PullRequestCandidates,
  PullRequestDraft,
  PullRequestPerson,
} from '@ramu/shared/types'
import {
  forgeAdapter,
  type ForgeAdapter,
  type CiRun,
  type InvolvedPullRequest,
  type ListOptions,
  type OpenedPullRequest,
  type PullRequestCreateInput,
  type PullRequestMarks,
  type PullRequestTarget,
} from './forge/adapter'
import { gitlabInvolvedPullRequests } from './forge/gitlab'
import { bitbucketInvolvedPullRequests } from './forge/bitbucket'
import { problemSentence } from './forge/problems'
import { azureInvolvedPullRequests } from './forge/azure'
import { adapterFor, adapterForLink, adapterForOrigin } from './forge/route'
import { reviewThreadsPrompt } from './forge/reviewPrompt'
import { PullRequestStatusCache } from './forge/statusCache'
import { currentBranch, headOid } from './git'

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
    async () => (await adapterForLink(cwd, url)).pullRequestStatus(cwd, url),
    fresh,
  )
/** Which of these pull requests changed, asked of each service in as few requests as it allows. */
export async function pullRequestMarks(targets: PullRequestTarget[]): Promise<PullRequestMarks> {
  const byService = new Map<ForgeAdapter, PullRequestTarget[]>()
  for (const target of targets) {
    const adapter = await adapterForLink(target.cwd, target.url).catch(() => null)
    if (adapter?.pullRequestMarks) byService.set(adapter, [...(byService.get(adapter) ?? []), target])
  }
  const marks: PullRequestMarks = new Map()
  await Promise.all(
    [...byService].map(async ([adapter, own]) => {
      const found = await adapter.pullRequestMarks!(own).catch(() => null)
      for (const [target, mark] of found ?? []) marks.set(target, mark)
    }),
  )
  return marks
}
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
  const value = adapterForLink(cwd, url).then((adapter) => adapter.pullRequestCandidates(cwd, url))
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
  const adapter = await adapterForLink(cwd, url)
  return adapter.searchPeople ? adapter.searchPeople(cwd, url, query) : []
}
/** The draft, with the branch and commit it was written from, so what opens is what the person was shown. */
export const pullRequestDraft = async (cwd: string, issue: IssueLink | null): Promise<PullRequestDraft> => {
  const [draft, head, from] = await Promise.all([
    adapterFor(cwd).then((adapter) => adapter.pullRequestDraft(cwd, issue)),
    headOid(cwd),
    currentBranch(cwd),
  ])
  return { ...draft, ...(head ? { head } : {}), ...(from ? { from } : {}) }
}
export const findOpenPullRequest = async (cwd: string, branch: string, base: string) =>
  (await adapterFor(cwd)).findOpenPullRequest(cwd, branch, base)
/** Opens a pull request and answers as soon as the service does; `setUpPullRequest` asks for the rest. */
export async function openPullRequest(cwd: string, input: PullRequestCreateInput): Promise<OpenedPullRequest> {
  const {
    reviewers: _reviewers,
    assignees: _assignees,
    labels: _labels,
    milestone: _milestone,
    branch: _branch,
    head: _head,
    from: _from,
    ...open
  } = input
  return changing(cwd, (await adapterFor(cwd)).createPullRequest(cwd, open))
}
/**
 * Asks a new pull request's reviewers and sets its assignees, labels and milestone where given. The pull request
 * stands even when one of those is refused; the refusals are returned for the person to see.
 */
export async function setUpPullRequest(cwd: string, url: string, input: PullRequestInput): Promise<string | undefined> {
  const { reviewers, assignees, labels, milestone } = input
  const update: PullRequestUpdate = {
    ...(labels?.length ? { labels: { add: labels, remove: [] } } : {}),
    ...(assignees?.length ? { assignees: { add: assignees, remove: [] } } : {}),
    ...(milestone ? { milestone } : {}),
  }
  const asked = await Promise.allSettled([
    reviewers?.length ? requestReviews(cwd, url, reviewers) : null,
    Object.keys(update).length ? updatePullRequest(cwd, url, update) : null,
  ])
  const errors = asked.flatMap((result) =>
    result.status === 'rejected'
      ? [String(result.reason instanceof Error ? result.reason.message : result.reason)]
      : [],
  )
  return errors.length ? errors.join('\n') : undefined
}
/**
 * The prompt that hands a pull request's failing checks or open review threads to an agent. Review threads read the
 * same on every service, so their prompt is built here from the shared shape.
 */
export async function pullRequestFeedback(cwd: string, kind: PullRequestFeedbackKind, url?: string): Promise<string> {
  const adapter = await adapterForLink(cwd, url)
  if (kind === 'checks') return adapter.checksFeedback(cwd, url)
  const { pullRequest: pr } = await adapter.pullRequestStatus(cwd, url)
  if (!pr) throw new Error('This branch has no pull request.')
  const threads = threadsToAddress(await adapter.reviewThreads(cwd, pr.url), pr.author ?? null)
  const prompt = reviewThreadsPrompt(pr, threads)
  if (!prompt) throw new Error(`Pull request #${pr.number} has no open review comments.`)
  return prompt
}
/** The checks on one commit, or null where the repository's service is not followed. */
export async function commitChecks(cwd: string, sha: string): Promise<ForgeCheck[] | null> {
  const adapter = await adapterFor(cwd)
  return adapter.commitChecks ? adapter.commitChecks(cwd, sha) : null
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
export async function commitChecksFeedback(cwd: string, sha: string, branch: string): Promise<string> {
  const adapter = await adapterFor(cwd)
  if (!adapter.commitChecksFeedback) throw new Error('Ramu does not follow this repository’s checks.')
  return adapter.commitChecksFeedback(cwd, sha, branch)
}
/** When `url` last left its merge queue and why; null where the service has none or it never did. */
export async function mergeQueueRemoval(cwd: string, url: string): Promise<MergeQueueRemoval | null> {
  const adapter = await adapterForLink(cwd, url)
  return adapter.mergeQueueRemoval ? adapter.mergeQueueRemoval(cwd, url) : null
}

/** Whether a pull request conflicts with its base: from its status where that says, else asked of the service. */
export async function pullRequestConflicts(cwd: string, pr: PullRequestInfo): Promise<boolean> {
  if (pr.mergeable && pr.mergeable !== 'unknown') return pr.mergeable === 'conflicts'
  const adapter = await adapterForLink(cwd, pr.url)
  return adapter.hasConflicts ? adapter.hasConflicts(cwd, pr.url) : false
}
/** Every list says its service, whatever came back, so nobody has to guess it. */
export async function listPullRequests(cwd: string, options: ListOptions): Promise<PullRequestList> {
  const adapter = await adapterFor(cwd)
  const service = adapter.id
  const { onRows } = options
  const list = await adapter.listPullRequests(cwd, {
    ...options,
    ...(onRows ? { onRows: (rows) => onRows({ ...rows, service }) } : {}),
  })
  return { ...list, service }
}
export async function onePullRequest(cwd: string, url: string): Promise<PullRequestList> {
  const adapter = await adapterForLink(cwd, url)
  return { ...(await adapter.onePullRequest(cwd, url)), service: adapter.id }
}
/** The pull requests after a list's cursor; `elsewhere` (`owner/repo`) reads another GitHub repository. */
export const pullRequestPage = async (cwd: string, cursor: ListCursor, elsewhere?: string) =>
  elsewhere ? githubPullRequestPage(cwd, cursor, elsewhere) : (await adapterFor(cwd)).pullRequestPage(cwd, cursor)
export const mergeOptions = async (cwd: string, url: string) => (await adapterForLink(cwd, url)).mergeOptions(cwd, url)
export const pullRequestAction = async (cwd: string, url: string, action: PullRequestAction) =>
  changing(cwd, (await adapterForLink(cwd, url)).pullRequestAction(cwd, url, action))
/** Calls off a merge the service holds; nothing to do where it holds none. */
export const cancelAutoMerge = async (cwd: string, url: string) =>
  changing(cwd, (await adapterForLink(cwd, url)).cancelAutoMerge?.(cwd, url) ?? Promise.resolve())
export const pullRequestBody = async (cwd: string, url: string) =>
  (await adapterForLink(cwd, url)).pullRequestBody(cwd, url)
export const pullRequestTimeline = async (cwd: string, url: string) =>
  (await adapterForLink(cwd, url)).pullRequestTimeline(cwd, url)
/**
 * The files a pull request changes, with the head commit they were read at, or null where its service is not supported
 * yet. Where the files do not name their head it is read first: a push landing between the two reads leaves the files
 * newer than the head they name, never older, so the reviewer is offered the push again instead of approving a head they did not see.
 */
export const pullRequestFiles = async (
  cwd: string,
  url: string,
): Promise<{ files: PullRequestFile[]; more: boolean; head?: string } | null> => {
  const adapter = await adapterForLink(cwd, url)
  if (!adapter.pullRequestFiles) return null
  if (adapter.filesNameHead) {
    const read = await adapter.pullRequestFiles(cwd, url)
    if (read.head) return read
  }
  const head = (await pullRequestStatus(cwd, url, true).catch(() => null))?.pullRequest?.headCommit
  const read = await adapter.pullRequestFiles(cwd, url)
  return head ? { ...read, head } : read
}
/** Marks a file viewed on the service; refused where Ramu keeps the ticks itself. */
export async function setFileViewed(cwd: string, url: string, path: string, viewed: boolean): Promise<void> {
  const adapter = await adapterForLink(cwd, url)
  if (!adapter.setFileViewed) throw new Error('This service keeps no viewed state; Ramu keeps the tick on this device.')
  return adapter.setFileViewed(cwd, url, path, viewed)
}
/** How many commits a pull request gained from `since` to `head`; null where its service cannot say or they were rewritten. */
export async function newCommits(cwd: string, url: string, since: string, head: string): Promise<number | null> {
  if (since === head) return 0
  const adapter = await adapterForLink(cwd, url)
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
export const listRepositoryPullRequests = async (cwd: string, repository: string): Promise<PullRequestList> => ({
  ...(await githubPullRequests(cwd, { includeClosed: true }, repository)),
  service: 'github',
})
export const reviewThreads = async (cwd: string, url: string) =>
  (await adapterForLink(cwd, url)).reviewThreads(cwd, url)
export const replyToThread = async (cwd: string, url: string, threadId: string, body: string) =>
  (await adapterForLink(cwd, url)).replyToThread(cwd, url, threadId, body)
/** Several replies together: one review where the service has pending reviews, one by one elsewhere. */
export async function replyBatch(cwd: string, url: string, replies: { threadId: string; body: string }[]) {
  const adapter = await adapterForLink(cwd, url)
  if (adapter.replyBatch) return adapter.replyBatch(cwd, url, replies)
  // Replies to separate threads do not wait on each other; a few at a time stay inside the service's rate limits.
  return mapBounded(replies, 4, (reply) => adapter.replyToThread(cwd, url, reply.threadId, reply.body))
}
export const resolveThread = async (cwd: string, url: string, threadId: string) =>
  (await adapterForLink(cwd, url)).resolveThread(cwd, url, threadId)
export const requestReviews = async (cwd: string, url: string, reviewers: string[]) =>
  changing(cwd, (await adapterForLink(cwd, url)).requestReviews(cwd, url, reviewers))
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
  return changing(cwd, (await adapterForLink(cwd, url)).submitReview(cwd, url, review))
}
export const pullRequestConversation = async (cwd: string, url: string) =>
  (await adapterForLink(cwd, url)).conversation(cwd, url)
export const commentOnPullRequest = async (cwd: string, url: string, body: string) =>
  (await adapterForLink(cwd, url)).comment(cwd, url, body)
export const lineComment = async (cwd: string, url: string, comment: Omit<ReviewCommentDraft, 'id'>) =>
  (await adapterForLink(cwd, url)).lineComment(cwd, url, comment)
export const editComment = async (cwd: string, url: string, commentId: string, body: string) =>
  (await adapterForLink(cwd, url)).editComment(cwd, url, commentId, body)
export const deleteComment = async (cwd: string, url: string, commentId: string) =>
  (await adapterForLink(cwd, url)).deleteComment(cwd, url, commentId)
export const setThreadStatus = async (cwd: string, url: string, threadId: string, status: PullRequestThreadStatus) =>
  (await adapterForLink(cwd, url)).setThreadStatus(cwd, url, threadId, status)
export const reactToComment = async (
  cwd: string,
  url: string,
  commentId: string,
  reaction: PullRequestReaction,
  remove: boolean,
) => (await adapterForLink(cwd, url)).react(cwd, url, commentId, reaction, remove)
export const removeReviewers = async (cwd: string, url: string, reviewers: string[]) =>
  changing(cwd, (await adapterForLink(cwd, url)).removeReviewers(cwd, url, reviewers))
export const withdrawReview = async (cwd: string, url: string) =>
  changing(cwd, (await adapterForLink(cwd, url)).withdrawReview(cwd, url))
export const updatePullRequest = async (cwd: string, url: string, update: PullRequestUpdate) =>
  changing(cwd, (await adapterForLink(cwd, url)).updatePullRequest(cwd, url, update))
/** The checks among these that never gave a verdict; none where the service does not say. */
export async function noVerdictChecks(cwd: string, checks: ForgeCheck[]) {
  const adapter = await adapterFor(cwd)
  return (await adapter.noVerdictChecks?.(cwd, checks)) ?? []
}
export const rerunChecks = async (cwd: string, url: string, only?: string[]) =>
  changing(cwd, (await adapterForLink(cwd, url)).rerunChecks(cwd, url, only))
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
