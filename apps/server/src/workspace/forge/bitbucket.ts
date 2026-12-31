// Bitbucket Cloud pull requests, build statuses and issues through its REST API (2.0). There is no official CLI, so
// the credential is the one saved in Settings or given in the environment (see bitbucketCredentials.ts). Like the
// other adapters, Git runs with argument arrays only, and the credential is sent only to api.bitbucket.org.
import { reviewAnswers } from '@ramu/shared/pullRequestAnswers'
import { createHash } from 'node:crypto'
import { mapBounded } from '@ramu/shared/mapBounded'
import type { CiJob } from '@ramu/shared/ciOutage'
import type {
  ForgeFeature,
  ForgeProblem,
  BitbucketSummary,
  ForgeServiceAccount,
  ForgeAccessReport,
  ForgeCheck,
  ForgeCheckResult,
  ForgeCheckState,
  ForgeRepositoryAccount,
  ForgeRepositorySummary,
  ForgeStatus,
  IssueChoices,
  MergeMethod,
  MergeOptions,
  MissingReview,
  MergedPullRequest,
  PublishRepositoryInput,
  PullRequestAction,
  PullRequestFile,
  PullRequestList,
  PullRequestSummary,
  PullRequestViewerReview,
  PullRequestThread,
  PullRequestTimelineEvent,
  ReviewCommentDraft,
  ReviewVerdict,
  PullRequestInfo,
  PullRequestReviewDecision,
  PullRequestThreadStatus,
  PullRequestUpdate,
  PullRequestCandidates,
  PullRequestPerson,
} from '@ramu/shared/types'
import { MERGE_WAIT, REVIEW_REFUSED } from '@ramu/shared/mergeWait'
import { ISSUE_CHOICES } from '@ramu/shared/types'
import { unsupportedPullRequestText, unsupportedVerdictText } from '@ramu/shared/pullRequestSupport'
import { parseGitlabRemote } from '@ramu/shared/forgeHosts'
import { redactSecrets } from '@ramu/shared/forgeRemote'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { currentBranch, git, publishedBranch } from '../git'
import { pushRunningHooks } from '../pushHooks'
import {
  FILES_PAGE,
  TIMELINE_LENGTH,
  boundedPatch,
  oneOrNone,
  opening,
  registerForgeAdapter,
  type CiRun,
  type InvolvedPullRequest,
  type ListOptions,
  type OpenedPullRequest,
  type PullRequestCreateInput,
  type PullRequestMarks,
  type PullRequestTarget,
  targetGroups,
  restartEach,
  type RerunReport,
} from './adapter'
import { enrichOpen } from './enrich'
import {
  LIST_PAGE,
  advanceCursor,
  boundaryIso,
  firstCursor,
  type ListCursor,
  type ListState,
} from '@ramu/shared/listPages'
import { ReviewActivityCache } from './reviewActivityCache'
import { checksRollup, withPullRequestWaiting } from '@ramu/shared/pullRequests'
import { ForgeError, throwRefusal, pullRequestDraft, forgetForgeRemote, publishRemoteUrl } from './github'
import { bitbucketPick, savedBitbucketCredentials, type BitbucketCredential } from './bitbucketCredentials'
import { unpickedText, type AccountPick } from './savedAccounts'
import { FAILED_STEPS, failedStepLog, unreadableLog } from './buildLogs'
import {
  attempt,
  forgeProblem,
  missingByProbe,
  problemSentence,
  recentPeople,
  RECENT_PULL_REQUESTS,
  type RecentPerson,
} from './problems'

const API = 'https://api.bitbucket.org/2.0'

export interface BitbucketRepository {
  workspace: string
  slug: string
}

/** `workspace/slug` from a bitbucket.org remote, in any of its HTTPS or SSH forms. */
export function parseBitbucketRemote(url: string): BitbucketRepository | null {
  const parsed = parseGitlabRemote(url)
  if (!parsed || parsed.origin !== 'bitbucket.org') return null
  const parts = parsed.path.split('/')
  return parts.length === 2 ? { workspace: parts[0]!, slug: parts[1]! } : null
}

export async function bitbucketRepositoryOf(cwd: string): Promise<BitbucketRepository | null> {
  const url = await publishRemoteUrl(cwd)
  return url ? parseBitbucketRemote(url) : null
}

type Target = BitbucketCredential & { fetch?: typeof fetch }

function authorization(credential: BitbucketCredential) {
  return credential.email
    ? `Basic ${Buffer.from(`${credential.email}:${credential.token}`).toString('base64')}`
    : `Bearer ${credential.token}`
}

