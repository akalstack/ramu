// GitLab merge requests, pipelines and issues through the REST API (v4), with a token saved in Settings, the user's
// own `glab` sign-in or a `GITLAB_TOKEN`. Like github.ts, Git runs with argument arrays only; the token is sent only to the project's origin.
import type { CiJob } from '@ramu/shared/ciOutage'
import { reviewAnswers } from '@ramu/shared/pullRequestAnswers'
import { mapBounded } from '@ramu/shared/mapBounded'
import type { ForgeTrackerIssue, ForgeTrackerRead } from './trackerIssues'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type {
  ForgeProblem,
  ForgeAccessReport,
  ForgeAvailability,
  ForgeCheck,
  ForgeCheckResult,
  ForgeCheckState,
  ForgeRepositoryAccount,
  ForgeRepositorySummary,
  ForgeStatus,
  ForgeServiceAccount,
  GitlabSummary,
  IssueChoices,
  MergeMethod,
  MergeOptions,
  MissingReview,
  MergedPullRequest,
  MergeQueueRemoval,
  MergeRules,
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
  PullRequestReaction,
  PullRequestSide,
  PullRequestThreadStatus,
  PullRequestUpdate,
  PullRequestCandidates,
  PullRequestPerson,
} from '@ramu/shared/types'
import { REVIEW_REFUSED } from '@ramu/shared/mergeWait'
import { ISSUE_CHOICES } from '@ramu/shared/types'
import { unsupportedPullRequestText, unsupportedVerdictText } from '@ramu/shared/pullRequestSupport'
import { glabHosts, parseGitlabRemote, type GitlabProject } from '@ramu/shared/forgeHosts'
import { redactSecrets } from '@ramu/shared/forgeRemote'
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
  startCursor,
  type ListCursor,
} from '@ramu/shared/listPages'
import type { IssueDetail, IssuePerson, IssueState } from '@ramu/shared/issues'
import { ReviewActivityCache } from './reviewActivityCache'
import { checksRollup, withPullRequestWaiting } from '@ramu/shared/pullRequests'
import { findExecutable } from '../../providers/providerBinaries'
import {
  ForgeError,
  throwRefusal,
  failureExcerpt,
  pullRequestDraft,
  forgetForgeRemote,
  publishRemoteUrl,
} from './github'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { missingScopes } from '@ramu/shared/forgeScopes'
import {
  asCandidates,
  attempt,
  forgeProblem,
  problemSentence,
  recentPeople,
  RECENT_PULL_REQUESTS,
  type RecentPerson,
} from './problems'
import { savedGitlabCredential, savedGitlabCredentials } from './gitlabCredentials'
import { unpickedText } from './savedAccounts'
import { brokenBranchPrompt, FAILED_STEPS } from './buildLogs'

/** Where `glab` keeps its sign-ins: its own config directory, then the platform defaults. */
function glabConfigPaths(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = homedir()
  // An explicit config directory is the only one glab reads, so Ramu reads only it too.
  if (env.GLAB_CONFIG_DIR) return [join(env.GLAB_CONFIG_DIR, 'config.yml')]
  return [
    join(env.XDG_CONFIG_HOME ?? join(home, '.config'), 'glab-cli', 'config.yml'),
    join(home, 'Library', 'Application Support', 'glab-cli', 'config.yml'),
  ]
}

/** A token and how GitLab expects it: OAuth tokens from glab's web sign-in go as bearer tokens. */
interface GitlabAuth {
  token: string
  oauth?: boolean
}

/** Runs `glab` with an argument array and no prompts; resolves to its output, or null when it fails. */
function glab(executable: string, args: string[], env: NodeJS.ProcessEnv): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      executable,
      args,
      { encoding: 'utf8', timeout: 20_000, maxBuffer: 1024 * 1024, env: { ...env, NO_PROMPT: '1', NO_COLOR: '1' } },
      (error, stdout) => resolve(error ? null : stdout),
    )
  })
}

/** Leaves room for a request to finish before an OAuth token expires. */
const EXPIRY_MARGIN_MS = 2 * 60_000
const signInCache = new Map<string, { auth: GitlabAuth; until: number }>()

/**
 * Every GitLab host the person is signed in to with `glab`, with its token. A token glab keeps in the OS keyring is
 * asked of glab, and an OAuth token near its expiry is refreshed by glab first, so a web sign-in keeps working. Never
 * logged or returned to a client.
 */
export async function gitlabSignIns(
  env: NodeJS.ProcessEnv = process.env,
  executable: string | null = findExecutable('glab'),
): Promise<Map<string, GitlabAuth>> {
  let text: string | null = null
  for (const path of glabConfigPaths(env)) {
    text = await readFile(path, 'utf8').catch(() => null)
    if (text !== null) break
  }
  const signIns = new Map<string, GitlabAuth>()
  if (text === null) return signIns
  const now = Date.now()
  for (const [origin, host] of glabHosts(text.slice(0, 256 * 1024))) {
    const expired = host.oauth && host.expiresAt !== null && host.expiresAt - EXPIRY_MARGIN_MS <= now
    if (host.token && !expired) {
      signIns.set(origin, { token: host.token, oauth: host.oauth })
      continue
    }
    if (!executable) continue
    const key = `${env.GLAB_CONFIG_DIR ?? ''}\n${origin}`
    const cached = signInCache.get(key)
    if (cached && cached.until > now) {
      signIns.set(origin, cached.auth)
      continue
    }
    // Any authenticated request makes glab refresh an expired OAuth token and store the new one.
    if (expired) await glab(executable, ['api', '--hostname', origin, 'user'], env)
    const token = (await glab(executable, ['config', 'get', 'token', '--host', origin], env))?.trim()
    if (!token) continue
    const auth = { token, oauth: host.oauth }
    // Ask glab again once the token may have changed: an OAuth token lasts two hours, a keyring token until sign-out.
    signInCache.set(key, { auth, until: host.oauth ? now + 10 * 60_000 : now + 5 * 60_000 })
    signIns.set(origin, auth)
  }
  return signIns
}

type TokenSource = 'saved' | 'cli' | 'environment'

/** The server `GITLAB_TOKEN` is for: `GITLAB_HOST`, else gitlab.com. */
const environmentOrigin = (env: NodeJS.ProcessEnv) =>
  (env.GITLAB_HOST ?? 'gitlab.com')
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '')
    .toLowerCase()

/**
 * The token for one origin, and where it came from: the account saved in Settings for it that `cwd`'s project
 * identity may use (else the chosen or only one), else `glab`'s, else `GITLAB_TOKEN`, which applies to gitlab.com or
 * to `GITLAB_HOST`. Several saved accounts with no choice throw rather than pick one silently.
 */
export async function gitlabToken(
  origin: string,
  env: NodeJS.ProcessEnv = process.env,
  cwd?: string,
): Promise<(GitlabAuth & { source: TokenSource }) | null> {
  const saved = await savedGitlabCredential(origin, cwd)
  if (saved.kind === 'saved') return { token: saved.value.token, source: 'saved' }
  if (saved.kind === 'ambiguous') throw new ForgeError(unpickedText('GitLab', origin, saved), 'choose-account')
  const cli = (await gitlabSignIns(env)).get(origin)
  if (cli) return { ...cli, source: 'cli' }
  const token = env.GITLAB_TOKEN ?? env.GL_TOKEN
  if (token && environmentOrigin(env) === origin) return { token, source: 'environment' }
  if (saved.held) throw new ForgeError(unpickedText('GitLab', origin, saved), 'signed-out')
  return null
}

type FoundAccount = GitlabAuth & { origin: string; source: TokenSource; id?: string }

/**
 * Every GitLab account this host can use, with its token: each one saved in Settings, else glab's for its server,
 * else the environment's.
 */
async function gitlabAccounts(env: NodeJS.ProcessEnv, hasCli?: boolean): Promise<FoundAccount[]> {
  const found: FoundAccount[] = (await savedGitlabCredentials()).map(({ id, origin, token }) => ({
    id,
    origin,
    token,
    source: 'saved',
  }))
  const saved = new Set(found.map((account) => account.origin))
  for (const [origin, auth] of await gitlabSignIns(env, hasCli === false ? null : undefined))
    if (!saved.has(origin)) found.push({ ...auth, origin, source: 'cli' })
  const environment = env.GITLAB_TOKEN ?? env.GL_TOKEN
  if (environment && !found.some((account) => account.origin === environmentOrigin(env)))
    found.push({ origin: environmentOrigin(env), token: environment, source: 'environment' })
  return found
}

/** The GitLab accounts this host can use and, when asked to check, who each one is. */
export async function gitlabSummary(
  check: boolean,
  options: {
    env?: NodeJS.ProcessEnv
    fetch?: typeof fetch
    hasCli?: boolean
    /** The saved accounts, listed each on its own; a login a check learns is recorded on its account. */
    saved?: { list(): ForgeServiceAccount[]; recordLogin(id: string, login: string): void }
  } = {},
): Promise<GitlabSummary> {
  const found = await gitlabAccounts(options.env ?? process.env, options.hasCli)
  const checked = await Promise.all(
    found.map(async ({ origin, source, id, ...auth }) => {
      if (!check) return { id, account: { origin, source, login: null, state: 'unchecked' as const } }
      try {
        const target = { origin, ...auth, fetch: options.fetch ?? fetch }
        const [user, token] = await Promise.all([
          gitlabApi<{ username?: string }>(target, '/user'),
          // Personal, project and group access tokens say their scopes; a glab OAuth sign-in cannot, so it says nothing.
          auth.oauth
            ? null
            : gitlabApi<{ scopes?: string[] } | null>(target, '/personal_access_tokens/self').catch(() => null),
        ])
        if (id && user?.username) options.saved?.recordLogin(id, user.username)
        const missing = token?.scopes ? missingScopes('gitlab', token.scopes) : []
        return {
          id,
          account: {
            origin,
            source,
            login: user?.username ?? null,
            state: 'ok' as const,
            ...(missing.length ? { missingScopes: missing } : {}),
          },
        }
      } catch (error) {
        const failed = { state: 'failed' as const, error: redactSecrets(String((error as Error).message)) }
        return { id, account: { origin, source, login: null, ...failed } }
      }
    }),
  )
  return {
    cli: (options.hasCli ?? findExecutable('glab') !== null) ? 'installed' : 'no-cli',
    accounts: checked.map((entry) => entry.account),
    ...(options.saved
      ? {
          saved: options.saved.list().map((account) => {
            const result = checked.find((entry) => entry.id === account.id)?.account
            if (!result) return account
            return {
              ...account,
              login: result.login ?? account.login,
              state: result.state,
              ...('error' in result ? { error: result.error } : {}),
              ...('missingScopes' in result ? { missingScopes: result.missingScopes } : {}),
            }
          }),
        }
      : {}),
  }
}

/** Whether this host signs in to any GitLab server, so review requests there can be watched. */
export async function gitlabSignedIn(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  return (await gitlabAccounts(env)).length > 0
}

/**
 * Open merge requests where the signed-in account is a reviewer, on every GitLab server this host signs in to, each
 * with its project's path, and the servers read. Throws when a server could not be read, so a partial list is never taken for the whole.
 */
export async function gitlabReviewRequests(
  options: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch } = {},
): Promise<{ origins: string[]; requests: { origin: string; project: string; pr: PullRequestSummary }[] }> {
  const request = options.fetch ?? fetch
  const accounts = await gitlabAccounts(options.env ?? process.env)
  const lists = await Promise.all(
    accounts.map(async ({ origin, source: _source, id: _id, ...auth }) => {
      const target = { origin, ...auth, fetch: request }
      const user = await gitlabApi<{ username?: string } | null>(target, '/user')
      if (!user?.username) throw new ForgeError(`GitLab on ${origin} did not say who is signed in.`, null)
      const username = user.username
      const query = new URLSearchParams({
        scope: 'all',
        state: 'opened',
        reviewer_username: username,
        order_by: 'updated_at',
        per_page: '50',
      })
      const raw = await gitlabApi<RawListMergeRequest[] | null>(target, `/merge_requests?${query}`)
      return (raw ?? []).map((entry) => ({
        origin,
        project: entry.references?.full?.replace(/!\d+$/, '') ?? projectPathOf(entry.web_url),
        pr: parseListMergeRequest(entry, username),
      }))
    }),
  )
  // Two accounts on one server may both be asked to review the same merge request.
  const seen = new Set<string>()
  return {
    origins: [...new Set(accounts.map((account) => account.origin))],
    requests: lists.flat().filter((entry) => !seen.has(entry.pr.url) && seen.add(entry.pr.url)),
  }
}

/**
 * Open merge requests the signed-in account opened, is assigned or is asked to review, on every GitLab server this
 * host signs in to, so the Pull requests page lists them even in projects Ramu does not hold. A server that cannot be
 * read is left out; the others still list.
 */
