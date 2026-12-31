import { mapBounded } from '@ramu/shared/mapBounded'
// GitHub pull request lists, actions, review threads and replies. Reads and writes go through `githubGraphql` and
// `githubRest`, so the signed-in `gh` and a saved token behave the same.
import type {
  CheckNoVerdict,
  ForgeCheck,
  ForgeFeature,
  ForgeProblem,
  MergeRules,
  MergedPullRequest,
  PullRequestFile,
  MergeMethod,
  MergeOptions,
  MissingReview,
  MergeQueueRemoval,
  PullRequestAction,
  PullRequestChecksState,
  PullRequestList,
  PullRequestMergeability,
  PullRequestReviewDecision,
  PullRequestSummary,
  PullRequestViewerReview,
  ReviewCommentDraft,
  PullRequestThread,
  ReviewVerdict,
  PullRequestConversationComment,
  PullRequestReaction,
  PullRequestThreadStatus,
  PullRequestUpdate,
  PullRequestCandidates,
  PullRequestPerson,
} from '@ramu/shared/types'
import { MERGE_WAIT, REVIEW_REFUSED, RULE_BLOCKERS } from '@ramu/shared/mergeWait'
import { unsupportedPullRequestText, unsupportedVerdictText } from '@ramu/shared/pullRequestSupport'
import { withPullRequestWaiting } from '@ramu/shared/pullRequests'
import { LIST_PAGE, advanceCursor, firstCursor, type ListCursor, type ListState } from '@ramu/shared/listPages'
import { ForgeError, forgeRemoteOf, githubAvailability, githubGraphql, githubRest } from './github'
import { timelineEvent, type TimelineNode } from './githubTimeline'
import { FILES_PAGE, boundedPatch, restartEach, type ListOptions, type RerunReport } from './adapter'
import { asCandidates, attempt, recentPeople, RECENT_PULL_REQUESTS, type RecentPerson } from './problems'
import { matchesWords } from '@ramu/shared/search/matchWords'

/**
 * Slim list fragment modeled on T3 Code's PullRequestRow: omits nested reviewThread comments and timelineItems,
 * reducing GitHub GraphQL list cost from ~165 points per repo to 2-3 points across an entire batch of repos.
 */
/** One node of `contexts` is the least GitHub lets a query ask for; only the counts are read. */
const ROLLUP = `statusCheckRollup { state contexts(first: 1) {
    checkRunCountsByState { state count } statusContextCountsByState { state count }
  } }`

const PR_LIST_FRAGMENT = `fragment pr on PullRequest {
  id number title url state isDraft baseRefName headRefName headRefOid updatedAt isCrossRepository
  reviewDecision mergeable mergeStateStatus additions deletions autoMergeRequest { enabledAt }
  labels(first: 10) { nodes { name } }
  author { login avatarUrl(size: 64) }
  assignees(first: 5) { nodes { login avatarUrl(size: 64) } }
  reviewRequests(first: 10) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }
  latestOpinionatedReviews(first: 20) { nodes { state submittedAt author { login } } }
  recentReviews: reviews(last: 5) { nodes { state submittedAt author { login } } }
  viewerLatestReview { state submittedAt commit { oid } }
  reviewThreads(first: 20) { nodes { isResolved } }
  commits(last: 1) { nodes { commit { committedDate pushedDate ${ROLLUP} } } }
}`

const PR_FRAGMENT = `fragment pr on PullRequest {
  id number title url state isDraft baseRefName headRefName headRefOid updatedAt isCrossRepository
  reviewDecision mergeable mergeStateStatus additions deletions autoMergeRequest { enabledAt }
  labels(first: 10) { nodes { name } }
  author { login avatarUrl(size: 64) }
  assignees(first: 5) { nodes { login avatarUrl(size: 64) } }
  reviewRequests(first: 10) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }
  latestOpinionatedReviews(first: 20) { nodes { state submittedAt author { login } } }
  recentReviews: reviews(last: 5) { nodes { state submittedAt author { login } } }
  viewerLatestReview { state submittedAt commit { oid } }
  reviewThreads(first: 100) {
    nodes {
      isResolved
      firstComment: comments(first: 1) { nodes { id author { login } createdAt } }
      recentComments: comments(last: 10) { nodes { id author { login } createdAt } }
    }
  }
  reviewRequestEvents: timelineItems(last: 10, itemTypes: [REVIEW_REQUESTED_EVENT]) {
    nodes {
      ... on ReviewRequestedEvent {
        createdAt
        requestedReviewer { ... on User { login } ... on Team { slug } }
      }
    }
  }
  commits(last: 1) { nodes { commit { committedDate pushedDate ${ROLLUP} } } }
}`

interface RawListThreadComment {
  id?: string
  author: { login: string } | null
  createdAt: string
}

interface RawListReview {
  state: string
  submittedAt?: string | null
  author: { login: string } | null
}

export interface RawListPullRequest {
  id?: string
  number: number
  title: string
  url: string
  state: string
  isDraft: boolean
  baseRefName: string
  headRefName: string
  headRefOid?: string
  updatedAt: string
  isCrossRepository: boolean
  reviewDecision?: string | null
  mergeable?: string | null
  mergeStateStatus?: string | null
  additions?: number
  deletions?: number
  labels?: { nodes: { name: string }[] }
  author: { login: string; avatarUrl?: string } | null
  assignees?: { nodes: { login: string; avatarUrl?: string }[] }
  /** Set while the pull request is to merge by itself once its checks and reviews pass. */
  autoMergeRequest?: { enabledAt: string | null } | null
  reviewRequests?: { nodes: { requestedReviewer: { login?: string; slug?: string } | null }[] }
  /** Each reviewer's latest review that approves or requests changes. */
  latestOpinionatedReviews?: { nodes: RawListReview[] }
  /** The newest reviews. A reply in a review thread is a review of its own, so these also say when someone answered. */
  recentReviews?: { nodes: RawListReview[] }
  viewerLatestReview?: { state: string; submittedAt?: string | null; commit: { oid: string } | null } | null
  reviewThreads?: {
    nodes: {
      isResolved: boolean
      firstComment?: { nodes: RawListThreadComment[] }
      recentComments?: { nodes: RawListThreadComment[] }
    }[]
  }
  reviewRequestEvents?: {
    nodes: {
      createdAt?: string
      requestedReviewer?: { login?: string; slug?: string } | null
    }[]
  }
  commits?: {
    nodes: {
      commit: {
        committedDate?: string | null
        pushedDate?: string | null
        statusCheckRollup: RawRollup | null
      }
    }[]
  }
}

interface RawSearch {
  nodes: (RawListPullRequest | Record<string, never>)[]
  pageInfo?: { hasNextPage: boolean; endCursor: string | null }
}

interface RawList {
  viewer: { login: string }
  open: RawSearch
  closed?: RawSearch
  review: { nodes: ({ number: number } | Record<string, never>)[] }
}

/** Closed and merged pull requests the first page of that list holds. */
const CLOSED_PAGE = 30

const LIST_QUERY = `query($open: String!, $closed: String!, $review: String!, $withClosed: Boolean!) {
  viewer { login }
  open: search(query: $open, type: ISSUE, first: ${LIST_PAGE}) { nodes { ...pr } pageInfo { hasNextPage endCursor } }
  closed: search(query: $closed, type: ISSUE, first: ${CLOSED_PAGE}) @include(if: $withClosed) {
    nodes { ...pr }
    pageInfo { hasNextPage endCursor }
  }
  review: search(query: $review, type: ISSUE, first: 100) { nodes { ... on PullRequest { number } } }
}
${PR_LIST_FRAGMENT}`

const BATCH_LIST_QUERY = `query($open: String!, $closed: String!, $review: String!, $withClosed: Boolean!) {
  viewer { login }
  open: search(query: $open, type: ISSUE, first: ${LIST_PAGE}) {
    nodes { ...pr ... on PullRequest { repository { nameWithOwner } } }
    pageInfo { hasNextPage endCursor }
  }
  closed: search(query: $closed, type: ISSUE, first: ${CLOSED_PAGE}) @include(if: $withClosed) {
    nodes { ...pr ... on PullRequest { repository { nameWithOwner } } }
    pageInfo { hasNextPage endCursor }
  }
  review: search(query: $review, type: ISSUE, first: 100) { nodes { ... on PullRequest { url } } }
}
${PR_LIST_FRAGMENT}`

const PAGE_QUERY = `query($rows: String!, $review: String!, $after: String) {
  viewer { login }
  rows: search(query: $rows, type: ISSUE, first: ${LIST_PAGE}, after: $after) {
    nodes { ...pr }
    pageInfo { hasNextPage endCursor }
  }
  review: search(query: $review, type: ISSUE, first: 100) { nodes { ... on PullRequest { number } } }
}
${PR_LIST_FRAGMENT}`

const DECISION: Record<string, PullRequestReviewDecision> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes-requested',
  REVIEW_REQUIRED: 'review-required',
}

/** A pending review is still the person's draft, and a dismissed one no longer counts. */
const VERDICT: Record<string, ReviewVerdict> = {
  COMMENTED: 'comment',
  APPROVED: 'approve',
  CHANGES_REQUESTED: 'request-changes',
}

interface RawRollup {
  state: string
  contexts?: Partial<Record<'checkRunCountsByState' | 'statusContextCountsByState', { state: string; count: number }[]>>
}

const FAILED_CHECKS = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'])
const RUNNING_CHECKS = new Set(['PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'])

/** GitHub's rollup calls a cancelled check a failure; its counts by state tell the two apart. */
function rollupChecks(rollup: RawRollup | null | undefined): Pick<PullRequestSummary, 'checks' | 'checksCancelled'> {
  const checks = rollupState(rollup?.state)
  const counts = [
    ...(rollup?.contexts?.checkRunCountsByState ?? []),
    ...(rollup?.contexts?.statusContextCountsByState ?? []),
  ].filter(({ count }) => count > 0)
  const some = (states: ReadonlySet<string>) => counts.some(({ state }) => states.has(state))
  if (checks !== 'failure' || some(FAILED_CHECKS) || !counts.some(({ state }) => state === 'CANCELLED'))
    return { checks }
  return some(RUNNING_CHECKS) ? { checks: 'pending' } : { checks, checksCancelled: true }
}

function rollupState(state: string | undefined | null): PullRequestChecksState {
  switch (state?.toUpperCase()) {
    case 'SUCCESS':
      return 'success'
    case 'FAILURE':
    case 'ERROR':
      return 'failure'
    case 'PENDING':
    case 'EXPECTED':
      return 'pending'
    default:
      return null
  }
}

function mergeability(raw: Pick<RawListPullRequest, 'mergeable' | 'mergeStateStatus'>): PullRequestMergeability {
  if (raw.mergeable === 'CONFLICTING' || raw.mergeStateStatus === 'DIRTY') return 'conflicts'
  switch (raw.mergeStateStatus) {
    case 'BEHIND':
      return 'behind'
    case 'BLOCKED':
      return 'blocked'
    case 'CLEAN':
    case 'HAS_HOOKS':
    case 'UNSTABLE':
      return 'clean'
    default:
      // GitHub works the merge state out lazily (UNKNOWN), and a draft reports DRAFT: whether it merges is known first.
      return raw.mergeable === 'MERGEABLE' ? 'clean' : 'unknown'
  }
}

const parseTime = (value: string | null | undefined) => (value ? Date.parse(value) || 0 : 0)

