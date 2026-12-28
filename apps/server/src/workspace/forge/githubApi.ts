// Direct GitHub API access with a token Ramu saved on this host, for hosts without the `gh` CLI. The token goes only
// to its own origin: redirects are refused (a job-log redirect is followed by hand, without the token, to its
// signed URL). Responses are mapped to the same shapes `gh --json` returns so one parser serves both paths.
import { createHash } from 'node:crypto'
import { githubApiBase, redactSecrets } from '@ramu/shared/forgeRemote'
import { ISSUE_CHOICES } from '@ramu/shared/types'

export interface ApiAccess {
  origin: string
  token: string
  owner: string
  repo: string
}

export type ApiFetch = (url: string, init: RequestInit) => Promise<Response>

export class GithubApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly unauthorized = status === 401,
    /** When GitHub will accept requests again after a rate limit (epoch ms), when known. */
    readonly retryAt: number | null = null,
  ) {
    super(message)
  }
}

const headers = (token: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'Ramu',
})

function failure(status: number, body: string): GithubApiError {
  const detail = redactSecrets(body.slice(0, 300))
  if (status === 401)
    return new GithubApiError('HTTP 401: the saved GitHub token was rejected. It may be expired or revoked.', status)
  if (status === 403 || status === 429)
    return new GithubApiError(
      `HTTP ${status}: GitHub refused the request (rate limit or a missing permission). ${detail}`,
      status,
    )
  if (status === 404)
    return new GithubApiError(
      'HTTP 404: not found with this account. The repository may be private or need organization approval.',
      status,
    )
  return new GithubApiError(`HTTP ${status}: ${detail}`, status)
}

/** One API call. JSON in and out; a non-success status becomes a `GithubApiError` with provider text redacted. */
export async function apiRequest<T>(
  access: ApiAccess,
  path: string,
  options: { method?: string; body?: unknown; fetch?: ApiFetch; interactive?: boolean } = {},
): Promise<T> {
  const url = path.startsWith('/graphql') ? graphqlUrl(access.origin) : `${githubApiBase(access.origin)}${path}`
  return (
    await send(access, url, { ...options, resource: path.startsWith('/graphql') ? 'graphql' : 'core' })
  ).json() as Promise<T>
}

/** The longest Ramu waits on a rate limit before asking again, whatever GitHub says. */
const RATE_LIMIT_LONGEST = 60 * 60_000
/** The wait when GitHub says it is rate limiting but not until when (doubles on consecutive hits up to 15 min). */
const RATE_LIMIT_FALLBACK_BASE = 30_000
const RATE_LIMIT_FALLBACK_MAX = 15 * 60_000
/** Background reads pause once less than 10% of a resource's quota remains, reserving it for interactive actions. */
const QUOTA_RESERVE_RATIO = 0.1
/** When each account/resource may ask GitHub again after a rate limit, by `${rateLimitKey}|${resource}`. */
const limitedUntil = new Map<string, number>()
const rateLimitAttempts = new Map<string, number>()
const quotaSnapshots = new Map<string, { limit: number; remaining: number; resetAtMs: number }>()

const resourceScope = (key: string, resource: string) => `${key}|${resource}`

/** The key a rate limit is kept under: the account's token, never stored as it is, at its origin. */
export function rateLimitKey(origin: string, token: string): string {
  return `${createHash('sha256').update(token).digest('hex').slice(0, 16)}|${origin}`
}

function fallbackCooldownMs(scope: string): number {
  const attempt = (rateLimitAttempts.get(scope) ?? 0) + 1
  if (rateLimitAttempts.size > 200) rateLimitAttempts.clear()
  rateLimitAttempts.set(scope, attempt)
  return Math.min(RATE_LIMIT_FALLBACK_BASE * 2 ** (attempt - 1), RATE_LIMIT_FALLBACK_MAX)
}