/** One API request. Bounded in time and size; errors never echo the credential or the response body. */
export async function bitbucketApi<T>(
  target: Target,
  path: string,
  init: { method?: string; body?: unknown; text?: boolean; refusal?: boolean } = {},
  redirects = 0,
): Promise<T> {
  const response = await (target.fetch ?? fetch)(`${API}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: authorization(target),
      Accept: init.text ? 'text/plain' : 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    redirect: 'manual',
    signal: AbortSignal.timeout(20_000),
  }).catch(() => {
    throw new ForgeError('Could not reach Bitbucket. Check the network and try again.', null)
  })
  // A pull request's diff answers with a redirect to the commit-range diff. Only one redirect that stays on the API
  // is followed, so the credential never leaves api.bitbucket.org.
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get('location')
    if (!location?.startsWith(`${API}/`) || redirects > 0)
      throw new ForgeError('Bitbucket redirected Ramu away from its API, so the request stopped.', null)
    return bitbucketApi<T>(target, location.slice(API.length), init, redirects + 1)
  }
  if (response.status === 401)
    throw new ForgeError(
      'Bitbucket did not accept this credential. Connect again in Settings → Git with a current API token.',
      'signed-out',
      401,
    )
  if (init.refusal) await throwRefusal(response.clone())
  if (response.status === 403)
    throw new ForgeError(
      'This Bitbucket credential does not have permission for that. Check its scopes.',
      null,
      403,
      refusedScopes(await response.text().catch(() => '')),
    )
  if (response.status === 404)
    throw new ForgeError('Bitbucket could not find that, or this account cannot see it.', null, 404)
  if (!response.ok)
    throw new ForgeError(`Bitbucket answered ${response.status}. Try again in a moment.`, null, response.status)
  const text = await response.text()
  if (text.length > 8 * 1024 * 1024) throw new ForgeError('Bitbucket sent more than Ramu reads at once.', null)
  return (init.text ? text : text ? JSON.parse(text) : null) as T
}

const scopeList = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : null

/**
 * The scopes a refused request needed and the token holds, from the body Bitbucket sends with a 403 for a token that
 * lacks a scope: `{"error": {"detail": {"required": [...], "granted": [...]}}}`. Null for any other refusal.
 */
function refusedScopes(body: string): { required: string[]; granted: string[] | null } | null {
  try {
    const detail = (JSON.parse(body) as { error?: { detail?: { required?: unknown; granted?: unknown } } })?.error
      ?.detail
    const required = scopeList(detail?.required)
    return required?.length ? { required, granted: scopeList(detail?.granted) } : null
  } catch {
    return null
  }
}

interface Access {
  cwd: string
  repo: BitbucketRepository
  credential: Target
}

const signInHint = 'Connect Bitbucket in Settings → Git, or set BITBUCKET_EMAIL and BITBUCKET_API_TOKEN on the host.'

/** The credential a pick found, or a sign-in hint or the choice to make when it found none. */
function pickedCredential(pick: AccountPick<BitbucketCredential>): Target {
  if (pick.kind === 'found') return pick.credential
  if (pick.kind === 'ambiguous')
    throw new ForgeError(unpickedText('Bitbucket', 'bitbucket.org', pick), 'choose-account')
  throw new ForgeError(pick.held ? unpickedText('Bitbucket', 'bitbucket.org', pick) : signInHint, 'signed-out')
}

/** The credential for calls in `cwd`, or outside any checkout: the account its project identity may use. */
const credentialFor = async (cwd?: string) => pickedCredential(await bitbucketPick(cwd ? { cwd } : {}))

async function access(cwd: string): Promise<Access> {
  const repo = await bitbucketRepositoryOf(cwd)
  if (!repo) throw new ForgeError('This repository has no Bitbucket remote.', 'no-remote')
  rememberRepositories([`${repo.workspace}/${repo.slug}`])
  return { cwd, repo, credential: await credentialFor(cwd) }
}

/**
 * The `workspace/slug` of each Bitbucket repository Ramu has worked in since it started: checkouts it read and the
 * repositories its projects and searches name. A token that may not list its workspaces still finds them through these.
 */
const known = new Set<string>()
const KNOWN_LIMIT = 200

function rememberRepositories(names: readonly string[]) {
  for (const name of names) {
    const [workspace, slug] = name.split('/')
    if (!workspace || !slug) continue
    known.delete(name.toLowerCase())
    known.add(name.toLowerCase())
  }
  while (known.size > KNOWN_LIMIT) known.delete(known.values().next().value!)
}

/** Forgets the remembered repositories and refusals, for tests. */
export function forgetBitbucketRepositories(): void {
  known.clear()
  refused.clear()
}

/**
 * Search reads Bitbucket refused because the credential lacks a scope, by credential and path. A token's scopes are
 * fixed when it is made, so the read is not sent again (each background search would only be refused again) until the
 * credential changes; the same refusal stands in for it.
 */
const refused = new Map<string, ForgeError>()
const REFUSED_LIMIT = 500

/** A read for a search that is not sent again once Bitbucket said the credential lacks the scope for it. */
async function searchRead<T>(credential: Target, path: string): Promise<T> {
  const key = `${createHash('sha256').update(authorization(credential)).digest('hex').slice(0, 16)}|${path}`
  const earlier = refused.get(key)
  if (earlier) throw earlier
  try {
    return await bitbucketApi<T>(credential, path)
  } catch (error) {
    const scopes = error instanceof ForgeError && error.status === 403 ? error.scopes : null
    if (scopes && scopes.required.some((scope) => !scopes.granted?.includes(scope))) {
      if (refused.size >= REFUSED_LIMIT) refused.clear()
      refused.set(key, error as ForgeError)
    }
    throw error
  }
}

/** How many workspaces one search reads at most, so an account in dozens of them stays a handful of requests. */
const WORKSPACE_LIMIT = 10

/**
 * A failed read in a search across workspaces, as a problem to show. A 404 from an address Ramu builds itself means
 * Bitbucket removed or moved it: that is Ramu's bug, so it is logged loudly, and still offered again rather than taken
 * for an empty answer.
 */
function searchProblem(problems: ForgeProblem[], what: ForgeFeature, path: string, error: unknown) {
  if (error instanceof ForgeError && error.status === 404)
    console.error(`Bitbucket answered 404 for ${path.replace(/\?.*$/, '')}; Ramu's request needs updating.`)
  problems.push(forgeProblem('bitbucket', what, error))
}

/**
 * The workspaces a search reads: the account's own when the token may list them, then those of the repositories Ramu
 * knows. A token without `read:workspace:bitbucket` is still searched in the workspaces of the repositories in use, and
 * says what it lacks.
 */
async function searchWorkspaces(credential: Target, problems: ForgeProblem[]): Promise<string[]> {
  const path = '/user/workspaces?pagelen=100'
  const own = await searchRead<{ values?: { workspace?: { slug?: string } }[] }>(credential, path).then(
    (page) => (page.values ?? []).flatMap((entry) => (entry.workspace?.slug ? [entry.workspace.slug] : [])),
    (error: unknown) => {
      searchProblem(problems, 'repositories', path, error)
      return []
    },
  )
  const remembered = [...known].reverse().map((name) => name.split('/')[0]!)
  const seen = new Set<string>()
  return [...own, ...remembered]
    .filter((workspace) => !seen.has(workspace.toLowerCase()) && seen.add(workspace.toLowerCase()))
    .slice(0, WORKSPACE_LIMIT)
}

const q = (value: string) => encodeURIComponent(value)
const repoApi = <T>(
  a: Access,
  path = '',
  init?: { method?: string; body?: unknown; text?: boolean; refusal?: boolean },
) => bitbucketApi<T>(a.credential, `/repositories/${q(a.repo.workspace)}/${q(a.repo.slug)}${path}`, init)

interface RawPullRequest {
  author?: RawUser | null
  id: number
  title: string
  state: 'OPEN' | 'MERGED' | 'DECLINED' | 'SUPERSEDED'
  draft?: boolean
  source: { branch: { name: string }; commit?: { hash?: string } }
  destination: { branch: { name: string }; commit?: { hash?: string } }
  links: { html: { href: string } }
  participants?: { role: string; approved?: boolean; state?: string | null }[]
}

interface RawStatus {
  key: string
  name?: string
  state: 'SUCCESSFUL' | 'FAILED' | 'INPROGRESS' | 'STOPPED'
  url?: string
}

export function statusState(state: RawStatus['state']): ForgeCheckState {
  if (state === 'SUCCESSFUL') return 'success'
  if (state === 'FAILED') return 'failure'
  if (state === 'STOPPED') return 'skipped'
  return 'pending'
}

export const noVerdictChecks = async (_cwd: string, checks: ForgeCheck[]) =>
  checks.filter((check) => check.cancelled).map((check) => ({ check, why: 'cancelled' as const }))

export function parseStatuses(statuses: RawStatus[]): ForgeCheck[] {
  return statuses
    .map((status) => ({
      name: status.name || status.key,
      state: statusState(status.state),
      url: status.url ?? null,
      ...(status.state === 'STOPPED' ? { cancelled: true } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function reviewDecision(participants: RawPullRequest['participants']): PullRequestReviewDecision {
  const reviewers = (participants ?? []).filter((participant) => participant.role === 'REVIEWER')
  if (reviewers.some((reviewer) => reviewer.state === 'changes_requested')) return 'changes-requested'
  if (reviewers.some((reviewer) => reviewer.approved)) return 'approved'
  return reviewers.length ? 'review-required' : null
}

export function parsePullRequest(raw: RawPullRequest, checks: ForgeCheck[]): PullRequestInfo {
  return {
    number: raw.id,
    title: raw.title,
    url: raw.links.html.href,
    state: raw.state === 'MERGED' ? 'merged' : raw.state === 'OPEN' ? 'open' : 'closed',
    draft: Boolean(raw.draft),
    baseBranch: raw.destination.branch.name,
    headBranch: raw.source.branch.name,
    ...(raw.source.commit?.hash ? { headCommit: raw.source.commit.hash } : {}),
    ...(userName(raw.author) ? { author: userName(raw.author) } : {}),
    reviewDecision: reviewDecision(raw.participants),
    checks,
  }
}

/** The pull request `url` names, or the newest one for the checked-out branch. */
async function findPullRequest(a: Access, url?: string): Promise<RawPullRequest | null> {
  const id = url ? /\/pull-requests\/(\d+)/.exec(url)?.[1] : undefined
  if (id) return repoApi<RawPullRequest>(a, `/pullrequests/${id}`)
  const local = await currentBranch(a.cwd)
  if (!local) return null
  const branch = await publishedBranch(a.cwd, local)
  const query = q(`source.branch.name="${branch.replaceAll('"', '\\"')}"`)
  const states = ['OPEN', 'MERGED', 'DECLINED'].map((state) => `state=${state}`).join('&')
  const page = await repoApi<{ values: RawPullRequest[] }>(
    a,
    `/pullrequests?q=${query}&${states}&sort=-updated_on&pagelen=1`,
  )
  return page.values[0] ?? null
}

const checksOf = async (a: Access, id: number) =>
  parseStatuses((await repoApi<{ values: RawStatus[] }>(a, `/pullrequests/${id}/statuses?pagelen=100`)).values)

export async function pullRequestStatus(cwd: string, url?: string): Promise<ForgeStatus> {
  let a: Access
  try {
    a = await access(cwd)
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, service: 'bitbucket', pullRequest: null }
    throw error
  }
  const raw = await findPullRequest(a, url)
  if (!raw) return { availability: 'ready', service: 'bitbucket', pullRequest: null }
  const problems: ForgeProblem[] = []
  const checks = (await attempt(problems, 'bitbucket', 'checks', () => checksOf(a, raw.id))) ?? []
  return {
    availability: 'ready',
    service: 'bitbucket',
    pullRequest: { ...parsePullRequest(raw, checks), ...(problems.length ? { problems } : {}) },
  }
}

const MARKS_TOGETHER = 25
const MARK_FIELDS = [
  'id',
  'state',
  'draft',
  'title',
  'updated_on',
  'source.commit.hash',
  'source.branch.name',
  'destination.branch.name',
  'participants.role',
  'participants.approved',
  'participants.state',
]

/** Bitbucket's marks: one list request for each repository. Build statuses change without the pull request changing. */
export async function pullRequestMarks(targets: PullRequestTarget[]): Promise<PullRequestMarks> {
  const marks: PullRequestMarks = new Map()
  const found: { target: PullRequestTarget; access: Access; id: number }[] = []
  for (const target of targets) {
    const a = await access(target.cwd).catch(() => null)
    const id = Number(/\/pull-requests\/(\d+)/.exec(target.url)?.[1])
    if (a && id) found.push({ target, access: a, id })
  }
  const groups = targetGroups(
    found,
    (a) => [a.credential.email, a.credential.token, a.repo.workspace, a.repo.slug].join('\0'),
    MARKS_TOGETHER,
  )
  const states = ['OPEN', 'MERGED', 'DECLINED', 'SUPERSEDED'].map((state) => `state=${state}`).join('&')
  const fields = q(MARK_FIELDS.map((field) => `values.${field}`).join(','))
  await Promise.all(
    groups.map(async ({ access: a, targets: own }) => {
      const query = q(`(${[...own.keys()].map((id) => `id=${id}`).join(' OR ')})`)
      const page = await repoApi<{ values?: { id: number }[] }>(
        a,
        `/pullrequests?q=${query}&${states}&pagelen=50&fields=${fields}`,
      ).catch(() => null)
      for (const value of page?.values ?? [])
        for (const target of own.get(value.id) ?? []) marks.set(target, { mark: JSON.stringify(value), checks: false })
    }),
  )
  return marks
}

interface CreatedPull {
  id: number
  links: { html: { href: string } }
}
const openedPull = (raw: CreatedPull): OpenedPullRequest => ({ url: raw.links.html.href, number: raw.id })

/** The open pull request from `branch` into `base`, or null. */
export async function findOpenPullRequest(
  cwd: string,
  branch: string,
  base: string,
): Promise<OpenedPullRequest | null> {
  const quoted = (value: string) => `"${value.replace(/["\\]/g, '\\$&')}"`
  const q = `source.branch.name=${quoted(branch)} AND destination.branch.name=${quoted(base)} AND state="OPEN"`
  const found = await repoApi<{ values: CreatedPull[] }>(await access(cwd), `/pullrequests?q=${encodeURIComponent(q)}`)
  return found.values[0] ? openedPull(found.values[0]) : null
}

export async function createPullRequest(cwd: string, input: PullRequestCreateInput): Promise<OpenedPullRequest> {
  const branch = input.sourceBranch ?? (await currentBranch(cwd))
  if (!branch) throw new Error('Switch to a branch before opening a pull request.')
  const a = await access(cwd)
  try {
    return openedPull(
      await repoApi<CreatedPull>(a, '/pullrequests', {
        method: 'POST',
        body: {
          title: input.title,
          description: input.body,
          source: { branch: { name: branch } },
          destination: { branch: { name: input.base } },
          ...(input.draft ? { draft: true } : {}),
        },
      }),
    )
  } catch (error) {
    // A lost reply does not say whether it was created; look before reporting, so a retry never opens a duplicate.
    const existing = await findOpenPullRequest(cwd, branch, input.base).catch(() => null)
    if (existing) return existing
    throw error
  }
}

/** The build number of a Bitbucket Pipelines result, from the link its build status carries. */
export function pipelineNumber(url: string | null): number | null {
  const match = url ? /bitbucket\.org\/[^/]+\/[^/]+\/pipelines\/results\/(\d+)/.exec(url) : null
  return match ? Number(match[1]) : null
}

/**
 * A step log. Bitbucket answers with a redirect to its log storage; that request goes without the credential, which
 * is only ever sent to api.bitbucket.org.
 */
async function stepLog(target: Target, path: string): Promise<string> {
  const headers = { Authorization: authorization(target) }
  const first = await (target.fetch ?? fetch)(`${API}${path}`, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(20_000),
  })
  let response = first
  if (first.status >= 300 && first.status < 400) {
    const location = first.headers.get('location')
    if (!location?.startsWith('https://')) return ''
    response = await (target.fetch ?? fetch)(location, { redirect: 'error', signal: AbortSignal.timeout(20_000) })
  }
  if (!response.ok)
    throw new ForgeError(`Bitbucket answered ${response.status} for a step's log.`, null, response.status)
  if (Number(response.headers.get('content-length') ?? 0) > 32 * 1024 * 1024) return ''
  return response.text()
}

interface RawPipeline {
  uuid: string
  build_number?: number
  state?: { name?: string; result?: { name?: string } }
  target?: { ref_name?: string; commit?: { hash?: string } }
  created_on?: string
  completed_on?: string | null
}

interface RawStep {
  uuid: string
  name?: string
  state?: { name?: string; result?: { name?: string } }
  started_on?: string | null
}

/**
 * Bitbucket's results in GitHub's words. `ERROR` is a pipeline Bitbucket could not run (its own trouble or a broken
 * configuration), read like GitHub's startup failure; `NOT_RUN` is a step left out.
 */
const BITBUCKET_RESULTS: Record<string, string> = {
  SUCCESSFUL: 'success',
  FAILED: 'failure',
  ERROR: 'startup_failure',
  STOPPED: 'cancelled',
  EXPIRED: 'timed_out',
  NOT_RUN: 'skipped',
}
const bitbucketStatus = (state: RawStep['state']): CiJob['status'] =>
  state?.name === 'COMPLETED'
    ? 'completed'
    : state?.name === 'IN_PROGRESS' || state?.name === 'RUNNING'
      ? 'running'
      : 'queued'
const bitbucketConclusion = (state: RawStep['state']) =>
  bitbucketStatus(state) === 'completed'
    ? (BITBUCKET_RESULTS[state?.result?.name ?? ''] ?? state?.result?.name?.toLowerCase() ?? null)
    : null

/** A pipeline step in the shape every host's jobs are read in; a step no runner started has no start time. */
export function bitbucketCiJob(step: RawStep, queuedAt: number | null): CiJob {
  return {
    name: step.name ?? 'Step',
    status: bitbucketStatus(step.state),
    conclusion: bitbucketConclusion(step.state),
    started: !!step.started_on,
    queuedAt,
  }
}

/** A pipeline in the shape every host's runs are read in; `jobs` are read only for one that did not pass. */
export function bitbucketCiRun(
  repo: { workspace: string; slug: string },
  pipeline: RawPipeline,
  jobs: CiJob[] = [],
): CiRun {
  const status = bitbucketStatus(pipeline.state)
  const number = pipeline.build_number
  return {
    // The build number names the run in links and in the log reader.
    id: number !== undefined ? String(number) : pipeline.uuid,
    name: number !== undefined ? `Pipeline #${number}` : 'Pipeline',
    sha: pipeline.target?.commit?.hash ?? '',
    url:
      number !== undefined ? `https://bitbucket.org/${repo.workspace}/${repo.slug}/pipelines/results/${number}` : null,
    status,
    conclusion: bitbucketConclusion(pipeline.state),
    at:
      Date.parse((status === 'completed' ? pipeline.completed_on : pipeline.created_on) ?? pipeline.created_on ?? '') ||
      0,
    jobs,
  }
}

/** The newest pipelines on a branch, with the steps of each one that did not pass. */
export async function branchCiRuns(cwd: string, branch: string): Promise<CiRun[]> {
  const a = await access(cwd)
  const page = await repoApi<{ values?: RawPipeline[] }>(
    a,
    `/pipelines/?sort=-created_on&pagelen=10&target.ref_name=${q(branch)}`,
  )
  const runs: CiRun[] = []
  // The filter is the service's; a pipeline on another branch is still left out here.
  for (const pipeline of (page.values ?? []).filter((entry) => entry.target?.ref_name === branch).slice(0, 10)) {
    const conclusion = bitbucketConclusion(pipeline.state)
    const failed = conclusion !== null && conclusion !== 'success' && conclusion !== 'skipped'
    const queuedAt = Date.parse(pipeline.created_on ?? '') || null
    const steps = failed
      ? ((await repoApi<{ values?: RawStep[] }>(a, `/pipelines/${q(pipeline.uuid)}/steps/?pagelen=100`)).values ?? [])
      : []
    runs.push(
      bitbucketCiRun(
        a.repo,
        pipeline,
        steps.map((step) => bitbucketCiJob(step, queuedAt)),
      ),
    )
  }
  return runs
}

/** The end of each failed step's log in one pipeline, through the same reader a failing pull request uses. */
export async function ciRunLogs(cwd: string, run: CiRun): Promise<string[]> {
  if (!/^\d+$/.test(run.id)) return []
  return pipelineLogs(await access(cwd), Number(run.id))
}

/** The end of each failed step's log for one pipeline run, so the thread starts from the error. */
async function pipelineLogs(a: Access, number: number): Promise<string[]> {
  const pipeline = await repoApi<RawPipeline>(a, `/pipelines/${number}`).catch(async () => {
    const recent = await repoApi<{ values: RawPipeline[] }>(a, '/pipelines/?sort=-created_on&pagelen=50')
    const found = recent.values.find((entry) => entry.build_number === number)
    if (!found) throw new Error('Pipeline not found.')
    return found
  })
  const steps = await repoApi<{ values: RawStep[] }>(a, `/pipelines/${q(pipeline.uuid)}/steps/?pagelen=100`)
  const failed = steps.values.filter((step) => step.state?.result?.name === 'FAILED').slice(0, FAILED_STEPS)
  const logs: string[] = []
  for (const step of failed) {
    const title = `${step.name ?? 'Step'} (pipeline #${number})`
    const block = await stepLog(
      a.credential,
      `/repositories/${q(a.repo.workspace)}/${q(a.repo.slug)}/pipelines/${q(pipeline.uuid)}/steps/${q(step.uuid)}/log`,
    ).then(
      (text) => failedStepLog(title, text),
      (error: unknown) => unreadableLog(title, problemSentence(forgeProblem('bitbucket', 'check-logs', error))),
    )
    if (block) logs.push(block)
  }
  return logs
}

export async function checksFeedback(cwd: string, url?: string): Promise<string> {
  const a = await access(cwd)
  const raw = await findPullRequest(a, url)
  if (!raw) throw new Error('This branch has no pull request.')
  const pr = parsePullRequest(raw, await checksOf(a, raw.id))
  const failed = pr.checks.filter((check) => check.state === 'failure')
  if (!failed.length) throw new Error('No failing builds.')
  const pipelines = [...new Set(failed.map((check) => pipelineNumber(check.url)).filter((n) => n !== null))]
  const logs = (
    await Promise.all(
      pipelines
        .slice(0, FAILED_STEPS)
        .map((n) =>
          pipelineLogs(a, n).catch((error: unknown) => [
            unreadableLog(`Pipeline #${n}`, problemSentence(forgeProblem('bitbucket', 'check-logs', error))),
          ]),
        ),
    )
  ).flat()
  return redactSecrets(
    [
      `Fix the failing builds on pull request #${pr.number} (${pr.title}). Reproduce each one locally:`,
      '',
      ...failed.map((check) => `- ${check.name}${check.url ? ` (${check.url})` : ''}`),
      ...(logs.length ? ['', 'End of the failed steps’ logs:', '', ...logs] : []),
    ].join('\n'),
  )
}

interface RawIssue {
  id: number
  title: string
  links: { html: { href: string } }
  updated_on?: string
  kind?: string
  content?: { raw?: string }
}

export async function listIssues(cwd: string, search: string): Promise<IssueChoices> {
  const a = await access(cwd)
  const text = search.trim().replaceAll('"', '\\"')
  const query = q(`(state="new" OR state="open")${text ? ` AND title~"${text}"` : ''}`)
  // A repository with its issue tracker turned off answers 404: no issues, not a failure.
  const page = await repoApi<{ values: RawIssue[]; next?: string }>(
    a,
    `/issues?q=${query}&sort=-updated_on&pagelen=${ISSUE_CHOICES}`,
  ).catch((error) => {
    if (error instanceof ForgeError && /could not find/.test(error.message)) return { values: [] as RawIssue[] }
    throw error
  })
  return {
    issues: page.values.map((issue) => ({
      number: issue.id,
      title: issue.title,
      url: issue.links.html.href,
      labels: issue.kind ? [issue.kind] : [],
      updatedAt: issue.updated_on ? Date.parse(issue.updated_on) : 0,
    })),
    truncated: 'next' in page && !!page.next,
  }
}

export async function issueDetails(cwd: string, number: number) {
  const a = await access(cwd)
  const issue = await repoApi<RawIssue>(a, `/issues/${number}`)
  const body = (issue.content?.raw ?? '').trim().slice(0, 20_000)
  const url = issue.links.html.href
  return {
    title: issue.title,
    url,
    prompt: redactSecrets(`Work on Bitbucket issue #${issue.id}: ${issue.title}\n${url}${body ? `\n\n${body}` : ''}`),
  }
}

interface RawRepository {
  full_name: string
  description?: string
  is_private: boolean
  updated_on?: string
  links: { clone?: { name: string; href: string }[] }
}

export function parseRepositories(raw: RawRepository[]): ForgeRepositorySummary[] {
  return raw.flatMap((repo) => {
    const https = repo.links.clone?.find((link) => link.name === 'https')?.href
    if (!https?.startsWith('https://')) return []
    // Bitbucket puts the account name in the clone address; Ramu never stores credentials in a remote.
    const url = new URL(https)
    url.username = ''
    url.password = ''
    return [
      {
        fullName: repo.full_name,
        description: repo.description || null,
        private: repo.is_private,
        cloneUrl: url.toString(),
        updatedAt: repo.updated_on ? Date.parse(repo.updated_on) : 0,
      },
    ]
  })
}

/**
 * Repositories to clone, newest first, from each workspace the account can be searched in. Bitbucket lists
 * repositories per workspace only, so the workspaces come from the account where the token may list them, else from the
 * repositories Ramu knows. Throws when no workspace could be read, naming what the token lacks.
 */
export async function searchRepositories(search: string, cwd?: string): Promise<ForgeRepositorySummary[]> {
  const credential = await credentialFor(cwd)
  if (cwd)
    await bitbucketRepositoryOf(cwd).then((repo) => repo && rememberRepositories([`${repo.workspace}/${repo.slug}`]))
  const text = search.trim().replaceAll('"', '\\"')
  const query = text ? `&q=${q(`name~"${text}"`)}` : ''
  const problems: ForgeProblem[] = []
  const workspaces = await searchWorkspaces(credential, problems)
  const pages = await Promise.all(
    workspaces.map((workspace) => {
      const path = `/repositories/${q(workspace)}?role=member&sort=-updated_on&pagelen=30${query}`
      return searchRead<{ values?: RawRepository[] }>(credential, path).then(
        (page) => page.values ?? [],
        (error: unknown) => {
          searchProblem(problems, 'repositories', path, error)
          return null
        },
      )
    }),
  )
  const found = pages.flatMap((page) => page ?? [])
  if (!found.length && problems.length) throw new ForgeError(problemSentence(problems[0]!), null)
  return parseRepositories(found)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 30)
}

export async function publishRepository(cwd: string, input: PublishRepositoryInput): Promise<void> {
  const remotes = (await git(cwd, ['remote'])).trim().split('\n').filter(Boolean)
  if (remotes.includes('origin')) throw new Error('This repository already has an origin remote.')
  const credential = await credentialFor(cwd)
  const [workspace, name] = input.name.split('/')
  if (!workspace || !name) throw new Error('Name a Bitbucket repository as workspace/name.')
  const slug = name.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-')
  const repo = await bitbucketApi<RawRepository>(credential, `/repositories/${q(workspace)}/${q(slug)}`, {
    method: 'PUT',
    body: { scm: 'git', is_private: input.visibility !== 'public', name },
  })
  const [clone] = parseRepositories([repo])
  if (!clone) throw new Error('Bitbucket created the repository without an HTTPS address.')
  await git(cwd, ['remote', 'add', 'origin', clone.cloneUrl])
  forgetForgeRemote(cwd)
  await pushRunningHooks(cwd, () => git(cwd, ['push', '-u', 'origin', 'HEAD']))
}

async function whoAmI(credential: Target): Promise<string | null> {
  return bitbucketApi<{ username?: string; nickname?: string; display_name?: string }>(credential, '/user')
    .then((user) => user.username ?? user.nickname ?? user.display_name ?? null)
    .catch(() => null)
}

export async function repositoryAccount(cwd: string): Promise<ForgeRepositoryAccount> {
  const repo = await bitbucketRepositoryOf(cwd)
  if (!repo) return { origin: null, login: null, source: 'none', ambiguous: false }
  const pick = await bitbucketPick({ cwd })
  if (pick.kind !== 'found')
    return { origin: 'bitbucket.org', login: null, source: 'none', ambiguous: pick.kind === 'ambiguous' }
  return { origin: 'bitbucket.org', login: await whoAmI(pick.credential), source: 'saved', ambiguous: false }
}

const unknown = (detail: string | null = null): ForgeCheckResult => ({ state: 'unknown', detail })

export async function checkAccess(cwd: string): Promise<ForgeAccessReport> {
  const checkedAt = Date.now()
  const repo = await bitbucketRepositoryOf(cwd)
  const none = { source: 'none' as const, login: null, connectionId: null, ambiguous: false }
  if (!repo)
    return {
      origin: null,
      account: none,
      api: { read: unknown('This repository has no Bitbucket remote.'), write: unknown() },
      transport: unknown(),
      checkedAt,
    }
  const transport = await git(cwd, ['ls-remote', '--exit-code', '--heads', 'origin'])
    .then((): ForgeCheckResult => ({ state: 'ok', detail: null }))
    .catch((): ForgeCheckResult => ({
      state: 'failed',
      detail: 'Git could not reach the remote with this host’s Git credentials.',
    }))
  const pick = await bitbucketPick({ cwd })
  if (pick.kind !== 'found')
    return {
      origin: 'bitbucket.org',
      account: { ...none, ambiguous: pick.kind === 'ambiguous' },
      api: {
        read: unknown(
          pick.kind === 'none' && !pick.held ? signInHint : unpickedText('Bitbucket', 'bitbucket.org', pick),
        ),
        write: unknown(),
      },
      transport,
      checkedAt,
    }
  const credential = pick.credential
  const account = { source: 'saved' as const, login: await whoAmI(credential), connectionId: null, ambiguous: false }
  const a = { cwd, repo, credential }
  try {
    await repoApi(a)
  } catch (error) {
    return {
      origin: 'bitbucket.org',
      account,
      api: { read: { state: 'failed', detail: (error as Error).message }, write: unknown() },
      transport,
      checkedAt,
    }
  }
  const full = `${repo.workspace}/${repo.slug}`
  const permission = await bitbucketApi<{ values: { permission: string }[] }>(
    credential,
    `/user/permissions/repositories?q=${q(`repository.full_name="${full}"`)}`,
  )
    .then((page) => page.values[0]?.permission ?? null)
    .catch(() => null)
  return {
    origin: 'bitbucket.org',
    account,
    api: {
      read: { state: 'ok', detail: null },
      write:
        permission === null
          ? unknown('Bitbucket did not say whether this account can write here.')
          : permission === 'read'
            ? { state: 'denied', detail: 'This account can read but not push or open pull requests here.' }
            : { state: 'ok', detail: null },
    },
    transport,
    checkedAt,
  }
}

/** Who a credential belongs to, or why Bitbucket refused it. */
async function checked(
  credential: Target,
): Promise<Pick<ForgeServiceAccount, 'login' | 'state' | 'error' | 'missingScopes'>> {
  try {
    const user = await bitbucketApi<{ uuid?: string; username?: string; nickname?: string; display_name?: string }>(
      credential,
      '/user',
    )
    const missing = await bitbucketMissingScopes(credential, user.uuid)
    return {
      login: user.username ?? user.nickname ?? user.display_name ?? null,
      state: 'ok',
      ...(missing.length ? { missingScopes: missing } : {}),
    }
  } catch (error) {
    return { login: null, state: 'failed', error: redactSecrets((error as Error).message) }
  }
}

/**
 * The scopes a Bitbucket API token lacks among those one small read can show: workspaces, then repositories and pull
 * requests in the first workspace it can see. A refusal names what it needed and what the token holds, so a refused
 * workspace read tells every missing scope. Pipelines can only be read in a repository, so a missing pipeline scope
 * shows where checks are read.
 */
async function bitbucketMissingScopes(credential: Target, uuid: string | undefined): Promise<string[]> {
  const workspaces = await bitbucketApi<{ values?: { workspace?: { slug?: string } }[] }>(
    credential,
    '/user/workspaces?pagelen=1',
  ).then(
    (page) => ({ page }),
    (error: unknown) => ({ error }),
  )
  if ('error' in workspaces)
    return missingByProbe('bitbucket', [
      { scope: 'read:workspace:bitbucket', read: () => Promise.reject(workspaces.error) },
    ])
  const workspace = workspaces.page.values?.[0]?.workspace?.slug
  if (!workspace) return []
  return missingByProbe('bitbucket', [
    {
      scope: 'read:repository:bitbucket',
      read: () => bitbucketApi(credential, `/repositories/${q(workspace)}?pagelen=1`),
    },
    ...(uuid
      ? [
          {
            scope: 'read:pullrequest:bitbucket',
            read: () => bitbucketApi(credential, `/workspaces/${q(workspace)}/pullrequests/${q(uuid)}?pagelen=1`),
          },
        ]
      : []),
  ])
}

/**
 * What Settings shows: each saved account and, when asked to check, whose it is. The top-level fields describe the
 * first saved account, else the environment's credential, as single-account clients read them.
 */
export async function bitbucketSummary(
  check: boolean,
  saved: { list(): ForgeServiceAccount[]; recordLogin(id: string, login: string): void },
  env: NodeJS.ProcessEnv = process.env,
): Promise<BitbucketSummary> {
  const credentials = await savedBitbucketCredentials()
  const accounts = await Promise.all(
    saved.list().map(async (account): Promise<ForgeServiceAccount> => {
      const credential = credentials.find((entry) => entry.id === account.id)
      if (!check || !credential) return account
      const result = await checked(credential)
      if (result.login) saved.recordLogin(account.id, result.login)
      return { ...account, ...result, login: result.login ?? account.login }
    }),
  )
  const first = accounts[0]
  if (first)
    return {
      source: 'saved',
      email: first.name,
      login: first.login,
      state: first.state,
      ...(first.error ? { error: first.error } : {}),
      ...(first.missingScopes ? { missingScopes: first.missingScopes } : {}),
      saved: accounts,
    }
  const pick = await bitbucketPick({ env })
  if (pick.kind !== 'found') return { source: null, email: null, login: null, state: 'unchecked', saved: [] }
  const base = { source: pick.source, email: pick.credential.email ?? null, saved: [] }
  if (!check) return { ...base, login: null, state: 'unchecked' }
  return { ...base, ...(await checked(pick.credential)) }
}

// ---- Pull request lists, actions and review threads ----

interface RawUser {
  uuid?: string
  account_id?: string
  username?: string
  nickname?: string
  display_name?: string
  /** `app_user` for apps and bots. */
  type?: string
  links?: { avatar?: { href?: string } }
}

const userName = (user: RawUser | null | undefined) => user?.username ?? user?.nickname ?? user?.display_name ?? null

interface RawListPullRequest extends RawPullRequest {
  author?: RawUser | null
  reviewers?: RawUser[]
  participants?: (NonNullable<RawPullRequest['participants']>[number] & {
    user?: RawUser
    participated_on?: string | null
  })[]
  updated_on?: string
  close_source_branch?: boolean
  description?: string
  source: RawPullRequest['source'] & { repository?: { full_name?: string } }
  destination: RawPullRequest['destination'] & {
    repository?: { full_name?: string }
    branch: { name: string; merge_strategies?: string[] }
  }
}

const isFork = (raw: RawListPullRequest) =>
  !!raw.source.repository?.full_name && raw.source.repository.full_name !== raw.destination.repository?.full_name

/** Whether a pull request conflicts, as Bitbucket last said for the two commits named beside it. */
const conflictsRead = new Map<string, { commits: string; conflicts: boolean }>()
const CONFLICTS_KEPT = 500
/** The commits an answer about conflicts is for: a push to either branch asks again. */
const conflictCommits = ({ source, destination }: RawPullRequest) =>
  source.commit?.hash && destination.commit?.hash ? `${source.commit.hash}..${destination.commit.hash}` : null

/** What is already known of a pull request's conflicts; undefined when nothing was read for its commits. */
const knownConflicts = (raw: RawPullRequest) => {
  const known = conflictsRead.get(raw.links.html.href)
  return known && known.commits === conflictCommits(raw) ? known.conflicts : undefined
}

/** One pull request as a list row. Bitbucket's list carries no build status, and conflicts only once they were read. */
export function parseListPullRequest(raw: RawListPullRequest, viewer: RawUser | null): PullRequestSummary {
  const reviewers = raw.reviewers ?? []
  const same = (user: RawUser | null | undefined) => !!viewer?.uuid && user?.uuid === viewer.uuid
  const verdicts = (raw.participants ?? []).filter((entry) => entry.role === 'REVIEWER')
  const named = (entries: typeof verdicts) =>
    entries.map((entry) => userName(entry.user)).filter((name): name is string => !!name)
  // Bitbucket keeps each participant's approval or change request until they take it back or a push resets it, so
  // the one on record is current.
  const own = (raw.participants ?? []).find((entry) => same(entry.user))
  const ownVerdict = own?.approved
    ? ('approve' as const)
    : own?.state === 'changes_requested'
      ? ('request-changes' as const)
      : null
  const changesRequestedAt = Math.max(
    0,
    ...verdicts
      .filter((entry) => entry.state === 'changes_requested')
      .map((entry) => Date.parse(entry.participated_on ?? '') || 0),
  )
  // Bitbucket's list says who approved and who asked for changes, not how many approvals a branch needs.
  return withPullRequestWaiting({
    ...parsePullRequest(raw, []),
    author: userName(raw.author),
    ...(raw.author?.links?.avatar?.href ? { authorAvatarUrl: raw.author.links.avatar.href } : {}),
    fork: isFork(raw),
    checks: null,
    mergeable: raw.state === 'OPEN' && knownConflicts(raw) ? 'conflicts' : 'unknown',
    openThreads: null,
    requestedReviewers: reviewers.map(userName).filter((name): name is string => !!name),
    ...(raw.participants
      ? {
          approvedBy: named(verdicts.filter((entry) => entry.approved)),
          changesRequestedBy: named(verdicts.filter((entry) => entry.state === 'changes_requested')),
        }
      : {}),
    ...(changesRequestedAt ? { changesRequestedAt } : {}),
    ...(ownVerdict ? { viewerReview: { verdict: ownVerdict, current: true } } : {}),
    group: same(raw.author) ? 'mine' : reviewers.some(same) ? 'review' : 'other',
    updatedAt: raw.updated_on ? Date.parse(raw.updated_on) || 0 : 0,
  })
}

const viewerOf = (a: Access) => bitbucketApi<RawUser>(a.credential, '/user').catch(() => null)

// The list leaves reviewers and participants out unless asked for.
const LIST_FIELDS = `fields=${q('+values.participants,+values.reviewers')}`

const bitbucketActivityCache = new ReviewActivityCache<RawActivity[]>(5 * 60_000)
const bitbucketCommentsCache = new ReviewActivityCache<RawComment[]>(5 * 60_000)

/** Drops cached Bitbucket post-review activity reads, for tests or after local writes. */
export const forgetBitbucketActivityCache = () => {
  bitbucketActivityCache.forget()
  bitbucketCommentsCache.forget()
}

/**
 * Extracts the person's latest review time and post-review commits, replies and re-requests from a Bitbucket pull
 * request's activity feed and comments. `activity` is in Bitbucket's newest-first order.
 */
export function bitbucketViewerReview(
  raw: Pick<RawListPullRequest, 'participants' | 'source' | 'updated_on'>,
  viewer: RawUser | null,
  activity: RawActivity[],
  comments: RawComment[] = [],
): PullRequestViewerReview | undefined {
  if (!viewer?.uuid) return undefined
  const same = (user: RawUser | null | undefined) => !!user?.uuid && user.uuid === viewer.uuid
  const own = (raw.participants ?? []).find((entry) => same(entry.user))
  const ownVerdict: ReviewVerdict | null = own?.approved
    ? 'approve'
    : own?.state === 'changes_requested'
      ? 'request-changes'
      : null
  const oldestFirst = [...activity].reverse()
  let latestReviewAt = 0
  let activityVerdict: ReviewVerdict | null = null
  let latestCommentAt = 0
  let latestCommitAt = 0
  let reRequestedAt = 0
  let head: string | undefined
  for (const entry of oldestFirst) {
    if (entry.approval && same(entry.approval.user)) {
      const at = activityTime(entry.approval.date)
      if (at >= latestReviewAt) {
        latestReviewAt = at
        activityVerdict = 'approve'
      }
    }
    if (entry.changes_request && same(entry.changes_request.user)) {
      const at = activityTime(entry.changes_request.date)
      if (at >= latestReviewAt) {
        latestReviewAt = at
        activityVerdict = 'request-changes'
      }
    }
    if (entry.comment && !entry.comment.deleted && !entry.comment.pending && same(entry.comment.user)) {
      const at = activityTime(entry.comment.created_on)
      if (at > latestCommentAt) latestCommentAt = at
    }
    if (entry.update) {
      const at = activityTime(entry.update.date)
      const hash = entry.update.source?.commit?.hash
      if (head && hash && hash !== head && at > latestCommitAt) latestCommitAt = at
      if (hash) head = hash
      if (entry.update.changes?.reviewers?.added?.some(same) && at > reRequestedAt) reRequestedAt = at
    }
  }
  const sourceComments: RawComment[] = comments.length
    ? comments
    : oldestFirst.flatMap((entry) => (entry.comment ? [entry.comment] : []))
  const live = sourceComments.filter((comment) => !comment.deleted && !comment.pending)
  for (const comment of live) {
    if (same(comment.user)) {
      const at = activityTime(comment.created_on)
      if (at > latestCommentAt) latestCommentAt = at
    }
  }
  const verdict = ownVerdict ?? activityVerdict ?? (latestCommentAt > 0 ? 'comment' : null)
  if (!verdict) return undefined
  const participatedAt = own?.participated_on ? activityTime(own.participated_on) : 0
  const reviewedAt = Math.max(latestReviewAt, latestCommentAt) || participatedAt
  if (!reviewedAt) return { verdict, current: true }
  // If HEAD moved after the last update in the activity page, treat that as new commits too.
  if (head && raw.source.commit?.hash && head !== raw.source.commit.hash) {
    latestCommitAt = Math.max(latestCommitAt, activityTime(raw.updated_on))
  }
  const byId = new Map(live.map((comment) => [comment.id, comment]))
  const rootOf = (comment: RawComment) => {
    let current = comment
    for (let depth = 0; current.parent && depth < 100; depth++) {
      const parent = byId.get(current.parent.id)
      if (!parent) return null
      current = parent
    }
    return current.parent ? null : current
  }
  const threads = new Map<number, RawComment[]>()
  for (const comment of live) {
    const root = rootOf(comment)
    if (!root) continue
    const list = threads.get(root.id)
    if (list) list.push(comment)
    else threads.set(root.id, [comment])
  }
  let latestReplyAt = 0
  let replyCount = 0
  for (const threadComments of threads.values()) {
    if (!threadComments.some((comment) => same(comment.user))) continue
    for (const comment of threadComments) {
      if (same(comment.user)) continue
      const at = activityTime(comment.created_on)
      if (at > reviewedAt) {
        replyCount++
        if (at > latestReplyAt) latestReplyAt = at
      }
    }
  }
  return {
    verdict,
    current: !(latestCommitAt > reviewedAt),
    reviewedAt,
    ...(latestCommitAt > 0 ? { latestCommitAt } : {}),
    ...(latestReplyAt > 0 ? { latestReplyAt, replyCount } : {}),
    ...(reRequestedAt > 0 ? { reRequestedAt } : {}),
  }
}

const viewerParticipated = (raw: RawListPullRequest | undefined, viewer: RawUser | null) =>
  !!viewer?.uuid && !!(raw?.participants ?? []).find((entry) => entry.user?.uuid === viewer.uuid)?.participated_on

export async function listPullRequests(cwd: string, options: ListOptions): Promise<PullRequestList> {
  try {
    const a = await access(cwd)
    const [viewer, open, closed] = await Promise.all([
      viewerOf(a),
      listPage(a, ['OPEN'], LIST_PAGE),
      options.includeClosed ? listPage(a, ['MERGED', 'DECLINED'], CLOSED_PAGE) : null,
    ])
    const cursorOf = (state: ListState, page: RawPage | null) =>
      page &&
      firstCursor(
        state,
        { rows: page.values.map((raw) => parseListPullRequest(raw, viewer)), next: page.next ? '' : null },
        'updated',
      )
    const openCursor = cursorOf('open', open)
    const closedCursor = cursorOf('closed', closed)
    const raws = [...open.values, ...(closed?.values ?? [])]
    const listed: PullRequestList = {
      availability: 'ready',
      service: 'bitbucket',
      viewer: userName(viewer),
      pullRequests: raws.map((raw) => parseListPullRequest(raw, viewer)),
      ...(openCursor || closedCursor
        ? { more: { ...(openCursor ? { open: openCursor } : {}), ...(closedCursor ? { closed: closedCursor } : {}) } }
        : {}),
    }
    options.onRows?.(listed)
    return { ...listed, pullRequests: await pullRequestRows(a, viewer, raws) }
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, service: 'bitbucket', viewer: null, pullRequests: [] }
    throw error
  }
}

/** Merged and declined pull requests the first page of that list holds. */
const CLOSED_PAGE = 30

interface RawPage {
  values: RawListPullRequest[]
  next?: string
}

/** One page of pull requests in `states`, newest change first, updated at or before `before` when given. */
const listPage = (a: Access, states: string[], count: number, before?: number, page?: number) =>
  repoApi<RawPage>(
    a,
    `/pullrequests?${states.map((state) => `state=${state}`).join('&')}&sort=-updated_on&pagelen=${count}${
      before === undefined ? '' : `&q=${q(`updated_on < ${boundaryIso(before)}`)}`
    }${page ? `&page=${page}` : ''}&${LIST_FIELDS}`,
  ).then((answer) => ({ values: answer.values ?? [], ...(answer.next ? { next: answer.next } : {}) }))

/** List rows with their checks, open threads and the account's own review read for the newest open ones. */
async function pullRequestRows(a: Access, viewer: RawUser | null, raws: RawListPullRequest[]) {
  const rawByUrl = new Map(
    raws.filter((entry) => entry.state === 'OPEN').map((entry) => [entry.links.html.href, entry]),
  )
  return enrichOpen(
    raws.map((raw) => parseListPullRequest(raw, viewer)),
    async (pr) => {
      const [checks, comments] = await Promise.all([checksOf(a, pr.number), readComments(a, pr.number)])
      const raw = rawByUrl.get(pr.url)
      const hasViewerComment =
        !!viewer?.uuid &&
        comments.some((comment) => !comment.deleted && !comment.pending && comment.user?.uuid === viewer.uuid)
      let viewerReview = pr.viewerReview
      if (
        raw &&
        viewer &&
        pr.group === 'review' &&
        (pr.viewerReview || hasViewerComment || viewerParticipated(raw, viewer))
      ) {
        const fingerprint = `${pr.updatedAt}\0${pr.headCommit ?? ''}`
        const activity = await bitbucketActivityCache
          .read(pr.url, fingerprint, () =>
            repoApi<{ values?: RawActivity[] }>(a, `/pullrequests/${pr.number}/activity?pagelen=50`).then(
              (page) => page.values ?? [],
            ),
          )
          .catch(() => null)
        if (activity) viewerReview = bitbucketViewerReview(raw, viewer, activity, comments) ?? viewerReview
      }
      return {
        checks: checksRollup(checks),
        // Top-level comments nobody resolved are the open threads, as the review threads read them.
        openThreads: comments.filter((comment) => !comment.parent && !comment.deleted && !comment.resolution).length,
        ...(raw ? { answers: reviewAnswers(parseComments(comments, raw, viewer), pr.author) } : {}),
        ...(viewerReview ? { viewerReview } : {}),
      }
    },
  )
}

/**
 * The pull requests after `cursor`, newest change first: a fresh query up to the cursor's time, or the next page of
 * the one that started there.
 */
export async function pullRequestPage(
  cwd: string,
  cursor: ListCursor,
): Promise<{ viewer: string | null; pullRequests: PullRequestSummary[]; cursor: ListCursor | null }> {
  const a = await access(cwd)
  const page = Number(cursor.token) || 1
  const [viewer, raw] = await Promise.all([
    viewerOf(a),
    listPage(
      a,
      cursor.state === 'open' ? ['OPEN'] : ['MERGED', 'DECLINED'],
      LIST_PAGE,
      cursor.before < Number.MAX_SAFE_INTEGER ? cursor.before : undefined,
      page,
    ),
  ])
  const next = advanceCursor(
    cursor,
    { rows: raw.values.map((entry) => parseListPullRequest(entry, viewer)), next: raw.next ? String(page + 1) : null },
    'updated',
  )
  const wanted = new Set(next.rows.map((pr) => pr.number))
  return {
    viewer: userName(viewer),
    pullRequests: await pullRequestRows(
      a,
      viewer,
      raw.values.filter((entry) => wanted.has(entry.id)),
    ),
    cursor: next.cursor,
  }
}

/** Recently changed repositories searched for review requests: Bitbucket has no search for them across repositories. */
const REVIEW_SCAN = 20
/** Repositories Ramu knows that are searched for review requests beside the recently changed ones. */
const KNOWN_REVIEW_SCAN = 10

/**
 * Open pull requests the signed-in Bitbucket account opened or is asked to review, so the Pull requests page lists them
 * even where Ramu holds no project. Bitbucket lists them per workspace: the account's own workspaces where the token may
 * list them, else those of `repositories` (`workspace/slug`, the ones Ramu's projects and searches use) and the ones
 * Ramu has worked in. Review requests are read from each workspace's most recently changed repositories. Each read that
 * failed is a problem in the result, never an empty list.
 */
export async function bitbucketInvolvedPullRequests(
  options: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv; repositories?: readonly string[] } = {},
): Promise<{ rows: InvolvedPullRequest[]; problems: ForgeProblem[] }> {
  rememberRepositories(options.repositories ?? [])
  const saved = await savedBitbucketCredentials()
  const environment = saved.length ? null : await bitbucketPick({ env: options.env ?? process.env })
  const credentials: BitbucketCredential[] =
    environment?.kind === 'found' ? [environment.credential] : saved.map(({ id: _id, ...credential }) => credential)
  const problems: ForgeProblem[] = []
  // Two accounts may both be involved in the same pull request; the first one lists it.
  const seen = new Set<string>()
  const lists = await Promise.all(
    credentials.map((credential) =>
      accountInvolvedPullRequests(
        { ...credential, ...(options.fetch ? { fetch: options.fetch } : {}) },
        problems,
      ).catch((error: unknown) => {
        // One account that cannot be read leaves the others listed.
        searchProblem(problems, 'pull-requests', '/user', error)
        return []
      }),
    ),
  )
  return { rows: lists.flat().filter((entry) => !seen.has(entry.pr.url) && seen.add(entry.pr.url)), problems }
}

/** One account's involved pull requests; empty when Bitbucket does not say who it is. */
async function accountInvolvedPullRequests(
  credential: Target,
  problems: ForgeProblem[],
): Promise<InvolvedPullRequest[]> {
  const viewer = await bitbucketApi<RawUser>(credential, '/user')
  if (!viewer.uuid) return []
  const page = (path: string, what: ForgeFeature) =>
    searchRead<{ values?: RawListPullRequest[] }>(credential, path).then(
      (answer) => answer.values ?? [],
      (error: unknown) => {
        searchProblem(problems, what, path, error)
        return []
      },
    )
  const workspaces = await searchWorkspaces(credential, problems)
  const authored = Promise.all(
    workspaces.map((workspace) =>
      page(
        `/workspaces/${q(workspace)}/pullrequests/${q(viewer.uuid!)}?state=OPEN&pagelen=50&${LIST_FIELDS}`,
        'pull-requests',
      ),
    ),
  ).then((found) => found.flat())
  // The most recently changed repositories across the workspaces, with the ones Ramu knows in them.
  const listed = await Promise.all(
    workspaces.map((workspace) => {
      const path = `/repositories/${q(workspace)}?role=member&sort=-updated_on&pagelen=${REVIEW_SCAN}&fields=${q('values.full_name,values.updated_on')}`
      return searchRead<{ values?: { full_name?: string; updated_on?: string }[] }>(credential, path).then(
        (answer) => answer.values ?? [],
        (error: unknown) => {
          searchProblem(problems, 'repositories', path, error)
          return []
        },
      )
    }),
  )
  const recent = listed
    .flat()
    .sort((a, b) => (Date.parse(b.updated_on ?? '') || 0) - (Date.parse(a.updated_on ?? '') || 0))
    .flatMap((repo) => (repo.full_name ? [repo.full_name] : []))
  const repositories = [...new Set([...recent.map((name) => name.toLowerCase()), ...known])].slice(
    0,
    REVIEW_SCAN + KNOWN_REVIEW_SCAN,
  )
  const asked = `state="OPEN" AND reviewers.uuid="${viewer.uuid.replaceAll('"', '')}"`
  const reviews = await Promise.all(
    repositories.map((name) =>
      page(
        `/repositories/${name.split('/').map(q).join('/')}/pullrequests?q=${q(asked)}&pagelen=20&${LIST_FIELDS}`,
        'pull-requests',
      ),
    ),
  )
  const seen = new Set<string>()
  const unique = [...(await authored), ...reviews.flat()].filter(
    (raw) => !seen.has(raw.links.html.href) && seen.add(raw.links.html.href),
  )
  const items = unique.flatMap((raw): { raw: RawListPullRequest; item: InvolvedPullRequest }[] => {
    const repository = raw.destination.repository?.full_name
    if (!repository) return []
    return [
      {
        raw,
        item: {
          service: 'bitbucket',
          origin: 'bitbucket.org',
          repository,
          remote: `https://bitbucket.org/${repository}.git`,
          viewer: userName(viewer),
          pr: parseListPullRequest(raw, viewer),
        },
      },
    ]
  })
  return await mapBounded(items, 4, async ({ raw, item }): Promise<InvolvedPullRequest> => {
    if (item.pr.group !== 'review' || (!item.pr.viewerReview && !viewerParticipated(raw, viewer))) return item
    const [workspace, slug] = item.repository.split('/')
    if (!workspace || !slug) return item
    const repoPath = `/repositories/${q(workspace)}/${q(slug)}`
    const fingerprint = `${item.pr.updatedAt}\0${item.pr.headCommit ?? ''}`
    const [activity, comments] = await Promise.all([
      bitbucketActivityCache
        .read(item.pr.url, fingerprint, () =>
          bitbucketApi<{ values?: RawActivity[] }>(
            credential,
            `${repoPath}/pullrequests/${item.pr.number}/activity?pagelen=50`,
          ).then((page) => page.values ?? []),
        )
        .catch(() => null),
      bitbucketCommentsCache
        .read(item.pr.url, fingerprint, () =>
          bitbucketApi<{ values?: RawComment[] }>(
            credential,
            `${repoPath}/pullrequests/${item.pr.number}/comments?pagelen=100`,
          ).then((page) => page.values ?? []),
        )
        .catch(() => [] as RawComment[]),
    ])
    if (!activity) return item
    const viewerReview = bitbucketViewerReview(raw, viewer, activity, comments)
    return viewerReview ? { ...item, pr: { ...item.pr, viewerReview } } : item
  })
}

function idOf(url: string): number {
  const match = /\/pull-requests\/(\d+)(?:[/?#]|$)/.exec(url)
  if (!match) throw new Error('That is not a Bitbucket pull request link.')
  return Number(match[1])
}

const readPullRequest = (a: Access, url: string) => repoApi<RawListPullRequest>(a, `/pullrequests/${idOf(url)}`)

/** The list of only the pull request `url` names; see `ForgeAdapter.onePullRequest`. */
export async function onePullRequest(cwd: string, url: string): Promise<PullRequestList> {
  try {
    const a = await access(cwd)
    const [viewer, raws] = await Promise.all([viewerOf(a), oneOrNone(readPullRequest(a, url), () => repoApi(a))])
    // Only for the one that is opened: a list would take a request for each row. Its row then says so too.
    await Promise.all(raws.filter((raw) => raw.state === 'OPEN').map((raw) => readConflicts(a, raw).catch(() => null)))
    return {
      availability: 'ready',
      service: 'bitbucket',
      viewer: userName(viewer),
      pullRequests: await pullRequestRows(a, viewer, raws),
    }
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, service: 'bitbucket', viewer: null, pullRequests: [] }
    throw error
  }
}

/**
 * What a merged pull request put on its destination: Bitbucket's merge commit, which is the squashed commit or, for a
 * fast-forward, the source's head; the commit titles tell a run of fast-forwarded commits.
 */
export async function mergedPullRequest(cwd: string, url: string): Promise<MergedPullRequest> {
  const a = await access(cwd)
  const pr = await repoApi<RawListPullRequest & { merge_commit?: { hash?: string } | null }>(
    a,
    `/pullrequests/${idOf(url)}`,
  )
  const mergeCommit = pr.merge_commit?.hash
  if (pr.state !== 'MERGED' || !mergeCommit)
    throw new Error('This pull request is not merged, so there is nothing to revert.')
  const commits = await repoApi<{ values?: { message?: string }[] }>(a, `/pullrequests/${pr.id}/commits?pagelen=100`)
    .then((page) => page.values ?? [])
    .catch(() => [])
  return {
    number: pr.id,
    title: pr.title,
    url: pr.links.html.href,
    baseBranch: pr.destination.branch.name,
    mergeCommit,
    // Bitbucket lists a pull request's commits newest first.
    commitTitles: commits.map((commit) => (commit.message ?? '').split('\n')[0]!.trim()).reverse(),
  }
}

const STRATEGY: Record<MergeMethod, string> = { merge: 'merge_commit', squash: 'squash', rebase: 'fast_forward' }

/** One of the checks Bitbucket makes before a merge; `blocking` says whether it stands in the way now. */
export interface RawMergeabilityCheck {
  type: string
  blocking: boolean
  check?: { kind?: string }
}

/**
 * The review that is all a merge lacks. Bitbucket's own merge checks say whether a rule enforces it; where they cannot be
 * read, only that a reviewer has not answered is known, and Bitbucket decides when asked to merge.
 */
function missingReview(
  pr: RawListPullRequest,
  checks: ForgeCheck[],
  merge: RawMergeabilityCheck[] | null,
): MissingReview | undefined {
  const decision = reviewDecision(pr.participants)
  const blocking = (merge ?? []).filter((entry) => entry.blocking)
  const approvals = blocking.filter((entry) => /approval/i.test(entry.check?.kind ?? ''))
  if (
    pr.state !== 'OPEN' ||
    pr.draft ||
    !pr.source.commit?.hash ||
    decision === 'changes-requested' ||
    (decision !== 'review-required' && !approvals.length) ||
    blocking.length > approvals.length ||
    checks.some((check) => check.state === 'failure' || check.state === 'pending' || check.cancelled)
  )
    return undefined
  const refused = approvals.length
    ? REVIEW_REFUSED.bitbucket
    : merge?.some((entry) => entry.type === 'merge_queue_check')
      ? REVIEW_REFUSED.queue
      : undefined
  return {
    from: (pr.participants ?? [])
      .filter((entry) => entry.role === 'REVIEWER' && !entry.approved)
      .map((entry) => userName(entry.user))
      .filter((name): name is string => !!name),
    ...(approvals.length ? { required: true } : merge ? { optional: true } : {}),
    ...(refused ? { refused } : {}),
    base: pr.destination.branch.name,
    head: pr.source.commit.hash,
  }
}

/** What a merge needs, from the target branch's allowed strategies, the build statuses and the diff's conflicts. */
export function bitbucketMergeOptions(
  pr: RawListPullRequest,
  facts: {
    checks: ForgeCheck[]
    /** Null where they could not be read. */
    conflicts: boolean | null
    permission: string | null
    /** Bitbucket's own merge checks; null where they could not be read. */
    merge?: RawMergeabilityCheck[] | null
  },
): MergeOptions {
  const allowed = pr.destination.branch.merge_strategies
  const methods = (['squash', 'merge', 'rebase'] as const).filter(
    (method) => !allowed || allowed.includes(STRATEGY[method]),
  )
  const blockers: string[] = []
  if (pr.state !== 'OPEN') blockers.push('This pull request is not open.')
  if (pr.draft) blockers.push('It is a draft. Mark it ready for review first.')
  if (facts.conflicts) blockers.push('It has conflicts with its base branch.')
  if (facts.checks.some((check) => check.state === 'failure')) blockers.push('Some checks are failing.')
  if (facts.permission === 'read') blockers.push('This account cannot merge into this repository.')
  if (!methods.length) blockers.push('This repository allows no merge method Ramu can use.')
  const missing = blockers.length ? undefined : missingReview(pr, facts.checks, facts.merge ?? null)
  return {
    methods: [...methods],
    blockers,
    canDeleteBranch: !isFork(pr) && !pr.close_source_branch,
    ...(missing ? { missingReview: missing } : {}),
  }
}

/** Commits `head` has that `base` does not; a long run is counted to its first page. */
export async function commitsBetween(cwd: string, _url: string, base: string, head: string): Promise<number | null> {
  const a = await access(cwd)
  const gained = async (from: string, to: string) =>
    (
      await repoApi<{ values?: unknown[] }>(
        a,
        `/commits?include=${encodeURIComponent(to)}&exclude=${encodeURIComponent(from)}&pagelen=100`,
      )
    ).values?.length ?? 0
  const [added, dropped] = await Promise.all([gained(base, head), gained(head, base)])
  return dropped ? null : added
}

/** Bitbucket's pull request says nothing of conflicts; it lists the files that conflict on their own. */
const conflictsOf = (a: Access, id: number) =>
  repoApi<{ values: unknown[] }>(a, `/pullrequests/${id}/conflicts`).then((page) => page.values.length > 0)

/** The same for a pull request already read, asked of Bitbucket once for its two commits. */
async function readConflicts(a: Access, raw: RawPullRequest): Promise<boolean> {
  const known = knownConflicts(raw)
  if (known !== undefined) return known
  const conflicts = await conflictsOf(a, raw.id)
  const commits = conflictCommits(raw)
  if (commits) {
    if (conflictsRead.size >= CONFLICTS_KEPT) conflictsRead.delete(conflictsRead.keys().next().value!)
    conflictsRead.set(raw.links.html.href, { commits, conflicts })
  }
  return conflicts
}

export async function hasConflicts(cwd: string, url: string): Promise<boolean> {
  return conflictsOf(await access(cwd), idOf(url))
}

export async function mergeOptions(cwd: string, url: string): Promise<MergeOptions> {
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  const full = `${a.repo.workspace}/${a.repo.slug}`
  const problems: ForgeProblem[] = []
  const [checks, conflicts, permission, merge] = await Promise.all([
    attempt(problems, 'bitbucket', 'checks', () => checksOf(a, pr.id)).then((found) => found ?? []),
    // Unread they block nothing here: Bitbucket refuses a merge that conflicts, and the page does not say there are none.
    readConflicts(a, pr).catch(() => null),
    bitbucketApi<{ values: { permission: string }[] }>(
      a.credential,
      `/user/permissions/repositories?q=${q(`repository.full_name="${full}"`)}`,
    )
      .then((page) => page.values[0]?.permission ?? null)
      .catch(() => null),
    // The conflicts are read above, so the costly check for them is left out.
    repoApi<{ values: RawMergeabilityCheck[] }>(
      a,
      `/pullrequests/${pr.id}/mergeability/checks?q=${q('type!="git_mergeability_check"')}`,
    )
      .then((page) => page.values)
      .catch(() => null),
  ])
  const { missingReview: missing, ...options } = bitbucketMergeOptions(pr, { checks, conflicts, permission, merge })
  // Checks that could not be read may be failing, so a review is not known to be all that is missing.
  if (problems.length) return { ...options, problems }
  return missing ? { ...options, missingReview: missing } : options
}

const unsupported = (capability: Parameters<typeof unsupportedPullRequestText>[1]) =>
  new Error(unsupportedPullRequestText('bitbucket', capability))

/** Merge, decline, or mark ready or draft. A merge whose reply is lost is checked before it fails. */
export async function pullRequestAction(cwd: string, url: string, action: PullRequestAction): Promise<void> {
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  const path = `/pullrequests/${pr.id}`
  switch (action.kind) {
    case 'merge':
      // Bitbucket's merge names no commit, so the one agreed to is compared with what was read just now.
      if (action.head && pr.source.commit?.hash !== action.head) throw new Error(MERGE_WAIT.moved)
      try {
        await repoApi(a, `${path}/merge`, {
          method: 'POST',
          refusal: action.withoutReview,
          body: {
            type: 'pullrequest',
            merge_strategy: STRATEGY[action.method],
            close_source_branch: action.deleteBranch && !isFork(pr),
          },
        })
      } catch (error) {
        const after = await readPullRequest(a, url).catch(() => null)
        if (after?.state !== 'MERGED') throw error
      }
      return
    case 'close':
      await repoApi(a, `${path}/decline`, { method: 'POST' })
      return
    case 'reopen':
      throw new Error('Bitbucket cannot reopen a declined pull request. Open a new one from the same branch.')
    case 'ready':
    case 'draft':
      await repoApi(a, path, { method: 'PUT', body: { title: pr.title, draft: action.kind === 'draft' } })
      return
    case 'auto-merge':
      throw unsupported('auto-merge')
    case 'update-branch':
      throw new Error(
        'Bitbucket cannot update a pull request’s branch from its base. Merge or rebase the base branch locally and push.',
      )
  }
}

export async function pullRequestBody(cwd: string, url: string): Promise<string> {
  return (await readPullRequest(await access(cwd), url)).description ?? ''
}

interface RawDiffstat {
  status: string
  lines_added?: number
  lines_removed?: number
  old?: { path: string } | null
  new?: { path: string } | null
}

const DIFFSTAT_STATUS: Record<string, PullRequestFile['status']> = {
  added: 'added',
  removed: 'removed',
  modified: 'modified',
  renamed: 'renamed',
}

/**
 * Each file's hunks from a unified diff of the whole pull request, keyed by the file's new path (its old path when
 * removed). Header lines are left off, so a patch starts at its first `@@`; a file with no hunks (binary, or a rename
 * alone) is absent.
 */
function splitDiff(diff: string): Map<string, string> {
  const patches = new Map<string, string>()
  for (const section of diff.split(/^(?=diff --git )/m)) {
    const lines = section.replace(/\n$/, '').split('\n')
    const hunk = lines.findIndex((line) => line.startsWith('@@'))
    if (hunk < 0) continue
    const header = lines.slice(0, hunk)
    const path =
      header.find((line) => line.startsWith('+++ b/'))?.slice(6) ??
      header.find((line) => line.startsWith('--- a/'))?.slice(6)
    if (path) patches.set(path, lines.slice(hunk).join('\n'))
  }
  return patches
}

/** The first page of files `url` changes from its diffstat, with each one's hunks cut at Ramu's limit. */
export async function pullRequestFiles(cwd: string, url: string): Promise<{ files: PullRequestFile[]; more: boolean }> {
  const a = await access(cwd)
  const id = idOf(url)
  const [stat, diff] = await Promise.all([
    repoApi<{ values: RawDiffstat[]; next?: string }>(a, `/pullrequests/${id}/diffstat?pagelen=${FILES_PAGE}`),
    // A diff past what Ramu reads still lists its files, only without patches.
    repoApi<string>(a, `/pullrequests/${id}/diff`, { text: true }).catch(() => ''),
  ])
  const patches = splitDiff(diff)
  const files = stat.values.flatMap((file): PullRequestFile[] => {
    const path = file.new?.path ?? file.old?.path
    if (!path) return []
    const status = DIFFSTAT_STATUS[file.status] ?? 'changed'
    return [
      {
        path,
        ...(status === 'renamed' && file.old?.path ? { previousPath: file.old.path } : {}),
        status,
        additions: file.lines_added ?? 0,
        deletions: file.lines_removed ?? 0,
        ...boundedPatch(patches.get(path) ?? null),
      },
    ]
  })
  return { files, more: !!stat.next }
}

interface RawComment {
  id: number
  content?: { raw?: string }
  deleted?: boolean
  pending?: boolean
  parent?: { id: number }
  resolution?: unknown
  inline?: { path?: string; to?: number | null; from?: number | null; outdated?: boolean }
  user?: RawUser
  created_on?: string
}

interface RawActivity {
  comment?: RawComment & { links?: { html?: { href?: string } } }
  approval?: { date?: string; user?: RawUser }
  changes_request?: { date?: string; user?: RawUser }
  update?: {
    state?: string
    date?: string
    author?: RawUser
    source?: { commit?: { hash?: string } | null }
    changes?: { reviewers?: { added?: RawUser[] } }
  }
}

const STATE_EVENT: Record<string, PullRequestTimelineEvent['kind']> = {
  MERGED: 'merged',
  DECLINED: 'closed',
  OPEN: 'reopened',
}

const activityTime = (date: string | undefined) => (date ? Date.parse(date) || 0 : 0)

/**
 * Activity, oldest first, as timeline events. An update records the pull request's state and head after it, so a
 * state change or a new head shows only against the update before it; the oldest update read is that baseline.
 */
function activityEvents(activity: RawActivity[]): PullRequestTimelineEvent[] {
  let state: string | undefined
  let head: string | undefined
  return activity.flatMap((entry): PullRequestTimelineEvent[] => {
    if (entry.comment) {
      const comment = entry.comment
      if (comment.deleted || comment.pending) return []
      const text = opening(comment.content?.raw)
      const url = comment.links?.html?.href
      return [
        {
          kind: 'comment',
          actor: userName(comment.user),
          at: activityTime(comment.created_on),
          ...(text ? { text } : {}),
          ...(url ? { url } : {}),
        },
      ]
    }
    if (entry.approval)
      return [
        {
          kind: 'review',
          actor: userName(entry.approval.user),
          at: activityTime(entry.approval.date),
          verdict: 'approved',
        },
      ]
    if (entry.changes_request)
      return [
        {
          kind: 'review',
          actor: userName(entry.changes_request.user),
          at: activityTime(entry.changes_request.date),
          verdict: 'changes-requested',
        },
      ]
    if (!entry.update) return []
    const update = entry.update
    const hash = update.source?.commit?.hash
    const base = { actor: userName(update.author), at: activityTime(update.date) }
    const stateEvent = state && update.state && update.state !== state ? STATE_EVENT[update.state] : undefined
    const pushed = !!head && !!hash && hash !== head
    state = update.state ?? state
    head = hash ?? head
    if (stateEvent) return [{ kind: stateEvent, ...base }]
    return pushed ? [{ kind: 'commit', ...base }] : []
  })
}

/** The latest history of `url`, oldest first: comments, approvals, change requests, pushes and state changes. */
export async function pullRequestTimeline(cwd: string, url: string): Promise<PullRequestTimelineEvent[]> {
  const page = await repoApi<{ values?: RawActivity[] }>(
    await access(cwd),
    `/pullrequests/${idOf(url)}/activity?pagelen=${TIMELINE_LENGTH}`,
  )
  // Bitbucket lists activity newest first.
  return activityEvents([...(page.values ?? [])].reverse()).slice(-TIMELINE_LENGTH)
}

const isBot = (user: RawUser | undefined) => user?.type === 'app_user' || /\[bot\]$/i.test(userName(user) ?? '')

/** The people a pull request names: its author, its reviewers and the account in use. */
function knownPeople(pr: Pick<RawListPullRequest, 'author' | 'reviewers' | 'participants'>, viewer: RawUser | null) {
  return [
    pr.author,
    viewer,
    ...(pr.reviewers ?? []),
    ...(pr.participants ?? []).filter((entry) => entry.role === 'REVIEWER').map((entry) => entry.user),
  ]
    .map((user) => user?.uuid)
    .filter((uuid): uuid is string => !!uuid)
}

/** Workspace membership per workspace and person, kept for a while: it rarely changes and each check is a request. */
const memberships = new Map<string, { member: boolean; at: number }>()
const MEMBERSHIP_TTL = 30 * 60_000

/** The commenters, beyond the people the pull request names, who belong to the repository's workspace. */
async function workspaceMembers(
  a: Access,
  comments: RawComment[],
  pr: Pick<RawListPullRequest, 'author' | 'reviewers' | 'participants'>,
  viewer: RawUser | null,
): Promise<Set<string>> {
  const known = new Set(knownPeople(pr, viewer))
  const unknown = [
    ...new Set(
      comments
        .filter((comment) => !comment.deleted && !isBot(comment.user))
        .map((comment) => comment.user?.uuid)
        .filter((uuid): uuid is string => !!uuid && !known.has(uuid)),
    ),
  ].slice(0, 20)
  const now = Date.now()
  const checked = await Promise.all(
    unknown.map(async (uuid) => {
      const key = `${a.repo.workspace}\n${uuid}`
      const cached = memberships.get(key)
      if (cached && now - cached.at < MEMBERSHIP_TTL) return cached.member ? uuid : null
      // A person outside the workspace answers 404; a token that may not list members answers 403 and trusts no one more.
      const member = await bitbucketApi(a.credential, `/workspaces/${q(a.repo.workspace)}/members/${q(uuid)}`).then(
        () => true,
        () => false,
      )
      memberships.set(key, { member, at: now })
      return member ? uuid : null
    }),
  )
  return new Set(checked.filter((uuid): uuid is string => !!uuid))
}

/**
 * Top-level comments as threads with their replies under them. Bitbucket does not say who can write to the
 * repository, so a comment is trusted from the pull request's author, its reviewers, the account in use, bots and
 * `members` (the commenters found among the repository workspace's members), as GitHub trusts organization members.
 */
export function parseComments(
  comments: RawComment[],
  pr: Pick<RawListPullRequest, 'author' | 'reviewers' | 'participants'>,
  viewer: RawUser | null,
  members: ReadonlySet<string> = new Set(),
): PullRequestThread[] {
  const trustedIds = new Set([...knownPeople(pr, viewer), ...members])
  const live = comments.filter((comment) => !comment.deleted && !comment.pending)
  const byId = new Map(live.map((comment) => [comment.id, comment]))
  const rootOf = (comment: RawComment) => {
    let current = comment
    for (let depth = 0; current.parent && depth < 100; depth++) {
      const parent = byId.get(current.parent.id)
      if (!parent) return null
      current = parent
    }
    return current.parent ? null : current
  }
  const replies = new Map<number, RawComment[]>()
  for (const comment of live) {
    const root = rootOf(comment)
    if (root && root !== comment) replies.set(root.id, [...(replies.get(root.id) ?? []), comment])
  }
  return live
    .filter((comment) => !comment.parent)
    .map((root) => ({
      id: String(root.id),
      path: root.inline?.path ?? null,
      line: root.inline?.to ?? root.inline?.from ?? null,
      outdated: root.inline?.outdated === true,
      ...(root.inline?.to ? { originalLine: root.inline.to } : {}),
      resolved: root.resolution != null,
      resolvable: true,
      comments: [root, ...(replies.get(root.id) ?? [])].map((comment) => {
        const bot = isBot(comment.user)
        return {
          id: String(comment.id),
          author: userName(comment.user),
          bot,
          trusted: bot || (!!comment.user?.uuid && trustedIds.has(comment.user.uuid)),
          body: (comment.content?.raw ?? '').trim(),
          createdAt: comment.created_on ? Date.parse(comment.created_on) || 0 : 0,
          ...(comment.user?.links?.avatar?.href ? { avatarUrl: comment.user.links.avatar.href } : {}),
        }
      }),
    }))
}

async function readComments(a: Access, id: number): Promise<RawComment[]> {
  const comments: RawComment[] = []
  let path: string | null = `/pullrequests/${id}/comments?pagelen=100`
  // A long review runs to a few pages; ten is far past what a thread hands to an agent.
  for (let page = 0; path && page < 10; page++) {
    const result: { values: RawComment[]; next?: string } = await repoApi(a, path)
    comments.push(...result.values)
    path = result.next?.startsWith(API)
      ? result.next.slice(API.length).replace(/^\/repositories\/[^/]+\/[^/]+/, '')
      : null
  }
  return comments
}

export async function reviewThreads(cwd: string, url: string): Promise<PullRequestThread[]> {
  const a = await access(cwd)
  const [pr, comments, viewer] = await Promise.all([readPullRequest(a, url), readComments(a, idOf(url)), viewerOf(a)])
  return parseComments(comments, pr, viewer, await workspaceMembers(a, comments, pr, viewer))
}

export async function replyToThread(cwd: string, url: string, threadId: string, body: string): Promise<string> {
  const a = await access(cwd)
  const comment = await repoApi<{ id: number }>(a, `/pullrequests/${idOf(url)}/comments`, {
    method: 'POST',
    body: { content: { raw: body }, parent: { id: Number(threadId) } },
  })
  return String(comment.id)
}

export async function resolveThread(cwd: string, url: string, threadId: string): Promise<void> {
  const a = await access(cwd)
  await repoApi(a, `/pullrequests/${idOf(url)}/comments/${q(threadId)}/resolve`, { method: 'POST' })
}

/**
 * Adds the named people as reviewers. Bitbucket finds people by id only, so names are matched against the pull
 * request's reviewers, participants and commenters, its default reviewers, its workspace's members and, where the
 * token may not list members, the people of the repository's latest pull requests.
 */
export async function requestReviews(cwd: string, url: string, reviewers: string[]): Promise<void> {
  if (!reviewers.length) return
  const a = await access(cwd)
  const [pr, comments, defaults] = await Promise.all([
    readPullRequest(a, url),
    readComments(a, idOf(url)),
    defaultReviewers(a).catch(() => []),
  ])
  const people = [
    pr.author,
    ...(pr.reviewers ?? []),
    ...(pr.participants ?? []).map((entry) => entry.user),
    ...comments.map((comment) => comment.user),
    ...defaults,
  ].filter((user): user is RawUser => !!user?.uuid)
  const matches = (user: RawUser, name: string) =>
    [user.username, user.nickname, user.display_name, user.uuid, user.account_id].some(
      (value) => value?.toLowerCase() === name.toLowerCase(),
    )
  // Someone new to the pull request is found among the people the picker offered: the workspace's members, or the
  // recent pull requests' people when the token may not list members.
  const others = reviewers.some((name) => !people.some((person) => matches(person, name)))
    ? await workspaceUsers(a, MEMBER_PAGES).catch(() => recentUserList(a))
    : []
  const wanted = reviewers.map((name) => {
    const user = people.find((person) => matches(person, name)) ?? others.find((person) => matches(person, name))
    if (!user?.uuid)
      throw new Error(
        `${name} has not taken part in this pull request and is neither a default reviewer nor a member of its workspace, so Bitbucket cannot be asked for them.`,
      )
    return user.uuid
  })
  const uuids = [...new Set([...(pr.reviewers ?? []).map((user) => user.uuid).filter(Boolean), ...wanted])]
  await repoApi(a, `/pullrequests/${pr.id}`, {
    method: 'PUT',
    body: { title: pr.title, reviewers: uuids.map((uuid) => ({ uuid })) },
  })
}

/** The repository's default reviewers, its own and its project's. */
async function defaultReviewers(a: Access): Promise<RawUser[]> {
  const page = await repoApi<{ values?: { user?: RawUser }[] } | null>(a, '/effective-default-reviewers?pagelen=100')
  return (page?.values ?? []).flatMap((entry) => (entry.user ? [entry.user] : []))
}

type MemberPage = { values?: { user?: RawUser }[]; next?: string }

/**
 * The first members of the repository's workspace. Throws when the first page is refused, as it is for a token
 * without `read:workspace:bitbucket` or a repository access token; a later page that fails ends the list there.
 */
async function workspaceUsers(a: Access, pages = 1): Promise<RawUser[]> {
  const users: RawUser[] = []
  let path: string | null = `/workspaces/${q(a.repo.workspace)}/members?pagelen=100`
  for (let page = 0; path && page < pages; page++) {
    const request: Promise<MemberPage | null> = bitbucketApi<MemberPage | null>(a.credential, path)
    const found: MemberPage | null = page === 0 ? await request : await request.catch(() => null)
    users.push(...(found?.values ?? []).flatMap((entry) => (entry.user ? [entry.user] : [])))
    // Only a next page on the same API is followed, so the credential never goes elsewhere.
    path = found?.next?.startsWith(`${API}/`) ? found.next.slice(API.length) : null
  }
  return users
}

/** How many pages of 100 a search reads, so a workspace of a thousand people is searched whole and no more. */
const MEMBER_PAGES = 10

const ALL_STATES = ['OPEN', 'MERGED', 'DECLINED', 'SUPERSEDED'].map((state) => `state=${state}`).join('&')

type RecentUser = RecentPerson & { user: RawUser }

/** The people of one pull request: its author, reviewers and participants, at when each last took part. */
function pullRequestPeople(pr: RawListPullRequest): RecentUser[] {
  const updated = Date.parse(pr.updated_on ?? '') || 0
  return [
    { user: pr.author, at: updated },
    ...(pr.reviewers ?? []).map((user) => ({ user, at: updated })),
    ...(pr.participants ?? []).map((entry) => ({
      user: entry.user,
      at: Date.parse(entry.participated_on ?? '') || updated,
    })),
  ].flatMap(({ user, at }) => {
    const login = userName(user)
    if (!user?.uuid || !login || isBot(user)) return []
    return [
      {
        user,
        at,
        login,
        ...(user.display_name ? { name: user.display_name } : {}),
        ...(user.links?.avatar?.href ? { avatarUrl: user.links.avatar.href } : {}),
      },
    ]
  })
}

/** The people of the repository's latest pull requests in any state, newest first; needs only pull request read. */
function recentUsers(a: Access): Promise<RecentUser[]> {
  return recentPeople(`bitbucket\n${a.repo.workspace}/${a.repo.slug}`, async () => {
    const page = await repoApi<{ values?: RawListPullRequest[] }>(
      a,
      `/pullrequests?${ALL_STATES}&sort=-updated_on&pagelen=${RECENT_PULL_REQUESTS}&${LIST_FIELDS}`,
    )
    return (page.values ?? []).flatMap(pullRequestPeople)
  })
}

/** The recent pull requests' people as Bitbucket users; none when even those cannot be read. */
const recentUserList = (a: Access): Promise<RawUser[]> =>
  recentUsers(a).then(
    (found) => found.map((entry) => entry.user),
    () => [],
  )

/**
 * Workspace members whose name matches `query`: Bitbucket's API cannot filter members, so all of them are read (up to
 * a thousand) and matched here. Where the token may not list members, the recent pull requests' people are searched
 * instead. Never the pull request's author or an app.
 */
export async function searchPeople(cwd: string, url: string | null, query: string): Promise<PullRequestPerson[]> {
  const a = await access(cwd)
  const [members, pr] = await Promise.all([
    workspaceUsers(a, MEMBER_PAGES).catch(() => recentUserList(a)),
    url ? readPullRequest(a, url) : Promise.resolve(null),
  ])
  const matching = members.filter((user) =>
    matchesWords(`${userName(user) ?? ''} ${user.display_name ?? ''} ${user.nickname ?? ''}`, query),
  )
  return parseCandidates([], pr ? { ...pr, reviewers: [], participants: [] } : null, [], matching).reviewers.slice(
    0,
    20,
  )
}

/**
 * Who can be asked to review: Bitbucket names people by account id only, so the choice is the default reviewers
 * (suggested), everyone who has taken part and the workspace's members, the same people `requestReviews` can find. It
 * has no assignees, labels or milestones.
 */
export function parseCandidates(
  defaults: RawUser[],
  pr: RawListPullRequest | null,
  comments: RawComment[],
  members: RawUser[],
): PullRequestCandidates {
  const author = pr?.author?.uuid
  const seen = new Set<string>()
  const people = [
    ...defaults.map((user) => ({ user, suggested: true })),
    ...[
      ...(pr?.reviewers ?? []),
      ...(pr?.participants ?? []).map((entry) => entry.user),
      ...comments.map((c) => c.user),
      ...members,
    ].map((user) => ({ user, suggested: false })),
  ].flatMap(({ user, suggested }) => {
    const login = userName(user)
    if (!user?.uuid || !login || user.uuid === author || isBot(user) || seen.has(user.uuid)) return []
    seen.add(user.uuid)
    return [
      {
        login,
        ...(user.display_name && user.display_name !== login ? { name: user.display_name } : {}),
        ...(user.links?.avatar?.href ? { avatarUrl: user.links.avatar.href } : {}),
        ...(suggested ? { suggested: true } : {}),
      },
    ]
  })
  return {
    reviewers: people,
    assignees: null,
    labels: null,
    milestones: null,
    current: {
      reviewers: (pr?.reviewers ?? []).map(userName).filter((name): name is string => !!name),
      assignees: [],
      labels: [],
      milestone: null,
    },
  }
}

/**
 * The reviewers to choose from, with a note for each list Bitbucket refused or failed to send. Where the workspace's
 * members cannot be listed, the people of the repository's latest pull requests are offered instead.
 */
export async function pullRequestCandidates(cwd: string, url: string | null): Promise<PullRequestCandidates> {
  const a = await access(cwd)
  const problems: ForgeProblem[] = []
  const place = { place: a.repo.workspace }
  const [defaults, pr, comments, members] = await Promise.all([
    attempt(problems, 'bitbucket', 'default-reviewers', () => defaultReviewers(a)),
    url ? readPullRequest(a, url) : Promise.resolve(null),
    url ? readComments(a, idOf(url)) : Promise.resolve([]),
    attempt(problems, 'bitbucket', 'people', () => workspaceUsers(a), place),
  ])
  const fallback = members
    ? null
    : await attempt(problems, 'bitbucket', 'pull-requests', async () =>
        (await recentUsers(a)).map((entry) => entry.user),
      )
  return {
    ...parseCandidates(defaults ?? [], pr, comments, members ?? fallback ?? []),
    ...(problems.length ? { problems } : {}),
    peopleFrom: members ? 'directory' : 'recent-pull-requests',
  }
}

type LineDraft = Omit<ReviewCommentDraft, 'id'>

/** Where an inline comment goes: `to` a line of the new version, `from` one of the old. Ranges sit on their last line. */
export const inlineOf = (comment: LineDraft) =>
  comment.side === 'old' ? { path: comment.path, from: comment.line } : { path: comment.path, to: comment.line }

const postComment = (a: Access, id: number, body: Record<string, unknown>) =>
  repoApi<{ id: number }>(a, `/pullrequests/${id}/comments`, { method: 'POST', body }).then((posted) =>
    String(posted.id),
  )

/** Inline comments, the summary as a comment, then the approval or the request for changes. */
export async function submitReview(
  cwd: string,
  url: string,
  review: { verdict: ReviewVerdict; body: string; comments: ReviewCommentDraft[] },
): Promise<void> {
  // Refused before anything posts, so a review never goes out without the verdict or the changes it suggests.
  const refusal = unsupportedVerdictText('bitbucket', review.verdict)
  if (refusal) throw new Error(refusal)
  if (review.comments.some((comment) => comment.suggestion !== undefined)) throw unsupported('suggestion')
  const a = await access(cwd)
  const id = idOf(url)
  const path = `/pullrequests/${id}`
  for (const comment of review.comments)
    await postComment(a, id, { content: { raw: comment.body }, inline: inlineOf(comment) })
  if (review.body.trim()) await postComment(a, id, { content: { raw: review.body } })
  if (review.verdict === 'approve') await repoApi(a, `${path}/approve`, { method: 'POST' })
  if (review.verdict === 'request-changes') await repoApi(a, `${path}/request-changes`, { method: 'POST' })
}

export async function comment(cwd: string, url: string, body: string): Promise<string> {
  return postComment(await access(cwd), idOf(url), { content: { raw: body } })
}

export async function lineComment(cwd: string, url: string, draft: LineDraft): Promise<string> {
  if (draft.suggestion !== undefined) throw unsupported('suggestion')
  return postComment(await access(cwd), idOf(url), { content: { raw: draft.body }, inline: inlineOf(draft) })
}

const commentPath = (url: string, commentId: string) => {
  if (!/^\d+$/.test(commentId)) throw new Error('That is not a Bitbucket comment id.')
  return `/pullrequests/${idOf(url)}/comments/${commentId}`
}

export async function editComment(cwd: string, url: string, commentId: string, body: string): Promise<void> {
  await repoApi(await access(cwd), commentPath(url, commentId), { method: 'PUT', body: { content: { raw: body } } })
}

export async function deleteComment(cwd: string, url: string, commentId: string): Promise<void> {
  await repoApi(await access(cwd), commentPath(url, commentId), { method: 'DELETE' })
}

/** Resolves a thread, or reopens it by taking its resolution away. */
export async function setThreadStatus(
  cwd: string,
  url: string,
  threadId: string,
  status: PullRequestThreadStatus,
): Promise<void> {
  if (status !== 'active' && status !== 'resolved') throw unsupported('thread-status')
  await repoApi(await access(cwd), `${commentPath(url, threadId)}/resolve`, {
    method: status === 'resolved' ? 'POST' : 'DELETE',
  })
}

const react = async (): Promise<void> => {
  throw unsupported('reactions')
}

/** Removes the named reviewers; a name that is not a reviewer is already off the list. */
export async function removeReviewers(cwd: string, url: string, reviewers: string[]): Promise<void> {
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  const gone = new Set(reviewers.map((name) => name.toLowerCase()))
  const kept = (pr.reviewers ?? []).filter(
    (user) =>
      !!user.uuid &&
      ![user.username, user.nickname, user.display_name, user.uuid, user.account_id].some(
        (value) => !!value && gone.has(value.toLowerCase()),
      ),
  )
  await repoApi(a, `/pullrequests/${pr.id}`, {
    method: 'PUT',
    body: { title: pr.title, reviewers: kept.map((user) => ({ uuid: user.uuid })) },
  })
}

const notFound = (error: unknown) => error instanceof ForgeError && /could not find/.test(error.message)

/** Takes back the account's approval and its request for changes; Bitbucket answers 404 for the one not given. */
export async function withdrawReview(cwd: string, url: string): Promise<void> {
  const a = await access(cwd)
  const path = `/pullrequests/${idOf(url)}`
  const results = await Promise.all(
    ['approve', 'request-changes'].map((verdict) =>
      repoApi(a, `${path}/${verdict}`, { method: 'DELETE' }).then(
        () => true,
        (error: unknown) => {
          if (notFound(error)) return false
          throw error
        },
      ),
    ),
  )
  if (!results.some(Boolean))
    throw new Error(
      'This account has not approved or requested changes on this pull request, so there is nothing to take back.',
    )
}

/** Title, description and destination branch; Bitbucket has no labels or assignees to change. */
export async function updatePullRequest(cwd: string, url: string, update: PullRequestUpdate): Promise<void> {
  if (update.labels) throw unsupported('labels')
  if (update.assignees) throw unsupported('assignees')
  if (update.milestone !== undefined) throw unsupported('milestone')
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  await repoApi(a, `/pullrequests/${pr.id}`, {
    method: 'PUT',
    body: {
      // Bitbucket wants the title on every update.
      title: update.title ?? pr.title,
      ...(update.body !== undefined ? { description: update.body } : {}),
      ...(update.base !== undefined ? { destination: { branch: { name: update.base } } } : {}),
    },
  })
}

interface RawPipelineRun {
  uuid: string
  state?: { name?: string; result?: { name?: string } }
}

/**
 * Starts the source branch's pipeline again when its latest run failed. Bitbucket Pipelines reruns a whole pipeline,
 * not single steps, so this is one run; a fork's pipelines run in the fork, where this account may not reach.
 */
export async function rerunChecks(cwd: string, url: string): Promise<RerunReport> {
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  if (isFork(pr)) throw new Error('This pull request comes from a fork, whose pipelines run in the fork.')
  const branch = pr.source.branch.name
  const page = await repoApi<{ values: RawPipelineRun[] }>(
    a,
    `/pipelines/?target.branch=${q(branch)}&sort=-created_on&pagelen=1`,
  )
  const state = page.values[0]?.state
  const failed = state?.result?.name === 'FAILED' || state?.result?.name === 'ERROR'
  const { restarted, refused } = await restartEach(failed ? [branch] : [], (name) =>
    repoApi(a, '/pipelines/', {
      method: 'POST',
      body: { target: { type: 'pipeline_ref_target', ref_type: 'branch', ref_name: name } },
    }),
  )
  return { restarted, later: [], running: state && !state.result ? 1 : 0, refused }
}

registerForgeAdapter({
  id: 'bitbucket',
  mergedPullRequest,
  hasConflicts,
  commitsBetween,
  repositoryAccount,
  checkAccess,
  pullRequestStatus,
  pullRequestMarks,
  pullRequestDraft,
  createPullRequest,
  findOpenPullRequest,
  checksFeedback,
  branchCiRuns,
  ciRunLogs,
  listPullRequests,
  onePullRequest,
  pullRequestPage,
  mergeOptions,
  pullRequestAction,
  pullRequestBody,
  pullRequestTimeline,
  pullRequestFiles,
  reviewThreads,
  replyToThread,
  resolveThread,
  requestReviews,
  submitReview,
  // Every top-level comment, on a file or not, is a thread that `reviewThreads` already returns.
  conversation: async () => [],
  pullRequestCandidates,
  searchPeople,
  comment,
  lineComment,
  editComment,
  deleteComment,
  setThreadStatus,
  react,
  removeReviewers,
  withdrawReview,
  updatePullRequest,
  rerunChecks,
  noVerdictChecks,
  listIssues,
  issueDetails,
  publishRepository,
  searchRepositories,
})
