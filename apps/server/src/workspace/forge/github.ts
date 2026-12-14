// GitHub pull requests and issues through the `gh` CLI, which brings the user's own sign-in.
// Like git.ts, every call uses an argument array (never a shell string) and an explicit working directory.
import * as view from './githubView'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import type {
  ForgeAccessReport,
  ForgeAvailability,
  ForgeCheckResult,
  ForgeCheck,
  ForgeCheckState,
  ForgeConnectionSummary,
  ForgeRepositoryAccount,
  ForgeRepositorySummary,
  ForgeStatus,
  IssueLink,
  IssueChoices,
  PublishRepositoryInput,
  PullRequestDraft,
  PullRequestInfo,
  PullRequestInput,
  PullRequestMergeability,
  PullRequestReviewDecision,
} from '@ramu/shared/types'
import { ISSUE_CHOICES } from '@ramu/shared/types'
import type { CiJob } from '@ramu/shared/ciOutage'
import { parseGhAuthStatus } from '@ramu/shared/forgeAccounts'
import {
  githubApiBase,
  normalizeOrigin,
  parseForgeRemote,
  redactSecrets,
  type ForgeRemote,
} from '@ramu/shared/forgeRemote'
import type { ForgeAccountStore } from '../forgeAccounts'
import { registerForgeAdapter, type CiRun } from './adapter'
import { findExecutable } from '../../providers/providerBinaries'
import { branchExists, commitBranchInfo, currentBranch, git, headOid, publishRemote } from '../git'
import {
  GithubApiError,
  apiRequest,
  createPull,
  findPullRequest,
  graphql,
  holdForRateLimit,
  issueDirect,
  jobLog,
  listIssuesDirect,
  rateLimitHeld,
  rateLimitKey,
  repositoriesDirect,
  type ApiAccess,
} from './githubApi'
import { forgeProblem, problemSentence } from './problems'
import * as pulls from './githubPulls'
import { brokenBranchPrompt, FAILED_STEPS } from './buildLogs'
import { sealedBox } from './sealedBox'

export class ForgeError extends Error {
  constructor(
    message: string,
    readonly availability: ForgeAvailability | null,
    /** The HTTP status the service answered with; null when it was not reached or did not answer over HTTP. */
    readonly status: number | null = null,
    /** The scopes a refused request needed and the token holds, where the service says (Bitbucket's 403 body). */
    readonly scopes: { required: string[]; granted: string[] | null } | null = null,
    /** When the service will accept requests again after a rate limit (epoch ms), when known. */
    readonly retryAt: number | null = null,
  ) {
    super(message)
  }
}

/** Packaged apps may start without the shell's PATH, so look in the usual install locations too. */
let ghFound: { at: number; path: string | null } | null = null

/** Where `gh` is. Every forge call asks, and scanning PATH is synchronous, so the answer is kept briefly. */
function ghExecutable(): string | null {
  // A path found stays good while the file is there; a missing CLI is looked for again soon, as it may be installed.
  if (ghFound && (ghFound.path ? existsSync(ghFound.path) : Date.now() - ghFound.at < 10_000)) return ghFound.path
  // The usual install folders on each system are part of the search itself.
  const path = findExecutable('gh') ?? (process.platform === 'win32' ? null : (findExecutable('/usr/bin/gh') ?? null))
  ghFound = { at: Date.now(), path }
  return path
}

/** Maps gh's error output to the reason forge features are unavailable, when it is one of those. */
export function availabilityFromError(stderr: string): ForgeAvailability | null {
  if (/gh auth login|not logged in|authentication required|HTTP 401|set the GH_TOKEN/i.test(stderr)) return 'signed-out'
  if (/none of the git remotes|not a github|unable to determine|no git remotes/i.test(stderr)) return 'not-github'
  return null
}

const MAX_BUFFER = 32 * 1024 * 1024

let accountStore: ForgeAccountStore | null = null

/** Wires saved connections into every `gh` call. Without it `gh` runs as before, with its own sign-in. */
export function configureForgeAccounts(store: ForgeAccountStore | null): void {
  accountStore = store
  remoteCache.clear()
  cliTokens.clear()
}

const remoteCache = new Map<string, { at: number; none?: boolean; url: Promise<string | null> }>()
/**
 * How long a checkout's remote is trusted. Every forge call asks for it (several Git commands), and the list and its
 * background look come back every couple of minutes, so a shorter window would never be hit.
 */
const REMOTE_TTL = 5 * 60_000

/**
 * The URL of a checkout's publish remote. Every hosting service reads its repository from this one cached answer, so
 * finding which service a checkout uses, and then using it, costs the Git commands once rather than once per service.
 */
export function publishRemoteUrl(cwd: string): Promise<string | null> {
  const cached = remoteCache.get(cwd)
  if (cached && Date.now() - cached.at < (cached.none ? 10_000 : REMOTE_TTL)) return cached.url
  const entry: { at: number; none?: boolean; url: Promise<string | null> } = {
    at: Date.now(),
    url: Promise.resolve(null),
  }
  const url = (async () => {
    try {
      const { remote: name } = await publishRemote(cwd, await currentBranch(cwd))
      return name ? (await git(cwd, ['remote', 'get-url', name])).trim() || null : null
    } catch {
      return null
    }
  })()
  // No remote yet is asked again soon: publishing the repository adds one.
  void url.then((found) => {
    if (!found) entry.none = true
  })
  entry.url = url
  if (remoteCache.size > 200) remoteCache.clear()
  remoteCache.set(cwd, entry)
  return url
}

/** The forge repository behind a checkout's publish remote, from its URL alone. No network request. */
export async function forgeRemoteOf(cwd: string): Promise<ForgeRemote | null> {
  const url = await publishRemoteUrl(cwd)
  return url ? parseForgeRemote(url) : null
}

/** After a remote is added, changed or removed, or a branch starts tracking another one. */
export function forgetForgeRemote(cwd: string): void {
  remoteCache.delete(cwd)
}

const cliTokens = new Map<string, { at: number; token: Promise<string> }>()
/** `gh auth token` is a process per forge call; a token read a moment ago is still the sign-in's token. */
const CLI_TOKEN_TTL = 5 * 60_000

/** The token of one `gh` sign-in (its active one when `login` is empty). Never stored or returned. */
function cliToken(executable: string, origin: string, login: string): Promise<string> {
  const key = `${executable}\n${origin}\n${login}`
  const cached = cliTokens.get(key)
  if (cached && Date.now() - cached.at < CLI_TOKEN_TTL) return cached.token
  const token = readCliToken(executable, origin, login)
  cliTokens.set(key, { at: Date.now(), token })
  // A failed read is asked again next time: the person may be signing in right now.
  token.catch(() => {
    if (cliTokens.get(key)?.token === token) cliTokens.delete(key)
  })
  return token
}

function readCliToken(executable: string, origin: string, login: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      ['auth', 'token', '--hostname', origin, ...(login ? ['--user', login] : [])],
      { encoding: 'utf8', timeout: 15_000, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } },
      (error, stdout) =>
        error || !stdout.trim()
          ? reject(new ForgeError(`The GitHub CLI has no sign-in for ${login} on ${origin}.`, 'signed-out'))
          : resolve(stdout.trim()),
    )
  })
}

/** Environment that makes `gh` act as the chosen account. An ambiguous choice is an error, never a silent pick. */
export async function accountEnvironment(cwd: string, executable: string): Promise<Record<string, string>> {
  if (!accountStore) return {}
  const remote = await forgeRemoteOf(cwd)
  return accountEnvironmentFor(remote?.origin ?? 'github.com', executable, remote?.owner, remote?.repo)
}

async function accountEnvironmentFor(
  origin: string,
  executable: string,
  owner?: string,
  repo?: string,
): Promise<Record<string, string>> {
  if (!accountStore) return {}
  const account = await accountStore.resolve(origin, owner, repo)
  if (account.kind === 'ambiguous')
    throw new ForgeError(
      `Several GitHub accounts are saved for ${origin}. Choose which one this repository uses in Settings → Git.`,
      'choose-account',
    )
  const token =
    account.kind === 'saved' ? account.token : account.login ? await cliToken(executable, origin, account.login) : null
  if (!token) return {}
  return origin === 'github.com' ? { GH_TOKEN: token } : { GH_HOST: origin, GH_ENTERPRISE_TOKEN: token }
}

/** The github.com token for host-owned work outside any checkout, such as a settings backup gist; null when signed out. */
export async function githubToken(): Promise<string | null> {
  const executable = ghExecutable()
  const account = executable ? await accountEnvironmentFor('github.com', executable).catch(() => ({})) : {}
  const given = (account as Record<string, string>).GH_TOKEN
  if (given) return given
  if (!executable) return null
  return new Promise((resolve) =>
    execFile(
      executable,
      ['auth', 'token', '--hostname', 'github.com'],
      { encoding: 'utf8', timeout: 15_000, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } },
      (error, stdout) => resolve(error || !stdout.trim() ? null : stdout.trim()),
    ),
  )
}