function rateLimitMessage(until: number, now = Date.now()): string {
  const minutes = Math.max(1, Math.ceil((until - now) / 60_000))
  return `HTTP 429: GitHub's API rate limit for this account is used up. Ramu asks again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
}

/**
 * When GitHub will answer again after refusing a request for its rate limit, from its `Retry-After` or
 * `X-RateLimit-Reset` headers; a minute when it says no time; null when the refusal was not a rate limit.
 */
export function rateLimitResetOf(status: number, headers: Headers, body: string, now = Date.now()): number | null {
  if (status !== 403 && status !== 429) return null
  const capped = (at: number) => Math.min(Math.max(at, now + 1_000), now + RATE_LIMIT_LONGEST)
  const retryAfter = Number(headers.get('retry-after'))
  if (Number.isFinite(retryAfter) && retryAfter > 0) return capped(now + retryAfter * 1000)
  const reset = Number(headers.get('x-ratelimit-reset'))
  if (headers.get('x-ratelimit-remaining') === '0' && Number.isFinite(reset) && reset > 0) return capped(reset * 1000)
  return status === 429 || /rate limit|abuse detection mechanism/i.test(body) ? now + 60_000 : null
}

/** Records GitHub's quota headers from any response so background reads stop before exhausting the account. */
export function observeQuota(key: string, headers: Headers): void {
  const resource = headers.get('x-ratelimit-resource')?.trim()
  const limit = Number(headers.get('x-ratelimit-limit'))
  const remaining = Number(headers.get('x-ratelimit-remaining'))
  const reset = Number(headers.get('x-ratelimit-reset'))
  if (
    !resource ||
    !Number.isFinite(limit) ||
    limit <= 0 ||
    !Number.isFinite(remaining) ||
    remaining < 0 ||
    !Number.isFinite(reset)
  )
    return
  const scope = resourceScope(key, resource)
  const resetAtMs = reset * 1_000
  const previous = quotaSnapshots.get(scope)
  if (previous && resetAtMs < previous.resetAtMs) return
  if (quotaSnapshots.size > 200) quotaSnapshots.clear()
  quotaSnapshots.set(scope, { limit, remaining, resetAtMs })
}

/** Keeps an account from asking GitHub again until `until`: asking sooner only spends more of the same limit. */
export function holdForRateLimit(key: string, until: number, resource = 'core'): void {
  const scope = resourceScope(key, resource)
  if (limitedUntil.size > 200) limitedUntil.clear()
  limitedUntil.set(scope, Math.max(until, limitedUntil.get(scope) ?? 0))
}

/** The error to answer with instead of asking GitHub, while the account waits out a rate limit; null otherwise. */
export function rateLimitHeld(
  key: string,
  now = Date.now(),
  resource = 'core',
  options: { interactive?: boolean } = {},
): GithubApiError | null {
  const scope = resourceScope(key, resource)
  const until = limitedUntil.get(scope)
  if (until) {
    if (until <= now) {
      limitedUntil.delete(scope)
    } else {
      return new GithubApiError(rateLimitMessage(until, now), 429, false, until)
    }
  }
  const quota = quotaSnapshots.get(scope)
  if (quota && quota.resetAtMs > now) {
    const floor = options.interactive ? 1 : quota.limit * QUOTA_RESERVE_RATIO
    if (quota.remaining < floor) {
      const resetAt = Math.min(quota.resetAtMs, now + RATE_LIMIT_LONGEST)
      return new GithubApiError(rateLimitMessage(resetAt, now), 429, false, resetAt)
    }
  }
  return null
}

async function send(
  access: ApiAccess,
  url: string,
  options: { method?: string; body?: unknown; fetch?: ApiFetch; resource?: string; interactive?: boolean },
): Promise<Response> {
  const method = options.method ?? 'GET'
  const resource = options.resource ?? (url.includes('/graphql') ? 'graphql' : 'core')
  const limitKey = rateLimitKey(access.origin, access.token)
  const held = rateLimitHeld(limitKey, Date.now(), resource, { interactive: options.interactive })
  if (held) throw held
  // A read GitHub has already answered is asked again conditionally: an unchanged answer is a 304 that costs no rate limit.
  const cacheKey =
    method === 'GET' ? `${createHash('sha256').update(access.token).digest('hex').slice(0, 16)}|${url}` : null
  const cached = cacheKey ? etagCache.get(cacheKey) : undefined
  const response = await (options.fetch ?? fetch)(url, {
    method,
    headers: {
      ...headers(access.token),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(cached ? { 'If-None-Match': cached.etag } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  observeQuota(limitKey, response.headers)
  if (response.status === 304 && cached && cacheKey) {
    rateLimitAttempts.delete(resourceScope(limitKey, resource))
    // Most recently used last, so the oldest entry is the one evicted.
    etagCache.delete(cacheKey)
    etagCache.set(cacheKey, cached)
    return new Response(cached.body, { status: 200, headers: cached.link ? { link: cached.link } : {} })
  }
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    const until = rateLimitResetOf(response.status, response.headers, body)
    if (until) {
      const hasHeaderTime =
        (Number.isFinite(Number(response.headers.get('retry-after'))) &&
          Number(response.headers.get('retry-after')) > 0) ||
        (response.headers.get('x-ratelimit-remaining') === '0' &&
          Number.isFinite(Number(response.headers.get('x-ratelimit-reset'))) &&
          Number(response.headers.get('x-ratelimit-reset')) > 0)
      const holdUntil = hasHeaderTime ? until : Date.now() + fallbackCooldownMs(resourceScope(limitKey, resource))
      holdForRateLimit(limitKey, holdUntil, resource)
      throw new GithubApiError(rateLimitMessage(holdUntil), 429, false, holdUntil)
    }
    throw failure(response.status, body)
  }
  rateLimitAttempts.delete(resourceScope(limitKey, resource))
  const etag = cacheKey ? response.headers.get('etag') : null
  if (cacheKey && etag) {
    const body = await response.clone().text()
    if (body.length <= ETAG_MAX_BODY) {
      etagCache.delete(cacheKey)
      etagCache.set(cacheKey, { etag, body, link: response.headers.get('link') })
      if (etagCache.size > ETAG_MAX_ENTRIES) etagCache.delete(etagCache.keys().next().value!)
    }
  }
  return response
}

const ETAG_MAX_ENTRIES = 200
const ETAG_MAX_BODY = 1_000_000
const etagCache = new Map<string, { etag: string; body: string; link: string | null }>()
/** Forget every saved answer and rate limit, for tests and when an account is removed. */
export function clearEtagCache() {
  etagCache.clear()
  limitedUntil.clear()
  rateLimitAttempts.clear()
  quotaSnapshots.clear()
}

/** The next page's URL from a `Link` header, only when it stays on the API this token belongs to. */
export function nextPageUrl(link: string | null, access: Pick<ApiAccess, 'origin'>): string | null {
  const next = /<([^>]+)>\s*;\s*rel="next"/.exec(link ?? '')?.[1]
  if (!next) return null
  try {
    const base = githubApiBase(access.origin)
    const url = new URL(next)
    // A foreign host or an unexpected scheme would receive the token; refuse it rather than follow.
    return url.origin === new URL(base).origin && next.startsWith(base) ? next : null
  } catch {
    return null
  }
}

/**
 * Every page of a list (GitHub returns at most 100 per page), following `rel="next"`. Bounded: a result that needs more than
 * `maxPages` pages is truncated and says so, so a caller never reads a partial list as a complete one without knowing.
 */
export async function apiPages<T, Item>(
  access: ApiAccess,
  path: string,
  items: (page: T) => Item[],
  options: { fetch?: ApiFetch; maxPages?: number } = {},
): Promise<{ items: Item[]; truncated: boolean }> {
  const maxPages = options.maxPages ?? 10
  const all: Item[] = []
  let url: string | null = `${githubApiBase(access.origin)}${path}`
  for (let page = 0; url; page++) {
    if (page >= maxPages) return { items: all, truncated: true }
    const response: Response = await send(access, url, { fetch: options.fetch })
    all.push(...items((await response.json()) as T))
    url = nextPageUrl(response.headers.get('link'), access)
  }
  return { items: all, truncated: false }
}

const graphqlUrl = (origin: string) =>
  origin === 'github.com' ? 'https://api.github.com/graphql' : `https://${origin}/api/graphql`

export interface DirectPullRequest {
  number: number
  title: string
  url: string
  state: string
  isDraft: boolean
  baseRefName: string
  headRefName: string
  headRefOid?: string
  updatedAt?: string
  author?: { login: string } | null
  /** GraphQL's `mergeable`: MERGEABLE, CONFLICTING or UNKNOWN. */
  mergeable?: string
  reviewDecision?: string | null
  autoMergeRequest?: object | null
  statusCheckRollup?: {
    __typename: string
    name?: string
    context?: string
    status?: string
    conclusion?: string | null
    state?: string
    detailsUrl?: string
    targetUrl?: string
    startedAt?: string
  }[]
}

interface RestPull {
  number: number
  title: string
  html_url: string
  state: string
  merged_at?: string | null
  draft?: boolean
  base: { ref: string }
  head: { ref: string; sha: string }
  user?: { login: string } | null
  updated_at?: string
  /** Only a single pull request's read has these; GitHub works them out lazily (null until it has). */
  mergeable?: boolean | null
  mergeable_state?: string
  auto_merge?: object | null
}
interface RestReview {
  state: string
  user: { login: string } | null
  submitted_at?: string
}
interface RestCheckRun {
  name: string
  status: string
  conclusion: string | null
  details_url?: string | null
  html_url?: string | null
  started_at?: string | null
}
interface RestStatus {
  context: string
  state: string
  target_url?: string | null
}

/** The latest decisive review per reviewer decides, like GitHub's own summary: any open change request blocks. */
export function reviewDecisionOf(reviews: RestReview[]): string | null {
  const latest = new Map<string, string>()
  for (const review of [...reviews].sort((a, b) => (a.submitted_at ?? '').localeCompare(b.submitted_at ?? ''))) {
    if (!review.user) continue
    if (review.state === 'APPROVED' || review.state === 'CHANGES_REQUESTED') latest.set(review.user.login, review.state)
    else if (review.state === 'DISMISSED') latest.delete(review.user.login)
  }
  const states = [...latest.values()]
  if (states.includes('CHANGES_REQUESTED')) return 'CHANGES_REQUESTED'
  return states.includes('APPROVED') ? 'APPROVED' : null
}

export function toDirectPullRequest(
  pull: RestPull,
  reviews: RestReview[],
  runs: RestCheckRun[],
  statuses: RestStatus[],
): DirectPullRequest {
  return {
    number: pull.number,
    title: pull.title,
    url: pull.html_url,
    state: pull.merged_at ? 'MERGED' : pull.state,
    isDraft: pull.draft === true,
    baseRefName: pull.base.ref,
    headRefName: pull.head.ref,
    headRefOid: pull.head.sha,
    ...(pull.auto_merge === undefined ? {} : { autoMergeRequest: pull.auto_merge }),
    ...(pull.updated_at ? { updatedAt: pull.updated_at } : {}),
    ...(pull.user ? { author: { login: pull.user.login } } : {}),
    ...(pull.mergeable_state === 'dirty' || pull.mergeable === false
      ? { mergeable: 'CONFLICTING' }
      : pull.mergeable === true
        ? { mergeable: 'MERGEABLE' }
        : pull.mergeable === null
          ? { mergeable: 'UNKNOWN' }
          : {}),
    reviewDecision: reviewDecisionOf(reviews),
    statusCheckRollup: [
      ...runs.map((run) => ({
        __typename: 'CheckRun',
        name: run.name,
        status: run.status.toUpperCase(),
        conclusion: run.conclusion?.toUpperCase() ?? null,
        detailsUrl: run.details_url ?? run.html_url ?? undefined,
        startedAt: run.started_at ?? undefined,
      })),
      ...statuses.map((status) => ({
        __typename: 'StatusContext',
        context: status.context,
        state: status.state.toUpperCase(),
        targetUrl: status.target_url ?? undefined,
      })),
    ],
  }
}

export const pullNumber = (url: string) => /\/pull\/(\d+)/.exec(url)?.[1]

/**
 * The pull request behind a URL, or the branch's open (else most recent) one. Null when the branch has none.
 * Checks and reviews are read for the head commit; a failure reading them fails the call rather than reporting a pass.
 */
export async function findPullRequest(
  access: ApiAccess,
  target: { url?: string; branch: string },
  fetchImpl?: ApiFetch,
): Promise<DirectPullRequest | null> {
  const base = `/repos/${access.owner}/${access.repo}`
  const call = <T>(path: string) => apiRequest<T>(access, path, { fetch: fetchImpl })
  let pull: RestPull | undefined
  const number = target.url ? pullNumber(target.url) : undefined
  if (number) pull = await call<RestPull>(`${base}/pulls/${number}`)
  else {
    const head = encodeURIComponent(`${access.owner}:${target.branch}`)
    // One read covers both cases: a branch rarely has more than a few pull requests, so its open one is on this page.
    const found = await call<RestPull[]>(`${base}/pulls?head=${head}&state=all&per_page=30&sort=updated&direction=desc`)
    pull = found.find((candidate) => candidate.state === 'open') ?? found[0]
  }
  if (!pull) return null
  const pages = <T, Item>(path: string, pick: (page: T) => Item[]) =>
    apiPages<T, Item>(access, path, pick, { fetch: fetchImpl }).then((r) => r.items)
  const [reviews, runs, statuses] = await Promise.all([
    pages<RestReview[], RestReview>(`${base}/pulls/${pull.number}/reviews?per_page=100`, (page) => page),
    pages<{ check_runs: RestCheckRun[] }, RestCheckRun>(
      `${base}/commits/${pull.head.sha}/check-runs?per_page=100`,
      (page) => page.check_runs,
    ),
    pages<{ statuses: RestStatus[] }, RestStatus>(
      `${base}/commits/${pull.head.sha}/status?per_page=100`,
      (page) => page.statuses,
    ),
  ])
  return toDirectPullRequest(pull, reviews, runs, statuses)
}

export async function createPull(
  access: ApiAccess,
  input: { title: string; body: string; head: string; base: string; draft: boolean },
  fetchImpl?: ApiFetch,
): Promise<{ url: string; number: number }> {
  const created = await apiRequest<{ html_url: string; number: number }>(
    access,
    `/repos/${access.owner}/${access.repo}/pulls`,
    {
      method: 'POST',
      body: { title: input.title, body: input.body, head: input.head, base: input.base, draft: input.draft },
      fetch: fetchImpl,
    },
  )
  return { url: created.html_url, number: created.number }
}

interface RestIssue {
  number: number
  title: string
  html_url: string
  body?: string | null
  labels?: ({ name?: string } | string)[]
  updated_at?: string
  pull_request?: unknown
  user?: { login: string } | null
}
const labelNames = (labels: RestIssue['labels']) =>
  (labels ?? []).map((label) => (typeof label === 'string' ? label : (label.name ?? ''))).filter(Boolean)

/** Open issues, newest activity first. The issues endpoint also lists pull requests; those are dropped. */
export async function listIssuesDirect(
  access: ApiAccess,
  search: string,
  fetchImpl?: ApiFetch,
): Promise<{
  issues: { number: number; title: string; url: string; labels: string[]; updatedAt: string }[]
  truncated: boolean
}> {
  const text = search.trim()
  // One more than is listed tells whether there are more; the issues endpoint also counts pull requests.
  const count = ISSUE_CHOICES + 1
  const items = text
    ? (
        await apiRequest<{ items: RestIssue[] }>(
          access,
          `/search/issues?q=${encodeURIComponent(`repo:${access.owner}/${access.repo} is:issue is:open ${text}`)}&per_page=${count}`,
          { fetch: fetchImpl },
        )
      ).items
    : await apiRequest<RestIssue[]>(
        access,
        `/repos/${access.owner}/${access.repo}/issues?state=open&per_page=${count}&sort=updated&direction=desc`,
        { fetch: fetchImpl },
      )
  const issues = items
    .filter((issue) => !issue.pull_request)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      url: issue.html_url,
      labels: labelNames(issue.labels),
      updatedAt: issue.updated_at ?? '',
    }))
  return { issues: issues.slice(0, ISSUE_CHOICES), truncated: items.length >= count || issues.length > ISSUE_CHOICES }
}