/** Extracts the person's latest review and any post-review commits, replies or re-requests from a GraphQL list node. */
function parseViewerReview(raw: RawListPullRequest, viewer: string): PullRequestViewerReview | undefined {
  const latest = raw.viewerLatestReview
  const verdict = VERDICT[latest?.state ?? '']
  if (!verdict) return undefined
  const sameCommit = !!raw.headRefOid && latest?.commit?.oid === raw.headRefOid
  const reviewedAt = parseTime(latest?.submittedAt)
  if (!reviewedAt) return { verdict, current: sameCommit }
  const me = viewer.toLowerCase()
  const headCommit = raw.commits?.nodes[0]?.commit
  const rawCommitAt = Math.max(parseTime(headCommit?.pushedDate), parseTime(headCommit?.committedDate))
  // When the reviewed commit OID still matches HEAD, clock skew on an author's commit date must not look like a new push.
  const latestCommitAt = sameCommit ? Math.min(rawCommitAt, reviewedAt) : rawCommitAt
  let latestReplyAt = 0
  let replyCount = 0
  for (const thread of raw.reviewThreads?.nodes ?? []) {
    const merged: RawListThreadComment[] = []
    const seen = new Set<string>()
    for (const comment of [...(thread.firstComment?.nodes ?? []), ...(thread.recentComments?.nodes ?? [])]) {
      const key = comment.id ?? `${comment.author?.login ?? ''}\0${comment.createdAt}`
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(comment)
    }
    if (!merged.some((comment) => comment.author?.login?.toLowerCase() === me)) continue
    for (const comment of merged) {
      if (comment.author?.login?.toLowerCase() === me) continue
      const at = parseTime(comment.createdAt)
      if (at > reviewedAt) {
        replyCount++
        if (at > latestReplyAt) latestReplyAt = at
      }
    }
  }
  let reRequestedAt = 0
  for (const event of raw.reviewRequestEvents?.nodes ?? []) {
    if (event.requestedReviewer?.login?.toLowerCase() !== me) continue
    const at = parseTime(event.createdAt)
    if (at > reRequestedAt) reRequestedAt = at
  }
  return {
    verdict,
    current: sameCommit && !(latestCommitAt > reviewedAt),
    reviewedAt,
    ...(latestCommitAt > 0 ? { latestCommitAt } : {}),
    ...(latestReplyAt > 0 ? { latestReplyAt, replyCount } : {}),
    ...(reRequestedAt > 0 ? { reRequestedAt } : {}),
  }
}

/** Assignees as the list shows them: their login, and their picture where the service sent one. */
const assigneesOf = (nodes: { login: string; avatarUrl?: string }[]) =>
  nodes.map((node) => ({ login: node.login, ...(node.avatarUrl ? { avatarUrl: node.avatarUrl } : {}) }))

/** One search result as a list row. Results that are issues (empty objects in a PullRequest fragment) are skipped. */
export function parseListPullRequest(
  raw: RawListPullRequest,
  viewer: string,
  reviewNumbers: Set<number>,
): PullRequestSummary {
  const state = raw.state.toUpperCase()
  const author = raw.author?.login ?? null
  const reviewed = (verdict: string) =>
    (raw.latestOpinionatedReviews?.nodes ?? [])
      .filter((review) => review.state === verdict && review.author)
      .map((review) => review.author!.login)
  const viewerReview = parseViewerReview(raw, viewer)
  const newest = (reviews: RawListReview[]) => Math.max(0, ...reviews.map((review) => parseTime(review.submittedAt)))
  const changesRequestedAt = newest(
    (raw.latestOpinionatedReviews?.nodes ?? []).filter((review) => review.state === 'CHANGES_REQUESTED'),
  )
  const lastReviewAt = newest(
    (raw.recentReviews?.nodes ?? []).filter(
      (review) =>
        !['APPROVED', 'PENDING', 'DISMISSED'].includes(review.state) &&
        review.author?.login.toLowerCase() !== author?.toLowerCase(),
    ),
  )
  return {
    number: raw.number,
    title: raw.title,
    url: raw.url,
    state: state === 'MERGED' ? 'merged' : state === 'CLOSED' ? 'closed' : 'open',
    draft: raw.isDraft,
    baseBranch: raw.baseRefName,
    headBranch: raw.headRefName,
    ...(raw.headRefOid ? { headCommit: raw.headRefOid } : {}),
    author,
    ...(raw.author?.avatarUrl ? { authorAvatarUrl: raw.author.avatarUrl } : {}),
    ...(raw.assignees?.nodes.length ? { assignees: assigneesOf(raw.assignees.nodes) } : {}),
    ...(raw.autoMergeRequest ? { merging: 'auto' as const } : {}),
    fork: raw.isCrossRepository,
    reviewDecision: DECISION[raw.reviewDecision ?? ''] ?? null,
    ...rollupChecks(raw.commits?.nodes[0]?.commit.statusCheckRollup),
    mergeable: mergeability(raw),
    openThreads: raw.reviewThreads ? raw.reviewThreads.nodes.filter((thread) => !thread.isResolved).length : null,
    requestedReviewers: (raw.reviewRequests?.nodes ?? [])
      .map((node) => node.requestedReviewer?.login ?? node.requestedReviewer?.slug ?? '')
      .filter(Boolean),
    ...(raw.latestOpinionatedReviews
      ? { approvedBy: reviewed('APPROVED'), changesRequestedBy: reviewed('CHANGES_REQUESTED') }
      : {}),
    ...(changesRequestedAt ? { changesRequestedAt } : {}),
    ...(lastReviewAt ? { lastReviewAt } : {}),
    ...(viewerReview ? { viewerReview } : {}),
    group:
      author && author.toLowerCase() === viewer.toLowerCase()
        ? 'mine'
        : reviewNumbers.has(raw.number) || viewerReview?.verdict === 'request-changes'
          ? 'review'
          : 'other',
    updatedAt: Date.parse(raw.updatedAt) || 0,
    ...(typeof raw.additions === 'number' ? { additions: raw.additions } : {}),
    ...(typeof raw.deletions === 'number' ? { deletions: raw.deletions } : {}),
    ...(raw.labels?.nodes.length ? { labels: raw.labels.nodes.map((label) => label.name) } : {}),
  }
}

interface RawInvolved {
  viewer: { login: string }
  involved: { nodes: ((RawListPullRequest & { repository: { nameWithOwner: string } }) | Record<string, never>)[] }
  review: { nodes: ({ url: string } | Record<string, never>)[] }
}

const INVOLVED_QUERY = `query {
  viewer { login }
  involved: search(query: "is:pr is:open involves:@me archived:false sort:updated-desc", type: ISSUE, first: 50) {
    nodes { ...pr ... on PullRequest { repository { nameWithOwner } } }
  }
  review: search(query: "is:pr is:open review-requested:@me archived:false", type: ISSUE, first: 50) {
    nodes { ... on PullRequest { url } }
  }
}
${PR_LIST_FRAGMENT}`

/**
 * Open pull requests anywhere on GitHub that involve the account this checkout signs in with (authored, assigned,
 * mentioned or asked to review), each with the repository it belongs to; empty when GitHub is not available here.
 */
export async function listInvolvedPullRequests(
  cwd: string,
): Promise<{ viewer: string; repository: string; pr: PullRequestSummary }[]> {
  if ((await githubAvailability(cwd)) !== 'ready') return []
  const raw = await githubGraphql<RawInvolved>(cwd, INVOLVED_QUERY, {})
  const viewer = raw.viewer.login
  const review = new Set(raw.review.nodes.filter((node) => 'url' in node).map((node) => node.url))
  type Involved = RawListPullRequest & { repository: { nameWithOwner: string } }
  return raw.involved.nodes
    .filter((node): node is Involved => isPull(node))
    .map((node) => {
      const pr = parseListPullRequest(node, viewer, new Set())
      return {
        viewer,
        repository: node.repository.nameWithOwner,
        pr: pr.group === 'mine' || !review.has(pr.url) ? pr : { ...pr, group: 'review' as const },
      }
    })
}

const isPull = (node: RawListPullRequest | Record<string, never>): node is RawListPullRequest =>
  typeof (node as RawListPullRequest).number === 'number' && typeof (node as RawListPullRequest).url === 'string'

async function repository(cwd: string) {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This checkout has no GitHub remote.', 'no-remote')
  return remote
}

/**
 * Open pull requests (and, when asked, the latest closed and merged ones) of the checkout's repository, or of
 * `elsewhere` (`owner/repo` on the same server) read as the checkout's account.
 */
export async function listPullRequests(
  cwd: string,
  options: ListOptions,
  elsewhere?: string,
): Promise<PullRequestList> {
  const availability = await githubAvailability(cwd)
  if (availability !== 'ready') return { availability, viewer: null, pullRequests: [] }
  const named: string = elsewhere ?? (await repository(cwd).then((remote) => `${remote.owner}/${remote.repo}`))
  const scope = `repo:${named} is:pr`
  let raw: RawList
  try {
    raw = await githubGraphql<RawList>(cwd, LIST_QUERY, {
      open: `${scope} is:open sort:updated-desc`,
      closed: `${scope} is:closed sort:updated-desc`,
      review: `${scope} is:open review-requested:@me`,
      withClosed: options.includeClosed,
    })
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, viewer: null, pullRequests: [] }
    throw error
  }
  const viewer = raw.viewer.login
  const review = new Set(raw.review.nodes.filter((node) => 'number' in node).map((node) => node.number))
  const seen = new Set<number>()
  const pullRequests = [...raw.open.nodes, ...(raw.closed?.nodes ?? [])]
    .filter(isPull)
    .filter((node) => !seen.has(node.number) && seen.add(node.number))
    .map((node) => parseListPullRequest(node, viewer, review))
  const cursorOf = (state: ListState, search: RawSearch | undefined) =>
    search &&
    firstCursor(
      state,
      { rows: pullRequests.filter((pr) => (pr.state === 'open') === (state === 'open')), next: nextOf(search) },
      'updated',
    )
  const open = cursorOf('open', raw.open)
  const closed = cursorOf('closed', raw.closed)
  const list: PullRequestList = {
    availability,
    viewer,
    pullRequests,
    ...(open || closed ? { more: { ...(open ? { open } : {}), ...(closed ? { closed } : {}) } } : {}),
  }
  options.onRows?.(list)
  return { ...list, pullRequests: await withWaiting(cwd, named, pullRequests) }
}

interface RawBatchSearch {
  nodes: ((RawListPullRequest & { repository?: { nameWithOwner: string } }) | Record<string, never>)[]
  pageInfo?: { hasNextPage: boolean; endCursor: string | null }
}

interface RawBatchList {
  viewer: { login: string }
  open: RawBatchSearch
  closed?: RawBatchSearch
  review: { nodes: ({ url: string } | Record<string, never>)[] }
}

/**
 * Lists pull requests across multiple GitHub repositories on the same host and account in a single GraphQL search,
 * following T3 Code's cross-repository search approach to avoid N per-repository queries.
 */
export async function listPullRequestsAcross(
  cwd: string,
  repositories: readonly string[],
  options: { includeClosed: boolean },
): Promise<Map<string, PullRequestList>> {
  const result = new Map<string, PullRequestList>()
  if (!repositories.length) return result
  const availability = await githubAvailability(cwd)
  if (availability !== 'ready') {
    for (const slug of repositories)
      result.set(slug.toLowerCase(), { availability, service: 'github', viewer: null, pullRequests: [] })
    return result
  }
  const scope = `${repositories.map((slug) => `repo:${slug}`).join(' ')} is:pr`
  let raw: RawBatchList
  try {
    raw = await githubGraphql<RawBatchList>(cwd, BATCH_LIST_QUERY, {
      open: `${scope} is:open sort:updated-desc`,
      closed: `${scope} is:closed sort:updated-desc`,
      review: `${scope} is:open review-requested:@me`,
      withClosed: options.includeClosed,
    })
  } catch (error) {
    if (error instanceof ForgeError && error.availability) {
      for (const slug of repositories)
        result.set(slug.toLowerCase(), {
          availability: error.availability,
          service: 'github',
          viewer: null,
          pullRequests: [],
        })
      return result
    }
    throw error
  }
  const viewer = raw.viewer.login
  const reviewUrls = new Set(
    raw.review.nodes.filter((node): node is { url: string } => 'url' in node).map((n) => n.url),
  )
  const byRepo = new Map<string, PullRequestSummary[]>()
  for (const slug of repositories) byRepo.set(slug.toLowerCase(), [])
  const seenUrls = new Set<string>()
  const allOpen: PullRequestSummary[] = []
  const allClosed: PullRequestSummary[] = []
  const absorbNodes = (search: RawBatchSearch | undefined, target: PullRequestSummary[]) => {
    for (const node of search?.nodes ?? []) {
      if (!isPull(node)) continue
      const repoName = (node as RawListPullRequest & { repository?: { nameWithOwner: string } }).repository
        ?.nameWithOwner
      if (!repoName || seenUrls.has(node.url)) continue
      seenUrls.add(node.url)
      const parsed = parseListPullRequest(node, viewer, new Set())
      const pr =
        parsed.group === 'mine' || !reviewUrls.has(parsed.url) ? parsed : { ...parsed, group: 'review' as const }
      target.push(pr)
      const bucket = byRepo.get(repoName.toLowerCase())
      if (bucket) bucket.push(pr)
    }
  }
  absorbNodes(raw.open, allOpen)
  absorbNodes(raw.closed, allClosed)

  // If the cross-repo search was truncated, each repository continues from the batch's oldest timestamp boundary.
  const batchBoundary = (rows: readonly PullRequestSummary[], search: RawBatchSearch | undefined) => {
    if (!search?.pageInfo?.hasNextPage || !rows.length) return null
    return Math.min(...rows.map((pr) => pr.updatedAt))
  }
  const openBoundary = batchBoundary(allOpen, raw.open)
  const closedBoundary = batchBoundary(allClosed, raw.closed)

  const cursorFor = (state: ListState, repoRows: readonly PullRequestSummary[], boundary: number | null) => {
    if (boundary === null) return undefined
    const atBoundary = repoRows.filter((pr) => pr.updatedAt === boundary).map((pr) => pr.number)
    return { state, before: boundary, seen: atBoundary, delivered: repoRows.length, token: null }
  }

  const listed = async (slug: string): Promise<[string, PullRequestList]> => {
    const key = slug.toLowerCase()
    const rows = byRepo.get(key) ?? []
    const openRows = rows.filter((pr) => pr.state === 'open')
    const closedRows = rows.filter((pr) => pr.state !== 'open')
    const openCursor = cursorFor('open', openRows, openBoundary)
    const closedCursor = cursorFor('closed', closedRows, closedBoundary)
    const more = { ...(openCursor ? { open: openCursor } : {}), ...(closedCursor ? { closed: closedCursor } : {}) }
    const pullRequests = await withWaiting(cwd, slug, rows)
    return [
      key,
      { availability, service: 'github', viewer, pullRequests, ...(openCursor || closedCursor ? { more } : {}) },
    ]
  }
  return new Map(await Promise.all(repositories.map(listed)))
}