/** `gh`'s words for a refusal because the account's rate limit is used up. */
const GH_RATE_LIMITED = /rate limit (already )?exceeded|secondary rate limit|abuse detection mechanism|HTTP 429/i

const ghResourceOf = (args: readonly string[]): string =>
  args[0] === 'pr' || (args[0] === 'api' && args[1] === 'graphql') ? 'graphql' : 'core'

/**
 * The account a `gh` call runs as, keyed as the direct API keys it when its token is known, so a rate limit either path
 * met holds both. The sign-in's token is not read for this alone: that would start another process per call.
 */
async function ghLimitKey(cwd: string, executable: string, account: Record<string, string>): Promise<string> {
  const origin = account.GH_HOST ?? (await forgeRemoteOf(cwd).catch(() => null))?.origin ?? 'github.com'
  const known = cliTokens.get(`${executable}\n${origin}\n`)
  const token =
    account.GH_TOKEN ??
    account.GH_ENTERPRISE_TOKEN ??
    (known && Date.now() - known.at < CLI_TOKEN_TTL ? await known.token.catch(() => null) : null)
  return rateLimitKey(origin, token ?? `gh sign-in ${executable}`)
}

/** When the account's used-up limits reset, as `gh api rate_limit` (which costs none) says; a minute when it cannot. */
function holdGhUntilReset(
  cwd: string,
  executable: string,
  env: NodeJS.ProcessEnv,
  key: string,
  fallbackResource: string,
): Promise<number> {
  return new Promise((resolve) =>
    execFile(
      executable,
      ['api', 'rate_limit'],
      { cwd, env, encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        const cap = (at: number) => Math.min(Math.max(at, Date.now() + 1_000), Date.now() + 60 * 60_000)
        let until = Date.now() + 60_000
        let heldAny = false
        try {
          if (error) throw error
          const resources = (
            JSON.parse(stdout) as { resources?: Record<string, { remaining?: number; reset?: number }> }
          ).resources
          for (const [name, entry] of Object.entries(resources ?? {})) {
            if (entry.remaining === 0 && typeof entry.reset === 'number') {
              const resetAt = cap(entry.reset * 1000)
              holdForRateLimit(key, resetAt, name)
              if (name === fallbackResource || !heldAny) until = resetAt
              heldAny = true
            }
          }
        } catch {
          // A secondary limit leaves every count above zero; a minute is GitHub's advice for those.
        }
        if (!heldAny) holdForRateLimit(key, cap(until), fallbackResource)
        resolve(cap(until))
      },
    ),
  )
}

export async function gh(cwd: string, args: string[]): Promise<string> {
  const executable = ghExecutable()
  if (!executable) throw new ForgeError('Install the GitHub CLI (gh) to use pull requests and issues.', 'no-cli')
  const account = await accountEnvironment(cwd, executable)
  const limitKey = await ghLimitKey(cwd, executable, account)
  const resource = ghResourceOf(args)
  const held = rateLimitHeld(limitKey, Date.now(), resource)
  if (held) throw new ForgeError(`gh ${args[0]} failed: ${held.message}`, null, 429, null, held.retryAt)
  const env = {
    ...process.env,
    ...account,
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
    GH_PAGER: 'cat',
    NO_COLOR: '1',
    GIT_TERMINAL_PROMPT: '0',
  }
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      args,
      {
        cwd,
        maxBuffer: MAX_BUFFER,
        encoding: 'utf8',
        timeout: 60_000,
        // Never prompt, page, colour output or check for updates.
        env,
      },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout)
        const detail = redactSecrets(stderr.trim() || err.message)
        // Every later call would be refused the same way until the limit resets, so none is made before then.
        if (GH_RATE_LIMITED.test(detail))
          void holdGhUntilReset(cwd, executable, env, limitKey, resource).then((retryAt) =>
            reject(new ForgeError(`gh ${args[0]} failed: ${detail}`, null, 429, null, retryAt)),
          )
        else reject(new ForgeError(`gh ${args[0]} failed: ${detail}`, availabilityFromError(detail)))
      },
    )
  })
}

/**
 * A saved token for this checkout's GitHub repository, used when the host has no `gh`. Null means `gh` is available
 * (or no saved token applies); several saved accounts without a choice is an error, never a silent pick.
 */
async function directAccess(cwd: string): Promise<ApiAccess | null> {
  if (ghExecutable() || !accountStore) return null
  const remote = await forgeRemoteOf(cwd)
  if (!remote) return null
  const account = await accountStore.resolve(remote.origin, remote.owner, remote.repo)
  if (account.kind === 'ambiguous')
    throw new ForgeError(
      `Several GitHub accounts are saved for ${remote.origin}. Choose which one this repository uses in Settings → Git.`,
      'choose-account',
    )
  return account.kind === 'saved'
    ? { origin: remote.origin, token: account.token, owner: remote.owner, repo: remote.repo }
    : null
}

/** The saved token for an origin when no repository decides it: its selection, or the only one saved. */
async function savedAccessFor(origin: string): Promise<ApiAccess> {
  const account = await accountStore!.resolve(origin)
  if (account.kind === 'ambiguous')
    throw new ForgeError(
      `Several GitHub accounts are saved for ${origin}. Choose one in Settings → Git.`,
      'choose-account',
    )
  if (account.kind !== 'saved')
    throw new ForgeError('Install the GitHub CLI (gh) or save a GitHub token in Settings.', 'no-cli')
  return { origin, token: account.token, owner: '', repo: '' }
}

/**
 * The checkout's repository with the token its `gh` sign-in uses, so a read can call GitHub directly instead of starting
 * `gh`: a repeated read is then asked conditionally and an unchanged answer costs no rate limit (see githubApi's ETags).
 */
async function cliAccess(cwd: string): Promise<ApiAccess | null> {
  const executable = ghExecutable()
  if (!executable) return null
  const remote = await forgeRemoteOf(cwd)
  if (!remote) return null
  const chosen = await accountEnvironmentFor(remote.origin, executable, remote.owner, remote.repo)
  const token = chosen.GH_TOKEN ?? chosen.GH_ENTERPRISE_TOKEN ?? (await cliToken(executable, remote.origin, ''))
  return { origin: remote.origin, token, owner: remote.owner, repo: remote.repo }
}

/**
 * A token that reads the checkout's GitHub repository: its saved account's, or its `gh` sign-in's. Only ever sent to
 * GitHub, or to Ramu Link to prove access to the repository's live events; never kept there.
 */
export async function githubReadToken(cwd: string): Promise<string | null> {
  return ((await directAccess(cwd).catch(() => null)) ?? (await cliAccess(cwd).catch(() => null)))?.token ?? null
}

/** A rejected saved token reads like a signed-out CLI: the availability tells the person what to fix. */
function directFailure(error: unknown): never {
  if (error instanceof GithubApiError) {
    if (error.unauthorized) throw new ForgeError(error.message, 'signed-out', 401)
    if (error.status === 429) throw new ForgeError(error.message, null, 429, null, error.retryAt)
  }
  throw error
}

/** `gh auth status` writes to stdout or stderr and exits non-zero when any sign-in is bad, so both are read. */
function authStatusText(executable: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      executable,
      ['auth', 'status'],
      {
        encoding: 'utf8',
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' },
      },
      (_error, stdout, stderr) => resolve(`${stdout}\n${stderr}`),
    )
  })
}

let lastAuthStatus: { at: number; executable: string; text: Promise<string> } | null = null

/**
 * `gh auth status` checks every sign-in with GitHub, which takes seconds. Callers asking at once share one check, and
 * a caller that only needs the account names may take one up to `maxAge` old.
 */
function authStatus(executable: string, maxAge: number): Promise<string> {
  const last = lastAuthStatus
  if (last && last.executable === executable && Date.now() - last.at <= maxAge) return last.text
  const text = authStatusText(executable)
  lastAuthStatus = { at: Date.now(), executable, text }
  return text
}

/** The GitHub sign-ins already on this host. Read-only: nothing is saved, changed or sent anywhere but to `gh`. */
export async function forgeConnections(
  options: {
    executable?: string | null
    status?: (executable: string) => Promise<string>
    now?: number
    maxAge?: number
  } = {},
): Promise<ForgeConnectionSummary> {
  const checkedAt = options.now ?? Date.now()
  const executable = options.executable === undefined ? ghExecutable() : options.executable
  if (!executable) return { cli: 'no-cli', accounts: [], saved: [], checkedAt }
  const status = options.status ?? ((path: string) => authStatus(path, options.maxAge ?? 0))
  const accounts = parseGhAuthStatus(await status(executable))
  return { cli: accounts.length ? 'signed-in' : 'signed-out', accounts, saved: [], checkedAt }
}

/** Detected CLI sign-ins plus the credentials saved on this host; `maxAge` accepts a recent check of the CLI. */
export async function connectionSummary(canAdminister: boolean, maxAge = 0): Promise<ForgeConnectionSummary> {
  const detected = await forgeConnections({ maxAge })
  return accountStore ? { ...detected, ...accountStore.summary(canAdminister) } : detected
}