export async function issueDirect(
  access: ApiAccess,
  number: number,
  fetchImpl?: ApiFetch,
): Promise<{
  number: number
  title: string
  url: string
  body: string
  labels: { name: string }[]
  comments: { author: { login: string } | null; body: string }[]
}> {
  const base = `/repos/${access.owner}/${access.repo}/issues/${number}`
  const [issue, comments] = await Promise.all([
    apiRequest<RestIssue>(access, base, { fetch: fetchImpl }),
    apiRequest<{ user: { login: string } | null; body: string }[]>(access, `${base}/comments?per_page=50`, {
      fetch: fetchImpl,
    }),
  ])
  return {
    number: issue.number,
    title: issue.title,
    url: issue.html_url,
    body: issue.body ?? '',
    labels: labelNames(issue.labels).map((name) => ({ name })),
    comments: comments.map((comment) => ({ author: comment.user, body: comment.body })),
  }
}

const isGraphqlRateLimited = (headers: Headers, errors: readonly { type?: string; message?: string }[]): boolean =>
  headers.get('x-ratelimit-remaining') === '0' ||
  errors.some(
    (error) =>
      error.type === 'RATE_LIMITED' ||
      (typeof error.message === 'string' &&
        /rate limit (already )?exceeded|secondary rate limit|abuse detection mechanism/i.test(error.message)),
  )