const nextOf = (search: RawSearch) => (search.pageInfo?.hasNextPage ? (search.pageInfo.endCursor ?? '') : null)

/** GitHub's search takes times to the second, which is also how precisely it reports them. */
const searchTime = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, '+00:00')

/**
 * The pull requests after `cursor` in the checkout's repository (or `elsewhere`), newest change first. A cursor whose
 * boundary moved searches afresh up to it, so pull requests updated meanwhile cannot shift others past the page.
 */
export async function pullRequestPage(
  cwd: string,
  cursor: ListCursor,
  elsewhere?: string,
): Promise<{ viewer: string | null; pullRequests: PullRequestSummary[]; cursor: ListCursor | null }> {
  const named: string = elsewhere ?? (await repository(cwd).then((remote) => `${remote.owner}/${remote.repo}`))
  const scope = `repo:${named} is:pr`
  const bound = cursor.before < Number.MAX_SAFE_INTEGER ? ` updated:<=${searchTime(cursor.before)}` : ''
  const raw = await githubGraphql<{ viewer: { login: string }; rows: RawSearch; review: RawList['review'] }>(
    cwd,
    PAGE_QUERY,
    {
      rows: `${scope} ${cursor.state === 'open' ? 'is:open' : 'is:closed'}${bound} sort:updated-desc`,
      review: `${scope} is:open review-requested:@me`,
      after: cursor.token || null,
    },
  )
  const viewer = raw.viewer.login
  const review = new Set(raw.review.nodes.filter((node) => 'number' in node).map((node) => node.number))
  const rows = raw.rows.nodes.filter(isPull).map((node) => parseListPullRequest(node, viewer, review))
  const next = advanceCursor(cursor, { rows, next: nextOf(raw.rows) }, 'updated')
  return { viewer, pullRequests: await withWaiting(cwd, named, next.rows), cursor: next.cursor }
}

const RULES_TTL = 10 * 60_000
const rulesCache = new Map<string, { at: number; rules: Promise<MergeRules | null> }>()

interface RawBranchRule {
  type: string
  parameters?: {
    required_approving_review_count?: number
    require_code_owner_review?: boolean
    required_review_thread_resolution?: boolean
    allowed_merge_methods?: string[]
    strict_required_status_checks_policy?: boolean
    required_status_checks?: { context: string }[]
  }
}

/** What GitHub's rulesets require of a pull request into `branch`; the strictest of the rules that apply. */
export function parseBranchRules(raw: RawBranchRule[]): MergeRules {
  const pulls = raw.filter((rule) => rule.type === 'pull_request').map((rule) => rule.parameters ?? {})
  const approvals = Math.max(0, ...pulls.map((rule) => rule.required_approving_review_count ?? 0))
  return {
    ...(approvals ? { approvals } : {}),
    ...(pulls.some((rule) => rule.require_code_owner_review) ? { codeOwners: true } : {}),
    ...(pulls.some((rule) => rule.required_review_thread_resolution) ? { conversations: true } : {}),
    ...(raw.some((rule) => rule.type === 'merge_queue') ? { queue: true } : {}),
  }
}

/**
 * The rules of one branch, read again every few minutes behind the rules read before, so a list waits for them only
 * the first time; whether a merge is allowed is always asked afresh (`mergeOptions`). Null when GitHub does not say: an
 * older server, a repository that uses classic branch protection (readable only by its admins), or an account that
 * cannot read rules. The pull request then says only that it waits on review.
 */
function branchRules(cwd: string, named: string, branch: string): Promise<MergeRules | null> {
  const key = `${named}\n${branch}`
  const cached = rulesCache.get(key)
  if (cached && Date.now() - cached.at < RULES_TTL) return cached.rules
  const rules: Promise<MergeRules | null> = githubRest<RawBranchRule[]>(
    cwd,
    'GET',
    `/repos/${named}/rules/branches/${encodeURIComponent(branch)}`,
  )
    .then((raw) => (Array.isArray(raw) && raw.length ? parseBranchRules(raw) : null))
    .catch(() => null)
  rulesCache.set(key, { at: Date.now(), rules })
  if (rulesCache.size > 200) rulesCache.delete(rulesCache.keys().next().value!)
  return cached?.rules ?? rules
}

/** Adds what each open pull request waits on people for, reading each base branch's rules once. */
async function withWaiting(
  cwd: string,
  named: string,
  pullRequests: PullRequestSummary[],
): Promise<PullRequestSummary[]> {
  const bases = [...new Set(pullRequests.filter((pr) => pr.state === 'open' && !pr.draft).map((pr) => pr.baseBranch))]
  const rules = new Map(
    await Promise.all(bases.map(async (base) => [base, await branchRules(cwd, named, base)] as const)),
  )
  return pullRequests.map((pr) => withPullRequestWaiting(pr, rules.get(pr.baseBranch) ?? null))
}

/** The server, repository and number a GitHub pull request link names; anything else is refused. */
export function pullRequestLink(url: string): { origin: string; owner: string; repo: string; number: number } {
  let parsed: URL | null = null
  try {
    parsed = new URL(url)
  } catch {
    // Reported below with every other link that is not a pull request's.
  }
  // A server on a sub-path adds segments in front; the two before `/pull/` always name the repository.
  const match = parsed && /\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:\/.*)?$/.exec(parsed.pathname)
  if (!parsed || !match || !['https:', 'http:'].includes(parsed.protocol))
    throw new Error('That is not a GitHub pull request link.')
  return { origin: parsed.host.toLowerCase(), owner: match[1]!, repo: match[2]!, number: Number(match[3]) }
}

/**
 * The repository a pull request link names, read through the checkout's server and account. The link decides the
 * repository, so a pull request of a fork's upstream or of a repository in no project reads as itself.
 */
export async function pullRequestTarget(cwd: string, url: string) {
  const remote = await repository(cwd)
  const link = pullRequestLink(url)
  if (link.origin !== remote.origin) throw new Error(`That pull request is not on ${remote.origin}.`)
  return link
}

interface RawOne {
  repository: {
    mergeCommitAllowed: boolean
    squashMergeAllowed: boolean
    rebaseMergeAllowed: boolean
    deleteBranchOnMerge: boolean
    viewerPermission: string | null
    pullRequest: (RawListPullRequest & { id: string; body: string }) | null
  }
}

const ONE_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed deleteBranchOnMerge viewerPermission
    pullRequest(number: $number) { ...pr body }
  }
}
${PR_FRAGMENT}`

async function readOne(cwd: string, url: string) {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const raw = await githubGraphql<RawOne>(cwd, ONE_QUERY, { owner, repo, number })
  const pr = raw.repository.pullRequest
  if (!pr) throw new Error(`Pull request #${number} was not found with this account.`)
  return { owner, repo, number, repository: raw.repository, pr }
}

interface RawOneListed {
  viewer: { login: string }
  repository: { pullRequest: RawListPullRequest | null } | null
}

const ONE_LISTED_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) { ...pr } }
}
${PR_FRAGMENT}`

/** The list of only the pull request `url` names; see `ForgeAdapter.onePullRequest`. */
export async function onePullRequest(cwd: string, url: string): Promise<PullRequestList> {
  const availability = await githubAvailability(cwd)
  if (availability !== 'ready') return { availability, viewer: null, pullRequests: [] }
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  let raw: RawOneListed
  try {
    raw = await githubGraphql<RawOneListed>(cwd, ONE_LISTED_QUERY, { owner, repo, number })
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, viewer: null, pullRequests: [] }
    // GitHub names what it could not find: a number nothing has, or a repository this account cannot see.
    if (error instanceof Error && /Could not resolve to a PullRequest/i.test(error.message))
      return { availability, viewer: null, pullRequests: [] }
    throw error
  }
  if (!raw.repository) throw new ForgeError('Could not resolve to a Repository this account can see.', null, 404)
  const viewer = raw.viewer.login
  const pr = raw.repository.pullRequest
  if (!pr) return { availability, viewer, pullRequests: [] }
  const asked = (pr.reviewRequests?.nodes ?? []).some(({ requestedReviewer }) => requestedReviewer?.login === viewer)
  const row = parseListPullRequest(pr, viewer, new Set(asked ? [pr.number] : []))
  return { availability, viewer, pullRequests: await withWaiting(cwd, `${owner}/${repo}`, [row]) }
}

/** What a merge needs and allows, explained in sentences the merge dialog shows as they are. */
export function mergeOptionsOf(raw: Omit<RawOne['repository'], 'pullRequest'>, pr: RawListPullRequest): MergeOptions {
  const methods: MergeMethod[] = [
    ...(raw.squashMergeAllowed ? (['squash'] as const) : []),
    ...(raw.mergeCommitAllowed ? (['merge'] as const) : []),
    ...(raw.rebaseMergeAllowed ? (['rebase'] as const) : []),
  ]
  const blockers: string[] = []
  const state = pr.state.toUpperCase()
  if (state !== 'OPEN') blockers.push('This pull request is not open.')
  if (pr.isDraft) blockers.push('It is a draft. Mark it ready for review first.')
  const merge = mergeability(pr)
  if (merge === 'conflicts') blockers.push('It has conflicts with its base branch.')
  if (merge === 'behind')
    blockers.push('It is behind its base branch, and this repository requires it to be up to date.')
  const review = merge === 'blocked' && pr.reviewDecision
  if (review === 'REVIEW_REQUIRED') blockers.push(MERGE_WAIT.reviewRequired)
  else if (review === 'CHANGES_REQUESTED') blockers.push(MERGE_WAIT.changes)
  else if (merge === 'blocked')
    blockers.push('Required checks are missing, or another rule of the branch is not met yet.')
  if (
    rollupState(pr.commits?.nodes[0]?.commit.statusCheckRollup?.state) === 'failure' &&
    (merge !== 'blocked' || review === 'REVIEW_REQUIRED' || review === 'CHANGES_REQUESTED')
  )
    blockers.push('Some checks are failing.')
  if (raw.viewerPermission && !['ADMIN', 'MAINTAIN', 'WRITE'].includes(raw.viewerPermission))
    blockers.push('This account cannot merge into this repository.')
  if (!methods.length) blockers.push('This repository allows no merge method.')
  return {
    methods,
    blockers,
    canDeleteBranch: !pr.isCrossRepository && !raw.deleteBranchOnMerge,
    ...(merge === 'unknown' && !pr.isDraft ? { undecided: true } : {}),
  }
}

const requestedFrom = (pr: RawListPullRequest) =>
  (pr.reviewRequests?.nodes ?? [])
    .map(({ requestedReviewer }) => requestedReviewer?.login ?? requestedReviewer?.slug)
    .filter((name): name is string => !!name)

/** Who was asked and has not answered where no rule wants them, and the merge without them once nothing else is left. */
export function optionalReviewOf(
  pr: RawListPullRequest,
  options: Pick<MergeOptions, 'blockers'>,
  queue: boolean,
): Pick<MergeOptions, 'asked' | 'missingReview'> {
  const from = requestedFrom(pr)
  // Without a rule GitHub may give no decision at all, so the reviews themselves say whether anyone gave a verdict.
  const answered = (pr.latestOpinionatedReviews?.nodes ?? []).some(({ state }) =>
    ['APPROVED', 'CHANGES_REQUESTED'].includes(state),
  )
  if (!from.length || pr.reviewDecision || answered || pr.state.toUpperCase() !== 'OPEN') return {}
  const checks = rollupState(pr.commits?.nodes[0]?.commit.statusCheckRollup?.state)
  const alone =
    !options.blockers.length && mergeability(pr) === 'clean' && checks !== 'failure' && checks !== 'pending' && !queue
  return {
    asked: from,
    ...(alone && pr.headRefOid
      ? { missingReview: { from, optional: true, base: pr.baseRefName, head: pr.headRefOid } }
      : {}),
  }
}

/** What GitHub says of the rules a blocked pull request is held by, and of this account. */
export interface RawBlockedBy {
  viewerCanMergeAsAdmin?: boolean
  /** The classic branch protection, as anyone who may push reads it; null where the branch has none. */
  baseRef?: {
    refUpdateRule: {
      requiredStatusCheckContexts: string[] | null
      requiresConversationResolution: boolean
      requiresLinearHistory: boolean
      requiresSignatures: boolean
    } | null
  } | null
  commits?: {
    nodes: {
      commit: { statusCheckRollup: { contexts: { nodes: { name?: string; context?: string }[] } } | null }
    }[]
  }
}

const BLOCKED_BY_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) {
    viewerCanMergeAsAdmin
    baseRef { refUpdateRule {
      requiredStatusCheckContexts requiresConversationResolution requiresLinearHistory requiresSignatures
    } }
    commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
      ... on CheckRun { name } ... on StatusContext { context }
    } } } } } }
  } }
}`