/** The saved connection a checkout's GitHub calls use, or null for the detected CLI or when none is configured. */
export async function resolvedConnectionId(cwd: string): Promise<string | null> {
  const id = await resolvedAccountChoice(cwd)
  return id && !id.startsWith('cli') ? id : null
}

/**
 * The account identity a checkout's calls use (a connection id, `cli` or `cli:<login>`), read without touching any
 * token. Null when several saved accounts need a choice, or when it cannot be told.
 */
export async function resolvedAccountChoice(cwd: string): Promise<string | null> {
  if (!accountStore) return null
  try {
    const remote = await forgeRemoteOf(cwd)
    return accountStore.choiceId(remote?.origin ?? 'github.com', remote?.owner, remote?.repo)
  } catch {
    return null
  }
}

/** The account this checkout's GitHub calls would use, without any network request. */
export async function repositoryAccount(cwd: string): Promise<ForgeRepositoryAccount> {
  const remote = await forgeRemoteOf(cwd)
  // A repository with no remote yet is about to be published to github.com.
  const origin = remote?.origin ?? 'github.com'
  const none: ForgeRepositoryAccount = { origin, login: null, source: 'none', ambiguous: false }
  if (!accountStore) return none
  const account = await accountStore.resolve(origin, remote?.owner, remote?.repo)
  if (account.kind === 'ambiguous') return { ...none, ambiguous: true }
  return { origin, login: account.login, source: account.kind === 'saved' ? 'saved' : 'cli', ambiguous: false }
}

const unknownCheck = (detail: string | null = null): ForgeCheckResult => ({ state: 'unknown', detail })

/** Runs `git ls-remote`: reads refs through the remote's own transport and credentials, and changes nothing. */
function remoteReachable(cwd: string, remote: string): Promise<ForgeCheckResult> {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['ls-remote', '--heads', remote],
      {
        cwd,
        timeout: 20_000,
        maxBuffer: 4 * 1024 * 1024,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          // A key passphrase or unknown host must fail here instead of waiting for input.
          GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes -o ConnectTimeout=10',
          LC_ALL: 'C',
        },
      },
      (error, _stdout, stderr) => {
        if (!error) return resolve({ state: 'ok', detail: null })
        const text = redactSecrets(stderr.trim() || error.message).split('\n')[0] ?? ''
        const denied = /permission denied|authentication failed|could not read username|access denied|403|publickey/i
        resolve({ state: denied.test(text) ? 'denied' : 'failed', detail: text.slice(0, 300) || null })
      },
    )
  })
}

interface RepositoryRead {
  permissions?: { push?: boolean; admin?: boolean; maintain?: boolean }
}

function readOutcome(status: number): ForgeCheckResult {
  if (status === 401) return { state: 'denied', detail: 'The credential was rejected. It may be expired or revoked.' }
  if (status === 403 || status === 429)
    return {
      state: 'denied',
      detail: 'The server refused the request: a permission is missing or the rate limit was reached.',
    }
  if (status === 404)
    return {
      state: 'denied',
      detail: 'The repository was not found with this account. It may be private or need organization approval.',
    }
  return { state: 'failed', detail: `The server answered with status ${status}.` }
}

/**
 * What the account that would be used can do in this repository: API reads, writes and Git transport are reported
 * separately, and nothing is committed or pushed. A successful identity check elsewhere proves none of this.
 */