/** GraphQL for pull requests and review threads: same document `gh api graphql` runs. */
export async function graphql<T>(
  access: ApiAccess,
  query: string,
  variables: Record<string, unknown>,
  fetchImpl?: ApiFetch,
  options: {
    interactive?: boolean
    /** Takes what was found when only parts of the query failed. */ partial?: boolean
  } = {},
): Promise<T> {
  const response = await send(access, graphqlUrl(access.origin), {
    method: 'POST',
    body: { query, variables },
    fetch: fetchImpl,
    resource: 'graphql',
    interactive: options.interactive,
  })
  const result = (await response.json()) as T & { errors?: { type?: string; message?: string }[] }
  if (result.errors?.length) {
    const detail = redactSecrets(result.errors[0]!.message ?? 'GraphQL request failed.')
    if (isGraphqlRateLimited(response.headers, result.errors)) {
      const limitKey = rateLimitKey(access.origin, access.token)
      const fromHeaders = rateLimitResetOf(429, response.headers, detail)
      const hasHeaderTime =
        (Number.isFinite(Number(response.headers.get('retry-after'))) &&
          Number(response.headers.get('retry-after')) > 0) ||
        (response.headers.get('x-ratelimit-remaining') === '0' &&
          Number.isFinite(Number(response.headers.get('x-ratelimit-reset'))) &&
          Number(response.headers.get('x-ratelimit-reset')) > 0)
      const until =
        hasHeaderTime && fromHeaders ? fromHeaders : Date.now() + fallbackCooldownMs(resourceScope(limitKey, 'graphql'))
      holdForRateLimit(limitKey, until, 'graphql')
      throw new GithubApiError(rateLimitMessage(until), 429, false, until)
    }
    if (options.partial && (result as { data?: unknown }).data) return result
    throw new GithubApiError(detail, 200)
  }
  return result
}