/** Rules that say nothing about whether a pull request may merge now, beside the ones read here. */
const RULES_READ = new Set([
  'pull_request',
  'required_status_checks',
  'required_linear_history',
  'merge_queue',
  'deletion',
  'non_fast_forward',
  'creation',
  'copilot_code_review',
])

/**
 * The review that is all a blocked pull request lacks, and the methods its rules allow. GitHub says only "blocked", and
 * an account that may bypass the rules bypasses all of them, so each other rule is read first: a check that has not
 * reported, an open conversation or a branch behind its base is not a missing review.
 */
export function missingReviewOf(
  pr: RawListPullRequest,
  blocked: RawBlockedBy | null,
  /** The rulesets' rules; null when they could not be read. */
  rules: RawBranchRule[] | null,
  facts: { queue: boolean; behind: boolean },
): { missing: MissingReview; allows: (method: MergeMethod) => boolean } | null {
  const commit = pr.commits?.nodes[0]?.commit
  const checks = rollupState(commit?.statusCheckRollup?.state)
  if (
    pr.state.toUpperCase() !== 'OPEN' ||
    pr.isDraft ||
    !pr.headRefOid ||
    mergeability(pr) !== 'blocked' ||
    pr.reviewDecision !== 'REVIEW_REQUIRED' ||
    checks === 'failure' ||
    checks === 'pending' ||
    facts.behind
  )
    return null
  const classic = blocked?.baseRef?.refUpdateRule
  const parameters = (type: string) => (rules ?? []).filter((rule) => rule.type === type).map((r) => r.parameters ?? {})
  const reported = new Set(
    (blocked?.commits?.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []).map(
      (node) => node.name ?? node.context,
    ),
  )
  const wanted = [
    ...(classic?.requiredStatusCheckContexts ?? []),
    ...parameters('required_status_checks').flatMap((rule) =>
      (rule.required_status_checks ?? []).map(({ context }) => context),
    ),
  ]
  if (blocked && wanted.some((name) => !reported.has(name))) return null
  const pulls = parameters('pull_request')
  const resolves =
    classic?.requiresConversationResolution || pulls.some((rule) => rule.required_review_thread_resolution)
  if (resolves && pr.reviewThreads?.nodes.some((thread) => !thread.isResolved)) return null
  const linear = classic?.requiresLinearHistory || (rules ?? []).some((rule) => rule.type === 'required_linear_history')
  const refused =
    !blocked || blocked.viewerCanMergeAsAdmin === undefined
      ? REVIEW_REFUSED.unknown
      : !blocked.viewerCanMergeAsAdmin
        ? REVIEW_REFUSED.permission
        : facts.queue
          ? REVIEW_REFUSED.queue
          : !rules || classic?.requiresSignatures || rules.some((rule) => !RULES_READ.has(rule.type))
            ? REVIEW_REFUSED.otherRules
            : null
  return {
    missing: {
      from: requestedFrom(pr),
      required: true,
      ...(refused ? { refused } : {}),
      base: pr.baseRefName,
      head: pr.headRefOid,
    },
    allows: (method) =>
      !(linear && method === 'merge') &&
      pulls.every((rule) => !rule.allowed_merge_methods || rule.allowed_merge_methods.includes(method)),
  }
}

/** Reads what {@link missingReviewOf} needs, only for a pull request GitHub blocks for a review. */
async function readMissingReview(cwd: string, url: string, pr: RawListPullRequest, queue: boolean) {
  if (mergeability(pr) !== 'blocked' || pr.reviewDecision !== 'REVIEW_REQUIRED') return null
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const named = `/repos/${owner}/${repo}`
  const [blocked, rules] = await Promise.all([
    githubGraphql<{ repository: { pullRequest: RawBlockedBy | null } | null }>(cwd, BLOCKED_BY_QUERY, {
      owner,
      repo,
      number,
    }).then(
      (raw) => raw.repository?.pullRequest ?? null,
      () => null,
    ),
    githubRest<RawBranchRule[]>(
      cwd,
      'GET',
      `${named}/rules/branches/${encodeURIComponent(pr.baseRefName)}?per_page=100`,
    ).then(
      (raw) => (Array.isArray(raw) ? raw : null),
      // A server from before rulesets has none.
      (error: unknown) => (error instanceof ForgeError && error.status === 404 ? [] : null),
    ),
  ])
  // Classic protection does not say whether it wants the branch up to date, so with its checks it is taken to.
  const strict =
    !!blocked?.baseRef?.refUpdateRule?.requiredStatusCheckContexts?.length ||
    !!rules?.some((rule) => rule.parameters?.strict_required_status_checks_policy)
  const behind =
    strict &&
    (await githubRest<{ behind_by?: number }>(
      cwd,
      'GET',
      `${named}/compare/${encodeURIComponent(pr.baseRefName)}...${pr.headRefOid}?per_page=1`,
    ).then(
      (raw) => raw.behind_by !== 0,
      () => true,
    ))
  return missingReviewOf(pr, blocked, rules, { queue, behind })
}

export async function mergeOptions(cwd: string, url: string): Promise<MergeOptions> {
  const [{ repository: raw, pr }, queue] = await Promise.all([readOne(cwd, url), mergesThroughQueue(cwd, url)])
  const review = await readMissingReview(cwd, url, pr, queue)
  const all = mergeOptionsOf(raw, pr)
  // The review is not all that is missing, though no check failed: one never reported, or another rule holds it.
  if (!review && all.blockers.length === 1 && all.blockers[0] === MERGE_WAIT.reviewRequired)
    all.blockers.push(RULE_BLOCKERS.other)
  const options = review
    ? { ...all, methods: all.methods.filter(review.allows), missingReview: review.missing }
    : { ...all, ...optionalReviewOf(pr, all, queue) }
  // The queue picks the method and removes the branch, and takes a pull request whose checks have not finished.
  return queue ? { ...options, methods: [], canDeleteBranch: false, queue: true } : options
}

/**
 * Whether the base branch merges through a queue. Asked on its own, so a GitHub Enterprise Server too old to know the
 * field still lists and reads pull requests; there, nothing merges through a queue.
 */
async function mergesThroughQueue(cwd: string, url: string): Promise<boolean> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const raw = await githubGraphql<{ repository: { pullRequest: { isMergeQueueEnabled?: boolean } | null } | null }>(
    cwd,
    `query($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) { pullRequest(number: $number) { isMergeQueueEnabled } }
    }`,
    { owner, repo, number },
  ).catch(() => null)
  return raw?.repository?.pullRequest?.isMergeQueueEnabled === true
}

/** Leaves the merge to GitHub: once its requirements are met, or in its turn where the branch has a merge queue. */
async function enableAutoMerge(cwd: string, id: string, method: MergeMethod | null): Promise<void> {
  await githubGraphql(
    cwd,
    `mutation($id: ID!, $method: PullRequestMergeMethod) {
      enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method }) { clientMutationId }
    }`,
    { id, method: method ? MERGE_METHOD[method] : null },
  )
}

/** Turns off the merge GitHub makes by itself once it can. */
export async function cancelAutoMerge(cwd: string, url: string): Promise<void> {
  const { pr } = await readOne(cwd, url)
  await githubGraphql(
    cwd,
    'mutation($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { clientMutationId } }',
    { id: pr.id },
  )
}

const MERGE_METHOD: Record<MergeMethod, string> = { merge: 'MERGE', squash: 'SQUASH', rebase: 'REBASE' }

/** Merge, close, reopen, mark ready or update the branch. A merge whose reply is lost is checked before it fails. */
export async function pullRequestAction(cwd: string, url: string, action: PullRequestAction): Promise<void> {
  const [{ owner, repo, pr }, queue] = await Promise.all([
    readOne(cwd, url),
    action.kind === 'merge' && mergesThroughQueue(cwd, url),
  ])
  const id = pr.id
  switch (action.kind) {
    case 'merge': {
      // A branch with a merge queue refuses a direct merge; joining the queue is how it merges.
      if (queue) return enableAutoMerge(cwd, id, null)
      try {
        await githubGraphql(
          cwd,
          `mutation($id: ID!, $method: PullRequestMergeMethod!, $head: GitObjectID) {
            mergePullRequest(input: { pullRequestId: $id, mergeMethod: $method, expectedHeadOid: $head }) { clientMutationId }
          }`,
          { id, method: MERGE_METHOD[action.method], head: action.head ?? pr.headRefOid ?? null },
        )
      } catch (error) {
        const after = await readOne(cwd, url).catch(() => null)
        if (after?.pr.state.toUpperCase() !== 'MERGED') throw error
      }
      if (action.deleteBranch && !pr.isCrossRepository)
        await githubRest(
          cwd,
          'DELETE',
          `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(pr.headRefName).replace(/%2F/g, '/')}`,
        ).catch(() => {
          // A branch already deleted by the repository's own setting is the outcome that was asked for.
        })
      return
    }
    case 'close':
      await githubGraphql(
        cwd,
        'mutation($id: ID!) { closePullRequest(input: { pullRequestId: $id }) { clientMutationId } }',
        {
          id,
        },
      )
      return
    case 'reopen':
      await githubGraphql(
        cwd,
        'mutation($id: ID!) { reopenPullRequest(input: { pullRequestId: $id }) { clientMutationId } }',
        {
          id,
        },
      )
      return
    case 'ready':
      await githubGraphql(
        cwd,
        'mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId } }',
        { id },
      )
      return
    case 'draft':
      await githubGraphql(
        cwd,
        'mutation($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { clientMutationId } }',
        { id },
      )
      return
    // GitHub deletes the branch after an automatic merge only by the repository's own setting.
    case 'auto-merge':
      return enableAutoMerge(cwd, id, action.method)
    case 'update-branch':
      await githubGraphql(
        cwd,
        `mutation($id: ID!, $head: GitObjectID) {
          updatePullRequestBranch(input: { pullRequestId: $id, expectedHeadOid: $head }) { clientMutationId }
        }`,
        { id, head: pr.headRefOid ?? null },
      )
      return
  }
}