export async function checkAccess(
  cwd: string,
  options: { fetch?: typeof fetch; now?: number } = {},
): Promise<ForgeAccessReport> {
  const checkedAt = options.now ?? Date.now()
  const remote = await forgeRemoteOf(cwd)
  const none = { source: 'none' as const, login: null, connectionId: null, ambiguous: false }
  if (!remote)
    return {
      origin: null,
      account: none,
      api: { read: unknownCheck('This repository has no GitHub remote.'), write: unknownCheck() },
      transport: unknownCheck(),
      checkedAt,
    }
  const resolution = accountStore ? await accountStore.resolve(remote.origin, remote.owner, remote.repo) : null
  if (resolution?.kind === 'ambiguous')
    return {
      origin: remote.origin,
      account: { ...none, ambiguous: true },
      api: { read: unknownCheck('Choose an account for this repository first.'), write: unknownCheck() },
      transport: unknownCheck(),
      checkedAt,
    }
  const account =
    resolution?.kind === 'saved'
      ? { source: 'saved' as const, login: resolution.login, connectionId: resolution.connectionId, ambiguous: false }
      : {
          source: 'cli' as const,
          login: resolution?.kind === 'cli' ? resolution.login : null,
          connectionId: null,
          ambiguous: false,
        }
  let read: ForgeCheckResult
  let write: ForgeCheckResult = unknownCheck()
  try {
    let body: RepositoryRead | null = null
    if (resolution?.kind === 'saved') {
      const response = await (options.fetch ?? fetch)(
        `${githubApiBase(remote.origin)}/repos/${remote.owner}/${remote.repo}`,
        {
          headers: {
            Authorization: `Bearer ${resolution.token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'Ramu',
          },
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        },
      )
      if (response.ok) body = (await response.json()) as RepositoryRead
      else read = readOutcome(response.status)
    } else {
      body = JSON.parse(await gh(cwd, ['api', `repos/${remote.owner}/${remote.repo}`])) as RepositoryRead
    }
    read = body ? { state: 'ok', detail: null } : read!
    if (body) {
      const permissions = body.permissions
      write = !permissions
        ? unknownCheck('The server did not report write permissions.')
        : permissions.push || permissions.admin || permissions.maintain
          ? { state: 'ok', detail: null }
          : { state: 'denied', detail: 'This account can read the repository but not push or open pull requests.' }
    }
  } catch (error) {
    const message = redactSecrets(error instanceof Error ? error.message : String(error))
    read =
      error instanceof ForgeError && error.availability
        ? { state: 'denied', detail: message }
        : {
            state: 'failed',
            detail: /redirect/i.test(message)
              ? 'The server redirected the request, so the credential was not sent on.'
              : message.slice(0, 300),
          }
  }
  const { remote: name } = await publishRemote(cwd, await currentBranch(cwd)).catch(() => ({ remote: null }))
  const transport = name ? await remoteReachable(cwd, name) : unknownCheck('No remote is configured.')
  return { origin: remote.origin, account, api: { read, write }, transport, checkedAt }
}

// ---- Pull requests ----

const PR_FIELDS =
  'number,title,url,state,isDraft,baseRefName,headRefName,headRefOid,mergeable,reviewDecision,statusCheckRollup'

interface RawCheck {
  __typename?: string
  name?: string
  context?: string
  status?: string
  conclusion?: string | null
  state?: string
  detailsUrl?: string
  targetUrl?: string
  startedAt?: string
  completedAt?: string
}

interface RawPullRequest {
  number: number
  title: string
  url: string
  state: string
  isDraft: boolean
  baseRefName: string
  headRefName: string
  headRefOid?: string
  /** MERGEABLE, CONFLICTING or UNKNOWN (still being worked out). */
  mergeable?: string
  reviewDecision?: string | null
  statusCheckRollup?: RawCheck[] | null
}

const MERGEABLE: Record<string, PullRequestMergeability> = {
  MERGEABLE: 'clean',
  CONFLICTING: 'conflicts',
  UNKNOWN: 'unknown',
}

function checkState(raw: RawCheck): ForgeCheckState {
  // Commit statuses carry `state`; check runs carry `status` and, once completed, `conclusion`.
  const value = (
    raw.__typename === 'StatusContext' ? raw.state : raw.status === 'COMPLETED' ? raw.conclusion : raw.status
  )?.toUpperCase()
  switch (value) {
    case 'SUCCESS':
    case 'NEUTRAL':
      return 'success'
    case 'FAILURE':
    case 'ERROR':
    case 'TIMED_OUT':
    case 'CANCELLED':
    case 'ACTION_REQUIRED':
    case 'STARTUP_FAILURE':
      return 'failure'
    case 'SKIPPED':
    case 'STALE':
      return 'skipped'
    default:
      return 'pending'
  }
}

/** One result per check name: a re-run (or a second workflow trigger) replaces the earlier one. */
export function parseChecks(raw: RawCheck[]): ForgeCheck[] {
  const latest = new Map<string, RawCheck>()
  for (const check of raw) {
    const name = (check.__typename === 'StatusContext' ? check.context : check.name) ?? ''
    if (!name) continue
    const previous = latest.get(name)
    if (!previous || (check.startedAt ?? '') >= (previous.startedAt ?? '')) latest.set(name, check)
  }
  return [...latest.entries()]
    .map(([name, check]) => ({
      name,
      state: checkState(check),
      url: check.detailsUrl || check.targetUrl || null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

const REVIEW_DECISION: Record<string, PullRequestReviewDecision> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes-requested',
  REVIEW_REQUIRED: 'review-required',
}

export function parsePullRequest(raw: RawPullRequest): PullRequestInfo {
  const state = raw.state.toUpperCase()
  return {
    number: raw.number,
    title: raw.title,
    url: raw.url,
    state: state === 'MERGED' ? 'merged' : state === 'CLOSED' ? 'closed' : 'open',
    draft: raw.isDraft,
    baseBranch: raw.baseRefName,
    headBranch: raw.headRefName,
    headCommit: raw.headRefOid,
    ...(raw.mergeable && MERGEABLE[raw.mergeable] ? { mergeable: MERGEABLE[raw.mergeable] } : {}),
    reviewDecision: REVIEW_DECISION[raw.reviewDecision ?? ''] ?? null,
    checks: parseChecks(raw.statusCheckRollup ?? []),
  }
}

async function hasRemote(cwd: string): Promise<boolean> {
  return !!(await git(cwd, ['remote']).catch(() => '')).trim()
}

/** The branch name on the remote: the upstream's when it tracks one (local names may differ), else the local name. */
async function remoteBranchName(cwd: string, branch: string): Promise<string> {
  const merge = (await git(cwd, ['config', '--get', `branch.${branch}.merge`]).catch(() => '')).trim()
  return merge.startsWith('refs/heads/') ? merge.slice('refs/heads/'.length) : branch
}

/** Whether GitHub calls can work for this checkout at all: a remote, and a signed-in `gh` or a usable saved token. */
export async function githubAvailability(cwd: string): Promise<ForgeAvailability> {
  if (!(await hasRemote(cwd))) return 'no-remote'
  try {
    const direct = await directAccess(cwd)
    return ghExecutable() || direct ? 'ready' : 'no-cli'
  } catch (error) {
    if (error instanceof ForgeError && error.availability) return error.availability
    throw error
  }
}

/** The pull request for the checked-out branch, and whether forge features work here at all. */
export async function pullRequestStatus(cwd: string, url?: string): Promise<ForgeStatus> {
  if (!(await hasRemote(cwd))) return { availability: 'no-remote', pullRequest: null }
  let direct: ApiAccess | null
  try {
    direct = await directAccess(cwd)
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, pullRequest: null }
    throw error
  }
  if (!ghExecutable() && !direct) return { availability: 'no-cli', pullRequest: null }
  const branch = await currentBranch(cwd)
  if (!branch) return { availability: 'ready', pullRequest: null }
  try {
    const head = url ?? (await remoteBranchName(cwd, branch))
    if (direct) {
      const found = await findPullRequest(direct, { ...(url ? { url } : {}), branch: head }).catch(directFailure)
      return { availability: 'ready', pullRequest: found ? parsePullRequest(found as RawPullRequest) : null }
    }
    // With `gh`, its token reads the pull request directly first. Only a found one is trusted: `gh` below also finds one
    // opened from a fork, and answers when the direct read cannot. A rate-limit refusal is never retried via `gh`.
    const borrowed = await cliAccess(cwd).catch(() => null)
    const found = borrowed
      ? await findPullRequest(borrowed, { ...(url ? { url } : {}), branch: head }).catch((error: unknown) => {
          if (error instanceof GithubApiError && error.status === 429)
            throw new ForgeError(error.message, null, 429, null, error.retryAt)
          return null
        })
      : null
    if (found) return { availability: 'ready', pullRequest: parsePullRequest(found as RawPullRequest) }
    const raw = JSON.parse(await gh(cwd, ['pr', 'view', head, '--json', PR_FIELDS])) as RawPullRequest
    return { availability: 'ready', pullRequest: parsePullRequest(raw) }
  } catch (error) {
    if (error instanceof ForgeError) {
      if (error.availability) return { availability: error.availability, pullRequest: null }
      if (/no (open )?pull requests? found/i.test(error.message)) return { availability: 'ready', pullRequest: null }
    }
    throw error
  }
}

/** The remote-tracking base when it exists, so commits already on the remote base are not counted. */
async function baseRef(cwd: string, branch: string, base: string): Promise<string> {
  const { remote } = await publishRemote(cwd, branch)
  for (const ref of [...(remote ? [`${remote}/${base}`] : []), base])
    if (
      await git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then(
        () => true,
        () => false,
      )
    )
      return ref
  throw new Error(`The base branch ${base} does not exist here. Fetch and try again.`)
}

/**
 * What a pull request would carry, for a model to describe: the branch's commits, its file summary and as much of
 * its diff as is asked for. Null when the branch has nothing to propose.
 */
export async function pullRequestSource(
  cwd: string,
  maxPatch = 40_000,
): Promise<{ commits: string; files: string; patch: string } | null> {
  const { branch, defaultBranch } = await commitBranchInfo(cwd)
  if (!branch) return null
  const range = `${await baseRef(cwd, branch, defaultBranch ?? 'main')}..HEAD`
  const commits = (await git(cwd, ['log', '--reverse', '--format=- %s%n%b', range, '--'])).trim()
  if (!commits) return null
  const files = (await git(cwd, ['diff', '--stat=200', range, '--']).catch(() => '')).trim()
  const patch = (await git(cwd, ['diff', '--no-color', '--no-ext-diff', range, '--']).catch(() => '')).slice(
    0,
    maxPatch,
  )
  return { commits, files, patch }
}

/** Title and body from the branch's commits, closing the linked issue when there is one. */
export async function pullRequestDraft(cwd: string, issue: IssueLink | null): Promise<PullRequestDraft> {
  const { branch, defaultBranch } = await commitBranchInfo(cwd)
  if (!branch) throw new Error('Switch to a branch before opening a pull request.')
  const base = defaultBranch ?? 'main'
  const onBase = branch === base
  const raw = await git(cwd, [
    'log',
    '--reverse',
    '--format=%s%x1f%b%x1e',
    `${await baseRef(cwd, branch, base)}..HEAD`,
    '--',
  ])
  const commits = raw
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject = '', body = ''] = entry.split('\x1f')
      return { subject: subject.trim(), body: body.trim() }
    })
  if (!commits.length)
    throw new Error(
      onBase
        ? `${base} has no commits that are not on the remote. Commit your work first.`
        : `${branch} has no commits that are not on ${base}. Commit your work first.`,
    )
  const title = draftTitle(onBase ? '' : branch, commits)
  return {
    title,
    body: draftBody(commits, issue),
    base,
    branch: onBase ? await freeBranchName(cwd, suggestBranch(title)) : null,
    issue,
  }
}

/** "fix(web): Retry the queue" becomes "fix/retry-the-queue"; anything else gets a "feature/" prefix. */
export function suggestBranch(title: string): string {
  const typed = /^(\w+)(?:\([^)]*\))?!?:\s*(.*)$/.exec(title)
  const kind = typed ? typed[1]!.toLowerCase() : 'feature'
  const slug = (typed ? typed[2]! : title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return `${kind}/${slug || 'changes'}`
}

async function freeBranchName(cwd: string, name: string): Promise<string> {
  for (let n = 1; n < 50; n++) {
    const candidate = n === 1 ? name : `${name}-${n}`
    if (!(await branchExists(cwd, candidate))) return candidate
  }
  return name
}

export function draftTitle(branch: string, commits: { subject: string }[]): string {
  if (commits.length === 1) return commits[0]!.subject
  const name = branch.split('/').pop()!.replace(/[-_]+/g, ' ').trim()
  return name ? name[0]!.toUpperCase() + name.slice(1) : commits[0]!.subject
}

export function draftBody(commits: { subject: string; body: string }[], issue: IssueLink | null): string {
  const parts: string[] = []
  if (commits.length === 1) {
    if (commits[0]!.body) parts.push(commits[0]!.body)
  } else parts.push(commits.map((commit) => `- ${commit.subject}`).join('\n'))
  if (issue) parts.push(`Closes #${issue.number}`)
  return parts.join('\n\n')
}

export async function createPullRequest(cwd: string, input: PullRequestInput): Promise<ForgeStatus> {
  const branch = await currentBranch(cwd)
  if (!branch) throw new Error('Switch to a branch before opening a pull request.')
  const args = ['pr', 'create', '--head', branch, '--base', input.base, '--title', input.title, '--body', input.body]
  if (input.draft) args.push('--draft')
  try {
    const direct = await directAccess(cwd)
    if (direct)
      await createPull(direct, {
        title: input.title,
        body: input.body,
        head: branch,
        base: input.base,
        draft: input.draft,
      }).catch(directFailure)
    else await gh(cwd, args)
  } catch (error) {
    // A lost reply or a timeout does not say whether the pull request was created. Look at the intended branch with the
    // same account before reporting a failure, so a retry never opens a duplicate.
    const existing = await pullRequestStatus(cwd).catch(() => null)
    if (
      existing?.pullRequest &&
      existing.pullRequest.state === 'open' &&
      existing.pullRequest.baseBranch === input.base
    )
      return existing
    throw error
  }
  return pullRequestStatus(cwd)
}

interface RawRepository {
  fullName?: string
  nameWithOwner?: string
  description?: string | null
  isPrivate?: boolean
  url?: string
  updatedAt?: string
}

/** Repository list entries as clone choices. Entries without a name or an https address are dropped. */
export function parseRepositories(raw: RawRepository[], host = 'github.com'): ForgeRepositorySummary[] {
  const found: ForgeRepositorySummary[] = []
  for (const repository of raw) {
    const fullName = repository.fullName ?? repository.nameWithOwner
    if (!fullName || !/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(fullName)) continue
    let cloneUrl: string
    try {
      const url = new URL(repository.url ?? '')
      // Only the server the list came from: a clone address on another host is dropped, not trusted.
      if (url.protocol !== 'https:' || url.host !== host || url.username || url.password) continue
      cloneUrl = `${url.origin}/${fullName}.git`
    } catch {
      continue
    }
    found.push({
      fullName,
      description: repository.description?.slice(0, 300) || null,
      private: repository.isPrivate === true,
      cloneUrl,
      updatedAt: repository.updatedAt ? Date.parse(repository.updatedAt) || 0 : 0,
    })
  }
  return found
}

const REPOSITORY_FIELDS = 'nameWithOwner,description,isPrivate,url,updatedAt'

/**
 * Repositories to clone: an exact `owner/name` is looked up directly (works for any organization), otherwise the
 * signed-in account's own repositories, most recently updated first, narrowed by the search text.
 */
export async function searchRepositories(
  search: string,
  cwd: string = homedir(),
  /** A GitHub Enterprise server with a saved connection on this host; absent means github.com or the checkout's origin. */
  origin?: string,
): Promise<ForgeRepositorySummary[]> {
  const text = search.trim()
  const exact = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(text)
  if (origin && origin !== 'github.com') {
    const normalized = normalizeOrigin(origin)
    if (!normalized || !accountStore)
      throw new ForgeError('Save a token for that GitHub server in Settings → Git first.', 'no-cli')
    const access = await savedAccessFor(normalized)
    const found = parseRepositories(
      await repositoriesDirect(access, exact ? text : null).catch(directFailure),
      normalized,
    )
    const needle = text.toLowerCase()
    return (
      exact || !needle
        ? found
        : found.filter((r) => `${r.fullName} ${r.description ?? ''}`.toLowerCase().includes(needle))
    )
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 50)
  }
  const direct = await directAccess(cwd).catch(() => null)
  if (direct || (!ghExecutable() && accountStore)) {
    const access = direct ?? (await savedAccessFor('github.com'))
    const found = parseRepositories(await repositoriesDirect(access, exact ? text : null).catch(directFailure))
    const needle = text.toLowerCase()
    return (
      exact || !needle
        ? found
        : found.filter((r) => `${r.fullName} ${r.description ?? ''}`.toLowerCase().includes(needle))
    )
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 50)
  }
  if (exact) {
    const output = await gh(cwd, ['repo', 'view', text, '--json', REPOSITORY_FIELDS]).catch((error) => {
      if (error instanceof ForgeError) throw error
      return null
    })
    return output ? parseRepositories([JSON.parse(output) as RawRepository]) : []
  }
  const listed = parseRepositories(
    JSON.parse(await gh(cwd, ['repo', 'list', '--limit', '100', '--json', REPOSITORY_FIELDS])) as RawRepository[],
  )
  const needle = text.toLowerCase()
  return (
    needle
      ? listed.filter((repository) =>
          `${repository.fullName} ${repository.description ?? ''}`.toLowerCase().includes(needle),
        )
      : listed
  )
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 50)
}

/**
 * Creates the GitHub repository for a local one with no remote and pushes the current branch to it, like VS Code's
 * Publish to GitHub. `gh` adds the `origin` remote before it pushes, so a rejected push leaves a repository that the
 * ordinary Publish branch can finish instead of one to create again.
 */
export async function publishRepository(cwd: string, input: PublishRepositoryInput): Promise<void> {
  if (await hasRemote(cwd)) throw new Error('This repository already has a remote. Publish the branch instead.')
  if (!(await currentBranch(cwd))) throw new Error('Switch to a branch before publishing.')
  if (!(await headOid(cwd)))
    throw new Error('Commit your changes first. A repository with no commits cannot be published.')
  const direct = await directAccess(cwd).catch(() => null)
  if (!ghExecutable() && accountStore) {
    // Without `gh`: create the repository through the API, add it as origin, then push with the host's own Git credentials.
    const access = direct ?? (await savedAccessFor('github.com'))
    const [owner, name] = input.name.includes('/') ? input.name.split('/') : [null, input.name]
    const me = owner ? await apiRequest<{ login: string }>(access, '/user').catch(directFailure) : null
    const inOrganization = owner && me && owner.toLowerCase() !== me.login.toLowerCase()
    const created = await apiRequest<{ clone_url: string }>(
      access,
      inOrganization ? `/orgs/${owner}/repos` : '/user/repos',
      {
        method: 'POST',
        body: { name, private: input.visibility !== 'public' },
      },
    ).catch(directFailure)
    await git(cwd, ['remote', 'add', 'origin', created.clone_url])
    forgetForgeRemote(cwd)
    await git(cwd, ['push', '-u', 'origin', (await currentBranch(cwd))!])
    return
  }
  await gh(cwd, [
    'repo',
    'create',
    input.name,
    input.visibility === 'public' ? '--public' : '--private',
    '--source',
    '.',
    '--remote',
    'origin',
    '--push',
  ])
}

// ---- Feedback for an agent ----

const LOG_CHARS = 12_000

/** The part of a job log around its first error, without timestamps or terminal escapes. */
export function failureExcerpt(log: string): string {
  const lines = log
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/, ''))
  const firstError = lines.findIndex((line) => line.startsWith('##[error]'))
  const window =
    firstError < 0
      ? lines.slice(-200)
      : lines.slice(Math.max(0, firstError - 150), Math.min(lines.length, firstError + 30))
  const text = window.join('\n').trim()
  return text.length > LOG_CHARS ? `…${text.slice(-LOG_CHARS)}` : text
}