export async function gitlabInvolvedPullRequests(
  options: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch } = {},
): Promise<InvolvedPullRequest[]> {
  const request = options.fetch ?? fetch
  const accounts = await gitlabAccounts(options.env ?? process.env)
  const lists = await Promise.all(
    accounts.map(async ({ origin, source: _source, id: _id, ...auth }) => {
      const target = { origin, ...auth, fetch: request }
      try {
        const user = await gitlabApi<{ username?: string } | null>(target, '/user')
        const username = user?.username
        if (!username) return []
        const search = (scope: Record<string, string>) =>
          gitlabApi<RawListMergeRequest[] | null>(
            target,
            `/merge_requests?${new URLSearchParams({ state: 'opened', order_by: 'updated_at', per_page: '50', ...scope })}`,
          ).then((raw) => raw ?? [])
        const [opened, assigned, review] = await Promise.all([
          search({ scope: 'created_by_me' }),
          search({ scope: 'assigned_to_me' }),
          search({ scope: 'all', reviewer_username: username }),
        ])
        const seen = new Set<string>()
        const items = [...opened, ...review, ...assigned]
          .filter((raw) => !seen.has(raw.web_url) && seen.add(raw.web_url))
          .map((raw): InvolvedPullRequest => {
            const repository = raw.references?.full?.replace(/!\d+$/, '') ?? projectPathOf(raw.web_url)
            return {
              service: 'gitlab',
              origin,
              repository,
              remote: `https://${origin}/${repository}.git`,
              viewer: username,
              pr: parseListMergeRequest(raw, username),
            }
          })
        return await mapBounded(items, 4, async (item): Promise<InvolvedPullRequest> => {
          if (item.pr.group !== 'review') return item
          const viewerReview = await gitlabActivityCache
            .read(item.pr.url, `${item.pr.updatedAt}\0${item.pr.headCommit ?? ''}`, async () => {
              const base = `/projects/${encode(item.repository)}/merge_requests/${item.pr.number}`
              const [discussions, approvals, reviewers] = await Promise.all([
                gitlabApi<RawDiscussion[]>(target, `${base}/discussions?per_page=100`),
                gitlabApi<RawApprovals>(target, `${base}/approvals`).catch(() => null),
                gitlabApi<RawReviewerState[]>(target, `${base}/reviewers`).catch(() => null),
              ])
              return gitlabViewerReviewFromParts(discussions, username, approvals, reviewers) ?? null
            })
            .catch(() => null)
          return viewerReview ? { ...item, pr: { ...item.pr, viewerReview } } : item
        })
      } catch (error) {
        console.error(`Merge requests on ${origin}:`, redactSecrets(String((error as Error).message)))
        return []
      }
    }),
  )
  // Two accounts on one server may both be involved in the same merge request; the first one lists it.
  const seen = new Set<string>()
  return lists.flat().filter((entry) => !seen.has(entry.pr.url) && seen.add(entry.pr.url))
}

/** `group/project` from a merge request's address. */
const projectPathOf = (url: string) => /^https?:\/\/[^/]+\/(.+?)\/-\/merge_requests\//.exec(url)?.[1] ?? url

/** Self-managed GitLab servers the person has signed in to, so their remotes are recognised as GitLab. */
export async function knownGitlabHosts(): Promise<Set<string>> {
  const hosts = new Set((await gitlabSignIns()).keys())
  for (const saved of await savedGitlabCredentials()) hosts.add(saved.origin)
  if (process.env.GITLAB_HOST) hosts.add(process.env.GITLAB_HOST.replace(/^https?:\/\//, '').toLowerCase())
  return hosts
}

/** The GitLab project behind a checkout's publish remote. */
export async function gitlabProjectOf(cwd: string): Promise<GitlabProject | null> {
  const url = await publishRemoteUrl(cwd)
  return url ? parseGitlabRemote(url) : null
}

interface Access extends GitlabAuth {
  cwd: string
  project: GitlabProject
  source: TokenSource
  fetch: typeof fetch
}

const encode = (path: string) => encodeURIComponent(path)

async function access(cwd: string, request: typeof fetch = fetch): Promise<Access> {
  const project = await gitlabProjectOf(cwd)
  if (!project) throw new ForgeError('This repository has no GitLab remote.', 'no-remote')
  const found = await gitlabToken(project.origin, process.env, cwd)
  if (!found)
    throw new ForgeError(
      `Sign in to ${project.origin} with glab (glab auth login), or set GITLAB_TOKEN, to use merge requests here.`,
      'signed-out',
    )
  return { cwd, project, ...found, fetch: request }
}

/** One API request. Bounded in time and size; errors never echo the token or the response body. */
export async function gitlabApi<T>(
  target: GitlabAuth & Pick<Access, 'fetch'> & { origin: string },
  path: string,
  init: { method?: string; body?: unknown; text?: boolean; graphql?: boolean; refusal?: boolean } = {},
): Promise<T> {
  const response = await target
    .fetch(init.graphql ? `https://${target.origin}/api/graphql` : `https://${target.origin}/api/v4${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...(target.oauth ? { Authorization: `Bearer ${target.token}` } : { 'PRIVATE-TOKEN': target.token }),
        Accept: init.text ? 'text/plain' : 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
    .catch(() => {
      throw new ForgeError(`Could not reach ${target.origin}. Check the network and try again.`, null)
    })
  if (response.status === 401)
    throw new ForgeError(`The GitLab sign-in for ${target.origin} expired. Sign in again with glab.`, 'signed-out', 401)
  if (init.refusal) await throwRefusal(response)
  if (response.status === 403) throw new ForgeError('This GitLab account does not have permission for that.', null, 403)
  if (response.status === 404)
    throw new ForgeError('GitLab could not find that project, or this account cannot see it.', null, 404)
  if (!response.ok)
    throw new ForgeError(`GitLab answered ${response.status}. Try again in a moment.`, null, response.status)
  const text = await response.text()
  if (text.length > 8 * 1024 * 1024) throw new ForgeError('GitLab sent more than Ramu reads at once.', null)
  // Job logs are plain text; everything else is JSON.
  if (init.text) return text as T
  return (text ? JSON.parse(text) : null) as T
}

const projectApi = <T = unknown>(a: Access, path = '', init?: { method?: string; body?: unknown; refusal?: boolean }) =>
  gitlabApi<T>({ ...a, origin: a.project.origin }, `/projects/${encode(a.project.path)}${path}`, init)

/**
 * One GraphQL mutation on the merge request `iid`, for what the REST API lacks. GitLab answers a mutation it does not
 * know (an older self-managed server) or refuses with `errors`, which come back as one sentence.
 */
async function mergeRequestMutation(a: Access, mutation: string, iid: number, missing: string): Promise<void> {
  const answer = await gitlabApi<{
    data?: Record<string, { errors?: string[] } | null> | null
    errors?: { message?: string }[]
  }>({ ...a, origin: a.project.origin }, '', {
    method: 'POST',
    graphql: true,
    body: {
      query: `mutation($projectPath: ID!, $iid: String!) { ${mutation}(input: { projectPath: $projectPath, iid: $iid }) { errors } }`,
      variables: { projectPath: a.project.path, iid: String(iid) },
    },
  })
  if (answer?.errors?.some((error) => /doesn't exist|undefined field/i.test(error.message ?? '')))
    throw new Error(missing)
  const refused = [
    ...(answer?.errors?.map((error) => error.message ?? '') ?? []),
    ...(answer?.data?.[mutation]?.errors ?? []),
  ]
    .filter(Boolean)
    .join(' ')
  if (refused) throw new Error(`GitLab refused: ${refused.slice(0, 300)}`)
}

/** The names of the project's CI/CD variables; values are never read back. */
export async function gitlabVariableNames(cwd: string, request: typeof fetch = fetch): Promise<string[]> {
  const a = await access(cwd, request)
  const variables = await projectApi<{ key: string }[]>(a, '/variables?per_page=100')
  return (variables ?? []).map((variable) => variable.key)
}

/**
 * Writes CI/CD variables, protected (default branch pipelines only) and masked in job logs when GitLab can mask the
 * value; an existing variable of the same name is updated in place.
 */
export async function setGitlabVariables(
  cwd: string,
  values: Record<string, string>,
  request: typeof fetch = fetch,
): Promise<void> {
  const a = await access(cwd, request)
  const existing = new Set(
    ((await projectApi<{ key: string }[]>(a, '/variables?per_page=100')) ?? []).map((v) => v.key),
  )
  for (const [key, value] of Object.entries(values)) {
    // GitLab masks only single-line values of eight characters or more from its own alphabet.
    const masked = value.length >= 8 && /^[A-Za-z0-9+/=@:.~_-]+$/.test(value)
    const body = { value, protected: true, masked }
    if (existing.has(key)) await projectApi(a, `/variables/${encode(key)}`, { method: 'PUT', body })
    else await projectApi(a, '/variables', { method: 'POST', body: { key, ...body } })
  }
}

interface RawMergeRequest {
  author?: { username?: string } | null
  iid: number
  title: string
  web_url: string
  state: 'opened' | 'closed' | 'merged' | 'locked'
  draft?: boolean
  work_in_progress?: boolean
  target_branch: string
  source_branch: string
  sha?: string
  detailed_merge_status?: string
  has_conflicts?: boolean
  /** `auto_merge` is the current name; servers before GitLab 17 send only `merge_when_pipeline_succeeds`. */
  auto_merge?: boolean
  merge_when_pipeline_succeeds?: boolean
}

interface RawJob {
  id: number
  name: string
  status: string
  allow_failure?: boolean
  web_url?: string
  created_at?: string
  started_at?: string | null
  /** Why a failed job failed, such as `runner_system_failure` or `stuck_or_timeout_failure`. */
  failure_reason?: string
}

/** A pipeline job in the shape every host's jobs are read in. */
export function gitlabCiJob(job: RawJob): CiJob {
  const status =
    job.status === 'running'
      ? 'running'
      : ['success', 'failed', 'canceled', 'skipped', 'manual'].includes(job.status)
        ? 'completed'
        : 'queued'
  const conclusion =
    status !== 'completed'
      ? null
      : job.status === 'failed'
        ? 'failure'
        : job.status === 'canceled'
          ? 'cancelled'
          : job.status === 'manual'
            ? 'skipped'
            : job.status
  return {
    name: job.name,
    status,
    conclusion,
    started: !!job.started_at,
    queuedAt: job.created_at ? Date.parse(job.created_at) : null,
    ...(job.failure_reason ? { message: job.failure_reason } : {}),
  }
}

/** Pipeline job states as check states. A failure the pipeline allows does not fail the merge request. */
export function jobState(job: Pick<RawJob, 'status' | 'allow_failure'>): ForgeCheckState {
  if (job.status === 'success') return 'success'
  if (job.status === 'failed') return job.allow_failure ? 'skipped' : 'failure'
  if (job.status === 'skipped' || job.status === 'canceled' || job.status === 'manual') return 'skipped'
  return 'pending'
}

/** The latest run of each job; a retried job replaces its earlier attempt. */
export function parseJobs(jobs: RawJob[]): ForgeCheck[] {
  const latest = new Map<string, RawJob>()
  for (const job of jobs) if ((latest.get(job.name)?.id ?? -1) < job.id) latest.set(job.name, job)
  return [...latest.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((job) => ({ name: job.name, state: jobState(job), url: job.web_url ?? null }))
}

interface RawReviewerState {
  user?: { username?: string }
  /** `unreviewed`, `review_started`, `reviewed`, `requested_changes`, `approved`, `unapproved` or `review_failed`. */
  state?: string
}

interface RawApprovals {
  approved?: boolean
  approved_by?: unknown[]
  /** Approvals the project's rules still need; absent on a GitLab too old to say. */
  approvals_left?: number
}

/**
 * Whether someone approved the merge request. GitLab's `approved` only says the approval rules are met, which a
 * project with no rules (gitlab.com's free default) answers true for every merge request nobody has reviewed.
 */
export const approvedBySomeone = (approvals: RawApprovals | null) =>
  approvals?.approved === true && (approvals.approved_by?.length ?? 0) > 0

const approverNames = (approvals: RawApprovals | null) =>
  (approvals?.approved_by ?? [])
    .map((entry) => (entry as { user?: { username?: string } } | null)?.user?.username)
    .filter((name): name is string => !!name)

function reviewDecision(status: string | undefined, approved: boolean): PullRequestReviewDecision {
  if (status === 'requested_changes') return 'changes-requested'
  if (approved) return 'approved'
  if (status === 'not_approved') return 'review-required'
  return null
}

export function parseMergeRequest(raw: RawMergeRequest, approved: boolean, checks: ForgeCheck[]): PullRequestInfo {
  return {
    number: raw.iid,
    title: raw.title,
    url: raw.web_url,
    state: raw.state === 'merged' ? 'merged' : raw.state === 'opened' ? 'open' : 'closed',
    draft: Boolean(raw.draft ?? raw.work_in_progress),
    baseBranch: raw.target_branch,
    headBranch: raw.source_branch,
    ...(raw.sha ? { headCommit: raw.sha } : {}),
    ...(raw.author?.username ? { author: raw.author.username } : {}),
    mergeable: gitlabMergeability(raw),
    ...((raw.auto_merge ?? raw.merge_when_pipeline_succeeds) === undefined
      ? {}
      : { autoMerge: !!(raw.auto_merge || raw.merge_when_pipeline_succeeds) }),
    reviewDecision: reviewDecision(raw.detailed_merge_status, approved),
    checks,
  }
}

/** The merge request `url` names, or the newest one for the checked-out branch. */
async function mergeRequest(a: Access, url?: string): Promise<RawMergeRequest | null> {
  const iid = url ? /\/-\/merge_requests\/(\d+)/.exec(url)?.[1] : undefined
  if (iid) return projectApi(a, `/merge_requests/${iid}`) as Promise<RawMergeRequest>
  const local = await currentBranch(a.cwd)
  if (!local) return null
  const branch = await publishedBranch(a.cwd, local)
  const list = (await projectApi(
    a,
    `/merge_requests?source_branch=${encode(branch)}&state=all&order_by=updated_at&per_page=1`,
  )) as RawMergeRequest[]
  return list[0] ?? null
}

async function checksOf(a: Access, iid: number): Promise<ForgeCheck[]> {
  const pipelines = (await projectApi(a, `/merge_requests/${iid}/pipelines?per_page=1`)) as { id: number }[]
  const pipeline = pipelines[0]
  if (!pipeline) return []
  return parseJobs(
    (await projectApi(a, `/pipelines/${pipeline.id}/jobs?per_page=100&include_retried=true`)) as RawJob[],
  )
}

export async function pullRequestStatus(cwd: string, url?: string): Promise<ForgeStatus> {
  let a: Access
  try {
    a = await access(cwd)
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, service: 'gitlab', pullRequest: null }
    throw error
  }
  const raw = await mergeRequest(a, url)
  if (!raw) return { availability: 'ready', service: 'gitlab', pullRequest: null }
  const problems: ForgeProblem[] = []
  const [approvals, checks] = await Promise.all([
    // Approvals only refine the review state the merge request already gives, so their absence needs no note.
    projectApi<RawApprovals>(a, `/merge_requests/${raw.iid}/approvals`).catch(() => null),
    attempt(problems, 'gitlab', 'checks', () => checksOf(a, raw.iid)),
  ])
  return {
    availability: 'ready',
    service: 'gitlab',
    pullRequest: {
      ...parseMergeRequest(raw, approvedBySomeone(approvals), checks ?? []),
      ...(problems.length ? { problems } : {}),
    },
  }
}

const MARKS_TOGETHER = 50
/** A pipeline in one of these states moves no more, so its own time of change covers its jobs. */
const PIPELINE_OVER = new Set(['SUCCESS', 'FAILED', 'CANCELED', 'SKIPPED'])

/**
 * GitLab's marks: one query for each project. The jobs of a pipeline still going are not part of it, so they are read.
 * An older self-managed server that lacks a field answers with errors only, and its merge requests are read as before.
 */
export async function pullRequestMarks(targets: PullRequestTarget[]): Promise<PullRequestMarks> {
  const marks: PullRequestMarks = new Map()
  const found: { target: PullRequestTarget; access: Access; id: number }[] = []
  for (const target of targets) {
    const a = await access(target.cwd).catch(() => null)
    const id = Number(/\/-\/merge_requests\/(\d+)/.exec(target.url)?.[1])
    if (a && id) found.push({ target, access: a, id })
  }
  const groups = targetGroups(found, (a) => [a.project.origin, a.token, a.project.path].join('\0'), MARKS_TOGETHER)
  await Promise.all(
    groups.map(async ({ access: a, targets: own }) => {
      const answer = await gitlabApi<{
        data?: {
          project?: {
            mergeRequests?: { nodes?: { iid: string; headPipeline?: { status?: string } | null }[] | null } | null
          } | null
        } | null
      }>({ ...a, origin: a.project.origin }, '', {
        method: 'POST',
        graphql: true,
        body: {
          query: `query($path: ID!, $iids: [String!]) { project(fullPath: $path) { mergeRequests(iids: $iids, first: 100) {
            nodes { iid state draft title targetBranch updatedAt diffHeadSha detailedMergeStatus approved
              mergeWhenPipelineSucceeds approvedBy { nodes { username } } headPipeline { id status updatedAt } } } } }`,
          variables: { path: a.project.path, iids: [...own.keys()].map(String) },
        },
      }).catch(() => null)
      for (const node of answer?.data?.project?.mergeRequests?.nodes ?? []) {
        const checks = !!node.headPipeline?.status && PIPELINE_OVER.has(node.headPipeline.status)
        for (const target of own.get(Number(node.iid)) ?? []) marks.set(target, { mark: JSON.stringify(node), checks })
      }
    }),
  )
  return marks
}

/** The open merge request from `branch` into `base`, or null. */
export async function findOpenPullRequest(
  cwd: string,
  branch: string,
  base: string,
): Promise<OpenedPullRequest | null> {
  const [found] = await projectApi<{ iid: number; web_url: string }[]>(
    await access(cwd),
    `/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}&target_branch=${encodeURIComponent(base)}`,
  )
  return found ? { url: found.web_url, number: found.iid } : null
}

export async function createPullRequest(cwd: string, input: PullRequestCreateInput): Promise<OpenedPullRequest> {
  const branch = input.sourceBranch ?? (await currentBranch(cwd))
  if (!branch) throw new Error('Switch to a branch before opening a merge request.')
  const a = await access(cwd)
  const title = input.draft && !/^draft:/i.test(input.title) ? `Draft: ${input.title}` : input.title
  try {
    const opened = await projectApi<{ iid: number; web_url: string }>(a, '/merge_requests', {
      method: 'POST',
      body: { source_branch: branch, target_branch: input.base, title, description: input.body },
    })
    return { url: opened.web_url, number: opened.iid }
  } catch (error) {
    // A lost reply does not say whether it was created; look before reporting, so a retry never opens a duplicate.
    const existing = await findOpenPullRequest(cwd, branch, input.base).catch(() => null)
    if (existing) return existing
    throw error
  }
}

/**
 * A job trace as plain log lines. Besides timestamps, gitlab.com's runners start each line with its stream (`00O`,
 * `01E`, `+` for a continued line) and mark collapsible sections with lines of their own; none of it is the log.
 */
export function gitlabJobLog(trace: string): string {
  return failureExcerpt(
    trace
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
      .split(/\r?\n/)
      .flatMap((line) => {
        const text = line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z /, '').replace(/^\d{2}[OE]\+? ?/, '')
        const marker = /^section_(?:start|end):\d+:[\w.-]+(?:\[[^\]]*\])?\r?/.exec(text)
        if (!marker) return [text]
        // Older runners put the section's first line after its marker; a marker on its own is dropped.
        const rest = text.slice(marker[0].length)
        return rest ? [rest] : []
      })
      .join('\n'),
  )
}

/** One section per failed job, with the end of its trace. */
async function failedJobSections(a: Access, failed: ForgeCheck[]): Promise<string[]> {
  const sections: string[] = []
  for (const check of failed.slice(0, 5)) {
    const id = check.url ? /\/-\/jobs\/(\d+)/.exec(check.url)?.[1] : undefined
    let unreadable: string | null = null
    const log = id
      ? await gitlabApi<string>(
          { ...a, origin: a.project.origin },
          `/projects/${encode(a.project.path)}/jobs/${id}/trace`,
          { text: true },
        ).then(
          (text) => (typeof text === 'string' ? text : ''),
          (error: unknown) => {
            unreadable = problemSentence(forgeProblem('gitlab', 'check-logs', error))
            return ''
          },
        )
      : ''
    const excerpt = log ? gitlabJobLog(log) : ''
    sections.push(
      `### ${check.name}${check.url ? ` (${check.url})` : ''}\n${excerpt ? ['```', excerpt, '```'].join('\n') : (unreadable ?? 'No log available.')}`,
    )
  }
  return sections
}