// ---- Review threads ----

interface RawAuthor {
  login: string
  __typename: string
  avatarUrl?: string
}

interface RawThreads {
  repository: {
    pullRequest: {
      id: string
      author: { login: string } | null
      reviewRequests: { nodes: { requestedReviewer: { login?: string } | null }[] }
      reviewThreads: {
        pageInfo?: { hasNextPage: boolean; endCursor: string | null }
        nodes: {
          id: string
          isResolved: boolean
          isOutdated: boolean
          path: string
          line: number | null
          originalLine?: number | null
          viewerCanResolve: boolean
          viewerCanUnresolve?: boolean
          comments: {
            nodes: {
              id: string
              author: RawAuthor | null
              authorAssociation: string
              body: string
              createdAt: string
              originalCommit?: { oid: string } | null
            }[]
          }
        }[]
      }
      reviews: {
        nodes: {
          id: string
          state: string
          body: string
          author: RawAuthor | null
          authorAssociation: string
          createdAt: string
        }[]
      }
      /** The latest history, where the read has it (`githubView`), for the author's comments outside review threads. */
      timelineItems?: { nodes: TimelineNode[] }
    } | null
  }
}

const THREAD_FIELDS = `pageInfo { hasNextPage endCursor }
        nodes {
          id isResolved isOutdated path line originalLine viewerCanResolve viewerCanUnresolve
          comments(first: 100) { nodes { id author { login __typename avatarUrl(size: 64) } authorAssociation body createdAt originalCommit { oid } } }
        }`

/** What reading a pull request's review threads asks of it, here and with the rest of its page in `githubView`. */
export const THREADS_FIELDS = `id
      author { login }
      reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } } } }
      reviewThreads(first: 100) {
        ${THREAD_FIELDS}
      }
      reviews(last: 30) { nodes { id state body author { login __typename avatarUrl(size: 64) } authorAssociation createdAt } }`

const THREADS_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      ${THREADS_FIELDS}
    }
  }
}`

/** The next page of a long pull request's threads. */
const MORE_THREADS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $after) {
        ${THREAD_FIELDS}
      }
    }
  }
}`

/** Thread pages read at most, so a pull request with thousands of threads cannot keep a read going. */
const THREAD_PAGES = 10

const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

/**
 * Inline threads, plus each review's summary as a thread of its own (replying to one posts a pull request comment that
 * quotes it). A comment is trusted from people with write access, requested reviewers, the author and bots.
 */
export function parseReviewThreads(raw: RawThreadsPullRequest): PullRequestThread[] {
  const author = raw.author?.login.toLowerCase() ?? ''
  const requested = new Set(
    raw.reviewRequests.nodes.map((node) => node.requestedReviewer?.login?.toLowerCase() ?? '').filter(Boolean),
  )
  const comment = (node: {
    id: string
    author: RawAuthor | null
    authorAssociation: string
    body: string
    createdAt: string
  }) => {
    const login = node.author?.login ?? null
    const bot = node.author?.__typename === 'Bot'
    return {
      id: node.id,
      author: login,
      bot,
      trusted:
        bot ||
        TRUSTED_ASSOCIATIONS.has(node.authorAssociation) ||
        (!!login && (login.toLowerCase() === author || requested.has(login.toLowerCase()))),
      body: node.body.trim(),
      createdAt: Date.parse(node.createdAt) || 0,
      ...(node.author?.avatarUrl ? { avatarUrl: node.author.avatarUrl } : {}),
    }
  }
  const inline: PullRequestThread[] = raw.reviewThreads.nodes
    .filter((thread) => thread.comments.nodes.length)
    .map((thread) => ({
      id: thread.id,
      path: thread.path,
      line: thread.line,
      outdated: thread.isOutdated,
      resolved: thread.isResolved,
      ...(thread.originalLine !== undefined ? { originalLine: thread.originalLine } : {}),
      ...(thread.comments.nodes[0]?.originalCommit?.oid
        ? { originalCommit: thread.comments.nodes[0].originalCommit.oid }
        : {}),
      // GitHub answers whether the viewer can take the next step, so a resolved thread asks about unresolving.
      resolvable: thread.isResolved ? thread.viewerCanUnresolve === true : thread.viewerCanResolve,
      comments: thread.comments.nodes.map(comment),
    }))
  // A review's own text has no thread to answer it in: whatever the author writes next, anywhere, answers it.
  const authorSpokeAt = Math.max(
    0,
    ...inline.flatMap((thread) =>
      thread.comments.filter((entry) => entry.author?.toLowerCase() === author).map((entry) => entry.createdAt),
    ),
    ...(raw.timelineItems?.nodes ?? []).flatMap((node) => {
      const event = node.__typename === 'IssueComment' ? timelineEvent(node) : null
      return event?.actor?.toLowerCase() === author ? [event.at] : []
    }),
  )
  const summaries: PullRequestThread[] = raw.reviews.nodes
    .filter((review) => review.body.trim() && review.state !== 'DISMISSED' && review.state !== 'PENDING')
    .map((review) => ({
      id: `review:${review.id}`,
      path: null,
      line: null,
      outdated: false,
      resolved: false,
      resolvable: false,
      // An approval asks for nothing.
      answeredAt: review.state === 'APPROVED' ? Date.parse(review.createdAt) || 0 : authorSpokeAt,
      comments: [comment(review)],
    }))
  return [...summaries, ...inline]
}

async function readThreads(cwd: string, url: string) {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const raw = await githubGraphql<RawThreads>(cwd, THREADS_QUERY, { owner, repo, number })
  const pr = raw.repository.pullRequest
  if (!pr) throw new Error(`Pull request #${number} was not found with this account.`)
  await restOfThreads(cwd, { owner, repo, number }, pr)
  return { owner, repo, number, pr }
}

export type RawThreadsPullRequest = NonNullable<RawThreads['repository']['pullRequest']>

/** Adds the pages after the first to a long pull request's threads. */
export async function restOfThreads(
  cwd: string,
  { owner, repo, number }: { owner: string; repo: string; number: number },
  pr: RawThreadsPullRequest,
): Promise<void> {
  let page = pr.reviewThreads.pageInfo
  for (let read = 1; page?.hasNextPage && page.endCursor && read < THREAD_PAGES; read++) {
    const more = await githubGraphql<{
      repository: { pullRequest: { reviewThreads: RawThreadPage } | null }
    }>(cwd, MORE_THREADS_QUERY, { owner, repo, number, after: page.endCursor })
    const next = more.repository.pullRequest?.reviewThreads
    if (!next) break
    pr.reviewThreads.nodes.push(...next.nodes)
    page = next.pageInfo
  }
}

type RawThreadPage = RawThreadsPullRequest['reviewThreads']

const quote = (text: string) =>
  text
    .split('\n')
    .slice(0, 6)
    .map((line) => `> ${line}`)
    .join('\n')

/** The thread id a conversation comment is answered under, as GitHub threads no replies to those comments. */
const COMMENT_THREAD = 'comment:'
const QUOTE_LENGTH = 120
const GITHUB_COMMENT_LIMIT = 65_536
/** A reply opening a Markdown block, which a mention in front of it would break. */
const BLOCK_START = /^\s*([#>|`~*+-]|\d+[.)]\s)/

/** The comment's first line of prose, without quote marks, code fences or hidden HTML notes, cut short. */
function firstLine(body: string): string {
  for (const raw of body.split('\n')) {
    const line = raw.replace(/^(\s*>)+/, '').trim()
    if (!line || line.startsWith('```') || line.startsWith('~~~') || line.startsWith('<!--')) continue
    const flat = line.replace(/\s+/g, ' ')
    return flat.length > QUOTE_LENGTH ? `${flat.slice(0, QUOTE_LENGTH - 1).trimEnd()}…` : flat
  }
  return ''
}

/**
 * A reply to a conversation comment, which GitHub cannot thread: a new comment quoting the first line it answers and
 * mentioning its author. Bots are never mentioned, since a mention is how many take commands, nor is the person
 * replying. The reply alone goes out when the quote would take it past GitHub's limit.
 */
export function conversationReply(
  comment: { author: string | null; bot: boolean; own: boolean; body: string },
  reply: string,
): string {
  const text = reply.trim()
  const mention = comment.author && !comment.bot && !comment.own ? `@${comment.author}` : ''
  const line = firstLine(comment.body)
  const answer = mention ? (BLOCK_START.test(text) ? `${mention}\n\n${text}` : `${mention} ${text}`) : text
  const full = `${line ? `> ${line}\n\n` : ''}${answer}`
  return full.length > GITHUB_COMMENT_LIMIT ? text : full
}

interface RawIssueComment {
  node: {
    body?: string
    viewerDidAuthor?: boolean
    author?: RawAuthor | null
    pullRequest?: { id: string; number: number; repository: { nameWithOwner: string } } | null
  } | null
}

/** Answers a conversation comment of this pull request, refusing one from anywhere else. */
async function replyToComment(cwd: string, url: string, commentId: string, body: string): Promise<string> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const raw = await githubGraphql<RawIssueComment>(
    cwd,
    `query($id: ID!) {
      node(id: $id) {
        ... on IssueComment {
          body viewerDidAuthor author { login __typename }
          pullRequest { id number repository { nameWithOwner } }
        }
      }
    }`,
    { id: commentId },
  )
  const found = raw.node
  const pr = found?.pullRequest
  if (
    !found ||
    !pr ||
    pr.number !== number ||
    pr.repository.nameWithOwner.toLowerCase() !== `${owner}/${repo}`.toLowerCase()
  )
    throw new Error(`That comment is not on pull request #${number}.`)
  const text = conversationReply(
    {
      author: found.author?.login ?? null,
      bot: found.author?.__typename === 'Bot',
      own: found.viewerDidAuthor === true,
      body: found.body ?? '',
    },
    body,
  )
  const result = await githubGraphql<{ addComment: { commentEdge: { node: { id: string } } } }>(
    cwd,
    'mutation($id: ID!, $body: String!) { addComment(input: { subjectId: $id, body: $body }) { commentEdge { node { id } } } }',
    { id: pr.id, body: text },
  )
  return result.addComment.commentEdge.node.id
}

/** Posts one reply and returns the new comment's id. */
export async function replyToThread(cwd: string, url: string, threadId: string, body: string): Promise<string> {
  if (threadId.startsWith(COMMENT_THREAD)) return replyToComment(cwd, url, threadId.slice(COMMENT_THREAD.length), body)
  if (threadId.startsWith('review:')) {
    const { pr } = await readThreads(cwd, url)
    const review = pr.reviews.nodes.find((node) => `review:${node.id}` === threadId)
    const text = review ? `${quote(review.body.trim())}\n\n${body}` : body
    const result = await githubGraphql<{ addComment: { commentEdge: { node: { id: string } } } }>(
      cwd,
      'mutation($id: ID!, $body: String!) { addComment(input: { subjectId: $id, body: $body }) { commentEdge { node { id } } } }',
      { id: pr.id, body: text },
    )
    return result.addComment.commentEdge.node.id
  }
  const result = await githubGraphql<{ addPullRequestReviewThreadReply: { comment: { id: string } } }>(
    cwd,
    `mutation($id: ID!, $body: String!) {
      addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $id, body: $body }) { comment { id } }
    }`,
    { id: threadId, body },
  )
  return result.addPullRequestReviewThreadReply.comment.id
}

/**
 * Several replies as one review, so the author is told once: a pending review takes each inline thread's reply and is
 * then submitted as a comment. Replies under review summaries or conversation comments go out on their own, since
 * GitHub threads none there. When any inline reply fails the pending review is deleted, so nothing half-sent stays.
 */
export async function replyBatch(
  cwd: string,
  url: string,
  replies: { threadId: string; body: string }[],
): Promise<string[]> {
  const inline = replies.filter(
    (reply) => !reply.threadId.startsWith('review:') && !reply.threadId.startsWith(COMMENT_THREAD),
  )
  const ids = new Map<string, string>()
  if (inline.length > 1) {
    const { pr } = await readThreads(cwd, url)
    const started = await githubGraphql<{ addPullRequestReview: { pullRequestReview: { id: string } } }>(
      cwd,
      'mutation($id: ID!) { addPullRequestReview(input: { pullRequestId: $id }) { pullRequestReview { id } } }',
      { id: pr.id },
    )
    const reviewId = started.addPullRequestReview.pullRequestReview.id
    try {
      for (const reply of inline) {
        const result = await githubGraphql<{ addPullRequestReviewThreadReply: { comment: { id: string } } }>(
          cwd,
          `mutation($id: ID!, $review: ID!, $body: String!) {
            addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $id, pullRequestReviewId: $review, body: $body }) { comment { id } }
          }`,
          { id: reply.threadId, review: reviewId, body: reply.body },
        )
        ids.set(reply.threadId, result.addPullRequestReviewThreadReply.comment.id)
      }
      await githubGraphql(
        cwd,
        'mutation($id: ID!) { submitPullRequestReview(input: { pullRequestReviewId: $id, event: COMMENT }) { clientMutationId } }',
        { id: reviewId },
      )
    } catch (error) {
      await githubGraphql(
        cwd,
        'mutation($id: ID!) { deletePullRequestReview(input: { pullRequestReviewId: $id }) { clientMutationId } }',
        { id: reviewId },
      ).catch(() => {})
      throw error
    }
  }
  const out: string[] = []
  for (const reply of replies)
    out.push(ids.get(reply.threadId) ?? (await replyToThread(cwd, url, reply.threadId, reply.body)))
  return out
}

export async function resolveThread(cwd: string, _url: string, threadId: string): Promise<void> {
  if (threadId.startsWith('review:') || threadId.startsWith(COMMENT_THREAD)) return
  await githubGraphql(
    cwd,
    'mutation($id: ID!) { resolveReviewThread(input: { threadId: $id }) { clientMutationId } }',
    {
      id: threadId,
    },
  )
}

export async function requestReviews(cwd: string, url: string, reviewers: string[]): Promise<void> {
  if (!reviewers.length) return
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  await githubRest(cwd, 'POST', `/repos/${owner}/${repo}/pulls/${number}/requested_reviewers`, {
    reviewers,
  })
}

const REVIEW_EVENT: Partial<Record<ReviewVerdict, string>> = {
  comment: 'COMMENT',
  approve: 'APPROVE',
  'request-changes': 'REQUEST_CHANGES',
}

/** A comment's text with its suggested change in GitHub's fenced form, which the page offers to commit. */
export const withSuggestion = (body: string, suggestion: string | undefined) =>
  suggestion === undefined ? body : `${body}\n\n\`\`\`suggestion\n${suggestion}\n\`\`\``

/** Where a comment sits in GitHub's terms: the line, its side and where a block of lines starts. */
const placement = (comment: Omit<ReviewCommentDraft, 'id'>) => {
  const side = comment.side === 'old' ? 'LEFT' : 'RIGHT'
  return {
    path: comment.path,
    line: comment.line,
    side,
    ...(comment.startLine && comment.startLine < comment.line
      ? { start_line: comment.startLine, start_side: side }
      : {}),
    body: withSuggestion(comment.body, comment.suggestion),
  }
}

/** One review with its inline comments, on the pull request's current head. */
export async function submitReview(
  cwd: string,
  url: string,
  review: { verdict: ReviewVerdict; body: string; comments: ReviewCommentDraft[]; head?: string },
): Promise<void> {
  const event = REVIEW_EVENT[review.verdict]
  if (!event) throw new Error(unsupportedVerdictText('github', review.verdict) ?? 'GitHub has no such review.')
  // GitHub reviews the pull request's latest commit when none is named, which is what a read first would name.
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  await githubRest(cwd, 'POST', `/repos/${owner}/${repo}/pulls/${number}/reviews`, {
    body: review.body,
    event,
    comments: review.comments.map(placement),
    // Ties the review to the commit the person read, so a push landing as it is sent cannot be what it approves.
    ...(review.head ? { commit_id: review.head } : {}),
  })
}

interface RawConversation {
  repository: {
    pullRequest: {
      comments: {
        nodes: {
          id: string
          author: RawAuthor | null
          authorAssociation: string
          body: string
          createdAt: string
          viewerDidAuthor: boolean
        }[]
      }
    } | null
  }
}

/** The latest comments on the pull request itself; review summaries are threads already. */
export async function conversation(cwd: string, url: string): Promise<PullRequestConversationComment[]> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const raw = await githubGraphql<RawConversation>(
    cwd,
    `query($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        pullRequest(number: $number) {
          comments(last: 50) { nodes { id author { login __typename } authorAssociation body createdAt viewerDidAuthor } }
        }
      }
    }`,
    { owner, repo, number },
  )
  return (raw.repository.pullRequest?.comments.nodes ?? []).map((node) => ({
    id: node.id,
    author: node.author?.login ?? null,
    bot: node.author?.__typename === 'Bot',
    trusted: node.author?.__typename === 'Bot' || TRUSTED_ASSOCIATIONS.has(node.authorAssociation),
    body: node.body.trim(),
    createdAt: Date.parse(node.createdAt) || 0,
    own: node.viewerDidAuthor,
    threadId: `${COMMENT_THREAD}${node.id}`,
  }))
}