/** The Actions job id in a check's details link, when the check is a GitHub Actions job. */
export function actionsJobId(url: string | null): string | null {
  return url?.match(/\/actions\/runs\/\d+\/job\/(\d+)/)?.[1] ?? null
}

/** One section per failed check, with the end of its Actions job log where there is one. */
async function failedCheckSections(cwd: string, failed: ForgeCheck[]): Promise<string[]> {
  const sections: string[] = []
  for (const check of failed) {
    const job = actionsJobId(check.url)
    let log = ''
    let unreadable: string | null = null
    if (job) {
      const direct = await directAccess(cwd).catch(() => null)
      log = await (
        direct
          ? jobLog(direct, job)
          : gh(cwd, ['api', '--allow-escape-sequences', `repos/{owner}/{repo}/actions/jobs/${job}/logs`])
      ).then(failureExcerpt, (error: unknown) => {
        unreadable = problemSentence(forgeProblem('github', 'check-logs', error))
        return ''
      })
    }
    sections.push(
      [
        `### ${check.name}${check.url ? ` (${check.url})` : ''}`,
        log
          ? ['```', log, '```'].join('\n')
          : (unreadable ?? 'No log is available for this check; open its link for details.'),
      ].join('\n'),
    )
  }
  return sections
}

async function failedChecksFeedback(cwd: string, pr: PullRequestInfo): Promise<string> {
  const failed = pr.checks.filter((check) => check.state === 'failure')
  if (!failed.length) throw new Error(`No checks are failing on pull request #${pr.number}.`)
  return [
    `Fix the failing checks on pull request #${pr.number} (${pr.url}).`,
    '',
    '<ramu-context>',
    `Branch: ${pr.headBranch} → ${pr.baseBranch}`,
    '',
    ...(await failedCheckSections(cwd, failed)),
    '',
    'Work out the cause from the logs and the code, fix it, and run the same check locally when you can.',
    'Commit the fix on this branch. Do not push; I will review and push from Source Control.',
    'Reply briefly: what failed, why, and what you changed. If a failure is flaky or unrelated to this branch, say so instead of changing code.',
    'Say which checks you ran locally and their result. Remote CI cannot pass until the fix is pushed, so report it as pending rather than fixed.',
    '</ramu-context>',
  ].join('\n')
}

interface RawCheckRun {
  name?: string
  status?: string
  conclusion?: string | null
  html_url?: string
  started_at?: string
}

interface RawStatus {
  context?: string
  state?: string
  target_url?: string | null
  updated_at?: string
}

/**
 * The checks on one commit, such as a push, which no pull request reports: check runs and commit statuses, since
 * hosting platforms such as Vercel and Netlify report their deployments as statuses.
 */
export async function commitChecks(cwd: string, sha: string): Promise<ForgeCheck[]> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This repository has no GitHub remote.', 'no-remote')
  const base = `/repos/${remote.owner}/${remote.repo}/commits/${sha}`
  const [runs, combined] = await Promise.all([
    githubRest<{ check_runs?: RawCheckRun[] } | null>(cwd, 'GET', `${base}/check-runs?per_page=100`),
    githubRest<{ statuses?: RawStatus[] } | null>(cwd, 'GET', `${base}/status?per_page=100`),
  ])
  return parseCheckRuns(runs?.check_runs ?? [], combined?.statuses ?? [])
}