/**
 * An Actions job log. GitHub answers with a redirect to a signed blob URL; that URL is fetched without the token so
 * the credential never leaves its own origin.
 */
export async function jobLog(access: ApiAccess, jobId: string, fetchImpl: ApiFetch = fetch): Promise<string> {
  const first = await fetchImpl(
    `${githubApiBase(access.origin)}/repos/${access.owner}/${access.repo}/actions/jobs/${jobId}/logs`,
    {
      headers: headers(access.token),
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    },
  )
  if (first.status >= 300 && first.status < 400) {
    const location = first.headers.get('location')
    if (!location) throw failure(first.status, '')
    const target = new URL(location)
    if (target.protocol !== 'https:') throw new GithubApiError('The log location was not https.', first.status)
    const second = await fetchImpl(target.toString(), { redirect: 'error', signal: AbortSignal.timeout(30_000) })
    if (!second.ok) throw failure(second.status, '')
    return second.text()
  }
  if (!first.ok) throw failure(first.status, await first.text().catch(() => ''))
  return first.text()
}

interface RestRepository {
  full_name: string
  description: string | null
  private: boolean
  html_url: string
  updated_at: string
}

export async function repositoriesDirect(
  access: Pick<ApiAccess, 'origin' | 'token'>,
  lookup: string | null,
  fetchImpl?: ApiFetch,
): Promise<
  { nameWithOwner: string; description: string | null; isPrivate: boolean; url: string; updatedAt: string }[]
> {
  const full = { ...access, owner: '', repo: '' }
  const items = lookup
    ? [await apiRequest<RestRepository>(full, `/repos/${lookup}`, { fetch: fetchImpl })]
    : (
        await apiPages<RestRepository[], RestRepository>(
          full,
          '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member',
          (page) => page,
          { fetch: fetchImpl, maxPages: 5 },
        )
      ).items
  return items.map((item) => ({
    nameWithOwner: item.full_name,
    description: item.description,
    isPrivate: item.private,
    url: item.html_url,
    updatedAt: item.updated_at,
  }))
}