/** A conversation comment, in one request with the number from the address; returns its node id. */
export async function comment(cwd: string, url: string, body: string): Promise<string> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const created = await githubRest<{ node_id: string }>(
    cwd,
    'POST',
    `/repos/${owner}/${repo}/issues/${number}/comments`,
    {
      body,
    },
  )
  return created.node_id
}

/** A single line comment outside a review, on the head commit; returns its node id so it can be edited or deleted. */
export async function lineComment(cwd: string, url: string, draft: Omit<ReviewCommentDraft, 'id'>): Promise<string> {
  const { owner, repo, pr } = await readOne(cwd, url)
  const created = await githubRest<{ node_id: string }>(
    cwd,
    'POST',
    `/repos/${owner}/${repo}/pulls/${pr.number}/comments`,
    {
      ...(pr.headRefOid ? { commit_id: pr.headRefOid } : {}),
      ...placement(draft),
    },
  )
  return created.node_id
}

/** GitHub's node ids say what they are: a conversation comment, a line comment or a review. */
function commentKind(commentId: string): 'issue' | 'line' | 'review' {
  const id = commentId.replace(/^review:/, '')
  if (id.startsWith('IC_')) return 'issue'
  if (id.startsWith('PRRC_')) return 'line'
  if (id.startsWith('PRR_')) return 'review'
  throw new Error('That is not a GitHub comment id. Use one from pull_request_threads.')
}

export async function editComment(cwd: string, _url: string, commentId: string, body: string): Promise<void> {
  const id = commentId.replace(/^review:/, '')
  const mutation = {
    issue: 'updateIssueComment(input: { id: $id, body: $body })',
    line: 'updatePullRequestReviewComment(input: { pullRequestReviewCommentId: $id, body: $body })',
    review: 'updatePullRequestReview(input: { pullRequestReviewId: $id, body: $body })',
  }[commentKind(commentId)]
  await githubGraphql(cwd, `mutation($id: ID!, $body: String!) { ${mutation} { clientMutationId } }`, { id, body })
}

export async function deleteComment(cwd: string, _url: string, commentId: string): Promise<void> {
  const kind = commentKind(commentId)
  if (kind === 'review') throw new Error('GitHub cannot delete a submitted review; edit its text instead.')
  const mutation = kind === 'issue' ? 'deleteIssueComment' : 'deletePullRequestReviewComment'
  await githubGraphql(cwd, `mutation($id: ID!) { ${mutation}(input: { id: $id }) { clientMutationId } }`, {
    id: commentId,
  })
}

export async function setThreadStatus(
  cwd: string,
  url: string,
  threadId: string,
  status: PullRequestThreadStatus,
): Promise<void> {
  if (status !== 'resolved' && status !== 'active')
    throw new Error(unsupportedPullRequestText('github', 'thread-status'))
  if (threadId.startsWith('review:')) throw new Error('A review’s summary is not a thread GitHub can resolve.')
  if (threadId.startsWith(COMMENT_THREAD)) throw new Error('A conversation comment is not a thread GitHub can resolve.')
  if (status === 'resolved') return resolveThread(cwd, url, threadId)
  await githubGraphql(
    cwd,
    'mutation($id: ID!) { unresolveReviewThread(input: { threadId: $id }) { clientMutationId } }',
    {
      id: threadId,
    },
  )
}

const REACTION: Record<PullRequestReaction, string> = {
  'thumbs-up': 'THUMBS_UP',
  'thumbs-down': 'THUMBS_DOWN',
  laugh: 'LAUGH',
  hooray: 'HOORAY',
  confused: 'CONFUSED',
  heart: 'HEART',
  rocket: 'ROCKET',
  eyes: 'EYES',
}

export async function react(
  cwd: string,
  _url: string,
  commentId: string,
  reaction: PullRequestReaction,
  remove: boolean,
): Promise<void> {
  const mutation = remove ? 'removeReaction' : 'addReaction'
  await githubGraphql(
    cwd,
    `mutation($id: ID!, $content: ReactionContent!) { ${mutation}(input: { subjectId: $id, content: $content }) { clientMutationId } }`,
    { id: commentId.replace(/^review:/, ''), content: REACTION[reaction] },
  )
}

export async function removeReviewers(cwd: string, url: string, reviewers: string[]): Promise<void> {
  if (!reviewers.length) return
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  await githubRest(cwd, 'DELETE', `/repos/${owner}/${repo}/pulls/${number}/requested_reviewers`, { reviewers })
}

/**
 * GitHub has no "withdraw": a new review does not clear an approval, so the account's own verdict is dismissed, which
 * needs write access to the repository.
 */
export async function withdrawReview(cwd: string, url: string): Promise<void> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const raw = await githubGraphql<{
    repository: {
      pullRequest: { reviews: { nodes: { id: string; state: string; viewerDidAuthor: boolean }[] } } | null
    }
  }>(
    cwd,
    `query($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) { pullRequest(number: $number) { reviews(last: 50) { nodes { id state viewerDidAuthor } } } }
    }`,
    { owner, repo, number },
  )
  const verdicts = (raw.repository.pullRequest?.reviews.nodes ?? []).filter(
    (review) => review.viewerDidAuthor && (review.state === 'APPROVED' || review.state === 'CHANGES_REQUESTED'),
  )
  if (!verdicts.length) throw new Error('This account has no approval or change request on that pull request.')
  // Every verdict in one request: GraphQL takes several mutations at once, each under its own name.
  const ids = Object.fromEntries(verdicts.map((review, index) => [`id${index}`, review.id]))
  await githubGraphql(
    cwd,
    `mutation(${Object.keys(ids)
      .map((name) => `$${name}: ID!`)
      .join(', ')}, $message: String!) { ${Object.keys(ids)
      .map(
        (name, index) =>
          `d${index}: dismissPullRequestReview(input: { pullRequestReviewId: $${name}, message: $message }) { clientMutationId }`,
      )
      .join(' ')} }`,
    { ...ids, message: 'Withdrawn by the reviewer.' },
  )
}

export async function updatePullRequest(cwd: string, url: string, update: PullRequestUpdate): Promise<void> {
  const fields = {
    ...(update.title !== undefined ? { title: update.title } : {}),
    ...(update.body !== undefined ? { body: update.body } : {}),
    ...(update.base !== undefined ? { baseRefName: update.base } : {}),
  }
  // Only the title, description and base need the pull request's node id; labels, people and the milestone take its
  // number from the address.
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  if (Object.keys(fields).length) {
    const { pr } = await readOne(cwd, url)
    await githubGraphql(
      cwd,
      `mutation($input: UpdatePullRequestInput!) { updatePullRequest(input: $input) { clientMutationId } }`,
      { input: { pullRequestId: pr.id, ...fields } },
    )
  }
  const issue = `/repos/${owner}/${repo}/issues/${number}`
  const milestone =
    update.milestone === undefined ? undefined : update.milestone === null ? null : Number(update.milestone)
  if (milestone != null && !Number.isInteger(milestone)) throw new Error('That is not a GitHub milestone.')
  // Labels, assignees and the milestone are separate calls that do not depend on each other, so they go together.
  await Promise.all([
    update.labels?.add.length ? githubRest(cwd, 'POST', `${issue}/labels`, { labels: update.labels.add }) : null,
    ...(update.labels?.remove ?? []).map((label) =>
      githubRest(cwd, 'DELETE', `${issue}/labels/${encodeURIComponent(label)}`).catch((error: unknown) => {
        // A label already gone is the outcome that was asked for.
        if (!(error instanceof Error && /\b404\b|not found/i.test(error.message))) throw error
      }),
    ),
    update.assignees?.add.length
      ? githubRest(cwd, 'POST', `${issue}/assignees`, { assignees: update.assignees.add })
      : null,
    update.assignees?.remove.length
      ? githubRest(cwd, 'DELETE', `${issue}/assignees`, { assignees: update.assignees.remove })
      : null,
    milestone !== undefined ? githubRest(cwd, 'PATCH', issue, { milestone }) : null,
  ])
}