/**
 * The live address of the newest successful production deployment on GitHub. Platforms connected to the repository
 * (Vercel, Netlify, Render, Railway) and GitHub Pages record each deploy as a deployment with its address.
 */
export async function productionAddress(cwd: string): Promise<string | null> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) return null
  const base = `/repos/${remote.owner}/${remote.repo}/deployments`
  const deployments =
    (await githubRest<RawDeployment[] | null>(cwd, 'GET', `${base}?per_page=20`).catch(() => null)) ?? []
  for (const deployment of deployments.filter(isProduction).slice(0, 5)) {
    const statuses =
      (await githubRest<RawDeploymentStatus[] | null>(cwd, 'GET', `${base}/${deployment.id}/statuses?per_page=5`).catch(
        () => null,
      )) ?? []
    const live = statuses.find((status) => status.state === 'success' && status.environment_url)
    if (live?.environment_url && /^https?:\/\//.test(live.environment_url)) return live.environment_url
  }
  return null
}

interface RawDeployment {
  id: number
  environment?: string
  production_environment?: boolean
}
interface RawDeploymentStatus {
  state?: string
  environment_url?: string
}
const isProduction = (deployment: RawDeployment) =>
  deployment.production_environment === true || /^(production|github-pages)$/i.test(deployment.environment ?? '')

/** REST check runs and commit statuses (lowercase states) in the shape GraphQL's rollup is read in. */
export function parseCheckRuns(runs: RawCheckRun[], statuses: RawStatus[] = []): ForgeCheck[] {
  return parseChecks([
    ...runs.map((run) => ({
      name: run.name,
      status: run.status?.toUpperCase(),
      conclusion: run.conclusion?.toUpperCase() ?? null,
      detailsUrl: run.html_url,
      startedAt: run.started_at,
    })),
    ...statuses.map((status) => ({
      __typename: 'StatusContext',
      context: status.context,
      state: status.state?.toUpperCase(),
      targetUrl: status.target_url ?? undefined,
      startedAt: status.updated_at,
    })),
  ])
}

/** The prompt that hands a broken default branch to the thread that pushed it. */
export async function commitChecksFeedback(cwd: string, sha: string, branch: string): Promise<string> {
  const failed = (await commitChecks(cwd, sha)).filter((check) => check.state === 'failure')
  if (!failed.length) throw new Error(`No checks are failing on ${sha.slice(0, 7)}.`)
  return redactSecrets(brokenBranchPrompt(sha, branch, await failedCheckSections(cwd, failed)))
}

interface RawWorkflowRun {
  id: number
  status?: string
  conclusion?: string | null
  name?: string
  head_sha?: string
  html_url?: string
  run_attempt?: number
  created_at?: string
  updated_at?: string
}

interface RawWorkflowJob {
  id: number
  name?: string
  status?: string
  conclusion?: string | null
  runner_id?: number | null
  created_at?: string
  started_at?: string | null
  steps?: unknown[]
  html_url?: string
}

/** A GitHub Actions job in the shape every host's jobs are read in; `message` is its first annotation. */
export function githubCiJob(job: RawWorkflowJob, message?: string): CiJob {
  const status = job.status === 'in_progress' ? 'running' : job.status === 'completed' ? 'completed' : 'queued'
  return {
    name: job.name ?? String(job.id),
    status,
    conclusion: job.conclusion?.toLowerCase() ?? null,
    started: !!job.runner_id || (job.steps?.length ?? 0) > 0,
    queuedAt: job.created_at ? Date.parse(job.created_at) : null,
    ...(message ? { message } : {}),
  }
}

const workflowRuns = async (cwd: string, owner: string, repo: string, sha: string) =>
  (
    await githubRest<{ workflow_runs?: RawWorkflowRun[] } | null>(
      cwd,
      'GET',
      `/repos/${owner}/${repo}/actions/runs?head_sha=${sha}&per_page=20`,
    )
  )?.workflow_runs ?? []

const runJobsRaw = async (cwd: string, base: string, runId: number) =>
  (await githubRest<{ jobs?: RawWorkflowJob[] } | null>(cwd, 'GET', `${base}/actions/runs/${runId}/jobs?per_page=100`))
    ?.jobs ?? []

/** One workflow run's jobs, with the annotation that says why a job that ended badly never started. */
async function runJobs(cwd: string, base: string, runId: number): Promise<CiJob[]> {
  const jobs: CiJob[] = []
  for (const job of await runJobsRaw(cwd, base, runId)) {
    // Only a job that ended badly has words worth reading; a job's check run shares its id.
    const failed = job.status === 'completed' && job.conclusion !== 'success' && job.conclusion !== 'skipped'
    const annotations = failed
      ? await githubRest<{ message?: string }[] | null>(cwd, 'GET', `${base}/check-runs/${job.id}/annotations`).catch(
          () => null,
        )
      : null
    jobs.push(githubCiJob(job, annotations?.find((annotation) => annotation.message)?.message))
  }
  return jobs
}

/** The Actions jobs that ran (or wait to run) on one commit, with the annotation that says why a job never started. */
export async function ciJobs(cwd: string, sha: string): Promise<{ host: string; jobs: CiJob[] }> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This repository has no GitHub remote.', 'no-remote')
  const base = `/repos/${remote.owner}/${remote.repo}`
  const jobs: CiJob[] = []
  for (const run of await workflowRuns(cwd, remote.owner, remote.repo, sha))
    jobs.push(...(await runJobs(cwd, base, run.id)))
  return { host: 'GitHub', jobs }
}

/** Whether a finished run or job passed, or was left out on purpose. */
const passed = (conclusion: string | null | undefined) =>
  conclusion === 'success' || conclusion === 'skipped' || conclusion === 'neutral'

/** A workflow run in the shape every host's runs are read in; `jobs` are read only for a finished run that failed. */
export function githubCiRun(run: RawWorkflowRun, jobs: CiJob[] = []): CiRun {
  const status = run.status === 'in_progress' ? 'running' : run.status === 'completed' ? 'completed' : 'queued'
  const at = Date.parse((status === 'completed' ? run.updated_at : run.created_at) ?? run.created_at ?? '') || 0
  return {
    // A rerun keeps the run's number and adds an attempt: each attempt fails or passes on its own.
    id: `${run.id}:${run.run_attempt ?? 1}`,
    name: run.name ?? `Run ${run.id}`,
    sha: run.head_sha ?? '',
    url: run.html_url ?? null,
    status,
    conclusion: status === 'completed' ? (run.conclusion?.toLowerCase() ?? null) : null,
    at,
    jobs,
  }
}

/** The newest workflow runs on a branch, with the jobs of each finished run that did not pass. */
export async function branchCiRuns(cwd: string, branch: string): Promise<CiRun[]> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This repository has no GitHub remote.', 'no-remote')
  const base = `/repos/${remote.owner}/${remote.repo}`
  const runs =
    (
      await githubRest<{ workflow_runs?: RawWorkflowRun[] } | null>(
        cwd,
        'GET',
        `${base}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=10`,
      )
    )?.workflow_runs ?? []
  const read: CiRun[] = []
  for (const run of runs.slice(0, 10)) {
    const failed = run.status === 'completed' && !passed(run.conclusion)
    read.push(githubCiRun(run, failed ? await runJobs(cwd, base, run.id) : []))
  }
  return read
}

/** The end of each failed job's log in one workflow run, through the same reader a failing pull request uses. */
export async function ciRunLogs(cwd: string, run: CiRun): Promise<string[]> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This repository has no GitHub remote.', 'no-remote')
  const runId = Number(run.id.split(':')[0])
  if (!Number.isSafeInteger(runId)) return []
  const failed = (await runJobsRaw(cwd, `/repos/${remote.owner}/${remote.repo}`, runId))
    .filter((job) => job.status === 'completed' && !passed(job.conclusion) && job.conclusion !== 'cancelled')
    .slice(0, FAILED_STEPS)
    .map((job): ForgeCheck => ({ name: job.name ?? String(job.id), state: 'failure', url: job.html_url ?? null }))
  return failedCheckSections(cwd, failed)
}

/**
 * Runs a commit's workflow runs again after the host failed to run them: a run still queued is cancelled first, since
 * GitHub only reruns a finished run, and a finished one reruns its failed and cancelled jobs.
 */
export async function retryCi(cwd: string, sha: string): Promise<void> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This repository has no GitHub remote.', 'no-remote')
  const base = `/repos/${remote.owner}/${remote.repo}/actions/runs`
  for (const run of await workflowRuns(cwd, remote.owner, remote.repo, sha)) {
    if (run.status === 'completed' && run.conclusion === 'success') continue
    if (run.status !== 'completed') {
      await githubRest(cwd, 'POST', `${base}/${run.id}/cancel`).catch(() => null)
      for (let wait = 0; wait < 12; wait++) {
        await new Promise((resolve) => setTimeout(resolve, 5_000))
        const now = await githubRest<RawWorkflowRun | null>(cwd, 'GET', `${base}/${run.id}`).catch(() => null)
        if (now?.status === 'completed') break
      }
      await githubRest(cwd, 'POST', `${base}/${run.id}/rerun`)
      continue
    }
    await githubRest(cwd, 'POST', `${base}/${run.id}/rerun-failed-jobs`)
  }
}