export async function checksFeedback(cwd: string, url?: string): Promise<string> {
  const a = await access(cwd)
  const raw = await mergeRequest(a, url)
  if (!raw) throw new Error('This branch has no merge request.')
  const mr = parseMergeRequest(raw, false, await checksOf(a, raw.iid))
  const failed = mr.checks.filter((check) => check.state === 'failure')
  if (!failed.length) throw new Error('No failing pipeline jobs.')
  return redactSecrets(
    [
      `Fix the failing pipeline jobs on merge request !${mr.number} (${mr.title}):`,
      '',
      ...(await failedJobSections(a, failed)),
    ].join('\n'),
  )
}

async function pipelineJobs(a: Access, sha: string): Promise<ForgeCheck[]> {
  const pipelines = (await projectApi(a, `/pipelines?sha=${encode(sha)}&per_page=1`)) as { id: number }[]
  const pipeline = pipelines[0]
  if (!pipeline) return []
  return parseJobs(
    (await projectApi(a, `/pipelines/${pipeline.id}/jobs?per_page=100&include_retried=true`)) as RawJob[],
  )
}

/** The latest pipeline's jobs on one commit, such as a push to the default branch. */
export async function commitChecks(cwd: string, sha: string): Promise<ForgeCheck[]> {
  return pipelineJobs(await access(cwd), sha)
}

interface RawPipeline {
  id: number
  status?: string
  sha?: string
  web_url?: string
  source?: string
  created_at?: string
  updated_at?: string
}

/** A pipeline in the shape every host's runs are read in; `jobs` are read only for one that failed. */
export function gitlabCiRun(pipeline: RawPipeline, jobs: CiJob[] = []): CiRun {
  const done: Record<string, string> = {
    success: 'success',
    failed: 'failure',
    canceled: 'cancelled',
    skipped: 'skipped',
    manual: 'neutral',
  }
  const conclusion = done[pipeline.status ?? ''] ?? null
  const status = conclusion ? 'completed' : pipeline.status === 'running' ? 'running' : 'queued'
  return {
    id: String(pipeline.id),
    name: `Pipeline #${pipeline.id}`,
    sha: pipeline.sha ?? '',
    url: pipeline.web_url ?? null,
    status,
    conclusion,
    at: Date.parse((conclusion ? pipeline.updated_at : pipeline.created_at) ?? pipeline.created_at ?? '') || 0,
    jobs,
  }
}

/** The newest pipelines on a branch, with the jobs of each one that failed. */
export async function branchCiRuns(cwd: string, branch: string): Promise<CiRun[]> {
  const a = await access(cwd)
  const pipelines = (await projectApi(a, `/pipelines?ref=${encode(branch)}&per_page=10`)) as RawPipeline[]
  const runs: CiRun[] = []
  for (const pipeline of pipelines.slice(0, 10)) {
    const jobs =
      pipeline.status === 'failed'
        ? ((await projectApi(a, `/pipelines/${pipeline.id}/jobs?per_page=100`)) as RawJob[]).map(gitlabCiJob)
        : []
    runs.push(gitlabCiRun(pipeline, jobs))
  }
  return runs
}

/** The end of each failed job's trace in one pipeline, through the same reader a failing merge request uses. */
export async function ciRunLogs(cwd: string, run: CiRun): Promise<string[]> {
  if (!/^\d+$/.test(run.id)) return []
  const a = await access(cwd)
  const failed = parseJobs((await projectApi(a, `/pipelines/${run.id}/jobs?per_page=100`)) as RawJob[])
    .filter((check) => check.state === 'failure')
    .slice(0, FAILED_STEPS)
  return failedJobSections(a, failed)
}

export async function commitChecksFeedback(cwd: string, sha: string, branch: string): Promise<string> {
  const a = await access(cwd)
  const failed = (await pipelineJobs(a, sha)).filter((check) => check.state === 'failure')
  if (!failed.length) throw new Error(`No pipeline jobs are failing on ${sha.slice(0, 7)}.`)
  return redactSecrets(brokenBranchPrompt(sha, branch, await failedJobSections(a, failed)))
}

interface RawIssue {
  iid: number
  title: string
  web_url: string
  labels?: string[]
  updated_at?: string
  description?: string | null
}

export async function listIssues(cwd: string, search: string): Promise<IssueChoices> {
  const a = await access(cwd)
  const query = search.trim() ? `&search=${encode(search.trim())}` : ''
  // One more than is listed tells whether there are more.
  const issues = (await projectApi(
    a,
    `/issues?state=opened&order_by=updated_at&per_page=${ISSUE_CHOICES + 1}${query}`,
  )) as RawIssue[]
  return {
    issues: issues.slice(0, ISSUE_CHOICES).map((issue) => ({
      number: issue.iid,
      title: issue.title,
      url: issue.web_url,
      labels: issue.labels ?? [],
      updatedAt: issue.updated_at ? Date.parse(issue.updated_at) : 0,
    })),
    truncated: issues.length > ISSUE_CHOICES,
  }
}

interface RawTrackerIssue extends RawIssue {
  state?: string
  assignees?: { username: string }[]
  references?: { full?: string }
}