interface RawUserNode {
  login: string
  name?: string | null
  avatarUrl?: string
}

interface RawCandidates {
  repository: {
    assignableUsers: { nodes: RawUserNode[] }
    labels: { nodes: { name: string; color?: string; description?: string | null }[] } | null
    milestones: { nodes: { number: number; title: string; dueOn?: string | null }[] } | null
    pullRequest?: {
      author: { login: string } | null
      suggestedReviewers: { reviewer: RawUserNode | null }[]
      reviewRequests: { nodes: { requestedReviewer: { login?: string } | null }[] }
      assignees: { nodes: { login: string }[] }
      labels: { nodes: { name: string }[] }
      milestone: { number: number } | null
    } | null
  }
}

const CANDIDATES_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $open: Boolean!) {
  repository(owner: $owner, name: $repo) {
    assignableUsers(first: 100) { nodes { login name avatarUrl } }
    labels(first: 100, orderBy: { field: NAME, direction: ASC }) { nodes { name color description } }
    milestones(first: 50, states: [OPEN], orderBy: { field: DUE_DATE, direction: ASC }) { nodes { number title dueOn } }
    pullRequest(number: $number) @include(if: $open) {
      author { login }
      suggestedReviewers { reviewer { login name avatarUrl } }
      reviewRequests(first: 30) { nodes { requestedReviewer { ... on User { login } } } }
      assignees(first: 20) { nodes { login } }
      labels(first: 50) { nodes { name } }
      milestone { number }
    }
  }
}`

/** People who can be assigned, so asked to review, with GitHub's suggestions first; its labels and open milestones. */
export function parseCandidates(raw: RawCandidates): PullRequestCandidates {
  const pr = raw.repository.pullRequest ?? null
  const author = pr?.author?.login.toLowerCase()
  const person = (node: RawUserNode, suggested = false): PullRequestPerson => ({
    login: node.login,
    ...(node.name ? { name: node.name } : {}),
    ...(node.avatarUrl ? { avatarUrl: node.avatarUrl } : {}),
    ...(suggested ? { suggested: true } : {}),
  })
  const suggested = (pr?.suggestedReviewers ?? []).flatMap((entry) =>
    entry.reviewer ? [person(entry.reviewer, true)] : [],
  )
  const assignable = raw.repository.assignableUsers.nodes.map((node) => person(node))
  const seen = new Set(suggested.map((entry) => entry.login.toLowerCase()))
  return {
    // GitHub refuses a review request of the author.
    reviewers: [...suggested, ...assignable.filter((entry) => !seen.has(entry.login.toLowerCase()))].filter(
      (entry) => entry.login.toLowerCase() !== author,
    ),
    assignees: assignable,
    labels: (raw.repository.labels?.nodes ?? []).map((label) => ({
      name: label.name,
      ...(label.color ? { color: label.color } : {}),
      ...(label.description ? { description: label.description } : {}),
    })),
    milestones: (raw.repository.milestones?.nodes ?? []).map((milestone) => {
      const due = milestone.dueOn ? Date.parse(milestone.dueOn) : NaN
      return { id: String(milestone.number), title: milestone.title, ...(due ? { dueOn: due } : {}) }
    }),
    current: {
      // Teams are asked through their own list, which these pickers leave alone.
      reviewers: (pr?.reviewRequests.nodes ?? []).flatMap((node) =>
        node.requestedReviewer?.login ? [node.requestedReviewer.login] : [],
      ),
      assignees: (pr?.assignees.nodes ?? []).map((node) => node.login),
      labels: (pr?.labels.nodes ?? []).map((node) => node.name),
      milestone: pr?.milestone ? String(pr.milestone.number) : null,
    },
  }
}

const PEOPLE_LIST_QUERY = `query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) { assignableUsers(first: 100) { nodes { login name avatarUrl } } }
}`

const LABELS_QUERY = `query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    labels(first: 100, orderBy: { field: NAME, direction: ASC }) { nodes { name color description } }
  }
}`

const MILESTONES_QUERY = `query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    milestones(first: 50, states: [OPEN], orderBy: { field: DUE_DATE, direction: ASC }) { nodes { number title dueOn } }
  }
}`

const PULL_REQUEST_PICKS_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      author { login }
      suggestedReviewers { reviewer { login name avatarUrl } }
      reviewRequests(first: 30) { nodes { requestedReviewer { ... on User { login } } } }
      assignees(first: 20) { nodes { login } }
      labels(first: 50) { nodes { name } }
      milestone { number }
    }
  }
}`

const RECENT_PEOPLE_QUERY = `query($owner: String!, $repo: String!, $count: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequests(first: $count, states: [OPEN, CLOSED, MERGED], orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        updatedAt
        author { login avatarUrl ... on User { name } }
        participants(first: 20) { nodes { login name avatarUrl } }
        reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login name avatarUrl } } } }
      }
    }
  }
}`

interface RawRecentPullRequest {
  updatedAt?: string
  author: (RawUserNode & { __typename?: string }) | null
  participants: { nodes: RawUserNode[] }
  reviewRequests: { nodes: { requestedReviewer: RawUserNode | null }[] }
}

/** The authors, participants and requested reviewers of pull requests, at when each pull request last changed. */
function recentPullRequestPeople(nodes: readonly RawRecentPullRequest[]): RecentPerson[] {
  return nodes.flatMap((pr) => {
    const at = Date.parse(pr.updatedAt ?? '') || 0
    return [pr.author, ...pr.participants.nodes, ...pr.reviewRequests.nodes.map((node) => node.requestedReviewer)]
      .filter((node): node is RawUserNode => !!node?.login && !/\[bot\]$/i.test(node.login))
      .map((node) => ({
        login: node.login,
        at,
        ...(node.name ? { name: node.name } : {}),
        ...(node.avatarUrl ? { avatarUrl: node.avatarUrl } : {}),
      }))
  })
}

/** The people of the repository's latest pull requests in any state, newest first; needs only pull request read. */
function recentRepositoryPeople(cwd: string, owner: string, repo: string): Promise<RecentPerson[]> {
  return recentPeople(`github\n${cwd}\n${owner}/${repo}`, async () => {
    const raw = await githubGraphql<{ repository: { pullRequests: { nodes: RawRecentPullRequest[] } } }>(
      cwd,
      RECENT_PEOPLE_QUERY,
      { owner, repo, count: RECENT_PULL_REQUESTS },
    )
    return recentPullRequestPeople(raw.repository.pullRequests.nodes)
  })
}

/**
 * Everything the pickers list in one query. When GitHub refuses it, each list is read on its own, so one refused list
 * becomes a note naming the missing permission while the others still show, and the people of the repository's latest
 * pull requests stand in for those who can be assigned.
 */