interface RawProtection {
  required_status_checks?: { contexts?: string[]; checks?: { context: string }[] } | null
}

/** Why GitHub refused a branch protection change, in words the person can act on. */
function protectionRefusal(error: unknown): Error {
  const text = error instanceof Error ? error.message : String(error)
  if (/upgrade to github pro|make this repository public/i.test(text))
    return new Error('Requiring CI on a private repository needs a paid GitHub plan; GitHub refused it.', {
      cause: error,
    })
  if (/HTTP 40[34]/.test(text))
    return new Error(
      'The GitHub account Ramu uses cannot change branch protection here; it needs admin access to the repository.',
      { cause: error },
    )
  return new Error('GitHub did not accept the branch protection change. Try again from the repository’s settings.', {
    cause: error,
  })
}

/** What requiring `check` takes, given the branch's current protection (null when it has none or it is unreadable). */
export function protectionPlan(
  current: RawProtection | null,
  check: string,
): 'create' | 'add' | 'already' | 'protected' {
  if (!current) return 'create'
  const required = current.required_status_checks
  if (!required) return 'protected'
  const names = [...(required.contexts ?? []), ...(required.checks ?? []).map((entry) => entry.context)]
  return names.includes(check) ? 'already' : 'add'
}

/** Whether GitHub protects `branch`, as any account that can read the repository sees it; null when it cannot tell. */
export async function branchProtected(cwd: string, branch: string): Promise<boolean | null> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) return null
  const info = await githubRest<{ protected?: boolean }>(
    cwd,
    'GET',
    `/repos/${remote.owner}/${remote.repo}/branches/${encodeURIComponent(branch)}`,
  ).catch(() => null)
  return typeof info?.protected === 'boolean' ? info.protected : null
}

/**
 * Makes `check` required before merging into `branch`. Existing rules are kept: a branch with required checks gets
 * this one added, and one protected without required checks is left for the person to change on GitHub.
 */
export async function requireCheck(
  cwd: string,
  branch: string,
  check: string,
): Promise<'required' | 'already' | 'protected'> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This repository has no GitHub remote.', 'no-remote')
  const path = `/repos/${remote.owner}/${remote.repo}/branches/${encodeURIComponent(branch)}/protection`
  // A branch without protection and an account that cannot read it both answer 404; writing tells them apart.
  const plan = protectionPlan(await githubRest<RawProtection>(cwd, 'GET', path).catch(() => null), check)
  if (plan === 'already' || plan === 'protected') return plan
  if (plan === 'add') {
    await githubRest(cwd, 'POST', `${path}/required_status_checks/contexts`, { contexts: [check] }).catch(
      (error: unknown) => {
        throw protectionRefusal(error)
      },
    )
    return 'required'
  }
  await githubRest(cwd, 'PUT', path, {
    required_status_checks: { strict: false, contexts: [check] },
    enforce_admins: false,
    required_pull_request_reviews: null,
    restrictions: null,
  }).catch((error: unknown) => {
    throw protectionRefusal(error)
  })
  return 'required'
}

const actionsPath = async (cwd: string) => {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This repository has no GitHub remote.', 'no-remote')
  return `/repos/${remote.owner}/${remote.repo}/actions/secrets`
}

/** GitHub answers 404, not 403, when the repository is missing or the account may not manage its secrets. */
const actionsFailure = (error: unknown): never => {
  const message = error instanceof Error ? error.message : String(error)
  if ((error instanceof GithubApiError && error.status === 404) || /HTTP 404|\bNot Found\b/.test(message))
    throw new ForgeError(
      'GitHub cannot find this repository, or this account cannot manage its Actions secrets. Publish it to GitHub, or choose an account with admin access in Settings → Git.',
      null,
    )
  throw error
}

/** The names of the repository's GitHub Actions secrets. GitHub never returns their values. */
export async function actionsSecretNames(cwd: string): Promise<string[]> {
  const path = await actionsPath(cwd)
  const names: string[] = []
  for (let page = 1; page <= 10; page++) {
    const raw = await githubRest<{ secrets?: { name: string }[] } | null>(
      cwd,
      'GET',
      `${path}?per_page=100&page=${page}`,
    ).catch(actionsFailure)
    const batch = raw?.secrets ?? []
    names.push(...batch.map((secret) => secret.name))
    if (batch.length < 100) break
  }
  return names
}

/** Sets repository secrets, each sealed to the repository's public key before it leaves the host. */
export async function setActionsSecrets(cwd: string, values: Record<string, string>): Promise<void> {
  const path = await actionsPath(cwd)
  const key = await githubRest<{ key_id: string; key: string }>(cwd, 'GET', `${path}/public-key`).catch(actionsFailure)
  for (const [name, value] of Object.entries(values))
    await githubRest(cwd, 'PUT', `${path}/${encodeURIComponent(name)}`, {
      encrypted_value: sealedBox(value, key.key),
      key_id: key.key_id,
    })
}

/** A prompt that hands the pull request's failing checks to an agent. */
export async function checksFeedback(cwd: string, url?: string): Promise<string> {
  const { pullRequest: pr } = await pullRequestStatus(cwd, url)
  if (!pr) throw new Error('This branch has no pull request.')
  return failedChecksFeedback(cwd, pr)
}

// ---- Issues ----

interface RawIssue {
  number: number
  title: string
  url: string
  body?: string
  labels?: { name: string }[]
  updatedAt?: string
  comments?: { author: { login: string } | null; body: string }[]
}

export async function listIssues(cwd: string, search: string): Promise<IssueChoices> {
  // One more than is listed tells whether there are more.
  const args = [
    'issue',
    'list',
    '--state',
    'open',
    '--limit',
    String(ISSUE_CHOICES + 1),
    '--json',
    'number,title,url,labels,updatedAt',
  ]
  if (search.trim()) args.push('--search', search.trim())
  const direct = await directAccess(cwd).catch(() => null)
  if (direct) {
    const found = await listIssuesDirect(direct, search).catch((error) => {
      if (error instanceof GithubApiError && error.unauthorized) return { issues: [], truncated: false }
      throw error
    })
    return {
      issues: found.issues.map((issue) => ({
        number: issue.number,
        title: issue.title,
        url: issue.url,
        labels: issue.labels,
        updatedAt: issue.updatedAt ? Date.parse(issue.updatedAt) : 0,
      })),
      truncated: found.truncated,
    }
  }
  // No GitHub remote, a signed-out CLI or no CLI means no issues, not a failure.
  const output = await gh(cwd, args).catch((error) => {
    if (error instanceof ForgeError && error.availability) return null
    throw error
  })
  if (output === null) return { issues: [], truncated: false }
  const raw = JSON.parse(output) as RawIssue[]
  return {
    issues: raw.slice(0, ISSUE_CHOICES).map((issue) => ({
      number: issue.number,
      title: issue.title,
      url: issue.url,
      labels: (issue.labels ?? []).map((label) => label.name),
      updatedAt: issue.updatedAt ? Date.parse(issue.updatedAt) : 0,
    })),
    truncated: raw.length > ISSUE_CHOICES,
  }
}

const ISSUE_TEXT_CHARS = 20_000

/** The opening message for a chat that works on an issue. */
export function issuePrompt(raw: RawIssue): string {
  const comments = (raw.comments ?? [])
    .filter((comment) => comment.body.trim())
    .map((comment) => `- ${comment.author?.login ?? 'someone'}: ${comment.body.trim()}`)
  const details = [
    raw.body?.trim() || '(No description.)',
    ...(raw.labels?.length ? ['', `Labels: ${raw.labels.map((label) => label.name).join(', ')}`] : []),
    ...(comments.length ? ['', 'Comments:', ...comments] : []),
  ].join('\n')
  return [
    `Work on issue #${raw.number}: ${raw.title}`,
    '',
    '<ramu-context>',
    `Issue: ${raw.url}`,
    '',
    details.length > ISSUE_TEXT_CHARS ? `${details.slice(0, ISSUE_TEXT_CHARS)}…` : details,
    '</ramu-context>',
  ].join('\n')
}

export async function issueDetails(
  cwd: string,
  number: number,
): Promise<{ title: string; url: string; prompt: string }> {
  const direct = await directAccess(cwd)
  const raw = direct
    ? ((await issueDirect(direct, number).catch(directFailure)) as RawIssue)
    : (JSON.parse(
        await gh(cwd, ['issue', 'view', String(number), '--json', 'number,title,url,body,labels,comments']),
      ) as RawIssue)
  return { title: raw.title, url: raw.url, prompt: issuePrompt(raw) }
}