const trackerIssue = (raw: RawTrackerIssue, fallback: string): ForgeTrackerIssue => ({
  number: raw.iid,
  // `group/project#12`: the path is what comes before the last `#`.
  repository: raw.references?.full?.replace(/#\d+$/, '') || fallback,
  title: raw.title,
  url: raw.web_url,
  state: raw.state === 'closed' ? 'closed' : 'open',
  status: raw.state === 'closed' ? 'Closed' : 'Open',
  assignees: (raw.assignees ?? []).map((user) => user.username),
  updatedAt: raw.updated_at ? Date.parse(raw.updated_at) || 0 : 0,
  body: raw.description ?? '',
})

interface RawIssuePerson {
  username: string
  avatar_url?: string | null
}
interface RawIssueDetail extends RawIssue {
  author?: RawIssuePerson | null
  created_at?: string
  assignees?: RawIssuePerson[]
  milestone?: { title: string } | null
}
interface RawIssueNote {
  id: number
  body: string
  system?: boolean
  created_at?: string
  author?: RawIssuePerson | null
}

const issuePerson = (person: RawIssuePerson | null | undefined): IssuePerson | null =>
  person ? { name: person.username, ...(person.avatar_url ? { avatarUrl: person.avatar_url } : {}) } : null

/** GitLab's answer for one issue and its latest notes; the ones GitLab wrote itself are left out. */
export function parseGitlabDetail(raw: RawIssueDetail, notes: readonly RawIssueNote[]): IssueDetail {
  return {
    body: raw.description ?? '',
    author: issuePerson(raw.author),
    createdAt: Date.parse(raw.created_at ?? '') || 0,
    assignees: (raw.assignees ?? []).flatMap((person) => issuePerson(person) ?? []),
    labels: (raw.labels ?? []).map((name) => ({ name })),
    milestone: raw.milestone?.title ?? null,
    priority: null,
    comments: notes
      .filter((note) => !note.system)
      .map((note) => ({
        id: String(note.id),
        author: issuePerson(note.author),
        body: note.body,
        at: Date.parse(note.created_at ?? '') || 0,
        url: `${raw.web_url}#note_${note.id}`,
      })),
    more: notes.length >= ISSUE_NOTES,
  }
}

/** Notes read with an issue: GitLab's own ones are among them, so more are asked for than comments are shown. */
const ISSUE_NOTES = 100

/** One issue of any project on this checkout's GitLab server in full. */
export async function gitlabIssueDetail(cwd: string, project: string, number: number): Promise<IssueDetail> {
  const a = await access(cwd)
  const server = { ...a, origin: a.project.origin }
  const issue = `/projects/${encode(project)}/issues/${number}`
  const [raw, notes] = await Promise.all([
    gitlabApi<RawIssueDetail>(server, issue),
    gitlabApi<RawIssueNote[]>(server, `${issue}/notes?sort=desc&order_by=created_at&per_page=${ISSUE_NOTES}`),
  ])
  return parseGitlabDetail(raw, notes)
}

/**
 * A page of Work → Issues for a GitLab checkout, newest change first from `cursor` (from the start without one): the
 * project's open issues, or with `assigned` those of any project on its server assigned to the signed-in account.
 */
export async function listTrackerIssues(
  cwd: string,
  cursor?: ListCursor,
  { assigned = false } = {},
): Promise<ForgeTrackerRead> {
  const a = await access(cwd)
  const from = cursor ?? startCursor('open')
  const page = Number(from.token) || 1
  const query = new URLSearchParams({
    state: 'opened',
    order_by: 'updated_at',
    sort: 'desc',
    per_page: String(LIST_PAGE),
    page: String(page),
    ...(from.before < Number.MAX_SAFE_INTEGER ? { updated_before: boundaryIso(from.before) } : {}),
  })
  const [user, raws] = await Promise.all([
    viewerOf(a),
    assigned
      ? gitlabApi<RawTrackerIssue[]>({ ...a, origin: a.project.origin }, `/issues?scope=assigned_to_me&${query}`)
      : projectApi<RawTrackerIssue[]>(a, `/issues?${query}`),
  ])
  // By address: issues of several projects repeat numbers.
  const issues = raws.map((raw) => trackerIssue(raw, a.project.path)).map((issue) => ({ ...issue, key: issue.url }))
  const next = advanceCursor(
    from,
    { rows: issues, next: raws.length >= LIST_PAGE ? String(page + 1) : null },
    'updated',
    Infinity,
  )
  return {
    viewer: user?.username ?? null,
    issues: next.rows.map(({ key: _key, ...issue }) => issue),
    cursor: next.cursor,
  }
}

/**
 * GitLab's own search of the project's issues, and with `mine` of those assigned to the signed-in account on the same
 * server too. A number also finds the project's issue with it.
 */
export async function searchTrackerIssues(
  cwd: string,
  query: string,
  state: IssueState | 'all',
  mine: boolean,
): Promise<ForgeTrackerRead> {
  const a = await access(cwd)
  const base = {
    ...(state === 'all' ? {} : { state: state === 'open' ? 'opened' : 'closed' }),
    order_by: 'updated_at',
    per_page: String(LIST_PAGE),
  }
  const text = new URLSearchParams({ ...base, search: query, in: 'title,description' })
  const number = /^#?(\d{1,9})$/.exec(query)?.[1]
  const [user, numbered, project, assigned] = await Promise.all([
    viewerOf(a),
    number
      ? projectApi<RawTrackerIssue[]>(a, `/issues?${new URLSearchParams({ ...base, 'iids[]': number })}`)
      : ([] as RawTrackerIssue[]),
    projectApi<RawTrackerIssue[]>(a, `/issues?${text}`),
    mine
      ? gitlabApi<RawTrackerIssue[]>({ ...a, origin: a.project.origin }, `/issues?scope=assigned_to_me&${text}`).catch(
          () => [] as RawTrackerIssue[],
        )
      : ([] as RawTrackerIssue[]),
  ])
  return {
    viewer: user?.username ?? null,
    issues: [...numbered, ...project, ...assigned].map((raw) => trackerIssue(raw, a.project.path)),
    capped: project.length >= LIST_PAGE || assigned.length >= LIST_PAGE,
  }
}

export async function issueDetails(cwd: string, number: number) {
  const a = await access(cwd)
  const issue = (await projectApi(a, `/issues/${number}`)) as RawIssue
  const body = (issue.description ?? '').trim().slice(0, 20_000)
  return {
    title: issue.title,
    url: issue.web_url,
    prompt: redactSecrets(
      `Work on GitLab issue #${issue.iid}: ${issue.title}\n${issue.web_url}${body ? `\n\n${body}` : ''}`,
    ),
  }
}

interface RawProject {
  path_with_namespace: string
  description: string | null
  visibility: 'private' | 'internal' | 'public'
  http_url_to_repo: string
  last_activity_at?: string
}

export function parseProjects(raw: RawProject[]): ForgeRepositorySummary[] {
  return raw
    .filter((project) => project.http_url_to_repo?.startsWith('https://'))
    .map((project) => ({
      fullName: project.path_with_namespace,
      description: project.description || null,
      private: project.visibility !== 'public',
      cloneUrl: project.http_url_to_repo,
      updatedAt: project.last_activity_at ? Date.parse(project.last_activity_at) : 0,
    }))
}

export async function searchRepositories(
  search: string,
  cwd?: string,
  origin = 'gitlab.com',
): Promise<ForgeRepositorySummary[]> {
  const found = await gitlabToken(origin, process.env, cwd)
  if (!found)
    throw new ForgeError(`Sign in to ${origin} with glab, or set GITLAB_TOKEN, to list projects.`, 'signed-out')
  const query = search.trim() ? `&search=${encode(search.trim())}` : ''
  return parseProjects(
    await gitlabApi<RawProject[]>(
      { origin, token: found.token, oauth: found.oauth, fetch },
      `/projects?membership=true&simple=true&order_by=last_activity_at&per_page=30${query}`,
    ),
  )
}

export async function publishRepository(cwd: string, input: PublishRepositoryInput): Promise<void> {
  const remotes = (await git(cwd, ['remote'])).trim().split('\n').filter(Boolean)
  if (remotes.includes('origin')) throw new Error('This repository already has an origin remote.')
  const origin = process.env.GITLAB_HOST?.replace(/^https?:\/\//, '').toLowerCase() || 'gitlab.com'
  const found = await gitlabToken(origin, process.env, cwd)
  if (!found) throw new ForgeError(`Sign in to ${origin} with glab, or set GITLAB_TOKEN, to publish.`, 'signed-out')
  const target = { origin, token: found.token, oauth: found.oauth, fetch }
  const [namespace, name] = input.name.includes('/')
    ? [input.name.slice(0, input.name.lastIndexOf('/')), input.name.slice(input.name.lastIndexOf('/') + 1)]
    : [null, input.name]
  const namespaceId = namespace
    ? (await gitlabApi<{ id: number }>(target, `/namespaces/${encode(namespace)}`)).id
    : undefined
  const project = await gitlabApi<RawProject>(target, '/projects', {
    method: 'POST',
    body: { name, path: name, visibility: input.visibility, ...(namespaceId ? { namespace_id: namespaceId } : {}) },
  })
  await git(cwd, ['remote', 'add', 'origin', project.http_url_to_repo])
  forgetForgeRemote(cwd)
  await pushRunningHooks(cwd, () => git(cwd, ['push', '-u', 'origin', 'HEAD']))
}

export async function repositoryAccount(cwd: string): Promise<ForgeRepositoryAccount> {
  const project = await gitlabProjectOf(cwd)
  if (!project) return { origin: null, login: null, source: 'none', ambiguous: false }
  const found = await gitlabToken(project.origin, process.env, cwd).catch(ambiguity)
  if (found === 'ambiguous') return { origin: project.origin, login: null, source: 'none', ambiguous: true }
  if (!found) return { origin: project.origin, login: null, source: 'none', ambiguous: false }
  const user = await gitlabApi<{ username?: string }>(
    { origin: project.origin, token: found.token, oauth: found.oauth, fetch },
    '/user',
  )
    .then((value) => value.username ?? null)
    .catch(() => null)
  return { origin: project.origin, login: user, source: found.source === 'saved' ? 'saved' : 'cli', ambiguous: false }
}

/** Several saved accounts with no choice, as a value; accounts all held by other identities count as none. */
const ambiguity = (error: unknown): 'ambiguous' | null => {
  if (error instanceof ForgeError && error.availability === 'choose-account') return 'ambiguous'
  if (error instanceof ForgeError && error.availability === 'signed-out') return null
  throw error
}

const unknown = (detail: string | null = null): ForgeCheckResult => ({ state: 'unknown', detail })

/** Developer (30) or higher can push and open merge requests. */
const WRITE_LEVEL = 30

export async function checkAccess(cwd: string): Promise<ForgeAccessReport> {
  const checkedAt = Date.now()
  const project = await gitlabProjectOf(cwd)
  const none = { source: 'none' as const, login: null, connectionId: null, ambiguous: false }
  if (!project)
    return {
      origin: null,
      account: none,
      api: { read: unknown('This repository has no GitLab remote.'), write: unknown() },
      transport: unknown(),
      checkedAt,
    }
  // Several saved accounts, or only other identities' ones, are reported with what to do rather than thrown.
  const found = await gitlabToken(project.origin, process.env, cwd).catch((error: unknown) => {
    if (error instanceof ForgeError) return error
    throw error
  })
  const transport = await git(cwd, ['ls-remote', '--exit-code', '--heads', 'origin'])
    .then((): ForgeCheckResult => ({ state: 'ok', detail: null }))
    .catch((): ForgeCheckResult => ({
      state: 'failed',
      detail: 'Git could not reach the remote with this host’s Git credentials.',
    }))
  if (!found || found instanceof ForgeError)
    return {
      origin: project.origin,
      account: { ...none, ambiguous: found?.availability === 'choose-account' },
      api: {
        read: unknown(
          found?.message ?? 'Save a GitLab token in Settings → Git, sign in with glab, or set GITLAB_TOKEN.',
        ),
        write: unknown(),
      },
      transport,
      checkedAt,
    }
  const target = { origin: project.origin, token: found.token, oauth: found.oauth, fetch }
  const login = await gitlabApi<{ username?: string }>(target, '/user')
    .then((user) => user.username ?? null)
    .catch(() => null)
  const account = {
    source: found.source === 'saved' ? ('saved' as const) : ('cli' as const),
    login,
    connectionId: null,
    ambiguous: false,
  }
  try {
    const details = await gitlabApi<{
      permissions?: { project_access?: { access_level: number } | null; group_access?: { access_level: number } | null }
    }>(target, `/projects/${encode(project.path)}`)
    const level = Math.max(
      details.permissions?.project_access?.access_level ?? 0,
      details.permissions?.group_access?.access_level ?? 0,
    )
    return {
      origin: project.origin,
      account,
      api: {
        read: { state: 'ok', detail: null },
        write:
          level >= WRITE_LEVEL
            ? { state: 'ok', detail: null }
            : { state: 'denied', detail: 'This account cannot push or open merge requests here.' },
      },
      transport,
      checkedAt,
    }
  } catch (error) {
    return {
      origin: project.origin,
      account,
      api: { read: { state: 'denied', detail: error instanceof Error ? error.message : null }, write: unknown() },
      transport,
      checkedAt,
    }
  }
}

// ---- Merge request lists, actions and review threads ----

interface RawUser {
  id: number
  username: string
  bot?: boolean
  avatar_url?: string | null
}

interface RawListMergeRequest extends RawMergeRequest {
  author?: RawUser | null
  reviewers?: RawUser[]
  assignees?: RawUser[]
  updated_at?: string
  source_project_id?: number
  target_project_id?: number
  has_conflicts?: boolean
  references?: { full?: string }
}

/** What merging into a merge request's target is held up by, from `detailed_merge_status`. */
export function gitlabMergeability(raw: Pick<RawListMergeRequest, 'detailed_merge_status' | 'has_conflicts'>) {
  const status = raw.detailed_merge_status
  if (raw.has_conflicts || status === 'conflict') return 'conflicts' as const
  if (status === 'mergeable') return 'clean' as const
  if (status === 'need_rebase') return 'behind' as const
  // Still being computed, or a state the list shows on its own (draft, closed).
  if (
    !status ||
    ['checking', 'unchecked', 'preparing', 'approvals_syncing', 'draft_status', 'not_open'].includes(status)
  )
    return 'unknown' as const
  return 'blocked' as const
}

const isFork = (raw: Pick<RawListMergeRequest, 'source_project_id' | 'target_project_id'>) =>
  raw.source_project_id !== undefined && raw.source_project_id !== raw.target_project_id

/**
 * One merge request as a list row. The list call carries no pipeline or approval state, so checks are unknown and
 * approval shows only through `detailed_merge_status`.
 */
export function parseListMergeRequest(raw: RawListMergeRequest, viewer: string | null): PullRequestSummary {
  const author = raw.author?.username ?? null
  const reviewers = (raw.reviewers ?? []).map((reviewer) => reviewer.username)
  const me = viewer?.toLowerCase()
  return {
    ...parseMergeRequest(raw, false, []),
    author,
    ...(raw.author?.avatar_url ? { authorAvatarUrl: raw.author.avatar_url } : {}),
    ...(raw.assignees?.length
      ? {
          assignees: raw.assignees.map((user) => ({
            login: user.username,
            ...(user.avatar_url ? { avatarUrl: user.avatar_url } : {}),
          })),
        }
      : {}),
    ...(raw.auto_merge || raw.merge_when_pipeline_succeeds ? { merging: 'auto' as const } : {}),
    fork: isFork(raw),
    checks: null,
    mergeable: gitlabMergeability(raw),
    openThreads: null,
    requestedReviewers: reviewers,
    group:
      me && author?.toLowerCase() === me
        ? 'mine'
        : me && reviewers.some((name) => name.toLowerCase() === me)
          ? 'review'
          : 'other',
    updatedAt: raw.updated_at ? Date.parse(raw.updated_at) || 0 : 0,
  }
}

/**
 * What GitLab itself requires of a merge request, from its approval rules and merge status: the approvals its rules
 * ask for in all (those given plus those left), and whether open threads hold the merge.
 */
export function gitlabMergeRules(
  approvalsLeft: number | undefined,
  approved: number,
  status: string | undefined,
): MergeRules {
  return {
    ...(typeof approvalsLeft === 'number' ? { approvals: approved + approvalsLeft } : {}),
    ...(status === 'discussions_not_resolved' ? { conversations: true } : {}),
  }
}

const gitlabActivityCache = new ReviewActivityCache<PullRequestViewerReview | null>(5 * 60_000)

/** Drops cached GitLab post-review activity reads, for tests or after local writes. */
export const forgetGitlabActivityCache = () => gitlabActivityCache.forget()

const noteTime = (date: string | undefined) => (date ? Date.parse(date) || 0 : 0)

/**
 * Extracts the person's latest review time and post-review commits, replies and re-requests from a merge request's
 * discussions (which carry both human threads and GitLab's system notes).
 */
export function gitlabViewerReview(
  discussions: RawDiscussion[],
  viewer: string | null,
  existing: { approvedBy?: string[]; changesRequestedBy?: string[]; reviewerState?: string } = {},
): PullRequestViewerReview | undefined {
  const me = viewer?.toLowerCase()
  if (!me) return undefined
  const named = (names: string[] | undefined) => !!names?.some((name) => name.toLowerCase() === me)
  let latestReviewAt = 0
  let latestSystemVerdict: ReviewVerdict | null = null
  let latestCommentAt = 0
  let latestCommitAt = 0
  let reRequestedAt = 0
  for (const discussion of discussions) {
    for (const note of discussion.notes) {
      const at = noteTime(note.created_at)
      const actor = note.author?.username?.toLowerCase()
      if (note.system) {
        const sentence = note.body.trim().split('\n')[0]?.trim() ?? ''
        if (actor === me) {
          if (sentence === 'approved this merge request' && at >= latestReviewAt) {
            latestReviewAt = at
            latestSystemVerdict = 'approve'
          } else if (/^requested changes$/i.test(sentence) && at >= latestReviewAt) {
            latestReviewAt = at
            latestSystemVerdict = 'request-changes'
          }
        }
        if (/^added \d+ commits?$/i.test(sentence) && at > latestCommitAt) {
          latestCommitAt = at
        }
        if (/^requested (?:a )?review from /i.test(sentence)) {
          for (const match of sentence.matchAll(/@([\w.-]*[\w-])/g)) {
            if (match[1]!.toLowerCase() === me && at > reRequestedAt) reRequestedAt = at
          }
        }
      } else if (actor === me && at > latestCommentAt) {
        latestCommentAt = at
      }
    }
  }
  const verdict: ReviewVerdict | null = named(existing.changesRequestedBy)
    ? 'request-changes'
    : named(existing.approvedBy)
      ? 'approve'
      : (latestSystemVerdict ?? (existing.reviewerState === 'reviewed' || latestCommentAt > 0 ? 'comment' : null))
  if (!verdict) return undefined
  const reviewedAt = Math.max(latestReviewAt, latestCommentAt)
  if (!reviewedAt) return { verdict, current: true }
  let latestReplyAt = 0
  let replyCount = 0
  for (const discussion of discussions) {
    const userNotes = discussion.notes.filter((note) => !note.system)
    if (!userNotes.some((note) => note.author?.username?.toLowerCase() === me)) continue
    for (const note of userNotes) {
      if (note.author?.username?.toLowerCase() === me) continue
      const at = noteTime(note.created_at)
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

function gitlabViewerReviewFromParts(
  discussions: RawDiscussion[],
  viewer: string | null,
  approvals: RawApprovals | null,
  reviewers: RawReviewerState[] | null,
): PullRequestViewerReview | undefined {
  const me = viewer?.toLowerCase()
  const approvedBy = approverNames(approvals)
  const changesRequestedBy = (reviewers ?? [])
    .filter((entry) => entry.state === 'requested_changes')
    .map((entry) => entry.user?.username)
    .filter((name): name is string => !!name)
  const reviewerState = me
    ? (reviewers ?? []).find((entry) => entry.user?.username?.toLowerCase() === me)?.state
    : undefined
  return gitlabViewerReview(discussions, viewer, { approvedBy, changesRequestedBy, reviewerState })
}

const asAuthor = (username: string | null) => (username ? { author: { username } } : {})

/** What a list row lacks: the head pipeline's state, whether it is approved, and its unresolved threads. */
export async function mergeRequestDetails(
  a: Access,
  iid: number,
  /** The list row, to say what it waits on people for from what this reads. */
  row?: PullRequestSummary,
  /** The signed-in username, for computing post-review activity from the discussions already fetched. */
  viewer?: string | null,
): Promise<Partial<PullRequestSummary>> {
  const [one, approvals, discussions, reviewers] = await Promise.all([
    projectApi<{ head_pipeline?: { status?: string } | null; detailed_merge_status?: string }>(
      a,
      `/merge_requests/${iid}`,
    ),
    projectApi<RawApprovals>(a, `/merge_requests/${iid}/approvals`).catch(() => null),
    projectApi<RawDiscussion[]>(a, `/merge_requests/${iid}/discussions?per_page=100`).catch(() => null),
    // Each reviewer's state, which says who asked for changes; a GitLab too old to say has no states.
    projectApi<RawReviewerState[]>(a, `/merge_requests/${iid}/reviewers`).catch(() => null),
  ])
  const changesRequestedBy = (reviewers ?? [])
    .filter((entry) => entry.state === 'requested_changes')
    .map((entry) => entry.user?.username)
    .filter((name): name is string => !!name)
  const pipeline = one.head_pipeline?.status
  const approvedBy = approverNames(approvals)
  const viewerReview =
    discussions && viewer && row?.group !== 'mine'
      ? gitlabViewerReviewFromParts(discussions, viewer, approvals, reviewers)
      : undefined
  const changesRequestedAt = Math.max(
    0,
    ...(discussions ?? [])
      .flatMap((discussion) => discussion.notes)
      .filter(
        (note) =>
          note.system &&
          /^requested changes$/i.test(note.body.trim().split('\n')[0]?.trim() ?? '') &&
          changesRequestedBy.some((name) => name.toLowerCase() === note.author?.username?.toLowerCase()),
      )
      .map((note) => noteTime(note.created_at)),
  )
  const details: Partial<PullRequestSummary> = {
    checks: pipeline ? checksRollup([{ state: jobState({ status: pipeline, allow_failure: false }) }]) : null,
    reviewDecision: changesRequestedBy.length
      ? 'changes-requested'
      : reviewDecision(one.detailed_merge_status, approvedBySomeone(approvals)),
    ...(approvals ? { approvedBy } : {}),
    ...(reviewers ? { changesRequestedBy } : {}),
    ...(changesRequestedAt ? { changesRequestedAt } : {}),
    ...(viewerReview ? { viewerReview } : {}),
    ...(discussions
      ? {
          openThreads: discussions.filter((discussion) => {
            const first = discussion.notes.find((note) => !note.system)
            return first?.resolvable && !first.resolved
          }).length,
          ...(row
            ? { answers: reviewAnswers(parseDiscussions(discussions, asAuthor(row.author), new Set()), row.author) }
            : {}),
        }
      : {}),
  }
  if (!row) return details
  // GitLab's own approval rules and merge status are the rules: how many approvals are left, and whether open
  // threads hold the merge.
  const waiting = withPullRequestWaiting(
    { ...row, ...details },
    gitlabMergeRules(approvals?.approvals_left, approvedBy.length, one.detailed_merge_status),
  ).waiting
  return { ...details, ...(waiting ? { waiting } : {}) }
}

/**
 * The person's own approval or change request, from who approved and who asked for changes. GitLab keeps either
 * until it is taken back or a push resets it, so the one on record is current. Preserves a richer `viewerReview`
 * already computed from discussions.
 */
export function withViewerReview(pr: PullRequestSummary, viewer: string | null): PullRequestSummary {
  if (pr.viewerReview) return pr
  const me = viewer?.toLowerCase()
  if (!me) return pr
  const named = (names: string[] | undefined) => !!names?.some((name) => name.toLowerCase() === me)
  const verdict = named(pr.changesRequestedBy) ? 'request-changes' : named(pr.approvedBy) ? 'approve' : null
  return verdict ? { ...pr, viewerReview: { verdict, current: true } } : pr
}

const viewerOf = (a: Access) =>
  gitlabApi<{ id?: number; username?: string }>({ ...a, origin: a.project.origin }, '/user').catch(() => null)

export async function listPullRequests(cwd: string, options: ListOptions): Promise<PullRequestList> {
  const unavailable = (availability: ForgeAvailability): PullRequestList => ({
    availability,
    service: 'gitlab',
    viewer: null,
    pullRequests: [],
  })
  try {
    const a = await access(cwd)
    const list = (state: string, count: number) =>
      projectApi<RawListMergeRequest[]>(a, `/merge_requests?state=${state}&order_by=updated_at&per_page=${count}`)
    const [user, open, merged, closed] = await Promise.all([
      viewerOf(a),
      list('opened', LIST_PAGE),
      options.includeClosed ? list('merged', CLOSED_PAGE) : [],
      options.includeClosed ? list('closed', CLOSED_PAGE) : [],
    ])
    const viewer = user?.username ?? null
    const done = [...merged, ...closed]
      .sort((x, y) => (Date.parse(y.updated_at ?? '') || 0) - (Date.parse(x.updated_at ?? '') || 0))
      .slice(0, CLOSED_PAGE)
    const parsed = (raws: RawListMergeRequest[]) => raws.map((raw) => parseListMergeRequest(raw, viewer))
    // The next page of either list starts afresh at its oldest row's time, so only whether more remain matters here.
    const openCursor = firstCursor(
      'open',
      { rows: parsed(open), next: open.length >= LIST_PAGE ? '' : null },
      'updated',
    )
    const closedCursor =
      options.includeClosed &&
      firstCursor(
        'closed',
        {
          rows: parsed(done),
          next: merged.length >= CLOSED_PAGE || closed.length >= CLOSED_PAGE ? '' : null,
        },
        'updated',
      )
    const listed: PullRequestList = {
      availability: 'ready',
      service: 'gitlab',
      viewer,
      pullRequests: parsed([...open, ...done]),
      ...(openCursor || closedCursor
        ? { more: { ...(openCursor ? { open: openCursor } : {}), ...(closedCursor ? { closed: closedCursor } : {}) } }
        : {}),
    }
    options.onRows?.(listed)
    return { ...listed, pullRequests: await mergeRequestRows(a, viewer, listed.pullRequests) }
  } catch (error) {
    if (error instanceof ForgeError && error.availability) return unavailable(error.availability)
    throw error
  }
}

/** Merged and closed merge requests the first page of that list holds. */
const CLOSED_PAGE = 30

const mergeRequestRows = async (a: Access, viewer: string | null, rows: PullRequestSummary[]) =>
  (await enrichOpen(rows, (pr) => mergeRequestDetails(a, pr.number, pr, viewer))).map((pr) =>
    withViewerReview(pr, viewer),
  )

/**
 * The merge requests after `cursor`, newest change first: a fresh query up to the cursor's time, or the next page of
 * the one that started there. The closed list reads every state and keeps the merged and closed ones.
 */
export async function pullRequestPage(
  cwd: string,
  cursor: ListCursor,
): Promise<{ viewer: string | null; pullRequests: PullRequestSummary[]; cursor: ListCursor | null }> {
  const a = await access(cwd)
  const page = Number(cursor.token) || 1
  const query = new URLSearchParams({
    state: cursor.state === 'open' ? 'opened' : 'all',
    order_by: 'updated_at',
    sort: 'desc',
    per_page: String(LIST_PAGE),
    page: String(page),
    ...(cursor.before < Number.MAX_SAFE_INTEGER ? { updated_before: boundaryIso(cursor.before) } : {}),
  })
  const [user, raws] = await Promise.all([
    viewerOf(a),
    projectApi<RawListMergeRequest[]>(a, `/merge_requests?${query}`),
  ])
  const viewer = user?.username ?? null
  const kept = raws.filter((raw) =>
    cursor.state === 'open' ? raw.state === 'opened' : raw.state === 'merged' || raw.state === 'closed',
  )
  const next = advanceCursor(
    cursor,
    {
      rows: kept.map((raw) => parseListMergeRequest(raw, viewer)),
      next: raws.length >= LIST_PAGE ? String(page + 1) : null,
    },
    'updated',
  )
  return {
    viewer,
    pullRequests: await mergeRequestRows(a, viewer, next.rows),
    cursor: next.cursor,
  }
}

function iidOf(url: string): number {
  const match = /\/-\/merge_requests\/(\d+)(?:[/?#]|$)/.exec(url)
  if (!match) throw new Error('That is not a GitLab merge request link.')
  return Number(match[1])
}

interface RawOneMergeRequest extends RawListMergeRequest {
  description?: string | null
  force_remove_source_branch?: boolean | null
  head_pipeline?: { id?: number; status?: string } | null
  assignees?: RawUser[]
  labels?: string[]
  milestone?: { id: number } | null
  user?: { can_merge?: boolean }
  diff_refs?: { base_sha: string; start_sha: string; head_sha: string } | null
}

interface RawProjectSettings {
  merge_method?: 'merge' | 'rebase_merge' | 'ff'
  squash_option?: 'never' | 'always' | 'default_on' | 'default_off'
}

const readMergeRequest = (a: Access, url: string) => projectApi<RawOneMergeRequest>(a, `/merge_requests/${iidOf(url)}`)

/** The list of only the pull request `url` names; see `ForgeAdapter.onePullRequest`. */
export async function onePullRequest(cwd: string, url: string): Promise<PullRequestList> {
  try {
    const a = await access(cwd)
    const [user, raws] = await Promise.all([viewerOf(a), oneOrNone(readMergeRequest(a, url), () => projectApi(a))])
    const viewer = user?.username ?? null
    const rows = raws.map((raw) => parseListMergeRequest(raw, viewer))
    return { availability: 'ready', service: 'gitlab', viewer, pullRequests: await mergeRequestRows(a, viewer, rows) }
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, service: 'gitlab', viewer: null, pullRequests: [] }
    throw error
  }
}

interface RawMergedRequest extends RawOneMergeRequest {
  merge_commit_sha?: string | null
  squash_commit_sha?: string | null
}

/**
 * What a merged merge request put on its target branch: its merge commit, else its squashed commit, else (a
 * fast-forward merge) its head, which then sits on the target; the commit titles tell a run of fast-forwarded commits.
 */
export async function mergedPullRequest(cwd: string, url: string): Promise<MergedPullRequest> {
  const a = await access(cwd)
  const mr = await projectApi<RawMergedRequest>(a, `/merge_requests/${iidOf(url)}`)
  const mergeCommit = mr.merge_commit_sha || mr.squash_commit_sha || mr.sha
  if (mr.state !== 'merged' || !mergeCommit)
    throw new Error('This merge request is not merged, so there is nothing to revert.')
  const fastForward = !mr.merge_commit_sha && !mr.squash_commit_sha
  const commits = fastForward
    ? await projectApi<{ title: string }[]>(a, `/merge_requests/${mr.iid}/commits?per_page=100`).catch(() => [])
    : []
  return {
    number: mr.iid,
    title: mr.title,
    url: mr.web_url,
    baseBranch: mr.target_branch,
    mergeCommit,
    // GitLab lists a merge request's commits newest first.
    commitTitles: commits.map((commit) => commit.title).reverse(),
  }
}

/**
 * GitLab's own revert: a branch from the target, the merge request's commit reverted onto it (a merge commit against
 * its first parent, as GitLab's Revert button does), and a merge request for it. A run of fast-forwarded commits is left
 * to the local revert, and so is a revert GitLab cannot apply cleanly, after its branch is removed again.
 */
export async function nativeRevert(
  cwd: string,
  merged: MergedPullRequest,
  input: { branch: string; title: string; body: string },
): Promise<{ url: string; number: number } | null> {
  if (merged.commitTitles.length > 1) return null
  const a = await access(cwd)
  await projectApi(a, '/repository/branches', {
    method: 'POST',
    body: { branch: input.branch, ref: merged.baseBranch },
  })
  try {
    await projectApi(a, `/repository/commits/${merged.mergeCommit}/revert`, {
      method: 'POST',
      body: { branch: input.branch },
    })
  } catch (error) {
    await projectApi(a, `/repository/branches/${encode(input.branch)}`, { method: 'DELETE' }).catch(() => {})
    // 400 is GitLab's answer for a revert that does not apply; a refusal or an outage is the person's to see.
    if (error instanceof ForgeError && error.status === 400) return null
    throw error
  }
  const opened = await projectApi<{ iid: number; web_url: string }>(a, '/merge_requests', {
    method: 'POST',
    body: {
      source_branch: input.branch,
      target_branch: merged.baseBranch,
      title: input.title,
      description: input.body,
      remove_source_branch: true,
    },
  })
  return { url: opened.web_url, number: opened.iid }
}

const BLOCKED_BY: Record<string, string> = {
  not_approved: 'It needs approval before it can merge.',
  requested_changes: 'A reviewer requested changes.',
  discussions_not_resolved: 'Every discussion must be resolved first.',
  ci_must_pass: 'The pipeline must succeed first.',
  ci_still_running: 'The pipeline is still running.',
  blocked_status: 'Another merge request it depends on has to merge first.',
  external_status_checks: 'External status checks have not passed.',
  status_checks_must_pass: 'External status checks have not passed.',
  jira_association_missing: 'The title or description must name a Jira issue.',
  security_policy_violations: 'A security policy is blocking it.',
  locked_paths: 'It changes paths another user has locked.',
  locked_lfs_files: 'It changes LFS files another user has locked.',
  title_regex: 'Its title does not match the format the project requires.',
}

/**
 * GitLab merges with the project's own method (merge commit, semi-linear or fast-forward); squashing is the one choice
 * per merge request. So the methods are the project's method plus squash, unless the project forbids or forces it.
 */
export function gitlabMergeOptions(
  project: RawProjectSettings,
  mr: RawOneMergeRequest,
  approvals: RawApprovals | null = null,
  reviewers: RawReviewerState[] | null = null,
): MergeOptions {
  const squash = project.squash_option ?? 'default_off'
  const own: MergeMethod = project.merge_method === 'ff' ? 'rebase' : 'merge'
  const methods: MergeMethod[] = squash === 'always' ? ['squash'] : squash === 'never' ? [own] : ['squash', own]
  const blockers: string[] = []
  if (mr.state !== 'opened') blockers.push('This merge request is not open.')
  if (mr.draft ?? mr.work_in_progress) blockers.push('It is a draft. Mark it ready for review first.')
  const merge = gitlabMergeability(mr)
  if (merge === 'conflicts') blockers.push('It has conflicts with its target branch.')
  if (merge === 'behind') blockers.push('It must be rebased onto its target branch, which this project requires.')
  const status = mr.detailed_merge_status ?? ''
  if (merge === 'blocked') blockers.push(BLOCKED_BY[status] ?? 'GitLab reports it cannot merge yet.')
  if (mr.head_pipeline?.status === 'failed' && status !== 'ci_must_pass') blockers.push('Some checks are failing.')
  if (mr.user?.can_merge === false) blockers.push('This account cannot merge into this project.')
  const missing = missingReview(mr, approvals)
  return {
    methods,
    blockers,
    canDeleteBranch: !isFork(mr) && !mr.force_remove_source_branch,
    ...(missing ? { missingReview: missing } : optionalReview(mr, blockers, approvals, reviewers)),
  }
}

const PIPELINE_DONE = ['success', 'skipped', 'manual']

/** Reviewers who have not answered where the project requires no approval, so GitLab would merge without them. */
function optionalReview(
  mr: RawOneMergeRequest,
  blockers: string[],
  approvals: RawApprovals | null,
  reviewers: RawReviewerState[] | null,
): Pick<MergeOptions, 'asked' | 'missingReview'> {
  if (mr.state !== 'opened' || mr.detailed_merge_status === 'not_approved') return {}
  // Unread, or an approval is still required or already given, or a reviewer asked for changes.
  if (!approvals || !reviewers || approvals.approved === false || approverNames(approvals).length) return {}
  if (reviewers.some(({ state }) => state === 'requested_changes')) return {}
  const from = reviewers
    .filter(({ state }) => ['unreviewed', 'review_started', 'unapproved'].includes(state ?? ''))
    .map(({ user }) => user?.username)
    .filter((name): name is string => !!name)
  if (!from.length) return {}
  const pipeline = mr.head_pipeline?.status
  const alone =
    !blockers.length && gitlabMergeability(mr) === 'clean' && (!pipeline || PIPELINE_DONE.includes(pipeline))
  return {
    asked: from,
    ...(alone && mr.sha ? { missingReview: { from, optional: true, base: mr.target_branch, head: mr.sha } } : {}),
  }
}

/** GitLab names one thing in the way at a time, so a missing approval counts only once its pipeline is done too. */
function missingReview(mr: RawOneMergeRequest, approvals: RawApprovals | null): MissingReview | undefined {
  const pipeline = mr.head_pipeline?.status
  if (
    mr.state !== 'opened' ||
    (mr.draft ?? mr.work_in_progress) ||
    mr.has_conflicts ||
    mr.detailed_merge_status !== 'not_approved' ||
    mr.user?.can_merge === false ||
    !mr.sha ||
    (pipeline && !PIPELINE_DONE.includes(pipeline))
  )
    return undefined
  const approved = new Set(approverNames(approvals).map((name) => name.toLowerCase()))
  return {
    from: (mr.reviewers ?? []).map((user) => user.username).filter((name) => !approved.has(name.toLowerCase())),
    required: true,
    refused: REVIEW_REFUSED.gitlab,
    base: mr.target_branch,
    head: mr.sha,
  }
}

export async function mergeOptions(cwd: string, url: string): Promise<MergeOptions> {
  const a = await access(cwd)
  const [project, mr] = await Promise.all([projectApi<RawProjectSettings>(a), readMergeRequest(a, url)])
  const asked = !!mr.reviewers?.length
  const [approvals, reviewers] = await Promise.all([
    asked || mr.detailed_merge_status === 'not_approved'
      ? projectApi<RawApprovals>(a, `/merge_requests/${mr.iid}/approvals`).catch(() => null)
      : null,
    asked ? projectApi<RawReviewerState[]>(a, `/merge_requests/${mr.iid}/reviewers`).catch(() => null) : null,
  ])
  return gitlabMergeOptions(project, mr, approvals, reviewers)
}

const DRAFT_PREFIX = /^\s*(?:\[draft\]|\(draft\)|draft:|\[wip\]|wip:)\s*/i

/** GitLab marks a merge request a draft by its title, so marking it ready removes the prefix. */
export const readyTitle = (title: string) => title.replace(DRAFT_PREFIX, '')

/** GitLab's draft prefix, put on a title that has none. */
const draftTitle = (title: string) => (DRAFT_PREFIX.test(title) ? title : `Draft: ${title}`)

/**
 * Merge (now or once the pipeline succeeds), close, reopen, mark ready or draft, or rebase. A merge whose reply is
 * lost is checked before it fails.
 */
export async function pullRequestAction(cwd: string, url: string, action: PullRequestAction): Promise<void> {
  const a = await access(cwd)
  const mr = await readMergeRequest(a, url)
  const path = `/merge_requests/${mr.iid}`
  switch (action.kind) {
    case 'merge':
      try {
        await projectApi(a, `${path}/merge`, {
          method: 'PUT',
          refusal: action.withoutReview,
          body: {
            squash: action.method === 'squash',
            should_remove_source_branch: action.deleteBranch && !isFork(mr),
            merge_when_pipeline_succeeds: false,
            ...((action.head ?? mr.sha) ? { sha: action.head ?? mr.sha } : {}),
          },
        })
      } catch (error) {
        const after = await readMergeRequest(a, url).catch(() => null)
        if (after?.state !== 'merged') throw error
      }
      return
    case 'auto-merge':
      // `auto_merge` is the current name; servers before GitLab 17 read only `merge_when_pipeline_succeeds`.
      await projectApi(a, `${path}/merge`, {
        method: 'PUT',
        body: {
          squash: action.method === 'squash',
          should_remove_source_branch: action.deleteBranch && !isFork(mr),
          auto_merge: true,
          merge_when_pipeline_succeeds: true,
          ...(mr.sha ? { sha: mr.sha } : {}),
        },
      })
      return
    case 'close':
    case 'reopen':
      await projectApi(a, path, { method: 'PUT', body: { state_event: action.kind } })
      return
    case 'ready':
      if (DRAFT_PREFIX.test(mr.title))
        await projectApi(a, path, { method: 'PUT', body: { title: readyTitle(mr.title) } })
      return
    case 'draft':
      if (!DRAFT_PREFIX.test(mr.title))
        await projectApi(a, path, { method: 'PUT', body: { title: draftTitle(mr.title) } })
      return
    case 'update-branch':
      await projectApi(a, `${path}/rebase`, { method: 'PUT' })
      return
  }
}

/** Stops the merge asked for once the pipeline succeeds. */
export async function cancelAutoMerge(cwd: string, url: string): Promise<void> {
  const a = await access(cwd)
  const mr = await readMergeRequest(a, url)
  await projectApi(a, `/merge_requests/${mr.iid}/cancel_merge_when_pipeline_succeeds`, { method: 'POST' })
}

export async function pullRequestBody(cwd: string, url: string): Promise<string> {
  return (await readMergeRequest(await access(cwd), url)).description ?? ''
}

interface RawDiff {
  old_path: string
  new_path: string
  new_file: boolean
  deleted_file: boolean
  renamed_file: boolean
  diff?: string
}

/** Lines a GitLab diff adds and removes; its diffs carry only hunks, so every `+` or `-` line is content. */
function diffCounts(diff: string): { additions: number; deletions: number } {
  let additions = 0
  let deletions = 0
  for (const line of diff.split('\n')) {
    if (line.startsWith('+')) additions++
    else if (line.startsWith('-')) deletions++
  }
  return { additions, deletions }
}

/** The first page of files `url` changes, counted before each patch is cut at Ramu's limit. */
export async function pullRequestFiles(cwd: string, url: string): Promise<{ files: PullRequestFile[]; more: boolean }> {
  const raw = await projectApi<RawDiff[]>(
    await access(cwd),
    `/merge_requests/${iidOf(url)}/diffs?per_page=${FILES_PAGE}`,
  )
  const files = (raw ?? []).map((file): PullRequestFile => {
    // A binary file or one too large for GitLab to diff comes back with an empty diff.
    const diff = file.diff || null
    return {
      path: file.deleted_file ? file.old_path : file.new_path,
      ...(file.renamed_file ? { previousPath: file.old_path } : {}),
      status: file.new_file ? 'added' : file.deleted_file ? 'removed' : file.renamed_file ? 'renamed' : 'modified',
      ...(diff ? diffCounts(diff) : { additions: 0, deletions: 0 }),
      ...boundedPatch(diff),
    }
  })
  return { files, more: files.length >= FILES_PAGE }
}

interface RawDiscussionNote {
  id: number
  body: string
  system?: boolean
  resolvable?: boolean
  resolved?: boolean
  created_at?: string
  author?: RawUser
  position?: {
    new_path?: string | null
    old_path?: string | null
    new_line?: number | null
    old_line?: number | null
    head_sha?: string | null
  }
}

interface RawDiscussion {
  id: string
  /** A comment on its own, with no thread under it. */
  individual_note?: boolean
  notes: RawDiscussionNote[]
}

/** One note as timeline events: a person's note is a comment, a system note the event its wording names. */
function noteEvents(note: RawDiscussionNote, url: string): PullRequestTimelineEvent[] {
  const actor = note.author?.username ?? null
  const at = note.created_at ? Date.parse(note.created_at) || 0 : 0
  if (!note.system) {
    const text = opening(note.body)
    return [{ kind: 'comment', actor, at, ...(text ? { text } : {}), url: `${url}#note_${note.id}` }]
  }
  // The API gives a system note only as its sentence, which GitLab writes in English whatever the account's language.
  const sentence = note.body.trim().split('\n')[0]?.trim() ?? ''
  if (sentence === 'approved this merge request') return [{ kind: 'review', actor, at, verdict: 'approved' }]
  if (sentence.startsWith('requested review from '))
    return [...sentence.matchAll(/@([\w.-]*[\w-])/g)].map((match) => ({
      kind: 'review-requested' as const,
      actor,
      at,
      text: match[1]!,
    }))
  if (/^added \d+ commits?$/.test(sentence)) {
    // The note lists the pushed commits as `<li>sha - headline</li>`; a long push folds some into a summary item.
    const lines = [...note.body.matchAll(/<li>[0-9a-f]{7,40} - (.+?)<\/li>/g)].map((match) => opening(match[1]))
    return (lines.length ? lines : [undefined]).map((text) => ({
      kind: 'commit' as const,
      actor,
      at,
      ...(text ? { text } : {}),
    }))
  }
  if (/^marked (?:this merge request )?as \**ready\**$/i.test(sentence)) return [{ kind: 'ready', actor, at }]
  if (sentence === 'merged') return [{ kind: 'merged', actor, at }]
  if (sentence === 'closed') return [{ kind: 'closed', actor, at }]
  if (sentence === 'reopened') return [{ kind: 'reopened', actor, at }]
  return []
}

/**
 * GitLab's sentence when a merge train drops a merge request, such as `removed this merge request from the merge train
 * because the pipeline did not succeed`. The API gives system notes only in English.
 */
const TRAIN_REMOVAL = /^(?:removed|aborted) this merge request from the merge train(?:\s+because\s+(.+?))?\.?$/i

/** The newest time a merge train dropped `url`, from its system notes, with GitLab's reason. */
export async function mergeQueueRemoval(cwd: string, url: string): Promise<MergeQueueRemoval | null> {
  const notes = await projectApi<RawDiscussionNote[] | null>(
    await access(cwd),
    `/merge_requests/${iidOf(url)}/notes?sort=desc&order_by=created_at&per_page=50`,
  )
  for (const note of notes ?? []) {
    if (!note.system) continue
    const match = TRAIN_REMOVAL.exec(note.body.trim().split('\n')[0]?.trim() ?? '')
    const at = note.created_at ? Date.parse(note.created_at) : NaN
    if (match && Number.isFinite(at)) return { at, reason: match[1]?.trim() || 'GitLab gave no reason.' }
  }
  return null
}

/** Commits `head` has that `base` does not, from GitLab's comparison. */
export async function commitsBetween(cwd: string, _url: string, base: string, head: string): Promise<number | null> {
  const a = await access(cwd)
  const gained = async (from: string, to: string) =>
    (await projectApi<{ commits?: unknown[] } | null>(a, `/repository/compare?from=${encode(from)}&to=${encode(to)}`))
      ?.commits?.length ?? 0
  const [added, dropped] = await Promise.all([gained(base, head), gained(head, base)])
  return dropped ? null : added
}

/** The latest history of `url`, oldest first, from its notes: comments, approvals, review requests, pushes, states. */
export async function pullRequestTimeline(cwd: string, url: string): Promise<PullRequestTimelineEvent[]> {
  // Newest first, so a long discussion's one page holds its latest notes rather than its earliest.
  const notes = await projectApi<RawDiscussionNote[] | null>(
    await access(cwd),
    `/merge_requests/${iidOf(url)}/notes?sort=desc&order_by=created_at&per_page=100`,
  )
  const link = url.replace(/[?#].*$/, '')
  return (notes ?? [])
    .reverse()
    .flatMap((note) => noteEvents(note, link))
    .slice(-TIMELINE_LENGTH)
}

const isBotName = (name: string) => /(?:^|_)bot(?:_|\d|$)|\[bot\]$/i.test(name)

/**
 * Every discussion with a person's note in it. Resolvable ones are review threads; general comments come as threads
 * that cannot be resolved. A note is trusted from the author, reviewers, members with Developer access or more, and
 * bots. GitLab does not report whether a diff note is outdated, so none is marked outdated.
 */
export function parseDiscussions(
  discussions: RawDiscussion[],
  mr: Pick<RawListMergeRequest, 'reviewers'> & { author?: (Partial<RawUser> & Pick<RawUser, 'username'>) | null },
  developers: Set<number>,
): PullRequestThread[] {
  const known = new Set(
    [mr.author?.username, ...(mr.reviewers ?? []).map((reviewer) => reviewer.username)]
      .filter((name): name is string => !!name)
      .map((name) => name.toLowerCase()),
  )
  const author = mr.author?.username.toLowerCase()
  const authorSpokeAt = Math.max(
    0,
    ...discussions
      .flatMap((discussion) => discussion.notes)
      .filter((note) => !note.system && !!author && note.author?.username?.toLowerCase() === author)
      .map((note) => noteTime(note.created_at)),
  )
  return discussions.flatMap((discussion) => {
    const notes = discussion.notes.filter((note) => !note.system)
    const first = notes[0]
    if (!first) return []
    const resolvable = notes.filter((note) => note.resolvable)
    return [
      {
        id: discussion.id,
        path: first.position?.new_path ?? first.position?.old_path ?? null,
        line: first.position?.new_line ?? first.position?.old_line ?? null,
        outdated: false,
        ...(first.position?.new_line ? { originalLine: first.position.new_line } : {}),
        ...(first.position?.head_sha ? { originalCommit: first.position.head_sha } : {}),
        resolved: resolvable.length > 0 && resolvable.every((note) => note.resolved),
        resolvable: resolvable.length > 0,
        // A comment on its own has no thread to answer it in: whatever the author writes next answers it.
        ...(discussion.individual_note ? { answeredAt: authorSpokeAt } : {}),
        comments: notes.map((note) => {
          const login = note.author?.username ?? null
          const bot = note.author?.bot === true || (!!login && isBotName(login))
          return {
            id: String(note.id),
            author: login,
            bot,
            trusted:
              bot ||
              (!!login && known.has(login.toLowerCase())) ||
              (note.author !== undefined && developers.has(note.author.id)),
            body: note.body.trim(),
            createdAt: note.created_at ? Date.parse(note.created_at) || 0 : 0,
            ...(note.author?.avatar_url ? { avatarUrl: note.author.avatar_url } : {}),
          }
        }),
      },
    ]
  })
}

/** Discussion pages read at most; past a thousand threads the rest are left out rather than read for minutes. */
const DISCUSSION_PAGES = 10

async function readDiscussions(a: Access, iid: string | number): Promise<RawDiscussion[]> {
  const all: RawDiscussion[] = []
  for (let page = 1; page <= DISCUSSION_PAGES; page++) {
    const batch = await projectApi<RawDiscussion[]>(a, `/merge_requests/${iid}/discussions?per_page=100&page=${page}`)
    all.push(...batch)
    if (batch.length < 100) break
  }
  return all
}

export async function reviewThreads(cwd: string, url: string): Promise<PullRequestThread[]> {
  const a = await access(cwd)
  const iid = iidOf(url)
  const [mr, discussions] = await Promise.all([readMergeRequest(a, url), readDiscussions(a, iid)])
  const ids = [
    ...new Set(discussions.flatMap((discussion) => discussion.notes.map((note) => note.author?.id ?? -1))),
  ].filter((id) => id >= 0)
  const members = ids.length
    ? await projectApi<{ id: number; access_level: number }[]>(
        a,
        `/members/all?per_page=100&${ids.map((id) => `user_ids[]=${id}`).join('&')}`,
      ).catch(() => [])
    : []
  const developers = new Set(members.filter((member) => member.access_level >= WRITE_LEVEL).map((member) => member.id))
  return parseDiscussions(discussions, mr, developers)
}

export async function replyToThread(cwd: string, url: string, threadId: string, body: string): Promise<string> {
  const a = await access(cwd)
  const note = await projectApi<{ id: number }>(
    a,
    `/merge_requests/${iidOf(url)}/discussions/${encode(threadId)}/notes`,
    { method: 'POST', body: { body } },
  )
  return String(note.id)
}

export async function resolveThread(cwd: string, url: string, threadId: string): Promise<void> {
  const a = await access(cwd)
  const path = `/merge_requests/${iidOf(url)}/discussions/${encode(threadId)}`
  const discussion = await projectApi<RawDiscussion>(a, path)
  if (!discussion.notes.some((note) => note.resolvable)) return
  await projectApi(a, path, { method: 'PUT', body: { resolved: true } })
}

/** GitLab user ids for names, taking ones the merge request already lists before asking the server. */
async function userIds(a: Access, names: string[], known: RawUser[]): Promise<number[]> {
  const target = { ...a, origin: a.project.origin }
  return Promise.all(
    names.map(async (name) => {
      const existing = known.find((user) => user.username.toLowerCase() === name.toLowerCase())
      if (existing) return existing.id
      const [user] = await gitlabApi<{ id: number }[]>(target, `/users?username=${encode(name)}`)
      if (!user) throw new Error(`GitLab has no user named ${name}.`)
      return user.id
    }),
  )
}

const without = (users: RawUser[] | undefined, names: string[]) => {
  const gone = new Set(names.map((name) => name.toLowerCase()))
  return (users ?? []).filter((user) => !gone.has(user.username.toLowerCase())).map((user) => user.id)
}

/** Adds the named users as reviewers, keeping the ones already there. */
export async function requestReviews(cwd: string, url: string, reviewers: string[]): Promise<void> {
  if (!reviewers.length) return
  const a = await access(cwd)
  const mr = await readMergeRequest(a, url)
  const found = await userIds(a, reviewers, mr.reviewers ?? [])
  const ids = [...new Set([...(mr.reviewers ?? []).map((reviewer) => reviewer.id), ...found])]
  await projectApi(a, `/merge_requests/${mr.iid}`, { method: 'PUT', body: { reviewer_ids: ids } })
}

/** Removes the named reviewers; a name that is not a reviewer is already off the list. */
export async function removeReviewers(cwd: string, url: string, reviewers: string[]): Promise<void> {
  const a = await access(cwd)
  const mr = await readMergeRequest(a, url)
  await projectApi(a, `/merge_requests/${mr.iid}`, {
    method: 'PUT',
    body: { reviewer_ids: without(mr.reviewers, reviewers) },
  })
}

/** Where one diff line sits: its numbers on each side, and the counters GitLab builds its line code from. */
interface DiffLine {
  added: boolean
  oldLine: number | null
  newLine: number | null
  oldPosition: number
  newPosition: number
}

/**
 * Finds a line of the new (or old) version in a GitLab diff's hunks. An unchanged line has both numbers, and an added
 * or removed line carries the other side's counter at that point, as GitLab's own line codes do.
 */
export function diffLine(diff: string, line: number, side: PullRequestSide): DiffLine | null {
  let oldLine = 0
  let newLine = 0
  let inHunk = false
  for (const text of diff.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (hunk) {
      oldLine = Number(hunk[1])
      newLine = Number(hunk[2])
      inHunk = true
      continue
    }
    if (!inHunk || !text || text.startsWith('\\')) continue
    const at = { oldPosition: oldLine, newPosition: newLine }
    if (text.startsWith('+')) {
      if (side === 'new' && newLine === line) return { added: true, oldLine: null, newLine, ...at }
      newLine++
    } else if (text.startsWith('-')) {
      if (side === 'old' && oldLine === line) return { added: false, oldLine, newLine: null, ...at }
      oldLine++
    } else {
      if ((side === 'new' ? newLine : oldLine) === line) return { added: false, oldLine, newLine, ...at }
      oldLine++
      newLine++
    }
  }
  return null
}

type LineDraft = Omit<ReviewCommentDraft, 'id'>

const lineNumbers = (line: Pick<DiffLine, 'oldLine' | 'newLine'>) => ({
  ...(line.oldLine !== null ? { old_line: line.oldLine } : {}),
  ...(line.newLine !== null ? { new_line: line.newLine } : {}),
})

/**
 * A diff note's position. GitLab needs both numbers on an unchanged line and a line code for each end of a range, so
 * both come from the file's diff; a file or line the first page of diffs does not show is placed by its number alone.
 */
export function notePosition(
  refs: NonNullable<RawOneMergeRequest['diff_refs']>,
  comment: LineDraft,
  diffs: RawDiff[],
): Record<string, unknown> {
  const side = comment.side ?? 'new'
  const file = diffs.find((entry) => entry.new_path === comment.path || entry.old_path === comment.path)
  const find = (line: number) => (file?.diff ? diffLine(file.diff, line, side) : null)
  const end = find(comment.line)
  const start =
    end && comment.startLine !== undefined && comment.startLine < comment.line ? find(comment.startLine) : null
  const hash = file ? createHash('sha1').update(file.new_path).digest('hex') : ''
  const point = (line: DiffLine) => ({
    line_code: `${hash}_${line.oldPosition}_${line.newPosition}`,
    type: line.added ? 'new' : 'old',
    ...lineNumbers(line),
  })
  return {
    position_type: 'text',
    base_sha: refs.base_sha,
    start_sha: refs.start_sha,
    head_sha: refs.head_sha,
    old_path: file?.old_path ?? comment.path,
    new_path: file?.new_path ?? comment.path,
    ...(end ? lineNumbers(end) : side === 'old' ? { old_line: comment.line } : { new_line: comment.line }),
    ...(end && start ? { line_range: { start: point(start), end: point(end) } } : {}),
  }
}

/** The comment's text with its suggested change, which GitLab applies to the lines above the comment's line too. */
export function noteBody(comment: Pick<LineDraft, 'body' | 'line' | 'startLine' | 'suggestion'>): string {
  if (comment.suggestion === undefined) return comment.body
  const above =
    comment.startLine !== undefined && comment.startLine < comment.line ? comment.line - comment.startLine : 0
  return `${comment.body}\n\n\`\`\`suggestion:-${above}+0\n${comment.suggestion}\n\`\`\``
}

/** Posts line comments as diff discussions and returns each one's note id. */
async function postLineComments(a: Access, mr: RawOneMergeRequest, comments: LineDraft[]): Promise<string[]> {
  if (!comments.length) return []
  const refs = mr.diff_refs
  if (!refs) throw new Error('GitLab has not prepared this merge request’s diff yet.')
  const diffs = await projectApi<RawDiff[]>(a, `/merge_requests/${mr.iid}/diffs?per_page=${FILES_PAGE}`).catch(() => [])
  const ids: string[] = []
  for (const comment of comments) {
    const discussion = await projectApi<RawDiscussion>(a, `/merge_requests/${mr.iid}/discussions`, {
      method: 'POST',
      body: { body: noteBody(comment), position: notePosition(refs, comment, diffs ?? []) },
    })
    ids.push(String(discussion.notes[0]?.id ?? discussion.id))
  }
  return ids
}

const NO_REQUEST_CHANGES =
  'This GitLab server has no “request changes” for merge requests yet. Leave a comment, or update GitLab.'

/**
 * Inline comments as diff discussions, the summary as a note, then the approval, or the request for changes that
 * only GitLab's GraphQL API takes.
 */
export async function submitReview(
  cwd: string,
  url: string,
  review: { verdict: ReviewVerdict; body: string; comments: ReviewCommentDraft[] },
): Promise<void> {
  // Refused before anything posts, so a review never goes out without its verdict.
  const refusal = unsupportedVerdictText('gitlab', review.verdict)
  if (refusal) throw new Error(refusal)
  const a = await access(cwd)
  const mr = await readMergeRequest(a, url)
  const path = `/merge_requests/${mr.iid}`
  await postLineComments(a, mr, review.comments)
  if (review.body.trim()) await projectApi(a, `${path}/notes`, { method: 'POST', body: { body: review.body } })
  if (review.verdict === 'approve')
    await projectApi(a, `${path}/approve`, { method: 'POST', body: mr.sha ? { sha: mr.sha } : {} })
  if (review.verdict === 'request-changes')
    await mergeRequestMutation(a, 'mergeRequestRequestChanges', mr.iid, NO_REQUEST_CHANGES)
}

export async function comment(cwd: string, url: string, body: string): Promise<string> {
  const note = await projectApi<{ id: number }>(await access(cwd), `/merge_requests/${iidOf(url)}/notes`, {
    method: 'POST',
    body: { body },
  })
  return String(note.id)
}

export async function lineComment(cwd: string, url: string, draft: LineDraft): Promise<string> {
  const a = await access(cwd)
  const [id] = await postLineComments(a, await readMergeRequest(a, url), [draft])
  return id!
}

const notePath = (url: string, commentId: string) => {
  if (!/^\d+$/.test(commentId)) throw new Error('That is not a GitLab comment id.')
  return `/merge_requests/${iidOf(url)}/notes/${commentId}`
}

export async function editComment(cwd: string, url: string, commentId: string, body: string): Promise<void> {
  await projectApi(await access(cwd), notePath(url, commentId), { method: 'PUT', body: { body } })
}

export async function deleteComment(cwd: string, url: string, commentId: string): Promise<void> {
  await projectApi(await access(cwd), notePath(url, commentId), { method: 'DELETE' })
}

export async function setThreadStatus(
  cwd: string,
  url: string,
  threadId: string,
  status: PullRequestThreadStatus,
): Promise<void> {
  if (status !== 'active' && status !== 'resolved')
    throw new Error(unsupportedPullRequestText('gitlab', 'thread-status'))
  await projectApi(await access(cwd), `/merge_requests/${iidOf(url)}/discussions/${encode(threadId)}`, {
    method: 'PUT',
    body: { resolved: status === 'resolved' },
  })
}

/** GitLab's award emoji names for each reaction. */
const AWARD: Record<PullRequestReaction, string> = {
  'thumbs-up': 'thumbsup',
  'thumbs-down': 'thumbsdown',
  laugh: 'laughing',
  hooray: 'tada',
  confused: 'confused',
  heart: 'heart',
  rocket: 'rocket',
  eyes: 'eyes',
}

/** Adds an award emoji to a note, or takes back the account's own; one already gone stays gone. */
export async function react(
  cwd: string,
  url: string,
  commentId: string,
  reaction: PullRequestReaction,
  remove: boolean,
): Promise<void> {
  const a = await access(cwd)
  const path = `${notePath(url, commentId)}/award_emoji`
  const name = AWARD[reaction]
  if (!remove) {
    await projectApi(a, path, { method: 'POST', body: { name } })
    return
  }
  const [viewer, awards] = await Promise.all([
    viewerOf(a),
    projectApi<{ id: number; name: string; user?: { id?: number } }[]>(a, `${path}?per_page=100`),
  ])
  if (viewer?.id === undefined)
    throw new Error('GitLab did not say whose token this is, so Ramu cannot find its award.')
  const own = (awards ?? []).find((award) => award.name === name && award.user?.id === viewer.id)
  if (own) await projectApi(a, `${path}/${own.id}`, { method: 'DELETE' })
}

/** Takes back the account's approval. GitLab's API has no change request to take back. */
/** Takes back the account's request for changes when it stands, otherwise its approval. */
export async function withdrawReview(cwd: string, url: string): Promise<void> {
  const a = await access(cwd)
  const iid = iidOf(url)
  const [me, reviewers] = await Promise.all([
    viewerOf(a),
    projectApi<RawReviewerState[] | null>(a, `/merge_requests/${iid}/reviewers`).catch(() => null),
  ])
  const name = me?.username?.toLowerCase()
  const requested =
    !!name &&
    Array.isArray(reviewers) &&
    reviewers.some((entry) => entry.state === 'requested_changes' && entry.user?.username?.toLowerCase() === name)
  if (requested) {
    await mergeRequestMutation(a, 'mergeRequestDestroyRequestedChanges', iid, NO_REQUEST_CHANGES)
    return
  }
  await projectApi(a, `/merge_requests/${iid}/unapprove`, { method: 'POST' }).catch((error: unknown) => {
    // GitLab answers 404 when this account has no approval on the merge request.
    if (error instanceof ForgeError && /could not find/.test(error.message))
      throw new Error('This account has not approved this merge request, so there is nothing to take back.')
    throw error
  })
}

/** Changes the fields asked for in one request; a draft keeps its prefix when only its title changes. */
export async function updatePullRequest(cwd: string, url: string, update: PullRequestUpdate): Promise<void> {
  const a = await access(cwd)
  const mr = await readMergeRequest(a, url)
  const body: Record<string, unknown> = {}
  if (update.title !== undefined) body.title = DRAFT_PREFIX.test(mr.title) ? draftTitle(update.title) : update.title
  if (update.body !== undefined) body.description = update.body
  if (update.base !== undefined) body.target_branch = update.base
  if (update.labels?.add.length) body.add_labels = update.labels.add.join(',')
  if (update.labels?.remove.length) body.remove_labels = update.labels.remove.join(',')
  if (update.assignees) {
    const added = await userIds(a, update.assignees.add, mr.assignees ?? [])
    body.assignee_ids = [...new Set([...without(mr.assignees, update.assignees.remove), ...added])]
  }
  // GitLab takes 0 for no milestone.
  if (update.milestone !== undefined) body.milestone_id = update.milestone === null ? 0 : Number(update.milestone)
  if (Object.keys(body).length) await projectApi(a, `/merge_requests/${mr.iid}`, { method: 'PUT', body })
}

interface RawMember extends RawUser {
  name?: string
  state?: string
}

/**
 * Active people of the project (direct and inherited members), its labels and active milestones, its groups' included.
 * GitLab suggests no reviewers here, so none are marked; the author cannot review their own merge request.
 */
export function parseCandidates(
  members: RawMember[],
  labels: { name: string; color?: string; description?: string | null }[],
  milestones: { id: number; title: string; due_date?: string | null }[],
  mr: RawOneMergeRequest | null,
): PullRequestCandidates {
  const people = members
    .filter((member) => (member.state ?? 'active') === 'active' && !member.bot && !isBotName(member.username))
    .map((member) => ({
      login: member.username,
      ...(member.name ? { name: member.name } : {}),
      ...(member.avatar_url ? { avatarUrl: member.avatar_url } : {}),
    }))
  const author = mr?.author?.username.toLowerCase()
  return {
    reviewers: people.filter((person) => person.login.toLowerCase() !== author),
    assignees: people,
    labels: labels.map((label) => ({
      name: label.name,
      ...(label.color ? { color: label.color.replace(/^#/, '') } : {}),
      ...(label.description ? { description: label.description } : {}),
    })),
    milestones: milestones.map((milestone) => {
      const due = milestone.due_date ? Date.parse(milestone.due_date) : NaN
      return { id: String(milestone.id), title: milestone.title, ...(due ? { dueOn: due } : {}) }
    }),
    current: {
      reviewers: (mr?.reviewers ?? []).map((user) => user.username),
      assignees: (mr?.assignees ?? []).map((user) => user.username),
      labels: mr?.labels ?? [],
      milestone: mr?.milestone ? String(mr.milestone.id) : null,
    },
  }
}

type RecentMember = RawMember & { updated_at?: string }

/** The people of the project's latest merge requests in any state, newest first; needs only read access to them. */
function recentMembers(a: Access): Promise<RecentPerson[]> {
  return recentPeople(`gitlab\n${a.project.origin}/${a.project.path}`, async () => {
    const page = await projectApi<
      { author?: RecentMember | null; assignees?: RecentMember[]; reviewers?: RecentMember[]; updated_at?: string }[]
    >(a, `/merge_requests?state=all&order_by=updated_at&sort=desc&per_page=${RECENT_PULL_REQUESTS}`)
    return (page ?? []).flatMap((mr) => {
      const at = Date.parse(mr.updated_at ?? '') || 0
      return [mr.author, ...(mr.reviewers ?? []), ...(mr.assignees ?? [])].flatMap((user) =>
        user?.username && !user.bot && !isBotName(user.username)
          ? [
              {
                login: user.username,
                at,
                ...(user.name ? { name: user.name } : {}),
                ...(user.avatar_url ? { avatarUrl: user.avatar_url } : {}),
              },
            ]
          : [],
      )
    })
  })
}

/**
 * Active project members whose username or name matches `query`; never the merge request's author. Where the token may
 * not list members, the people of the latest merge requests are searched instead.
 */
export async function searchPeople(cwd: string, url: string | null, query: string): Promise<PullRequestPerson[]> {
  const a = await access(cwd)
  const mr = url ? await readMergeRequest(a, url) : null
  const members = await projectApi<RawMember[]>(a, `/members/all?query=${encodeURIComponent(query)}&per_page=20`).catch(
    () => null,
  )
  if (members) return parseCandidates(members, [], [], mr).reviewers
  return asCandidates(await recentMembers(a).catch(() => []), mr?.author?.username)
    .filter((person) => matchesWords(`${person.login} ${person.name ?? ''}`, query))
    .slice(0, 20)
}

/**
 * Members, labels and milestones, each with a note where GitLab refused or failed to send it; where members cannot be
 * listed, the people of the project's latest merge requests are offered instead.
 */
export async function pullRequestCandidates(cwd: string, url: string | null): Promise<PullRequestCandidates> {
  const a = await access(cwd)
  const problems: ForgeProblem[] = []
  const where = { place: a.project.path, origin: a.project.origin }
  const [members, labels, milestones, mr] = await Promise.all([
    attempt(problems, 'gitlab', 'people', () => projectApi<RawMember[]>(a, '/members/all?per_page=100'), where),
    attempt(
      problems,
      'gitlab',
      'labels',
      () => projectApi<{ name: string; color?: string; description?: string | null }[]>(a, '/labels?per_page=100'),
      where,
    ),
    // A merge request can take its groups' milestones too; a GitLab older than 16.7 ignores the flag.
    attempt(
      problems,
      'gitlab',
      'milestones',
      () =>
        projectApi<{ id: number; title: string; due_date?: string | null }[]>(
          a,
          '/milestones?state=active&include_ancestors=true&per_page=100',
        ),
      where,
    ),
    url ? readMergeRequest(a, url) : Promise.resolve(null),
  ])
  const candidates = parseCandidates(members ?? [], labels ?? [], milestones ?? [], mr)
  if (members) return { ...candidates, ...(problems.length ? { problems } : {}), peopleFrom: 'directory' }
  const recent = await attempt(problems, 'gitlab', 'pull-requests', () => recentMembers(a), where)
  const people = asCandidates(recent ?? [])
  return {
    ...candidates,
    reviewers: people.filter((person) => person.login.toLowerCase() !== mr?.author?.username.toLowerCase()),
    assignees: people,
    problems,
    peopleFrom: 'recent-pull-requests',
  }
}

/** Retries the failed jobs of the head pipeline, which GitLab also takes while its other jobs are still going. */
export async function rerunChecks(cwd: string, url: string): Promise<RerunReport> {
  const a = await access(cwd)
  const pipeline = (await readMergeRequest(a, url)).head_pipeline
  const none: RerunReport = { restarted: 0, later: [], running: 0, refused: [] }
  if (pipeline?.id === undefined) return none
  const going = !!pipeline.status && jobState({ status: pipeline.status }) === 'pending'
  const failed =
    pipeline.status === 'failed' ||
    (going &&
      parseJobs(
        (await projectApi(a, `/pipelines/${pipeline.id}/jobs?per_page=100&include_retried=true`)) as RawJob[],
      ).some((job) => job.state === 'failure'))
  if (!failed) return { ...none, running: going ? 1 : 0 }
  return {
    ...none,
    ...(await restartEach([pipeline.id], (id) => projectApi(a, `/pipelines/${id}/retry`, { method: 'POST' }))),
  }
}

/** GitLab behind the shared adapter boundary, chosen for checkouts whose remote is a GitLab server. */
registerForgeAdapter({
  id: 'gitlab',
  mergedPullRequest,
  nativeRevert,
  mergeQueueRemoval,
  commitsBetween,
  repositoryAccount,
  checkAccess,
  pullRequestStatus,
  pullRequestMarks,
  pullRequestDraft,
  createPullRequest,
  findOpenPullRequest,
  checksFeedback,
  commitChecks,
  commitChecksFeedback,
  branchCiRuns,
  ciRunLogs,
  listPullRequests,
  onePullRequest,
  pullRequestPage,
  mergeOptions,
  pullRequestAction,
  cancelAutoMerge,
  pullRequestBody,
  pullRequestTimeline,
  pullRequestFiles,
  reviewThreads,
  replyToThread,
  resolveThread,
  requestReviews,
  submitReview,
  // Every note on no file is a discussion that `reviewThreads` already returns.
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
  listIssues,
  issueDetails,
  publishRepository,
  searchRepositories,
})