export async function pullRequestCandidates(cwd: string, url: string | null): Promise<PullRequestCandidates> {
  const target = url ? await pullRequestTarget(cwd, url) : { ...(await repository(cwd)), number: 0 }
  const variables = { owner: target.owner, repo: target.repo }
  try {
    const raw = await githubGraphql<RawCandidates>(cwd, CANDIDATES_QUERY, {
      ...variables,
      number: target.number,
      open: !!url,
    })
    return { ...parseCandidates(raw), peopleFrom: 'directory' }
  } catch (error) {
    // A signed-out account is not one refused list; the picker shows the sign-in instead.
    if (error instanceof ForgeError && error.availability) throw error
  }
  const problems: ForgeProblem[] = []
  const where = { place: `${target.owner}/${target.repo}` }
  const read = <T>(what: ForgeFeature, query: string, extra: Record<string, unknown> = {}) =>
    attempt(problems, 'github', what, () => githubGraphql<T>(cwd, query, { ...variables, ...extra }), where)
  type Repo<T> = { repository: T }
  const [people, labels, milestones, pr] = await Promise.all([
    read<Repo<Pick<RawCandidates['repository'], 'assignableUsers'>>>('people', PEOPLE_LIST_QUERY),
    read<Repo<Pick<RawCandidates['repository'], 'labels'>>>('labels', LABELS_QUERY),
    read<Repo<Pick<RawCandidates['repository'], 'milestones'>>>('milestones', MILESTONES_QUERY),
    url
      ? read<Repo<Pick<RawCandidates['repository'], 'pullRequest'>>>('pull-requests', PULL_REQUEST_PICKS_QUERY, {
          number: target.number,
        })
      : Promise.resolve(null),
  ])
  const fallback = people
    ? null
    : await attempt(problems, 'github', 'pull-requests', () => recentRepositoryPeople(cwd, target.owner, target.repo))
  const candidates = parseCandidates({
    repository: {
      assignableUsers: people?.repository.assignableUsers ?? { nodes: [] },
      labels: labels?.repository.labels ?? null,
      milestones: milestones?.repository.milestones ?? null,
      pullRequest: pr?.repository.pullRequest ?? null,
    },
  })
  const offered = fallback ? asCandidates(fallback) : []
  return {
    ...candidates,
    ...(fallback
      ? {
          reviewers: [
            ...candidates.reviewers,
            ...asCandidates(fallback, pr?.repository.pullRequest?.author?.login).filter(
              (person) => !candidates.reviewers.some((entry) => same(entry.login, person.login)),
            ),
          ],
          assignees: offered,
        }
      : {}),
    // A list GitHub refused stays a list, empty with its note, rather than vanishing as if GitHub had none.
    labels: candidates.labels ?? [],
    milestones: candidates.milestones ?? [],
    problems,
    peopleFrom: people ? 'directory' : 'recent-pull-requests',
  }
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

const PEOPLE_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $open: Boolean!, $query: String!) {
  repository(owner: $owner, name: $repo) {
    assignableUsers(query: $query, first: 20) { nodes { login name avatarUrl } }
    pullRequest(number: $number) @include(if: $open) { author { login } }
  }
}`

/**
 * People who can be assigned, so asked to review, whose login or name matches `query`; never the author of `url`.
 * Where GitHub will not list them, the people of the repository's latest pull requests are searched instead.
 */
export async function searchPeople(cwd: string, url: string | null, query: string): Promise<PullRequestPerson[]> {
  const target = url ? await pullRequestTarget(cwd, url) : { ...(await repository(cwd)), number: 0 }
  try {
    const raw = await githubGraphql<{
      repository: {
        assignableUsers: { nodes: RawUserNode[] }
        pullRequest?: { author: { login: string } | null } | null
      }
    }>(cwd, PEOPLE_QUERY, { owner: target.owner, repo: target.repo, number: target.number, open: !!url, query })
    const author = raw.repository.pullRequest?.author?.login.toLowerCase()
    return raw.repository.assignableUsers.nodes
      .filter((node) => node.login.toLowerCase() !== author)
      .map((node) => ({
        login: node.login,
        ...(node.name ? { name: node.name } : {}),
        ...(node.avatarUrl ? { avatarUrl: node.avatarUrl } : {}),
      }))
  } catch (error) {
    if (error instanceof ForgeError && error.availability) throw error
    const author = url ? (await readOne(cwd, url).catch(() => null))?.pr.author?.login : null
    return asCandidates(await recentRepositoryPeople(cwd, target.owner, target.repo).catch(() => []), author)
      .filter((person) => matchesWords(`${person.login} ${person.name ?? ''}`, query))
      .slice(0, 20)
  }
}

const FAILED_RUN = new Set(['failure', 'timed_out', 'cancelled', 'startup_failure'])

const ACTIONS_JOB = /^\/([^/]+)\/([^/]+)\/actions\/runs\/\d+\/job\/(\d+)$/
/** A read that may answer next time, unlike one the account is not allowed to make. */
const PASSING_TROUBLE = /rate limit|timed? ?out|network|fetch failed|ECONN|ENOTFOUND|\b50[234]\b/i
/** A finished job never changes, and a held merge asks about it every round. */
const jobVerdicts = new Map<string, CheckNoVerdict | null>()

/**
 * GitHub calls a job that never got a machine cancelled, and a job over its time limit too, so the job's own steps and
 * notes decide. Anything they do not clearly show as cancelled or never run is a failure.
 */
function jobVerdict(
  job: { status?: string; conclusion?: string | null; steps?: { conclusion?: string | null }[] },
  notes: string[],
): CheckNoVerdict | null {
  if (job.status !== 'completed' || (job.conclusion !== 'cancelled' && job.conclusion !== 'failure')) return null
  const steps = job.steps ?? []
  if (steps.some((step) => step.conclusion === 'failure' || step.conclusion === 'timed_out')) return null
  if (notes.some((note) => /exceeded the maximum execution time|exit code/i.test(note))) return null
  if (!steps.length && notes.some((note) => /not acquired by Runner/i.test(note))) return 'no-runner'
  return job.conclusion === 'cancelled' ? 'cancelled' : null
}

async function readJobVerdict(cwd: string, url: string): Promise<CheckNoVerdict | null> {
  const found = ACTIONS_JOB.exec(URL.canParse(url) ? new URL(url).pathname : '')
  if (!found) return null
  const known = jobVerdicts.get(url)
  if (known !== undefined) return known
  const [, owner, repo, id] = found
  const base = `/repos/${owner}/${repo}`
  try {
    const [job, notes] = await Promise.all([
      githubRest<Parameters<typeof jobVerdict>[0]>(cwd, 'GET', `${base}/actions/jobs/${id}`),
      githubRest<{ message?: string }[] | null>(cwd, 'GET', `${base}/check-runs/${id}/annotations`),
    ])
    const verdict = jobVerdict(
      job,
      (notes ?? []).map((note) => note.message ?? ''),
    )
    if (job.status === 'completed') jobVerdicts.set(url, verdict)
    if (jobVerdicts.size > 500) jobVerdicts.delete(jobVerdicts.keys().next().value!)
    return verdict
  } catch (error) {
    if (PASSING_TROUBLE.test(error instanceof Error ? error.message : String(error))) throw error
    return null
  }
}

/** The failed GitHub Actions jobs that never gave a verdict. Other services' checks say only that they failed. */
export async function noVerdictChecks(cwd: string, checks: ForgeCheck[]) {
  const failed = checks.filter((check) => check.state === 'failure' && check.url)
  const verdicts = await mapBounded(failed, 4, (check) => readJobVerdict(cwd, check.url!))
  return failed.flatMap((check, index) => {
    const why = verdicts[index]
    return why ? [{ check, why }] : []
  })
}

interface RawWorkflowRun {
  id: number
  workflow_id: number
  event: string
  run_attempt?: number
  created_at: string
  status: string | null
  conclusion: string | null
}

/** One attempt of a run: once restarted, by anyone, it is another. */
const runKey = (run: RawWorkflowRun) => `${run.id}:${run.run_attempt ?? 1}`

/** The newest run of each workflow and trigger: an older one it replaced no longer counts on the pull request. */
function newestRuns(runs: RawWorkflowRun[]): RawWorkflowRun[] {
  const newest = new Map<string, RawWorkflowRun>()
  for (const run of runs) {
    const key = `${run.workflow_id}:${run.event}`
    const known = newest.get(key)
    if (!known || run.created_at > known.created_at) newest.set(key, run)
  }
  return [...newest.values()]
}

/**
 * Re-runs the failed jobs of each failed Actions run on the head commit. GitHub takes a run again only once all of it
 * ended, so one with a failed job that is still going is reported as `later`.
 */
export async function rerunChecks(cwd: string, url: string, only?: string[]): Promise<RerunReport> {
  const { owner, repo, pr } = await readOne(cwd, url)
  if (!pr.headRefOid) throw new Error('GitHub did not say which commit this pull request is on.')
  const actions = `/repos/${owner}/${repo}/actions`
  const page = await githubRest<{ workflow_runs: RawWorkflowRun[] }>(
    cwd,
    'GET',
    `${actions}/runs?head_sha=${pr.headRefOid}&per_page=100`,
  )
  const runs = newestRuns(page?.workflow_runs ?? []).filter((run) => !only || only.includes(runKey(run)))
  const going = runs.filter((run) => !run.conclusion)
  const failedJob = await mapBounded(going, 4, async (run) => {
    // Already known to have a failed job when it was asked for.
    if (only) return true
    const jobs = await githubRest<{ jobs: { conclusion: string | null }[] }>(
      cwd,
      'GET',
      `${actions}/runs/${run.id}/jobs?filter=latest&per_page=100`,
    )
    return (jobs?.jobs ?? []).some((job) => job.conclusion && FAILED_RUN.has(job.conclusion))
  })
  const later = going.filter((_run, index) => failedJob[index]).map(runKey)
  const { restarted, refused } = await restartEach(
    runs.filter((run) => run.conclusion && FAILED_RUN.has(run.conclusion)),
    (run) => githubRest(cwd, 'POST', `${actions}/runs/${run.id}/rerun-failed-jobs`),
  )
  // Someone else restarted it a moment ago.
  const already = refused.filter((error) => error instanceof Error && /already running/i.test(error.message))
  return {
    restarted,
    later,
    running: going.length - later.length + already.length,
    refused: refused.filter((error) => !already.includes(error as Error)),
  }
}

const FILE_STATUS: PullRequestFile['status'][] = [
  'added',
  'modified',
  'removed',
  'renamed',
  'copied',
  'changed',
  'unchanged',
]

/** The first page of files `url` changes, with their patches cut at Ramu's limit. */
export async function pullRequestFiles(
  cwd: string,
  url: string,
): Promise<{ files: PullRequestFile[]; more: boolean; head?: string }> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const [raw, viewed] = await Promise.all([
    githubRest<RawPullRequestFile[]>(
      cwd,
      'GET',
      `/repos/${owner}/${repo}/pulls/${number}/files?per_page=${FILES_PAGE}`,
    ),
    // The viewed ticks are the account's own on GitHub; a read that fails leaves them to Ramu, as on other services.
    viewedStates(cwd, owner, repo, number).catch(() => null),
  ])
  const files = (raw ?? []).map((file): PullRequestFile => ({
    path: file.filename,
    ...(file.previous_filename ? { previousPath: file.previous_filename } : {}),
    status: FILE_STATUS.includes(file.status as PullRequestFile['status'])
      ? (file.status as PullRequestFile['status'])
      : 'changed',
    additions: file.additions,
    deletions: file.deletions,
    ...boundedPatch(typeof file.patch === 'string' ? file.patch : null),
    ...(viewed ? { viewed: viewed.get(file.filename) === 'VIEWED' } : {}),
  }))
  const head = filesHead(raw ?? [])
  return { files, more: files.length >= FILES_PAGE, ...(head ? { head } : {}) }
}

interface RawPullRequestFile {
  filename: string
  previous_filename?: string
  status: string
  additions: number
  deletions: number
  patch?: string
  /** Where the file's text is read, at the commit the diff was made for (`?ref=<sha>`). */
  contents_url?: string
}

/**
 * The head a list of files was made for, as its own answer names it, so a review never names a head the files are
 * older than. Undefined when the files name none or do not agree.
 */
function filesHead(files: readonly RawPullRequestFile[]): string | undefined {
  // A removed file has no text at the head, so its address is not relied on.
  const heads = new Set(
    files
      .filter((file) => file.status !== 'removed')
      .map((file) => /[?&]ref=([0-9a-f]{40,64})$/.exec(file.contents_url ?? '')?.[1]),
  )
  return heads.size === 1 ? [...heads][0] : undefined
}

interface RawMergedPull {
  number: number
  title: string
  html_url: string
  merged: boolean
  merge_commit_sha: string | null
  commits?: number
  base: { ref: string }
}

/**
 * What a merged pull request put on its base. GitHub reports the merge commit, the squashed commit or the last rebased
 * one alike as `merge_commit_sha`; the commit titles are read only when there are several to tell a rebase merge by.
 */
export async function mergedPullRequest(cwd: string, url: string): Promise<MergedPullRequest> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${number}`
  const raw = await githubRest<RawMergedPull>(cwd, 'GET', base)
  if (!raw.merged || !raw.merge_commit_sha)
    throw new Error('This pull request is not merged, so there is nothing to revert.')
  const commits =
    (raw.commits ?? 1) > 1
      ? await githubRest<{ commit: { message: string } }[]>(cwd, 'GET', `${base}/commits?per_page=100`).catch(() => [])
      : []
  return {
    number: raw.number,
    title: raw.title,
    url: raw.html_url,
    baseBranch: raw.base.ref,
    mergeCommit: raw.merge_commit_sha,
    commitTitles: commits.map((entry) => entry.commit.message.split('\n')[0]!.trim()),
  }
}

/** Each file's `viewerViewedState`: VIEWED, UNVIEWED, or DISMISSED (changed since it was marked). */
async function viewedStates(cwd: string, owner: string, repo: string, number: number): Promise<Map<string, string>> {
  const raw = await githubGraphql<{
    repository: { pullRequest: { files: { nodes: { path: string; viewerViewedState: string }[] } | null } | null }
  }>(
    cwd,
    `query($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        pullRequest(number: $number) { files(first: ${FILES_PAGE}) { nodes { path viewerViewedState } } }
      }
    }`,
    { owner, repo, number },
  )
  const nodes = raw.repository.pullRequest?.files?.nodes
  if (!nodes) throw new Error('GitHub did not return the files’ viewed state.')
  return new Map(nodes.map((node) => [node.path, node.viewerViewedState]))
}

/** Marks a file viewed (or not) for the account on GitHub, as its own Viewed checkbox does. */
export async function setFileViewed(cwd: string, url: string, path: string, viewed: boolean): Promise<void> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const found = await githubGraphql<{ repository: { pullRequest: { id: string } | null } }>(
    cwd,
    'query($owner: String!, $repo: String!, $number: Int!) { repository(owner: $owner, name: $repo) { pullRequest(number: $number) { id } } }',
    { owner, repo, number },
  )
  const id = found.repository.pullRequest?.id
  if (!id) throw new Error(`Pull request #${number} was not found with this account.`)
  const mutation = viewed ? 'markFileAsViewed' : 'unmarkFileAsViewed'
  await githubGraphql(
    cwd,
    `mutation($id: ID!, $path: String!) { ${mutation}(input: { pullRequestId: $id, path: $path }) { clientMutationId } }`,
    { id, path },
  )
}

const QUEUE_REMOVAL_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      timelineItems(last: 1, itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT]) {
        nodes { ... on RemovedFromMergeQueueEvent { createdAt reason } }
      }
    }
  }
}`

/** The newest time GitHub took `url` out of its merge queue, with GitHub's reason (such as failed checks). */
export async function mergeQueueRemoval(cwd: string, url: string): Promise<MergeQueueRemoval | null> {
  const { owner, repo, number } = await pullRequestTarget(cwd, url)
  const raw = await githubGraphql<{
    repository: {
      pullRequest: { timelineItems: { nodes: ({ createdAt?: string; reason?: string | null } | null)[] } } | null
    } | null
  }>(cwd, QUEUE_REMOVAL_QUERY, { owner, repo, number })
  const node = raw.repository?.pullRequest?.timelineItems.nodes.at(-1)
  const at = node?.createdAt ? Date.parse(node.createdAt) : NaN
  return Number.isFinite(at) ? { at, reason: node?.reason?.trim() || 'GitHub gave no reason.' } : null
}

/** Commits `head` has that `base` does not, from GitHub's comparison; a force push compares across the rewrite. */
export async function commitsBetween(cwd: string, url: string, base: string, head: string): Promise<number | null> {
  const { owner, repo } = await pullRequestTarget(cwd, url)
  const compared = await githubRest<{ status?: string; ahead_by?: number }>(
    cwd,
    'GET',
    `/repos/${owner}/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
  )
  return compared?.status === 'ahead' ? (compared.ahead_by ?? null) : null
}