/** GitHub behind the shared adapter boundary: `gh` when it is signed in, otherwise the direct API with a saved token. */
registerForgeAdapter({
  id: 'github',
  listPullRequests: pulls.listPullRequests,
  pullRequestPage: pulls.pullRequestPage,
  mergeOptions: pulls.mergeOptions,
  pullRequestAction: pulls.pullRequestAction,
  mergedPullRequest: pulls.mergedPullRequest,
  pullRequestBody: view.pullRequestBody,
  pullRequestFiles: pulls.pullRequestFiles,
  pullRequestTimeline: view.pullRequestTimeline,
  reviewThreads: view.reviewThreads,
  replyToThread: pulls.replyToThread,
  replyBatch: pulls.replyBatch,
  resolveThread: pulls.resolveThread,
  requestReviews: pulls.requestReviews,
  submitReview: pulls.submitReview,
  conversation: pulls.conversation,
  pullRequestCandidates: pulls.pullRequestCandidates,
  searchPeople: pulls.searchPeople,
  comment: pulls.comment,
  lineComment: pulls.lineComment,
  editComment: pulls.editComment,
  deleteComment: pulls.deleteComment,
  setThreadStatus: pulls.setThreadStatus,
  react: pulls.react,
  removeReviewers: pulls.removeReviewers,
  withdrawReview: pulls.withdrawReview,
  updatePullRequest: pulls.updatePullRequest,
  rerunChecks: pulls.rerunChecks,
  mergeQueueRemoval: pulls.mergeQueueRemoval,
  requiresMergeQueue: pulls.requiresMergeQueue,
  enqueuePullRequest: pulls.enqueuePullRequest,
  dequeuePullRequest: pulls.dequeuePullRequest,
  mergeQueueStatus: pulls.mergeQueueStatus,
  commitsBetween: pulls.commitsBetween,
  setFileViewed: pulls.setFileViewed,
  repositoryAccount,
  checkAccess,
  pullRequestStatus,
  pullRequestDraft,
  createPullRequest,
  checksFeedback,
  commitChecks,
  commitChecksFeedback,
  ciJobs,
  branchCiRuns,
  ciRunLogs,
  retryCi,
  productionAddress,
  listIssues,
  issueDetails,
  publishRepository,
  searchRepositories,
})

/** A repository webhook Ramu created for a routine, so it can update or remove it later. */
export interface RepoHook {
  origin: string
  owner: string
  repo: string
  id: number
}
export interface RepoHookConfig {
  url: string
  secret: string
  events: string[]
}

/**
 * One call to the repository-hooks API, through a saved token or `gh`. The body (which holds the secret) reaches `gh`
 * through a private temporary file, never its arguments, where other processes could read it.
 */
export async function githubRest<T>(cwd: string, method: string, path: string, body?: unknown): Promise<T> {
  const direct = await directAccess(cwd)
  if (direct)
    return apiRequest<T>(direct, path, { method, ...(body === undefined ? {} : { body }) }).catch(directFailure)
  const fast = await withCliToken(cwd, method !== 'GET', (access) =>
    apiRequest<T>(access, path, { method, ...(body === undefined ? {} : { body }) }),
  )
  if (fast) return fast.value
  if (body === undefined) {
    const out = await gh(cwd, ['api', path.slice(1), '--method', method])
    return (out.trim() ? JSON.parse(out) : null) as T
  }
  return withBodyFile(body, async (file) => {
    const out = await gh(cwd, ['api', path.slice(1), '--method', method, '--input', file])
    return (out.trim() ? JSON.parse(out) : null) as T
  })
}

/**
 * A call made over HTTP with the token of the checkout's `gh` sign-in, instead of starting a `gh` process for it. Null
 * when there is no such token, or GitHub refused the call: `gh` is then asked, so its sign-in and error messages stay
 * what the person sees. A GraphQL error is the answer itself and reads as `gh`'s. A write that got no answer at all (a
 * timeout, a dropped connection) is never sent again: it may have gone through.
 */
async function withCliToken<T>(
  cwd: string,
  write: boolean,
  call: (access: ApiAccess) => Promise<T>,
): Promise<{ value: T } | null> {
  const access = await cliAccess(cwd).catch(() => null)
  if (!access) return null
  try {
    return { value: await call(access) }
  } catch (error) {
    if (error instanceof GithubApiError) {
      if (error.status === 200) throw new ForgeError(error.message, null)
      if (error.status === 429) throw new ForgeError(error.message, null, 429, null, error.retryAt)
      // `gh` would meet the same used-up limit.
      const held =
        rateLimitHeld(rateLimitKey(access.origin, access.token), Date.now(), 'graphql') ??
        rateLimitHeld(rateLimitKey(access.origin, access.token), Date.now(), 'core')
      if (held) throw new ForgeError(held.message, null, 429, null, held.retryAt)
      // A token `gh` has since replaced is read again on the next call.
      if (error.unauthorized) cliTokens.clear()
      return null
    }
    if (write) throw error
    return null
  }
}

/** A request body for `gh` in a private temporary file, so its text never appears in a process's arguments. */
async function withBodyFile<T>(body: unknown, use: (file: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'ramu-gh-'))
  const file = join(dir, 'body.json')
  try {
    await writeFile(file, JSON.stringify(body), { mode: 0o600 })
    return await use(file)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** One GraphQL document against the checkout's GitHub server, through a saved token or `gh`. */
export async function githubGraphql<T>(cwd: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const direct = await directAccess(cwd)
  if (direct) return (await graphql<{ data: T }>(direct, query, variables).catch(directFailure)).data
  const fast = await withCliToken(cwd, /^\s*mutation\b/.test(query), (access) =>
    graphql<{ data: T }>(access, query, variables),
  )
  if (fast) return fast.value.data
  const result = await withBodyFile(
    { query, variables },
    async (file) =>
      JSON.parse(await gh(cwd, ['api', 'graphql', '--input', file])) as { data: T; errors?: { message: string }[] },
  )
  if (result.errors?.length) throw new ForgeError(redactSecrets(result.errors[0]!.message), null)
  return result.data
}

const hookBody = (config: RepoHookConfig) => ({
  active: true,
  events: config.events,
  config: { url: config.url, content_type: 'json', secret: config.secret, insecure_ssl: '0' },
})

/** Creates a webhook on the checkout's GitHub repository. Needs admin rights on it (or a token with repository hooks). */
export async function createRepoHook(cwd: string, config: RepoHookConfig): Promise<RepoHook> {
  const remote = await forgeRemoteOf(cwd)
  if (!remote) throw new ForgeError('This checkout has no GitHub remote.', 'no-remote')
  const created = await githubRest<{ id: number }>(cwd, 'POST', `/repos/${remote.owner}/${remote.repo}/hooks`, {
    name: 'web',
    ...hookBody(config),
  })
  return { origin: remote.origin, owner: remote.owner, repo: remote.repo, id: created.id }
}

export async function updateRepoHook(cwd: string, hook: RepoHook, config: RepoHookConfig): Promise<void> {
  await githubRest(cwd, 'PATCH', `/repos/${hook.owner}/${hook.repo}/hooks/${hook.id}`, hookBody(config))
}

export async function deleteRepoHook(cwd: string, hook: RepoHook): Promise<void> {
  await githubRest(cwd, 'DELETE', `/repos/${hook.owner}/${hook.repo}/hooks/${hook.id}`)
}

/** An issue or pull request as a routine started by new ones reads it. */
export interface OpenedItem {
  number: number
  title: string
  url: string
  author: string | null
  body: string
  labels: string[]
  draft: boolean
  createdAt: number
}
interface RawOpenedItem {
  number: number
  title: string
  html_url: string
  user: { login: string } | null
  body: string | null
  labels?: ({ name?: string } | string)[]
  draft?: boolean
  created_at: string
  /** Set on the issues list for an entry that is a pull request. */
  pull_request?: unknown
}
/** Enough to catch everything opened between two looks a minute or two apart, in one page. */
const OPENED_PAGE = 30

/**
 * The repository's most recently opened issues (without pull requests) or pull requests, newest first, whatever their
 * state now, so one closed within a minute still counts as opened.
 */
export async function listOpened(cwd: string, slug: string, kind: 'issues' | 'pulls'): Promise<OpenedItem[]> {
  const raw = await githubRest<RawOpenedItem[]>(
    cwd,
    'GET',
    `/repos/${slug}/${kind}?state=all&sort=created&direction=desc&per_page=${OPENED_PAGE}`,
  )
  return (raw ?? [])
    .filter((item) => kind === 'pulls' || item.pull_request === undefined)
    .map((item) => ({
      number: item.number,
      title: item.title,
      url: item.html_url,
      author: item.user?.login ?? null,
      body: item.body ?? '',
      labels: (item.labels ?? [])
        .map((label) => (typeof label === 'string' ? label : (label.name ?? '')))
        .filter(Boolean),
      draft: item.draft === true,
      createdAt: Date.parse(item.created_at),
    }))
}

/** The login of the account Ramu reads the checkout's repository with. */
export async function viewerLogin(cwd: string): Promise<string | null> {
  return (await githubRest<{ login?: string } | null>(cwd, 'GET', '/user'))?.login ?? null
}
