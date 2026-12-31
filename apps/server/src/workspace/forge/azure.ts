// Azure DevOps Services (Azure Repos) pull requests, builds and work items through its REST API. Its CLI is an
// extension of `az`, so the credential is a personal access token saved in Settings or given in the environment
// (see azureCredentials.ts). Git runs with argument arrays only, and the token is sent only to dev.azure.com:
// legacy `*.visualstudio.com` organizations answer there too.
import { reviewAnswers } from '@ramu/shared/pullRequestAnswers'
import { mapBounded } from '@ramu/shared/mapBounded'
import type { CiJob } from '@ramu/shared/ciOutage'
import type {
  ForgeProblem,
  AzureSummary,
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
  MergedPullRequest,
  PublishRepositoryInput,
  PullRequestAction,
  PullRequestFile,
  PullRequestList,
  PullRequestMergeability,
  PullRequestSummary,
  PullRequestViewerReview,
  PullRequestThread,
  PullRequestTimelineEvent,
  ReviewCommentDraft,
  ReviewVerdict,
  PullRequestInfo,
  PullRequestReviewDecision,
  PullRequestReaction,
  PullRequestThreadStatus,
  PullRequestUpdate,
  PullRequestCandidates,
  PullRequestPerson,
} from '@ramu/shared/types'
import { MERGE_WAIT, REVIEW_REFUSED, RULE_BLOCKERS } from '@ramu/shared/mergeWait'
import { ISSUE_CHOICES } from '@ramu/shared/types'
import { unsupportedPullRequestText } from '@ramu/shared/pullRequestSupport'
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
import { textPatch } from './textPatch'
import { enrichOpen } from './enrich'
import { LIST_PAGE, advanceCursor, firstCursor, type ListCursor } from '@ramu/shared/listPages'
import { ReviewActivityCache } from './reviewActivityCache'
import { checksRollup, withPullRequestWaiting } from '@ramu/shared/pullRequests'
import { ForgeError, throwRefusal, pullRequestDraft, forgetForgeRemote, publishRemoteUrl } from './github'
import { matchesWords } from '@ramu/shared/search/matchWords'
import {
  attempt,
  forgeProblem,
  missingByProbe,
  problemSentence,
  recentPeople,
  RECENT_PULL_REQUESTS,
  type RecentPerson,
} from './problems'
import { azurePick, savedAzureCredentials, type AzureCredential } from './azureCredentials'
import { unpickedText, type AccountPick } from './savedAccounts'
import { FAILED_STEPS, failedStepLog, unreadableLog } from './buildLogs'

const API = 'https://dev.azure.com'
const VERSION = 'api-version=7.1'
/** Policy evaluations, pull request labels and comment likes are still preview resources in 7.1. */
const PREVIEW = 'api-version=7.1-preview.1'
/** Build validation is a branch policy; its type id is the same in every organization. */
const BUILD_POLICY = '0609b952-1397-4640-95ec-e00a01b2c241'

export interface AzureRepository {
  organization: string
  project: string
  repo: string
}

const NAME = /^[^/\\]+$/

/**
 * Organization, project and repository from an Azure Repos remote: `dev.azure.com/org/project/_git/repo` (with or
 * without a user name), `org.visualstudio.com[/DefaultCollection]/project/_git/repo`, and the SSH forms
 * `git@ssh.dev.azure.com:v3/org/project/repo` and `org@vs-ssh.visualstudio.com:v3/org/project/repo`. A repository
 * named like its project may leave the project out.
 */
export function parseAzureRemote(url: string): AzureRepository | null {
  const text = url.trim()
  const ssh =
    /^(?:ssh:\/\/)?[A-Za-z0-9._-]+@(?:ssh\.dev\.azure\.com|vs-ssh\.visualstudio\.com)[:/]v3\/([^/]+)\/([^/]+)\/([^/]+?)\/?$/i.exec(
      text,
    )
  const parts = (values: (string | undefined)[]): AzureRepository | null => {
    let decoded: string[]
    try {
      decoded = values.map((value) => decodeURIComponent(value ?? '').replace(/\.git$/i, ''))
    } catch {
      return null
    }
    const [organization, project, repo] = decoded
    return organization && project && repo && decoded.every((part) => NAME.test(part) && part !== '..')
      ? { organization, project, repo }
      : null
  }
  if (ssh) return parts([ssh[1], ssh[2], ssh[3]])
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.password) return null
  const path = parsed.pathname.split('/').filter(Boolean)
  const host = parsed.hostname.toLowerCase()
  const legacy = /^([a-z0-9][a-z0-9-]*)\.visualstudio\.com$/.exec(host)
  const segments = host === 'dev.azure.com' ? path : legacy ? [legacy[1]!, ...path] : null
  if (!segments) return null
  if (legacy && segments[1]?.toLowerCase() === 'defaultcollection') segments.splice(1, 1)
  const git = segments.indexOf('_git')
  if (git === 2 && segments.length === 4) return parts([segments[0], segments[1], segments[3]])
  if (git === 1 && segments.length === 3) return parts([segments[0], segments[2], segments[2]])
  return null
}

export async function azureRepositoryOf(cwd: string): Promise<AzureRepository | null> {
  const url = await publishRemoteUrl(cwd)
  return url ? parseAzureRemote(url) : null
}

type Target = AzureCredential & { fetch?: typeof fetch }

type Init = {
  method?: string
  body?: unknown
  text?: boolean
  preview?: boolean
  /** A refusal is thrown in the service's own words. */
  refusal?: boolean
}

/** One API request below `https://dev.azure.com/`. Bounded in time and size; errors never echo the token or body. */
export async function azureApi<T>(target: Target, path: string, init: Init = {}): Promise<T> {
  const version = init.preview ? PREVIEW : VERSION
  const response = await (target.fetch ?? fetch)(`${API}${path}${path.includes('?') ? '&' : '?'}${version}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Basic ${Buffer.from(`:${target.token}`).toString('base64')}`,
      Accept: init.text ? 'text/plain' : 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  }).catch(() => {
    throw new ForgeError('Could not reach Azure DevOps. Check the network and try again.', null)
  })
  // A refused token gets a sign-in page with 203 rather than a 401.
  if (response.status === 401 || response.status === 203)
    throw new ForgeError(
      'Azure DevOps did not accept this token. Connect again in Settings → Git with a current personal access token.',
      'signed-out',
      401,
    )
  if (init.refusal) await throwRefusal(response)
  if (response.status === 403)
    throw new ForgeError('This Azure DevOps token does not have permission for that. Check its scopes.', null, 403)
  if (response.status === 404)
    throw new ForgeError('Azure DevOps could not find that, or this account cannot see it.', null, 404)
  if (!response.ok)
    throw new ForgeError(`Azure DevOps answered ${response.status}. Try again in a moment.`, null, response.status)
  const text = await response.text()
  if (text.length > 8 * 1024 * 1024) throw new ForgeError('Azure DevOps sent more than Ramu reads at once.', null)
  return (init.text ? text : text ? JSON.parse(text) : null) as T
}

interface Access {
  cwd: string
  repo: AzureRepository
  credential: Target
}

const signInHint = 'Connect Azure DevOps in Settings → Git, or set AZURE_DEVOPS_EXT_PAT on the host.'

/** The token a pick found, or a sign-in hint or the choice to make when it found none. */
function pickedCredential(pick: AccountPick<AzureCredential>, place: string): Target {
  if (pick.kind === 'found') return pick.credential
  if (pick.kind === 'ambiguous') throw new ForgeError(unpickedText('Azure DevOps', place, pick), 'choose-account')
  throw new ForgeError(pick.held ? unpickedText('Azure DevOps', place, pick) : signInHint, 'signed-out')
}

/** The token for calls in an organization from `cwd` (or outside any checkout): what its project identity may use. */
const credentialFor = async (organization: string | undefined, cwd?: string) =>
  pickedCredential(
    await azurePick({ ...(organization ? { organization } : {}), ...(cwd ? { cwd } : {}) }),
    organization ?? 'Azure DevOps',
  )

async function access(cwd: string): Promise<Access> {
  const repo = await azureRepositoryOf(cwd)
  if (!repo) throw new ForgeError('This repository has no Azure DevOps remote.', 'no-remote')
  return { cwd, repo, credential: await credentialFor(repo.organization, cwd) }
}

const q = (value: string) => encodeURIComponent(value)
const projectPath = (repo: AzureRepository) => `/${q(repo.organization)}/${q(repo.project)}`
const projectApi = <T>(a: Access, path: string, init?: Init) =>
  azureApi<T>(a.credential, `${projectPath(a.repo)}/_apis${path}`, init)
const repoApi = <T>(a: Access, path = '', init?: Init) =>
  projectApi<T>(a, `/git/repositories/${q(a.repo.repo)}${path}`, init)
/** The address a person opens, which the API does not return for pull requests. */
const webBase = (repo: AzureRepository) => `${API}${projectPath(repo)}/_git/${q(repo.repo)}`

const branchOf = (ref: string) => ref.replace(/^refs\/heads\//, '')

interface RawPullRequest {
  createdBy?: RawIdentity
  pullRequestId: number
  title: string
  status: 'active' | 'completed' | 'abandoned' | 'notSet'
  isDraft?: boolean
  sourceRefName: string
  targetRefName: string
  lastMergeSourceCommit?: { commitId?: string }
  reviewers?: { vote: number; isRequired?: boolean }[]
  repository?: { id?: string; project?: { id?: string } }
  autoCompleteSetBy?: { id?: string } | null
  mergeStatus?: 'notSet' | 'queued' | 'conflicts' | 'succeeded' | 'rejectedByPolicy' | 'failure'
}

interface RawStatus {
  id: number
  state: 'succeeded' | 'failed' | 'error' | 'pending' | 'notApplicable' | 'notSet'
  context: { name: string; genre?: string }
  targetUrl?: string
}

interface RawEvaluation {
  evaluationId?: string
  status: 'queued' | 'running' | 'approved' | 'rejected' | 'notApplicable' | 'broken'
  configuration: {
    type: { id: string; displayName?: string }
    isBlocking?: boolean
    settings?: {
      displayName?: string
      allowNoFastForward?: boolean
      allowSquash?: boolean
      allowRebase?: boolean
      allowRebaseMerge?: boolean
    }
  }
  context?: { buildId?: number; buildDefinitionName?: string }
}

export function statusState(state: RawStatus['state']): ForgeCheckState {
  if (state === 'succeeded') return 'success'
  if (state === 'failed' || state === 'error') return 'failure'
  if (state === 'notApplicable') return 'skipped'
  return 'pending'
}

/** Pull request statuses and build validation policies as checks: the latest status per context, every build policy. */
export function parseChecks(statuses: RawStatus[], evaluations: RawEvaluation[], repo: AzureRepository): ForgeCheck[] {
  const latest = new Map<string, RawStatus>()
  for (const status of statuses) {
    const key = `${status.context.genre ?? ''}/${status.context.name}`
    if ((latest.get(key)?.id ?? -1) < status.id) latest.set(key, status)
  }
  const fromStatuses = [...latest.values()].map((status) => ({
    name: status.context.genre ? `${status.context.genre}/${status.context.name}` : status.context.name,
    state: statusState(status.state),
    url: status.targetUrl ?? null,
  }))
  const builds = evaluations
    .filter((evaluation) => evaluation.configuration.type.id === BUILD_POLICY && evaluation.status !== 'notApplicable')
    .map((evaluation) => ({
      name:
        evaluation.configuration.settings?.displayName ||
        evaluation.context?.buildDefinitionName ||
        evaluation.configuration.type.displayName ||
        'Build',
      state: (evaluation.status === 'approved'
        ? 'success'
        : evaluation.status === 'rejected' || evaluation.status === 'broken'
          ? 'failure'
          : 'pending') as ForgeCheckState,
      url: evaluation.context?.buildId
        ? `${API}${projectPath(repo)}/_build/results?buildId=${evaluation.context.buildId}`
        : null,
    }))
  return [...fromStatuses, ...builds].sort((a, b) => a.name.localeCompare(b.name))
}

/** Votes: 10 approved, 5 approved with suggestions, -5 waiting for the author, -10 rejected. */
export function reviewDecision(reviewers: RawPullRequest['reviewers']): PullRequestReviewDecision {
  const all = reviewers ?? []
  if (all.some((reviewer) => reviewer.vote < 0)) return 'changes-requested'
  if (all.some((reviewer) => reviewer.isRequired && reviewer.vote <= 0)) return 'review-required'
  if (all.some((reviewer) => reviewer.vote > 0)) return 'approved'
  return all.length ? 'review-required' : null
}

/** The id Azure DevOps takes, and gives, for a pull request nobody set to complete by itself. */
const NOBODY = '00000000-0000-0000-0000-000000000000'

export function parsePullRequest(raw: RawPullRequest, checks: ForgeCheck[], repo: AzureRepository): PullRequestInfo {
  return {
    number: raw.pullRequestId,
    title: raw.title,
    url: `${webBase(repo)}/pullrequest/${raw.pullRequestId}`,
    state: raw.status === 'completed' ? 'merged' : raw.status === 'active' ? 'open' : 'closed',
    draft: Boolean(raw.isDraft),
    baseBranch: branchOf(raw.targetRefName),
    headBranch: branchOf(raw.sourceRefName),
    ...(raw.lastMergeSourceCommit?.commitId ? { headCommit: raw.lastMergeSourceCommit.commitId } : {}),
    ...(raw.mergeStatus ? { mergeable: azureMergeability(raw.mergeStatus) } : {}),
    ...(nameOf(raw.createdBy) ? { author: nameOf(raw.createdBy) } : {}),
    autoMerge: !!raw.autoCompleteSetBy?.id && raw.autoCompleteSetBy.id !== NOBODY,
    reviewDecision: reviewDecision(raw.reviewers),
    checks,
  }
}

/** The pull request `url` names, or the newest one for the checked-out branch. */
async function findPullRequest(a: Access, url?: string): Promise<RawPullRequest | null> {
  const id = url ? /\/pullrequest\/(\d+)/i.exec(url)?.[1] : undefined
  if (id) return repoApi<RawPullRequest>(a, `/pullrequests/${id}`)
  const local = await currentBranch(a.cwd)
  if (!local) return null
  const branch = await publishedBranch(a.cwd, local)
  const page = await repoApi<{ value: RawPullRequest[] }>(
    a,
    `/pullrequests?searchCriteria.sourceRefName=${q(`refs/heads/${branch}`)}&searchCriteria.status=all&$top=1`,
  )
  return page.value[0] ?? null
}

async function checksOf(
  a: Access,
  raw: RawPullRequest,
): Promise<{
  checks: ForgeCheck[]
  builds: number[]
  evaluations: RawEvaluation[]
  /** The policies or statuses could not be read, so nothing here says that none is left. */
  unread: boolean
}> {
  const projectId = raw.repository?.project?.id
  let unread = !projectId
  const [statuses, evaluations] = await Promise.all([
    repoApi<{ value: RawStatus[] }>(a, `/pullrequests/${raw.pullRequestId}/statuses`)
      .then((page) => page.value)
      .catch((): RawStatus[] => {
        unread = true
        return []
      }),
    projectId
      ? projectApi<{ value: RawEvaluation[] }>(
          a,
          `/policy/evaluations?artifactId=${q(`vstfs:///CodeReview/CodeReviewId/${projectId}/${raw.pullRequestId}`)}`,
          { preview: true },
        )
          .then((page) => page.value)
          .catch((): RawEvaluation[] => {
            unread = true
            return []
          })
      : [],
  ])
  const builds = evaluations
    .filter(
      (evaluation) =>
        evaluation.configuration.type.id === BUILD_POLICY &&
        (evaluation.status === 'rejected' || evaluation.status === 'broken') &&
        evaluation.context?.buildId,
    )
    .map((evaluation) => evaluation.context!.buildId!)
  return { checks: parseChecks(statuses, evaluations, a.repo), builds, evaluations, unread }
}

/** One list holds a repository's newest active pull requests; one that is not on it is read by itself. */
const MARKS_LISTED = 200

/** Azure DevOps' marks: one list request for each repository. Builds change without the pull request changing. */
export async function pullRequestMarks(targets: PullRequestTarget[]): Promise<PullRequestMarks> {
  const marks: PullRequestMarks = new Map()
  const found: { target: PullRequestTarget; access: Access; id: number }[] = []
  for (const target of targets) {
    const a = await access(target.cwd).catch(() => null)
    const id = Number(/\/pullrequest\/(\d+)/i.exec(target.url)?.[1])
    if (a && id) found.push({ target, access: a, id })
  }
  const groups = targetGroups(
    found,
    (a) => [a.credential.token, a.repo.organization, a.repo.project, a.repo.repo].join('\0'),
    MARKS_LISTED,
  )
  await Promise.all(
    groups.map(async ({ access: a, targets: own }) => {
      const page = await repoApi<{ value?: RawPullRequest[] }>(
        a,
        `/pullrequests?searchCriteria.status=active&$top=${MARKS_LISTED}`,
      ).catch(() => null)
      for (const raw of page?.value ?? []) {
        const same = own.get(raw.pullRequestId)
        if (!same) continue
        const mark = JSON.stringify([
          raw.title,
          raw.status,
          raw.isDraft,
          raw.sourceRefName,
          raw.targetRefName,
          raw.lastMergeSourceCommit?.commitId,
          raw.mergeStatus,
          raw.autoCompleteSetBy?.id,
          raw.reviewers?.map((reviewer) => [reviewer.vote, reviewer.isRequired]),
        ])
        for (const target of same) marks.set(target, { mark, checks: false })
      }
    }),
  )
  return marks
}

export async function pullRequestStatus(cwd: string, url?: string): Promise<ForgeStatus> {
  let a: Access
  try {
    a = await access(cwd)
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, service: 'azure', pullRequest: null }
    throw error
  }
  const raw = await findPullRequest(a, url)
  if (!raw) return { availability: 'ready', service: 'azure', pullRequest: null }
  const problems: ForgeProblem[] = []
  const found = await attempt(problems, 'azure', 'checks', () => checksOf(a, raw))
  return {
    availability: 'ready',
    service: 'azure',
    pullRequest: { ...parsePullRequest(raw, found?.checks ?? [], a.repo), ...(problems.length ? { problems } : {}) },
  }
}

/** The open pull request from `branch` into `base`, or null. */
export async function findOpenPullRequest(
  cwd: string,
  branch: string,
  base: string,
): Promise<OpenedPullRequest | null> {
  const a = await access(cwd)
  const query = `searchCriteria.sourceRefName=${q(`refs/heads/${branch}`)}&searchCriteria.targetRefName=${q(`refs/heads/${base}`)}&searchCriteria.status=active`
  const found = await repoApi<{ value: { pullRequestId: number }[] }>(a, `/pullrequests?${query}`)
  const id = found.value[0]?.pullRequestId
  return id ? { url: `${webBase(a.repo)}/pullrequest/${id}`, number: id } : null
}

export async function createPullRequest(cwd: string, input: PullRequestCreateInput): Promise<OpenedPullRequest> {
  const branch = input.sourceBranch ?? (await currentBranch(cwd))
  if (!branch) throw new Error('Switch to a branch before opening a pull request.')
  const a = await access(cwd)
  try {
    const opened = await repoApi<{ pullRequestId: number }>(a, '/pullrequests', {
      method: 'POST',
      body: {
        title: input.title,
        description: input.body,
        sourceRefName: `refs/heads/${branch}`,
        targetRefName: `refs/heads/${input.base}`,
        ...(input.draft ? { isDraft: true } : {}),
      },
    })
    return { url: `${webBase(a.repo)}/pullrequest/${opened.pullRequestId}`, number: opened.pullRequestId }
  } catch (error) {
    // A lost reply does not say whether it was created; look before reporting, so a retry never opens a duplicate.
    const existing = await findOpenPullRequest(cwd, branch, input.base).catch(() => null)
    if (existing) return existing
    throw error
  }
}

interface RawTimeline {
  records?: { type?: string; name?: string; result?: string | null; log?: { id?: number } | null }[]
}

async function failedBuildLogs(a: Access, buildId: number): Promise<string[]> {
  const timeline = await projectApi<RawTimeline>(a, `/build/builds/${buildId}/timeline`)
  const failed = (timeline.records ?? []).filter(
    (record) => record.type === 'Task' && record.result === 'failed' && record.log?.id,
  )
  const logs: string[] = []
  for (const record of failed.slice(0, FAILED_STEPS)) {
    const title = `${record.name ?? 'Step'} (build ${buildId})`
    const block = await projectApi<string>(a, `/build/builds/${buildId}/logs/${record.log!.id}`, { text: true }).then(
      (text) => failedStepLog(title, text),
      (error: unknown) => unreadableLog(title, problemSentence(forgeProblem('azure', 'check-logs', error))),
    )
    if (block) logs.push(block)
  }
  return logs
}

export async function checksFeedback(cwd: string, url?: string): Promise<string> {
  const a = await access(cwd)
  const raw = await findPullRequest(a, url)
  if (!raw) throw new Error('This branch has no pull request.')
  const { checks, builds } = await checksOf(a, raw)
  const pr = parsePullRequest(raw, checks, a.repo)
  const failed = pr.checks.filter((check) => check.state === 'failure')
  if (!failed.length) throw new Error('No failing builds.')
  const logs = (
    await Promise.all(
      builds
        .slice(0, FAILED_STEPS)
        .map((id) =>
          failedBuildLogs(a, id).catch((error: unknown) => [
            unreadableLog(`Build ${id}`, problemSentence(forgeProblem('azure', 'check-logs', error))),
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

interface RawBuild {
  id: number
  buildNumber?: string
  status?: string
  result?: string | null
  sourceVersion?: string
  sourceBranch?: string
  queueTime?: string
  finishTime?: string | null
  definition?: { name?: string }
  repository?: { name?: string }
  _links?: { web?: { href?: string } }
}

interface RawJobRecord {
  type?: string
  name?: string
  state?: string
  result?: string | null
  startTime?: string | null
  workerName?: string | null
  issues?: { type?: string; message?: string }[] | null
}

/** Azure's results in GitHub's words; a job that ended with warnings passed, and a build whose failures were allowed is neutral. */
const AZURE_RESULTS: Record<string, string> = {
  succeeded: 'success',
  succeededWithIssues: 'success',
  partiallySucceeded: 'neutral',
  failed: 'failure',
  canceled: 'cancelled',
  abandoned: 'cancelled',
  skipped: 'skipped',
}

/** A pipeline job in the shape every host's jobs are read in; `message` is its first error, which names a missing agent. */
export function azureCiJob(record: RawJobRecord, queuedAt: number | null): CiJob {
  const status = record.state === 'completed' ? 'completed' : record.state === 'inProgress' ? 'running' : 'queued'
  const message = record.issues?.find((issue) => issue.type === 'error' && issue.message)?.message
  return {
    name: record.name ?? 'Job',
    status,
    conclusion: status === 'completed' ? (AZURE_RESULTS[record.result ?? ''] ?? record.result ?? null) : null,
    started: !!record.startTime || !!record.workerName,
    queuedAt,
    ...(message ? { message } : {}),
  }
}

/** A build in the shape every host's runs are read in; `jobs` are read only for one that did not pass. */
export function azureCiRun(build: RawBuild, jobs: CiJob[] = []): CiRun {
  const status = build.status === 'completed' ? 'completed' : build.status === 'inProgress' ? 'running' : 'queued'
  return {
    id: String(build.id),
    name: build.definition?.name ?? `Build ${build.buildNumber ?? build.id}`,
    sha: build.sourceVersion ?? '',
    url: build._links?.web?.href ?? null,
    status,
    conclusion: status === 'completed' ? (AZURE_RESULTS[build.result ?? ''] ?? build.result ?? null) : null,
    at: Date.parse((status === 'completed' ? build.finishTime : build.queueTime) ?? build.queueTime ?? '') || 0,
    jobs,
  }
}

/** The newest builds of this repository's branch, with the jobs of each one that did not pass. */
export async function branchCiRuns(cwd: string, branch: string): Promise<CiRun[]> {
  const a = await access(cwd)
  const page = await projectApi<{ value?: RawBuild[] }>(
    a,
    `/build/builds?branchName=${q(`refs/heads/${branch}`)}&queryOrder=queueTimeDescending&$top=30`,
  )
  // Builds are the project's; only those of this repository count.
  const mine = (page.value ?? [])
    .filter((build) => !build.repository?.name || build.repository.name.toLowerCase() === a.repo.repo.toLowerCase())
    .slice(0, 10)
  const runs: CiRun[] = []
  for (const build of mine) {
    const run = azureCiRun(build)
    const failed = run.conclusion !== null && run.conclusion !== 'success' && run.conclusion !== 'skipped'
    if (!failed) {
      runs.push(run)
      continue
    }
    const timeline = await projectApi<{ records?: RawJobRecord[] }>(a, `/build/builds/${build.id}/timeline`)
    const queuedAt = Date.parse(build.queueTime ?? '') || null
    const jobs = (timeline.records ?? []).filter((record) => record.type === 'Job')
    runs.push({ ...run, jobs: jobs.map((record) => azureCiJob(record, queuedAt)) })
  }
  return runs
}

/** The end of each failed task's log in one build, through the same reader a failing pull request uses. */
export async function ciRunLogs(cwd: string, run: CiRun): Promise<string[]> {
  if (!/^\d+$/.test(run.id)) return []
  return failedBuildLogs(await access(cwd), Number(run.id))
}

interface RawWorkItem {
  id: number
  fields: Record<string, unknown>
}

const field = (item: RawWorkItem, name: string) => {
  const value = item.fields[name]
  return typeof value === 'string' ? value : ''
}
const workItemUrl = (repo: AzureRepository, id: number) => `${API}${projectPath(repo)}/_workitems/edit/${id}`
/** Work item descriptions are HTML; a thread reads them as text. */
export const htmlText = (html: string) =>
  html
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/** Work items still open in the repository's project, newest change first; Azure Boards plays the issue tracker. */
export async function listIssues(cwd: string, search: string): Promise<IssueChoices> {
  const a = await access(cwd)
  const text = search.trim().slice(0, 200).replaceAll("'", "''")
  const query =
    "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.State] NOT IN ('Closed', 'Done', 'Removed', 'Resolved', 'Completed')" +
    (text ? ` AND [System.Title] CONTAINS '${text}'` : '') +
    ' ORDER BY [System.ChangedDate] DESC'
  // One more than is listed tells whether there are more.
  const found = await projectApi<{ workItems?: { id: number }[] }>(a, `/wit/wiql?$top=${ISSUE_CHOICES + 1}`, {
    method: 'POST',
    body: { query },
  })
  const truncated = (found.workItems ?? []).length > ISSUE_CHOICES
  const ids = (found.workItems ?? []).slice(0, ISSUE_CHOICES).map((item) => item.id)
  if (!ids.length) return { issues: [], truncated }
  const fields = ['System.Title', 'System.WorkItemType', 'System.ChangedDate', 'System.Tags'].join(',')
  const items = await projectApi<{ value: RawWorkItem[] }>(a, `/wit/workitems?ids=${ids.join(',')}&fields=${fields}`)
  const issues = items.value
    .map((item) => ({
      number: item.id,
      title: field(item, 'System.Title'),
      url: workItemUrl(a.repo, item.id),
      labels: [
        field(item, 'System.WorkItemType'),
        ...field(item, 'System.Tags')
          .split(';')
          .map((tag) => tag.trim()),
      ].filter(Boolean),
      updatedAt: Date.parse(field(item, 'System.ChangedDate')) || 0,
    }))
    .sort((x, y) => y.updatedAt - x.updatedAt)
  return { issues, truncated }
}

export async function issueDetails(cwd: string, number: number) {
  const a = await access(cwd)
  const item = await projectApi<RawWorkItem>(a, `/wit/workitems/${number}`)
  const title = field(item, 'System.Title')
  const body = htmlText(
    [field(item, 'System.Description'), field(item, 'Microsoft.VSTS.Common.AcceptanceCriteria')]
      .filter(Boolean)
      .join('\n\n'),
  ).slice(0, 20_000)
  const url = workItemUrl(a.repo, item.id)
  return {
    title,
    url,
    prompt: redactSecrets(`Work on Azure DevOps work item #${item.id}: ${title}\n${url}${body ? `\n\n${body}` : ''}`),
  }
}

interface RawRepository {
  name: string
  remoteUrl?: string
  isDisabled?: boolean
  project: { name: string; visibility?: string; lastUpdateTime?: string }
}

export function parseRepositories(raw: RawRepository[]): ForgeRepositorySummary[] {
  return raw.flatMap((repo) => {
    if (repo.isDisabled || !repo.remoteUrl?.startsWith('https://')) return []
    // Azure puts the organization in the clone address as a user name; Ramu never stores credentials in a remote.
    const url = new URL(repo.remoteUrl)
    url.username = ''
    url.password = ''
    return [
      {
        fullName: `${repo.project.name}/${repo.name}`,
        description: null,
        private: repo.project.visibility !== 'public',
        cloneUrl: url.toString(),
        updatedAt: repo.project.lastUpdateTime ? Date.parse(repo.project.lastUpdateTime) : 0,
      },
    ]
  })
}

const noOrganization = 'Name your Azure DevOps organization in Settings → Git to browse and create repositories.'

export async function searchRepositories(search: string, cwd?: string): Promise<ForgeRepositorySummary[]> {
  const named = cwd ? (await azureRepositoryOf(cwd))?.organization : undefined
  const credential = await credentialFor(named, cwd)
  const organization = named ?? credential.organization
  if (!organization) throw new Error(noOrganization)
  const text = search.trim().toLowerCase()
  const page = await azureApi<{ value: RawRepository[] }>(credential, `/${q(organization)}/_apis/git/repositories`)
  return parseRepositories(page.value)
    .filter((repo) => !text || repo.fullName.toLowerCase().includes(text))
    .sort((x, y) => y.updatedAt - x.updatedAt)
    .slice(0, 30)
}

/** Creates `project/name` in the saved organization; the project's own visibility applies. */
export async function publishRepository(cwd: string, input: PublishRepositoryInput): Promise<void> {
  const remotes = (await git(cwd, ['remote'])).trim().split('\n').filter(Boolean)
  if (remotes.includes('origin')) throw new Error('This repository already has an origin remote.')
  const credential = await credentialFor(undefined, cwd)
  if (!credential.organization) throw new Error(noOrganization)
  const [project, name, ...rest] = input.name.split('/')
  if (!project || !name || rest.length) throw new Error('Name an Azure DevOps repository as project/name.')
  const repo = await azureApi<RawRepository>(
    credential,
    `/${q(credential.organization)}/${q(project)}/_apis/git/repositories`,
    { method: 'POST', body: { name } },
  )
  const [clone] = parseRepositories([repo])
  if (!clone) throw new Error('Azure DevOps created the repository without an HTTPS address.')
  await git(cwd, ['remote', 'add', 'origin', clone.cloneUrl])
  forgetForgeRemote(cwd)
  await pushRunningHooks(cwd, () => git(cwd, ['push', '-u', 'origin', 'HEAD']))
}

async function whoAmI(credential: Target, organization: string): Promise<string | null> {
  return azureApi<{ authenticatedUser?: { providerDisplayName?: string } }>(
    credential,
    `/${q(organization)}/_apis/connectionData`,
  )
    .then((data) => data.authenticatedUser?.providerDisplayName ?? null)
    .catch(() => null)
}

export async function repositoryAccount(cwd: string): Promise<ForgeRepositoryAccount> {
  const repo = await azureRepositoryOf(cwd)
  if (!repo) return { origin: null, login: null, source: 'none', ambiguous: false }
  const pick = await azurePick({ organization: repo.organization, cwd })
  if (pick.kind !== 'found')
    return { origin: 'dev.azure.com', login: null, source: 'none', ambiguous: pick.kind === 'ambiguous' }
  return {
    origin: 'dev.azure.com',
    login: await whoAmI(pick.credential, repo.organization),
    source: 'saved',
    ambiguous: false,
  }
}

const unknown = (detail: string | null = null): ForgeCheckResult => ({ state: 'unknown', detail })

export async function checkAccess(cwd: string): Promise<ForgeAccessReport> {
  const checkedAt = Date.now()
  const repo = await azureRepositoryOf(cwd)
  const none = { source: 'none' as const, login: null, connectionId: null, ambiguous: false }
  if (!repo)
    return {
      origin: null,
      account: none,
      api: { read: unknown('This repository has no Azure DevOps remote.'), write: unknown() },
      transport: unknown(),
      checkedAt,
    }
  const transport = await git(cwd, ['ls-remote', '--exit-code', '--heads', 'origin'])
    .then((): ForgeCheckResult => ({ state: 'ok', detail: null }))
    .catch((): ForgeCheckResult => ({
      state: 'failed',
      detail: 'Git could not reach the remote with this host’s Git credentials.',
    }))
  const pick = await azurePick({ organization: repo.organization, cwd })
  if (pick.kind !== 'found')
    return {
      origin: 'dev.azure.com',
      account: { ...none, ambiguous: pick.kind === 'ambiguous' },
      api: {
        read: unknown(
          pick.kind === 'none' && !pick.held ? signInHint : unpickedText('Azure DevOps', repo.organization, pick),
        ),
        write: unknown(),
      },
      transport,
      checkedAt,
    }
  const credential = pick.credential
  const account = {
    source: 'saved' as const,
    login: await whoAmI(credential, repo.organization),
    connectionId: null,
    ambiguous: false,
  }
  try {
    await repoApi({ cwd, repo, credential })
  } catch (error) {
    return {
      origin: 'dev.azure.com',
      account,
      api: { read: { state: 'failed', detail: (error as Error).message }, write: unknown() },
      transport,
      checkedAt,
    }
  }
  return {
    origin: 'dev.azure.com',
    account,
    api: {
      read: { state: 'ok', detail: null },
      // Branch permissions and policies decide this per branch; Azure DevOps does not report it for a token.
      write: unknown('Azure DevOps does not report push permission for a token; opening a pull request shows it.'),
    },
    transport,
    checkedAt,
  }
}

/** Whose token this is in an organization; throws when Azure DevOps refuses it there. Used before saving one. */
export async function verifyAzureToken(credential: Target, organization: string): Promise<string> {
  const data = await azureApi<{ authenticatedUser?: { providerDisplayName?: string } }>(
    credential,
    `/${q(organization)}/_apis/connectionData`,
  )
  const name = data.authenticatedUser?.providerDisplayName
  if (!name) throw new ForgeError('Azure DevOps did not accept this token for that organization.', 'signed-out')
  return name
}

/**
 * The scopes a personal access token lacks in its organization, each found by one small read: repositories (Code),
 * projects (Project and Team) and the first project's builds (Build). Azure DevOps cannot say what a token may write,
 * so a read-only Code scope shows when a pull request is opened.
 */
async function azureMissingScopes(credential: Target, organization: string): Promise<string[]> {
  const org = `/${q(organization)}/_apis`
  const projects = azureApi<{ value?: { name?: string }[] }>(credential, `${org}/projects?$top=1`)
  const first = await projects.then(
    (page) => page.value?.[0]?.name ?? null,
    () => null,
  )
  return missingByProbe('azure', [
    { scope: 'Code (Read & write)', read: () => azureApi(credential, `${org}/git/repositories?$top=1`) },
    { scope: 'Project and Team (Read)', read: () => projects },
    ...(first
      ? [
          {
            scope: 'Build (Read & execute)',
            read: () => azureApi(credential, `/${q(organization)}/${q(first)}/_apis/build/builds?$top=1`),
          },
        ]
      : []),
  ])
}

/** Whose a token is in its organization, or why Azure DevOps refused it. */
async function checked(
  credential: AzureCredential,
): Promise<Pick<ForgeServiceAccount, 'login' | 'state' | 'error' | 'missingScopes'>> {
  if (!credential.organization)
    return { login: null, state: 'failed', error: 'Name the organization so Ramu can check this token.' }
  try {
    const login = await verifyAzureToken(credential, credential.organization)
    const missing = await azureMissingScopes(credential, credential.organization)
    return { login, state: 'ok', ...(missing.length ? { missingScopes: missing } : {}) }
  } catch (error) {
    return { login: null, state: 'failed', error: redactSecrets((error as Error).message) }
  }
}

/**
 * What Settings shows: each saved account and, when asked to check, whose it is. The top-level fields describe the
 * first saved account, else the environment's token, as single-account clients read them.
 */
export async function azureSummary(
  check: boolean,
  saved: { list(): ForgeServiceAccount[]; recordLogin(id: string, login: string): void },
  env: NodeJS.ProcessEnv = process.env,
): Promise<AzureSummary> {
  const credentials = await savedAzureCredentials()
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
      organization: first.name,
      login: first.login,
      state: first.state,
      ...(first.error ? { error: first.error } : {}),
      ...(first.missingScopes ? { missingScopes: first.missingScopes } : {}),
      saved: accounts,
    }
  const pick = await azurePick({ env })
  if (pick.kind !== 'found') return { source: null, organization: null, login: null, state: 'unchecked', saved: [] }
  const base = { source: pick.source, organization: pick.credential.organization ?? null, saved: [] }
  if (!check) return { ...base, login: null, state: 'unchecked' }
  return { ...base, ...(await checked(pick.credential)) }
}

// ---- Pull request lists, actions and review threads ----

interface RawIdentity {
  id?: string
  displayName?: string
  uniqueName?: string
  /** A group or team rather than a person. */
  isContainer?: boolean
  imageUrl?: string
}

type RawReviewer = RawIdentity & { vote: number; isRequired?: boolean }

interface RawListPullRequest extends RawPullRequest {
  description?: string
  createdBy?: RawIdentity
  reviewers?: RawReviewer[]
  forkSource?: unknown
  creationDate?: string
  closedDate?: string
  completionOptions?: { deleteSourceBranch?: boolean; bypassPolicy?: boolean; bypassReason?: string }
  mergeFailureMessage?: string
}

const nameOf = (identity: RawIdentity | undefined) => identity?.displayName ?? identity?.uniqueName ?? null

function azureMergeability(status: RawListPullRequest['mergeStatus']): PullRequestMergeability {
  if (status === 'succeeded') return 'clean'
  if (status === 'conflicts') return 'conflicts'
  if (status === 'rejectedByPolicy') return 'blocked'
  return 'unknown'
}

/** One pull request as a list row. The list carries no build state and no change date, so its latest date is used. */
export function parseListPullRequest(
  raw: RawListPullRequest,
  repo: AzureRepository,
  viewerId: string | null,
): PullRequestSummary {
  const people = (raw.reviewers ?? []).filter((reviewer) => !reviewer.isContainer)
  const named = (reviewers: RawReviewer[]) => reviewers.map(nameOf).filter((name): name is string => !!name)
  const all = raw.reviewers ?? []
  const approvedBy = named(all.filter((reviewer) => reviewer.vote > 0))
  // Azure DevOps marks the reviewers a branch policy requires; the ones yet to vote are who it waits on.
  const required = all.filter((reviewer) => reviewer.isRequired && reviewer.vote <= 0)
  // A vote stands until the voter or a branch policy resets it, so the one on record is current.
  const ownVote = viewerId ? people.find((reviewer) => reviewer.id === viewerId)?.vote : undefined
  const verdict = ownVote === undefined ? null : verdictOfVote(ownVote)
  const row: PullRequestSummary = {
    ...parsePullRequest(raw, [], repo),
    author: nameOf(raw.createdBy),
    ...(raw.createdBy?.imageUrl ? { authorAvatarUrl: raw.createdBy.imageUrl } : {}),
    fork: raw.forkSource != null,
    checks: null,
    mergeable: azureMergeability(raw.mergeStatus),
    openThreads: null,
    requestedReviewers: named(all),
    approvedBy,
    changesRequestedBy: named(all.filter((reviewer) => reviewer.vote < 0)),
    ...(verdict ? { viewerReview: { verdict, current: true } } : {}),
    group:
      viewerId && raw.createdBy?.id === viewerId
        ? 'mine'
        : viewerId && people.some((reviewer) => reviewer.id === viewerId)
          ? 'review'
          : 'other',
    updatedAt: Date.parse(raw.closedDate ?? raw.creationDate ?? '') || 0,
  }
  const waiting = withPullRequestWaiting(
    required.length ? { ...row, requestedReviewers: named(required) } : row,
    required.length ? { approvals: approvedBy.length + required.length } : null,
  ).waiting
  return waiting ? { ...row, waiting } : row
}

const viewerOf = (a: Access) =>
  azureApi<{ authenticatedUser?: { id?: string; providerDisplayName?: string } }>(
    a.credential,
    `/${q(a.repo.organization)}/_apis/connectionData`,
  )
    .then((data) => data.authenticatedUser ?? null)
    .catch(() => null)

const property = (thread: RawThread, name: string) => {
  const value = thread.properties?.[name]?.$value
  return value === undefined ? undefined : String(value)
}

const azureThreadsCache = new ReviewActivityCache<RawThread[]>(60_000)

/** Drops cached Azure DevOps post-review thread reads, for tests or after local writes. */
export const forgetAzureActivityCache = () => azureThreadsCache.forget()

/**
 * Extracts the person's latest review time and post-review commits, replies and re-requests from an Azure DevOps pull
 * request's threads (which carry human comments alongside VoteUpdate, ReviewersUpdate and RefUpdate system threads).
 */
export function azureViewerReview(
  threads: RawThread[],
  viewerId: string | null,
  existingVerdict?: ReviewVerdict,
): PullRequestViewerReview | undefined {
  if (!viewerId) return existingVerdict ? { verdict: existingVerdict, current: true } : undefined
  let latestVoteAt = 0
  let latestVoteVerdict: ReviewVerdict | null = null
  let latestCommentAt = 0
  let latestCommitAt = 0
  let reRequestedAt = 0
  for (const thread of threads) {
    if (thread.isDeleted) continue
    const type = property(thread, 'CodeReviewThreadType')
    const at = Date.parse(thread.publishedDate ?? thread.comments?.[0]?.publishedDate ?? '') || 0
    if (type === 'VoteUpdate') {
      const voter = thread.identities?.[property(thread, 'CodeReviewVotedByIdentity') ?? '']
      const vote = Number(property(thread, 'CodeReviewVoteResult') ?? '0')
      if (voter?.id === viewerId) {
        if (vote !== 0) {
          const verdict = verdictOfVote(vote)
          if (verdict && at >= latestVoteAt) {
            latestVoteAt = at
            latestVoteVerdict = verdict
          }
        } else {
          const initiator = thread.identities?.[property(thread, 'CodeReviewVotedByInitiatorIdentity') ?? '']
          if (initiator?.id && initiator.id !== viewerId && at > reRequestedAt) reRequestedAt = at
        }
      }
    } else if (type === 'ReviewersUpdate') {
      const added = property(thread, 'CodeReviewReviewersUpdatedAddedIdentity')
      if (added) {
        for (const key of added.match(/\d+/g) ?? []) {
          if (thread.identities?.[key]?.id === viewerId && at > reRequestedAt) reRequestedAt = at
        }
      }
    } else if (type === 'RefUpdate') {
      if (at > latestCommitAt) latestCommitAt = at
    } else if (type === undefined) {
      for (const comment of thread.comments ?? []) {
        if (comment.isDeleted || comment.commentType === 'system' || !comment.content?.trim()) continue
        if (comment.author?.id === viewerId) {
          const cat = Date.parse(comment.publishedDate ?? '') || at
          if (cat > latestCommentAt) latestCommentAt = cat
        }
      }
    }
  }
  const verdict = existingVerdict ?? latestVoteVerdict ?? (latestCommentAt > 0 ? 'comment' : null)
  if (!verdict) return undefined
  const reviewedAt = Math.max(latestVoteAt, latestCommentAt)
  if (!reviewedAt) return { verdict, current: true }
  let latestReplyAt = 0
  let replyCount = 0
  for (const thread of threads) {
    if (thread.isDeleted || property(thread, 'CodeReviewThreadType') !== undefined) continue
    const at = Date.parse(thread.publishedDate ?? thread.comments?.[0]?.publishedDate ?? '') || 0
    const comments = (thread.comments ?? []).filter(
      (comment) => !comment.isDeleted && comment.commentType !== 'system' && comment.content?.trim(),
    )
    if (!comments.some((comment) => comment.author?.id === viewerId)) continue
    for (const comment of comments) {
      if (comment.author?.id === viewerId) continue
      const cat = Date.parse(comment.publishedDate ?? '') || at
      if (cat > reviewedAt) {
        replyCount++
        if (cat > latestReplyAt) latestReplyAt = cat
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

export async function listPullRequests(cwd: string, options: ListOptions): Promise<PullRequestList> {
  try {
    const a = await access(cwd)
    const [viewer, open, completed, abandoned] = await Promise.all([
      viewerOf(a),
      listPage(a, 'active', LIST_PAGE),
      options.includeClosed ? listPage(a, 'completed', COMPLETED_PAGE) : [],
      options.includeClosed ? listPage(a, 'abandoned', ABANDONED_PAGE) : [],
    ])
    const viewerId = viewer?.id ?? null
    // Azure DevOps lists newest created first and continues by offset; its closed list is two lists, so it stays capped.
    const openCursor = firstCursor(
      'open',
      {
        rows: open.map((raw) => parseListPullRequest(raw, a.repo, viewerId)),
        next: open.length >= LIST_PAGE ? String(open.length) : null,
      },
      'native',
    )
    const closedCapped =
      completed.length >= COMPLETED_PAGE || abandoned.length >= ABANDONED_PAGE ? completed.length + abandoned.length : 0
    const listed: PullRequestList = {
      availability: 'ready',
      service: 'azure',
      viewer: viewer?.providerDisplayName ?? null,
      pullRequests: [...open, ...completed, ...abandoned].map((raw) => parseListPullRequest(raw, a.repo, viewerId)),
      ...(openCursor ? { more: { open: openCursor } } : {}),
      ...(closedCapped ? { capped: { closed: closedCapped } } : {}),
    }
    options.onRows?.(listed)
    return { ...listed, pullRequests: await pullRequestRows(a, viewerId, listed.pullRequests) }
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, service: 'azure', viewer: null, pullRequests: [] }
    throw error
  }
}

const COMPLETED_PAGE = 20
const ABANDONED_PAGE = 10

const listPage = (a: Access, status: string, top: number, skip = 0) =>
  repoApi<{ value: RawListPullRequest[] }>(
    a,
    `/pullrequests?searchCriteria.status=${status}&$top=${top}${skip ? `&$skip=${skip}` : ''}`,
  ).then((page) => page.value)

/** When someone last voted to wait for the author or to reject; 0 when nobody did. */
const lastWaitVote = (threads: RawThread[]) =>
  Math.max(
    0,
    ...threads
      .filter(
        (thread) =>
          !thread.isDeleted &&
          property(thread, 'CodeReviewThreadType') === 'VoteUpdate' &&
          Number(property(thread, 'CodeReviewVoteResult') ?? '0') < 0,
      )
      .map((thread) => Date.parse(thread.publishedDate ?? thread.comments?.[0]?.publishedDate ?? '') || 0),
  )

/** List rows with their checks, open threads and the account's own review read for the newest open ones. */
const pullRequestRows = (a: Access, viewerId: string | null, rows: PullRequestSummary[]) =>
  enrichOpen(rows, async (pr) => {
    const [statuses, threads] = await Promise.all([
      repoApi<{ value: RawStatus[] }>(a, `/pullrequests/${pr.number}/statuses`).then((page) => page.value),
      repoApi<{ value: RawThread[] }>(a, `/pullrequests/${pr.number}/threads`).then((page) => page.value),
    ])
    const viewerReview =
      pr.group === 'review' ? azureViewerReview(threads, viewerId, pr.viewerReview?.verdict) : pr.viewerReview
    const changesRequestedAt = lastWaitVote(threads)
    return {
      checks: checksRollup(
        statuses.map((status) => ({ state: statusState(status.state) })).filter((check) => check.state !== 'skipped'),
      ),
      openThreads: parseThreads(threads).filter((thread) => !thread.resolved).length,
      answers: reviewAnswers(parseThreads(threads), pr.author),
      ...(changesRequestedAt ? { changesRequestedAt } : {}),
      ...(viewerReview ? { viewerReview } : {}),
    }
  })

/** The active pull requests after `cursor`, in Azure DevOps' own order (newest created first), by offset. */
export async function pullRequestPage(
  cwd: string,
  cursor: ListCursor,
): Promise<{ viewer: string | null; pullRequests: PullRequestSummary[]; cursor: ListCursor | null }> {
  if (cursor.state !== 'open') throw new Error('Azure DevOps lists only its first closed pull requests.')
  const a = await access(cwd)
  const skip = Number(cursor.token) || 0
  const [viewer, raws] = await Promise.all([viewerOf(a), listPage(a, 'active', LIST_PAGE, skip)])
  const viewerId = viewer?.id ?? null
  const next = advanceCursor(
    cursor,
    {
      rows: raws.map((raw) => parseListPullRequest(raw, a.repo, viewerId)),
      next: raws.length >= LIST_PAGE ? String(skip + raws.length) : null,
    },
    'native',
  )
  return {
    viewer: viewer?.providerDisplayName ?? null,
    pullRequests: await pullRequestRows(a, viewerId, next.rows),
    cursor: next.cursor,
  }
}

/**
 * Active pull requests the saved Azure DevOps accounts created or are asked to review, across every project of each
 * organization given (and the ones the accounts name), so the Pull requests page lists them even where Ramu holds no
 * project. Empty when Azure DevOps is not connected; an organization that cannot be read is left out.
 */
export async function azureInvolvedPullRequests(
  organizations: readonly string[],
  options: { fetch?: typeof fetch; env?: NodeJS.ProcessEnv } = {},
): Promise<InvolvedPullRequest[]> {
  const saved = await savedAzureCredentials()
  const environment = saved.length ? null : await azurePick({ env: options.env ?? process.env })
  const credentials: AzureCredential[] =
    environment?.kind === 'found' ? [environment.credential] : saved.map(({ id: _id, ...credential }) => credential)
  // Each organization is searched with the accounts saved for it, or with every account when none is.
  const named = [...credentials.map((credential) => credential.organization), ...organizations].filter(
    (name): name is string => !!name,
  )
  // The first spelling of each organization stands: the connection's own, then the projects'.
  const unique = named.filter(
    (name, at) => named.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === at,
  )
  const pairs = unique.flatMap((organization) => {
    const own = credentials.filter(
      (credential) => credential.organization?.toLowerCase() === organization.toLowerCase(),
    )
    return (own.length ? own : credentials).map((credential) => ({ organization, credential }))
  })
  // Two accounts may both be involved in the same pull request; the first one lists it.
  const seen = new Set<string>()
  const lists = await Promise.all(
    pairs.map(async ({ organization, credential: saved }) => {
      const credential: Target = { ...saved, ...(options.fetch ? { fetch: options.fetch } : {}) }
      try {
        const viewer = await azureApi<{ authenticatedUser?: { id?: string; providerDisplayName?: string } }>(
          credential,
          `/${q(organization)}/_apis/connectionData`,
        ).then((data) => data.authenticatedUser ?? null)
        if (!viewer?.id) return []
        type Found = RawListPullRequest & { repository?: { name?: string; project?: { name?: string } } }
        const search = (criterion: string) =>
          azureApi<{ value?: Found[] }>(
            credential,
            `/${q(organization)}/_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.${criterion}=${q(viewer.id!)}&$top=50`,
          ).then((page) => page.value ?? [])
        const [created, review] = await Promise.all([search('creatorId'), search('reviewerId')])
        const items = [...created, ...review].flatMap((raw): { repo: AzureRepository; item: InvolvedPullRequest }[] => {
          const project = raw.repository?.project?.name
          const name = raw.repository?.name
          if (!project || !name) return []
          const repo = { organization, project, repo: name }
          const pr = parseListPullRequest(raw, repo, viewer.id!)
          return [
            {
              repo,
              item: {
                service: 'azure',
                origin: 'dev.azure.com',
                repository: `${organization}/${project}/${name}`,
                remote: webBase(repo),
                viewer: viewer.providerDisplayName ?? null,
                pr,
              },
            },
          ]
        })
        return await mapBounded(items, 4, async ({ repo, item }): Promise<InvolvedPullRequest> => {
          if (item.pr.group !== 'review' || !item.pr.viewerReview) return item
          const threads = await azureThreadsCache
            .read(item.pr.url, item.pr.headCommit ?? '', () =>
              azureApi<{ value?: RawThread[] }>(
                credential,
                `${projectPath(repo)}/_apis/git/repositories/${q(repo.repo)}/pullrequests/${item.pr.number}/threads`,
              ).then((page) => page.value ?? []),
            )
            .catch(() => null)
          if (!threads) return item
          const viewerReview = azureViewerReview(threads, viewer.id!, item.pr.viewerReview.verdict)
          return viewerReview ? { ...item, pr: { ...item.pr, viewerReview } } : item
        })
      } catch (error) {
        console.error(`Pull requests in ${organization}:`, redactSecrets(String((error as Error).message)))
        return []
      }
    }),
  )
  return lists.flat().filter((entry) => !seen.has(entry.pr.url) && seen.add(entry.pr.url))
}

function idOf(url: string): number {
  const match = /\/pullrequest\/(\d+)(?:[/?#]|$)/i.exec(url)
  if (!match) throw new Error('That is not an Azure DevOps pull request link.')
  return Number(match[1])
}

/** The list of only the pull request `url` names; see `ForgeAdapter.onePullRequest`. */
export async function onePullRequest(cwd: string, url: string): Promise<PullRequestList> {
  try {
    const a = await access(cwd)
    const [viewer, raws] = await Promise.all([
      viewerOf(a),
      oneOrNone(repoApi<RawListPullRequest>(a, `/pullrequests/${idOf(url)}`), () => repoApi(a)),
    ])
    const viewerId = viewer?.id ?? null
    const rows = raws.map((raw) => parseListPullRequest(raw, a.repo, viewerId))
    return {
      availability: 'ready',
      service: 'azure',
      viewer: viewer?.providerDisplayName ?? null,
      pullRequests: await pullRequestRows(a, viewerId, rows),
    }
  } catch (error) {
    if (error instanceof ForgeError && error.availability)
      return { availability: error.availability, service: 'azure', viewer: null, pullRequests: [] }
    throw error
  }
}

/**
 * What a completed pull request put on its target: Azure DevOps's last merge commit, which is the merge commit, the
 * squashed commit or the last rebased one. Only a rebase completion lists the commits, whose titles tell that run.
 */
export async function mergedPullRequest(cwd: string, url: string): Promise<MergedPullRequest> {
  const a = await access(cwd)
  const pr = await repoApi<
    RawPullRequest & { lastMergeCommit?: { commitId?: string }; completionOptions?: { mergeStrategy?: string } }
  >(a, `/pullrequests/${idOf(url)}`)
  const mergeCommit = pr.lastMergeCommit?.commitId
  if (pr.status !== 'completed' || !mergeCommit)
    throw new Error('This pull request is not completed, so there is nothing to revert.')
  const commits =
    pr.completionOptions?.mergeStrategy === 'rebase'
      ? await repoApi<{ value?: { comment?: string }[] }>(a, `/pullrequests/${pr.pullRequestId}/commits?$top=100`)
          .then((page) => page.value ?? [])
          .catch(() => [])
      : []
  return {
    number: pr.pullRequestId,
    title: pr.title,
    url: `${webBase(a.repo)}/pullrequest/${pr.pullRequestId}`,
    baseBranch: branchOf(pr.targetRefName),
    mergeCommit,
    // Azure DevOps lists a pull request's commits newest first.
    commitTitles: commits.map((commit) => (commit.comment ?? '').split('\n')[0]!.trim()).reverse(),
  }
}

const readPullRequest = (a: Access, url: string) => repoApi<RawListPullRequest>(a, `/pullrequests/${idOf(url)}`)

/** The "Limit merge types" branch policy; its type id is the same in every organization. */
const MERGE_TYPE_POLICY = 'fa4e907d-c16b-4a4c-9dfa-4916e5d171ab'

/** The branch policies a review settles: a number of reviewers, and reviewers required for some files. */
const REVIEW_POLICIES = ['fa4e907d-c16b-4a4c-9dfa-4906e5d171dd', 'fd2167ab-b0be-447a-8ec8-39368250530e']

const COMMENT_POLICY = 'c6a1889d-b943-4856-b76f-9e46bb6b0df2'

/** The Git permission "Bypass policies when completing pull requests", in the Git repositories namespace. */
const GIT_NAMESPACE = '2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87'
const BYPASS_POLICIES = 32768

const STRATEGY: Record<MergeMethod, string> = { merge: 'noFastForward', squash: 'squash', rebase: 'rebase' }

/** What completing the pull request needs, from its merge status, its branch policies and its checks. */
export function azureMergeOptions(
  pr: RawListPullRequest,
  checks: ForgeCheck[],
  evaluations: RawEvaluation[],
  /** Whether this account may complete past the policies; null when Azure DevOps did not say. */
  mayBypass: boolean | null = null,
): MergeOptions {
  const typeOf = (evaluation: RawEvaluation) => evaluation.configuration.type.id.toLowerCase()
  const limit = evaluations.find(
    (evaluation) => typeOf(evaluation) === MERGE_TYPE_POLICY && evaluation.status !== 'notApplicable',
  )?.configuration.settings
  const methods: MergeMethod[] = limit
    ? [
        ...(limit.allowSquash ? (['squash'] as const) : []),
        ...(limit.allowNoFastForward ? (['merge'] as const) : []),
        ...(limit.allowRebase ? (['rebase'] as const) : []),
      ]
    : ['squash', 'merge', 'rebase']
  const blockers: string[] = []
  if (pr.status !== 'active') blockers.push('This pull request is not active.')
  if (pr.isDraft) blockers.push('It is a draft. Publish it for review first.')
  if (pr.mergeStatus === 'conflicts') blockers.push('It has conflicts with its target branch.')
  const failing = checks.some((check) => check.state === 'failure')
  if (failing) blockers.push('Some checks are failing.')
  const pending = evaluations.filter(
    (evaluation) =>
      evaluation.configuration.isBlocking &&
      ![MERGE_TYPE_POLICY, BUILD_POLICY].includes(typeOf(evaluation)) &&
      !['approved', 'notApplicable'].includes(evaluation.status),
  )
  const waitingOn = (pr.reviewers ?? []).filter((reviewer) => reviewer.vote <= 0)
  // Azure DevOps holds a pull request for a reviewer marked required by hand too, without a policy that says so.
  const required = waitingOn.filter((reviewer) => reviewer.isRequired)
  const reviewPending = pending.filter((evaluation) => REVIEW_POLICIES.includes(typeOf(evaluation)))
  const commentsPending = pending.filter((evaluation) => typeOf(evaluation) === COMMENT_POLICY)
  if (reviewPending.length || required.length) blockers.push(MERGE_WAIT.reviewRequired)
  if (commentsPending.length) blockers.push(RULE_BLOCKERS.comments)
  if (pending.length > reviewPending.length + commentsPending.length) blockers.push(RULE_BLOCKERS.other)
  const building = evaluations.some(
    (evaluation) =>
      evaluation.configuration.isBlocking &&
      typeOf(evaluation) === BUILD_POLICY &&
      (evaluation.status === 'queued' || evaluation.status === 'running'),
  )
  if (building) blockers.push('Required builds are still running.')
  if (!methods.length) blockers.push('This repository allows no merge type Ramu can use.')
  const options = { methods, blockers, canDeleteBranch: pr.forkSource == null }
  const head = pr.lastMergeSourceCommit?.commitId
  if (pr.status !== 'active' || reviewDecision(pr.reviewers) === 'changes-requested') return options
  const names = (reviewers: RawReviewer[]) => reviewers.map(nameOf).filter((name): name is string => !!name)
  const settled = !checks.some((check) => check.state === 'pending') && pr.mergeStatus === 'succeeded' && !!head
  const base = branchOf(pr.targetRefName)
  if (!blockers.includes(MERGE_WAIT.reviewRequired)) {
    // Nothing requires a review: whoever was asked and has not voted is only waited for.
    const from = reviewDecision(pr.reviewers) === 'review-required' ? names(waitingOn) : []
    if (!from.length) return options
    return {
      ...options,
      asked: from,
      ...(settled && !blockers.length ? { missingReview: { from, optional: true, base, head } } : {}),
    }
  }
  // Bypassing skips every policy at once, so it is offered only when none but the review is left.
  if (!settled || blockers.length > 1) return options
  const refused = mayBypass ? null : mayBypass === false ? REVIEW_REFUSED.permission : REVIEW_REFUSED.unknown
  return {
    ...options,
    missingReview: {
      from: names(required.length ? required : waitingOn),
      required: true,
      ...(refused ? { refused } : {}),
      base,
      head,
    },
  }
}

/** The security token of the target branch: Azure DevOps writes each part of a branch's name as UTF-16 in hex. */
export const branchToken = (project: string, repository: string, ref: string) =>
  `repoV2/${project}/${repository}/refs/heads/${branchOf(ref)
    .split('/')
    .map((part) => Buffer.from(part, 'utf16le').toString('hex'))
    .join('/')}`

/** Whether the account may complete pull requests into this one's target past its policies; null when unreadable. */
async function mayBypassPolicies(a: Access, pr: RawPullRequest): Promise<boolean | null> {
  const project = pr.repository?.project?.id
  const repository = pr.repository?.id
  if (!project || !repository) return null
  const token = branchToken(project, repository, pr.targetRefName)
  return azureApi<{ value?: boolean[] }>(
    a.credential,
    `/${q(a.repo.organization)}/_apis/permissions/${GIT_NAMESPACE}/${BYPASS_POLICIES}?tokens=${q(token)}`,
  ).then(
    ({ value }) => value?.[0] ?? null,
    () => null,
  )
}

async function readMergeOptions(a: Access, pr: RawListPullRequest): Promise<MergeOptions> {
  const { checks, evaluations, unread } = await checksOf(a, pr)
  const { missingReview: missing, ...options } = azureMergeOptions(pr, checks, evaluations)
  // What could not be read may be failing, so a review is not known to be all that is missing.
  if (!missing || unread) return options
  return missing.required
    ? azureMergeOptions(pr, checks, evaluations, await mayBypassPolicies(a, pr))
    : { ...options, missingReview: missing }
}

export async function mergeOptions(cwd: string, url: string): Promise<MergeOptions> {
  const a = await access(cwd)
  return readMergeOptions(a, await readPullRequest(a, url))
}

/** Read again right before completing: whether this has to skip the branch's policies, or why it may not. */
async function bypassFor(a: Access, pr: RawListPullRequest, head: string | undefined): Promise<boolean> {
  const missing = (await readMergeOptions(a, pr)).missingReview
  if (!missing) throw new Error(MERGE_WAIT.notOnlyReview)
  if (missing.head !== head) throw new Error(MERGE_WAIT.moved)
  if (missing.refused) throw new Error(missing.refused)
  return !!missing.required
}

/** How long a completion that skips the policies is followed, since Azure DevOps answers before it is done. */
const COMPLETION_READS = 15
const COMPLETION_PAUSE = 1000

/**
 * Whether a completion past the policies went through. Where it did not, the bypass is taken off the pull request
 * again: Azure DevOps keeps the options it was given, and an auto-complete still set would later use them.
 */
async function bypassed(a: Access, url: string, before: RawListPullRequest, refusal?: unknown): Promise<void> {
  let after: RawListPullRequest | null = null
  for (let read = 0; read < (refusal ? 1 : COMPLETION_READS); read++) {
    if (read) await new Promise((done) => setTimeout(done, COMPLETION_PAUSE))
    after = await readPullRequest(a, url).catch(() => null)
    if (after?.status === 'completed') return
    if (after && ['conflicts', 'rejectedByPolicy', 'failure'].includes(after.mergeStatus ?? '')) break
  }
  if (!refusal && after?.mergeStatus === 'queued')
    throw new Error('Azure DevOps is still completing it. Look at it again in a moment.')
  const stays = await repoApi(a, `/pullrequests/${before.pullRequestId}`, {
    method: 'PATCH',
    body: { completionOptions: { ...before.completionOptions, bypassPolicy: false, bypassReason: '' } },
  }).then(
    () => false,
    () => true,
  )
  const last = await readPullRequest(a, url).catch(() => null)
  if (last?.status === 'completed') return
  const reason =
    refusal instanceof Error ? refusal.message : after?.mergeFailureMessage || 'Azure DevOps did not complete it.'
  throw new Error(
    stays && before.autoCompleteSetBy?.id && before.autoCompleteSetBy.id !== NOBODY
      ? `${reason} Turn off auto-complete on Azure DevOps: it may still skip the branch’s policies.`
      : reason,
  )
}

const unsupported = (capability: Parameters<typeof unsupportedPullRequestText>[1]) =>
  new Error(unsupportedPullRequestText('azure', capability))

/** The account's identity id, which votes and auto-complete name. */
async function viewerId(a: Access): Promise<string> {
  const id = (await viewerOf(a))?.id
  if (!id) throw new Error('Azure DevOps did not say whose token this is, so Ramu cannot act as it.')
  return id
}

/** Turns off completing by itself. */
export async function cancelAutoMerge(cwd: string, url: string): Promise<void> {
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  await repoApi(a, `/pullrequests/${pr.pullRequestId}`, {
    method: 'PATCH',
    body: { autoCompleteSetBy: { id: NOBODY } },
  })
}

/**
 * Complete (now, or automatically once policies pass), abandon, reactivate, publish or turn back into a draft. A
 * completion whose reply is lost is checked before it fails.
 */
export async function pullRequestAction(cwd: string, url: string, action: PullRequestAction): Promise<void> {
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  const path = `/pullrequests/${pr.pullRequestId}`
  switch (action.kind) {
    case 'merge': {
      const bypass = !!action.withoutReview && (await bypassFor(a, pr, action.head))
      try {
        await repoApi(a, path, {
          method: 'PATCH',
          refusal: action.withoutReview,
          body: {
            status: 'completed',
            lastMergeSourceCommit: action.head ? { commitId: action.head } : pr.lastMergeSourceCommit,
            completionOptions: {
              mergeStrategy: STRATEGY[action.method],
              deleteSourceBranch: action.deleteBranch && pr.forkSource == null,
              ...(bypass ? { bypassPolicy: true, bypassReason: 'Merged without review from Ramu.' } : {}),
            },
          },
        })
      } catch (error) {
        if (bypass) return bypassed(a, url, pr, error)
        const after = await readPullRequest(a, url).catch(() => null)
        if (after?.status !== 'completed') throw error
      }
      if (bypass) await bypassed(a, url, pr)
      return
    }
    case 'close':
      await repoApi(a, path, { method: 'PATCH', body: { status: 'abandoned' } })
      return
    case 'reopen':
      await repoApi(a, path, { method: 'PATCH', body: { status: 'active' } })
      return
    case 'auto-merge':
      await repoApi(a, path, {
        method: 'PATCH',
        body: {
          autoCompleteSetBy: { id: await viewerId(a) },
          completionOptions: {
            mergeStrategy: STRATEGY[action.method],
            deleteSourceBranch: action.deleteBranch && pr.forkSource == null,
          },
        },
      })
      return
    case 'ready':
    case 'draft':
      await repoApi(a, path, { method: 'PATCH', body: { isDraft: action.kind === 'draft' } })
      return
    case 'update-branch':
      throw new Error(
        'Azure DevOps cannot update a pull request’s branch from its target. Merge or rebase the target branch locally and push.',
      )
  }
}

export async function pullRequestBody(cwd: string, url: string): Promise<string> {
  return (await readPullRequest(await access(cwd), url)).description ?? ''
}

interface RawChange {
  item?: { path?: string; gitObjectType?: string }
  /** Flags joined by commas, such as `edit, rename`. */
  changeType?: string
  originalPath?: string
  sourceServerItem?: string
}

/** The change's status, by its strongest flag: a renamed and edited file reads as renamed. */
function changeStatus(changeType: string): PullRequestFile['status'] {
  const flags = changeType.split(',').map((flag) => flag.trim().toLowerCase())
  if (flags.includes('add')) return 'added'
  if (flags.includes('delete')) return 'removed'
  if (flags.includes('rename')) return 'renamed'
  if (flags.includes('edit')) return 'modified'
  return 'changed'
}

const repoPath = (path: string) => path.replace(/^\//, '')

/** A file larger than this is listed without a patch, as the other services do for files too large to diff. */
const PATCH_FILE_LIMIT = 1_000_000
/** Files read at once while building patches, so a large pull request does not open a request per file together. */
const PATCH_READS = 6

/** A file's text at one commit; null when it is binary or too large to diff. */
async function fileAt(a: Access, path: string, commit: string): Promise<string | null> {
  const text = await repoApi<string>(
    a,
    `/items?path=${q(`/${path}`)}&versionDescriptor.version=${q(commit)}&versionDescriptor.versionType=commit&includeContent=true`,
    { text: true },
  )
  return text.length > PATCH_FILE_LIMIT || text.includes('\0') ? null : text
}

/**
 * A changed file's patch and counts. Azure DevOps has no API that returns a diff's text, only changed line ranges, so
 * both versions are read, from the merge base and the source commit, and diffed here. A file that cannot be read keeps
 * its place in the list without a patch.
 */
async function withPatch(a: Access, file: PullRequestFile, base: string, source: string): Promise<PullRequestFile> {
  try {
    const [before, after] = await Promise.all([
      file.status === 'added' ? '' : fileAt(a, file.previousPath ?? file.path, base),
      file.status === 'removed' ? '' : fileAt(a, file.path, source),
    ])
    if (before === null || after === null) return file
    const { patch, additions, deletions } = await textPatch(before, after)
    return { ...file, additions, deletions, ...boundedPatch(patch) }
  } catch {
    return file
  }
}

/**
 * The first page of files the latest iteration of `url` changes, with each patch built from the file's two versions
 * (see {@link withPatch}).
 */
export async function pullRequestFiles(cwd: string, url: string): Promise<{ files: PullRequestFile[]; more: boolean }> {
  const a = await access(cwd)
  const path = `/pullrequests/${idOf(url)}/iterations`
  const iterations = await repoApi<{
    value: { id: number; sourceRefCommit?: { commitId?: string }; commonRefCommit?: { commitId?: string } }[]
  }>(a, path)
  const latest = iterations.value.reduce<(typeof iterations.value)[number] | undefined>(
    (best, iteration) => (!best || iteration.id > best.id ? iteration : best),
    undefined,
  )
  if (!latest?.id) return { files: [], more: false }
  const page = await repoApi<{ changeEntries?: RawChange[]; nextTop?: number }>(
    a,
    `${path}/${latest.id}/changes?$top=${FILES_PAGE}`,
  )
  const listed = (page.changeEntries ?? []).flatMap((change): PullRequestFile[] => {
    // Folders appear as changes of their own; the view lists files.
    if (!change.item?.path || change.item.gitObjectType === 'tree') return []
    const status = changeStatus(change.changeType ?? '')
    const previous = change.originalPath ?? change.sourceServerItem
    return [
      {
        path: repoPath(change.item.path),
        ...(status === 'renamed' && previous ? { previousPath: repoPath(previous) } : {}),
        status,
        additions: 0,
        deletions: 0,
        patch: null,
      },
    ]
  })
  const base = latest.commonRefCommit?.commitId
  const source = latest.sourceRefCommit?.commitId
  const files = [...listed]
  if (base && source) {
    let next = 0
    const reader = async () => {
      while (next < listed.length) {
        const index = next++
        files[index] = await withPatch(a, listed[index]!, base, source)
      }
    }
    await Promise.all(Array.from({ length: Math.min(PATCH_READS, listed.length) }, reader))
  }
  return { files, more: (page.nextTop ?? 0) > 0 }
}

/** Counted in the pull request's own commits, newest first; a `base` missing there was rewritten away or is too old. */
export async function commitsBetween(cwd: string, url: string, base: string, head: string): Promise<number | null> {
  const page = await repoApi<{ value: { commitId: string }[] }>(
    await access(cwd),
    `/pullrequests/${idOf(url)}/commits?$top=100`,
  )
  if (page.value[0]?.commitId !== head) return null
  const at = page.value.findIndex((commit) => commit.commitId === base)
  return at > 0 ? at : null
}

interface FilePosition {
  line?: number
  offset?: number
}

interface ThreadContext {
  filePath?: string
  rightFileStart?: FilePosition
  rightFileEnd?: FilePosition
  leftFileStart?: FilePosition
  leftFileEnd?: FilePosition
}

interface RawThread {
  id: number
  status?: 'active' | 'pending' | 'fixed' | 'wontFix' | 'closed' | 'byDesign' | 'unknown'
  isDeleted?: boolean
  publishedDate?: string
  /** A system thread's type and details, such as `CodeReviewThreadType` and who voted what. */
  properties?: Record<string, { $value?: string | number } | undefined>
  /** The people a system thread's properties name, keyed by the index they use. */
  identities?: Record<string, RawIdentity | undefined>
  threadContext?: ThreadContext | null
  comments?: {
    id: number
    content?: string
    commentType?: string
    isDeleted?: boolean
    publishedDate?: string
    author?: RawIdentity
  }[]
}

const isBot = (identity: RawIdentity | undefined) => /build service|\[bot\]$/i.test(nameOf(identity) ?? '')

/**
 * Threads with a person's comment in them; system notes (votes, pushes) are left out. Only project members with
 * permission to contribute to pull requests can comment on Azure Repos, so every comment is trusted. Azure DevOps does
 * not report whether a thread's line has since changed, so none is marked outdated.
 */
export function parseThreads(threads: RawThread[]): PullRequestThread[] {
  return threads.flatMap((thread) => {
    if (thread.isDeleted) return []
    const comments = (thread.comments ?? []).filter(
      (comment) => !comment.isDeleted && comment.commentType !== 'system' && comment.content?.trim(),
    )
    if (!comments.length) return []
    const context = thread.threadContext
    const status = thread.status ?? 'unknown'
    return [
      {
        id: String(thread.id),
        path: context?.filePath?.replace(/^\//, '') ?? null,
        line: context?.rightFileStart?.line ?? context?.leftFileStart?.line ?? null,
        outdated: false,
        resolved: !['active', 'pending', 'unknown'].includes(status),
        resolvable: status !== 'unknown',
        comments: comments.map((comment) => ({
          id: `${thread.id}/${comment.id}`,
          author: nameOf(comment.author),
          bot: isBot(comment.author),
          trusted: true,
          body: (comment.content ?? '').trim(),
          createdAt: Date.parse(comment.publishedDate ?? '') || 0,
        })),
      },
    ]
  })
}

const VOTE_VERDICT: Record<string, PullRequestTimelineEvent['verdict']> = {
  '10': 'approved',
  '5': 'approved',
  '-5': 'changes-requested',
  '-10': 'changes-requested',
}

const STATUS_EVENT: Record<string, PullRequestTimelineEvent['kind']> = {
  completed: 'merged',
  abandoned: 'closed',
  active: 'reopened',
}

/** One thread as timeline events: each person's comment, or the vote, reviewer, status or push a system thread records. */
function threadEvents(thread: RawThread, link: string): PullRequestTimelineEvent[] {
  if (thread.isDeleted) return []
  const property = (name: string) => {
    const value = thread.properties?.[name]?.$value
    return value === undefined ? undefined : String(value)
  }
  const person = (key: string | undefined) => (key ? nameOf(thread.identities?.[key]) : null)
  const at = Date.parse(thread.publishedDate ?? thread.comments?.[0]?.publishedDate ?? '') || 0
  switch (property('CodeReviewThreadType')) {
    case undefined:
      return (thread.comments ?? []).flatMap((comment): PullRequestTimelineEvent[] => {
        const text = opening(comment.content)
        if (comment.isDeleted || comment.commentType !== 'text' || !text) return []
        return [
          {
            kind: 'comment',
            actor: nameOf(comment.author),
            at: Date.parse(comment.publishedDate ?? '') || at,
            text,
            url: `${link}?discussionId=${thread.id}`,
          },
        ]
      })
    case 'VoteUpdate': {
      const verdict = VOTE_VERDICT[property('CodeReviewVoteResult') ?? '']
      if (!verdict) return []
      return [{ kind: 'review', actor: person(property('CodeReviewVotedByIdentity')), at, verdict }]
    }
    case 'ReviewersUpdate': {
      const added = property('CodeReviewReviewersUpdatedAddedIdentity')
      if (!added) return []
      const actor = person(property('CodeReviewReviewersUpdatedByIdentity'))
      // One added reviewer is named by its index; several come as a JSON list of indexes.
      return (added.match(/\d+/g) ?? []).flatMap((key): PullRequestTimelineEvent[] => {
        const reviewer = person(key)
        return reviewer ? [{ kind: 'review-requested', actor, at, text: reviewer }] : []
      })
    }
    case 'StatusUpdate': {
      const kind = STATUS_EVENT[property('CodeReviewStatus')?.toLowerCase() ?? '']
      return kind ? [{ kind, actor: person(property('CodeReviewStatusUpdatedByIdentity')), at }] : []
    }
    case 'RefUpdate':
      return [{ kind: 'commit', actor: person(property('CodeReviewRefUpdatedByIdentity')), at }]
    default:
      return []
  }
}

/** The latest history of `url`, oldest first, from its threads: comments, votes, reviewers, pushes and status. */
export async function pullRequestTimeline(cwd: string, url: string): Promise<PullRequestTimelineEvent[]> {
  const page = await repoApi<{ value: RawThread[] }>(await access(cwd), `/pullrequests/${idOf(url)}/threads`)
  const link = url.replace(/[?#].*$/, '')
  return page.value
    .flatMap((thread) => threadEvents(thread, link))
    .sort((a, b) => a.at - b.at)
    .slice(-TIMELINE_LENGTH)
}

export async function reviewThreads(cwd: string, url: string): Promise<PullRequestThread[]> {
  const a = await access(cwd)
  const page = await repoApi<{ value: RawThread[] }>(a, `/pullrequests/${idOf(url)}/threads`)
  return parseThreads(page.value)
}

export async function replyToThread(cwd: string, url: string, threadId: string, body: string): Promise<string> {
  const a = await access(cwd)
  const comment = await repoApi<{ id: number }>(a, `/pullrequests/${idOf(url)}/threads/${q(threadId)}/comments`, {
    method: 'POST',
    body: { content: body, parentCommentId: 1, commentType: 1 },
  })
  return `${threadId}/${comment.id}`
}

export async function resolveThread(cwd: string, url: string, threadId: string): Promise<void> {
  const a = await access(cwd)
  await repoApi(a, `/pullrequests/${idOf(url)}/threads/${q(threadId)}`, { method: 'PATCH', body: { status: 'fixed' } })
}

/** Asks the named reviewers again, resetting their vote. Azure DevOps finds people by id, so names match reviewers. */
export async function requestReviews(cwd: string, url: string, reviewers: string[]): Promise<void> {
  if (!reviewers.length) return
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  const named = (entry: RawIdentity, name: string) =>
    [entry.displayName, entry.uniqueName].some((value) => value?.toLowerCase() === name.toLowerCase())
  // Someone not yet on it is found in the project's team, the people the reviewer picker lists, then in the
  // organization's directory, the people its search finds.
  const team = reviewers.some((name) => !(pr.reviewers ?? []).some((entry) => named(entry, name)))
    ? await teamMembers(a).catch(() =>
        recentIdentities(a).then(
          (found) => found.map((entry) => entry.identity),
          () => [],
        ),
      )
    : []
  const found: (RawIdentity & { isRequired?: boolean })[] = []
  for (const name of reviewers) {
    const reviewer: (RawIdentity & { isRequired?: boolean }) | undefined =
      (pr.reviewers ?? []).find((entry) => named(entry, name)) ??
      team.find((entry) => named(entry, name)) ??
      (await directoryPeople(a, name).catch(() => [])).find((entry) => named(entry, name))
    if (!reviewer?.id) throw new Error(`Azure DevOps has no one in this organization named ${name}.`)
    found.push(reviewer)
  }
  // Each reviewer is its own call and none waits on another.
  await mapBounded(found, 4, (reviewer) =>
    repoApi(a, `/pullrequests/${pr.pullRequestId}/reviewers/${q(reviewer.id!)}`, {
      method: 'PUT',
      body: { vote: 0, ...(reviewer.isRequired ? { isRequired: true } : {}) },
    }),
  )
}

interface RawPickedIdentity {
  localId?: string
  displayName?: string
  signInAddress?: string
  mail?: string
  entityType?: string
}

/**
 * People of the organization's directory whose name or address matches `query`, as the reviewer box on Azure DevOps
 * finds them. Someone the directory knows but who never joined the organization has no id here and is left out.
 */
async function directoryPeople(a: Access, query: string): Promise<RawIdentity[]> {
  const found = await azureApi<{ results?: { identities?: RawPickedIdentity[] }[] }>(
    a.credential,
    `/${q(a.repo.organization)}/_apis/IdentityPicker/Identities`,
    {
      method: 'POST',
      preview: true,
      body: {
        query,
        identityTypes: ['user'],
        operationScopes: ['ims', 'source'],
        options: { MinResults: 5, MaxResults: 20 },
        properties: ['DisplayName', 'Mail', 'SignInAddress'],
      },
    },
  )
  return (found.results ?? []).flatMap((result) =>
    (result.identities ?? []).flatMap((identity) =>
      identity.localId && identity.displayName && (identity.entityType ?? 'User') === 'User'
        ? [
            {
              id: identity.localId,
              displayName: identity.displayName,
              ...((identity.signInAddress ?? identity.mail)
                ? { uniqueName: identity.signInAddress ?? identity.mail }
                : {}),
            },
          ]
        : [],
    ),
  )
}

/**
 * People of the organization whose name or address matches `query`; never the pull request's author. Where the token
 * may not search the directory, the people of the repository's latest pull requests are searched instead.
 */
export async function searchPeople(cwd: string, url: string | null, query: string): Promise<PullRequestPerson[]> {
  const a = await access(cwd)
  const [people, pr] = await Promise.all([
    directoryPeople(a, query).catch(() =>
      recentIdentities(a).then(
        (found) =>
          found
            .filter((entry) => matchesWords(`${entry.login} ${entry.name ?? ''}`, query))
            .map((entry) => entry.identity),
        () => [],
      ),
    ),
    url ? readPullRequest(a, url) : Promise.resolve(null),
  ])
  return parseCandidates(people, pr ? { ...pr, reviewers: [] } : null, []).reviewers.slice(0, 20)
}

type TeamMember = RawIdentity & { imageUrl?: string }

/** The people of the project's default team. Throws where the token may not read teams. */
async function teamMembers(a: Access): Promise<TeamMember[]> {
  const org = `/${q(a.repo.organization)}/_apis/projects/${q(a.repo.project)}`
  const project = await azureApi<{ defaultTeam?: { id?: string } }>(a.credential, org)
  const team = project.defaultTeam?.id
  if (!team) return []
  const page = await azureApi<{ value?: { identity?: TeamMember }[] }>(
    a.credential,
    `${org}/teams/${q(team)}/members?$top=200`,
  )
  return (page.value ?? []).flatMap((entry) => (entry.identity && !entry.identity.isContainer ? [entry.identity] : []))
}

type RecentIdentity = RecentPerson & { identity: TeamMember }

/** The people of the repository's latest pull requests in any state, newest first; needs only Code read. */
function recentIdentities(a: Access): Promise<RecentIdentity[]> {
  return recentPeople(`azure\n${a.repo.organization}/${a.repo.project}/${a.repo.repo}`, async () => {
    const page = await repoApi<{ value?: RawListPullRequest[] }>(
      a,
      `/pullrequests?searchCriteria.status=all&$top=${RECENT_PULL_REQUESTS}`,
    )
    return (page.value ?? []).flatMap(pullRequestIdentities)
  })
}

/** The author and reviewers of one pull request, at when it was last closed or opened. */
function pullRequestIdentities(pr: RawListPullRequest): RecentIdentity[] {
  const at = Date.parse(pr.closedDate ?? pr.creationDate ?? '') || 0
  return [pr.createdBy, ...(pr.reviewers ?? [])].flatMap((identity) => {
    const login = nameOf(identity)
    if (!identity?.id || !login || identity.isContainer) return []
    const image = 'imageUrl' in identity && typeof identity.imageUrl === 'string' ? identity.imageUrl : undefined
    return [
      {
        identity: { ...identity, ...(image ? { imageUrl: image } : {}) },
        login,
        at,
        ...(identity.uniqueName && identity.uniqueName !== login ? { name: identity.uniqueName } : {}),
        ...(image ? { avatarUrl: image } : {}),
      },
    ]
  })
}

/**
 * Reviewers come from the pull request's own reviewers and the project's default team, named as Azure DevOps shows
 * them. Pull request labels exist but have no list to pick from, so any name is typed; there are no assignees or
 * milestones.
 */
export function parseCandidates(
  team: (RawIdentity & { imageUrl?: string })[],
  pr: RawListPullRequest | null,
  labels: { name: string; active?: boolean }[],
): PullRequestCandidates {
  const author = pr?.createdBy?.id
  const seen = new Set<string>()
  const reviewers = [...(pr?.reviewers ?? []), ...team].flatMap((identity) => {
    const login = nameOf(identity)
    if (!identity.id || !login || identity.isContainer || identity.id === author || seen.has(identity.id)) return []
    seen.add(identity.id)
    const image = 'imageUrl' in identity && typeof identity.imageUrl === 'string' ? identity.imageUrl : undefined
    return [
      {
        login,
        ...(identity.uniqueName && identity.uniqueName !== login ? { name: identity.uniqueName } : {}),
        ...(image ? { avatarUrl: image } : {}),
      },
    ]
  })
  return {
    reviewers,
    assignees: null,
    labels: [],
    milestones: null,
    current: {
      reviewers: (pr?.reviewers ?? []).flatMap((entry) => {
        const name = nameOf(entry)
        return name && !entry.isContainer ? [name] : []
      }),
      assignees: [],
      labels: labels.filter((label) => label.active !== false).map((label) => label.name),
      milestone: null,
    },
  }
}

/**
 * The pull request's reviewers and the project's default team, with a note where Azure DevOps refused or failed to send
 * the team; then the people of the repository's latest pull requests are offered instead.
 */
export async function pullRequestCandidates(cwd: string, url: string | null): Promise<PullRequestCandidates> {
  const a = await access(cwd)
  const problems: ForgeProblem[] = []
  const where = { place: a.repo.project, origin: a.repo.organization }
  const [team, pr, labels] = await Promise.all([
    attempt(problems, 'azure', 'people', () => teamMembers(a), where),
    url ? readPullRequest(a, url) : Promise.resolve(null),
    url
      ? attempt(
          problems,
          'azure',
          'labels',
          async () =>
            (
              await repoApi<{ value?: { name: string; active?: boolean }[] }>(a, `/pullrequests/${idOf(url)}/labels`, {
                preview: true,
              })
            ).value ?? [],
          where,
        )
      : Promise.resolve([]),
  ])
  const fallback = team
    ? null
    : await attempt(problems, 'azure', 'pull-requests', async () =>
        (await recentIdentities(a)).map((entry) => entry.identity),
      )
  return {
    ...parseCandidates(team ?? fallback ?? [], pr, labels ?? []),
    ...(problems.length ? { problems } : {}),
    peopleFrom: team ? 'directory' : 'recent-pull-requests',
  }
}

/**
 * Azure DevOps's votes: 10 approves, 5 approves with suggestions, -5 waits for the author, -10 rejects. A plain
 * comment review leaves the vote alone.
 */
const VOTE: Record<ReviewVerdict, number | null> = {
  comment: null,
  approve: 10,
  'approve-with-suggestions': 5,
  'request-changes': -5,
  reject: -10,
}

/** The verdict a reviewer's vote stands for; null for no vote. */
export function verdictOfVote(vote: number): ReviewVerdict | null {
  if (vote >= 10) return 'approve'
  if (vote > 0) return 'approve-with-suggestions'
  if (vote <= -10) return 'reject'
  if (vote < 0) return 'request-changes'
  return null
}

type LineDraft = Omit<ReviewCommentDraft, 'id'>

/** Where a line comment sits: the right-hand (new) side, or the left for `old`, from its first line to its last. */
export function threadContext(comment: LineDraft): ThreadContext {
  const start = {
    line: comment.startLine !== undefined && comment.startLine < comment.line ? comment.startLine : comment.line,
    offset: 1,
  }
  const end = { line: comment.line, offset: 1 }
  return comment.side === 'old'
    ? { filePath: `/${comment.path}`, leftFileStart: start, leftFileEnd: end }
    : { filePath: `/${comment.path}`, rightFileStart: start, rightFileEnd: end }
}

/** The comment's text with its suggested change in the block Azure DevOps offers to apply. */
export const threadBody = (comment: Pick<LineDraft, 'body' | 'suggestion'>) =>
  comment.suggestion === undefined ? comment.body : `${comment.body}\n\n\`\`\`suggestion\n${comment.suggestion}\n\`\`\``

/** Opens a thread and returns its first comment's id as `threadId/commentId`. */
async function openThread(a: Access, id: number, content: string, extra: Record<string, unknown>): Promise<string> {
  const thread = await repoApi<{ id: number; comments?: { id: number }[] }>(a, `/pullrequests/${id}/threads`, {
    method: 'POST',
    body: { comments: [{ parentCommentId: 0, content, commentType: 1 }], ...extra },
  })
  return `${thread.id}/${thread.comments?.[0]?.id ?? 1}`
}

/** Inline comments as threads on their lines, the summary as a general thread, then the vote. */
export async function submitReview(
  cwd: string,
  url: string,
  review: { verdict: ReviewVerdict; body: string; comments: ReviewCommentDraft[] },
): Promise<void> {
  const a = await access(cwd)
  const id = idOf(url)
  const vote = VOTE[review.verdict]
  const viewer = vote === null ? null : await viewerId(a)
  for (const comment of review.comments)
    await openThread(a, id, threadBody(comment), { status: 'active', threadContext: threadContext(comment) })
  // An approval's summary is closed so it does not trip a "resolve every comment" policy on its own.
  if (review.body.trim()) await openThread(a, id, review.body, { status: (vote ?? 0) > 0 ? 'closed' : 'active' })
  if (vote !== null && viewer)
    await repoApi(a, `/pullrequests/${id}/reviewers/${q(viewer)}`, { method: 'PUT', body: { vote } })
}

/** A comment on no file: a thread with no context. */
export async function comment(cwd: string, url: string, body: string): Promise<string> {
  return openThread(await access(cwd), idOf(url), body, { status: 'active' })
}

export async function lineComment(cwd: string, url: string, draft: LineDraft): Promise<string> {
  return openThread(await access(cwd), idOf(url), threadBody(draft), {
    status: 'active',
    threadContext: threadContext(draft),
  })
}

/** The API path of a comment from its `threadId/commentId`, the id this adapter gives every comment. */
const commentPath = (url: string, commentId: string) => {
  const match = /^(\d+)\/(\d+)$/.exec(commentId)
  if (!match) throw new Error('That is not an Azure DevOps comment id.')
  return `/pullrequests/${idOf(url)}/threads/${match[1]}/comments/${match[2]}`
}

export async function editComment(cwd: string, url: string, commentId: string, body: string): Promise<void> {
  await repoApi(await access(cwd), commentPath(url, commentId), { method: 'PATCH', body: { content: body } })
}

export async function deleteComment(cwd: string, url: string, commentId: string): Promise<void> {
  await repoApi(await access(cwd), commentPath(url, commentId), { method: 'DELETE' })
}

const THREAD_STATUS: Record<PullRequestThreadStatus, NonNullable<RawThread['status']>> = {
  active: 'active',
  resolved: 'fixed',
  'wont-fix': 'wontFix',
  'by-design': 'byDesign',
  closed: 'closed',
}

export async function setThreadStatus(
  cwd: string,
  url: string,
  threadId: string,
  status: PullRequestThreadStatus,
): Promise<void> {
  await repoApi(await access(cwd), `/pullrequests/${idOf(url)}/threads/${q(threadId)}`, {
    method: 'PATCH',
    body: { status: THREAD_STATUS[status] },
  })
}

/** Likes a comment or takes the like back; a like is the only reaction Azure DevOps has. */
export async function react(
  cwd: string,
  url: string,
  commentId: string,
  reaction: PullRequestReaction,
  remove: boolean,
): Promise<void> {
  if (reaction !== 'thumbs-up') throw new Error('Azure DevOps has only likes, which Ramu shows as a thumbs-up.')
  await repoApi(await access(cwd), `${commentPath(url, commentId)}/likes`, {
    method: remove ? 'DELETE' : 'POST',
    preview: true,
  })
}

/** Removes the named reviewers; a name that is not a reviewer is already off the list. */
export async function removeReviewers(cwd: string, url: string, reviewers: string[]): Promise<void> {
  const a = await access(cwd)
  const pr = await readPullRequest(a, url)
  const gone = new Set(reviewers.map((name) => name.toLowerCase()))
  for (const reviewer of pr.reviewers ?? [])
    if (
      reviewer.id &&
      [reviewer.displayName, reviewer.uniqueName].some((value) => !!value && gone.has(value.toLowerCase()))
    )
      await repoApi(a, `/pullrequests/${pr.pullRequestId}/reviewers/${q(reviewer.id)}`, { method: 'DELETE' })
}

/** Resets the account's vote, which takes back an approval and a rejection alike. */
export async function withdrawReview(cwd: string, url: string): Promise<void> {
  const a = await access(cwd)
  await repoApi(a, `/pullrequests/${idOf(url)}/reviewers/${q(await viewerId(a))}`, { method: 'PUT', body: { vote: 0 } })
}

/** Title, description and target branch in one request, then each label (Azure DevOps's tags) added or removed. */
export async function updatePullRequest(cwd: string, url: string, update: PullRequestUpdate): Promise<void> {
  if (update.assignees) throw unsupported('assignees')
  if (update.milestone !== undefined) throw unsupported('milestone')
  const a = await access(cwd)
  const path = `/pullrequests/${idOf(url)}`
  const body = {
    ...(update.title !== undefined ? { title: update.title } : {}),
    ...(update.body !== undefined ? { description: update.body } : {}),
    ...(update.base !== undefined ? { targetRefName: `refs/heads/${update.base}` } : {}),
  }
  if (Object.keys(body).length) await repoApi(a, path, { method: 'PATCH', body })
  await mapBounded(
    [
      ...(update.labels?.add ?? []).map(
        (name) => () => repoApi(a, `${path}/labels`, { method: 'POST', body: { name }, preview: true }),
      ),
      ...(update.labels?.remove ?? []).map(
        (name) => () => repoApi(a, `${path}/labels/${q(name)}`, { method: 'DELETE', preview: true }),
      ),
    ],
    4,
    (call) => call(),
  )
}

/** Queues every failed build validation again; each one starts its own build. */
export async function rerunChecks(cwd: string, url: string): Promise<RerunReport> {
  const a = await access(cwd)
  const { evaluations } = await checksOf(a, await readPullRequest(a, url))
  const builds = evaluations.filter((evaluation) => evaluation.configuration.type.id === BUILD_POLICY)
  const failed = builds.filter(
    (evaluation) => (evaluation.status === 'rejected' || evaluation.status === 'broken') && evaluation.evaluationId,
  )
  const { restarted, refused } = await restartEach(failed, (evaluation) =>
    projectApi(a, `/policy/evaluations/${q(evaluation.evaluationId!)}`, { method: 'PATCH', preview: true }),
  )
  const running = builds.filter(({ status }) => status === 'queued' || status === 'running').length
  return { restarted, later: [], running, refused }
}

registerForgeAdapter({
  id: 'azure',
  mergedPullRequest,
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
  cancelAutoMerge,
  pullRequestBody,
  pullRequestTimeline,
  pullRequestFiles,
  commitsBetween,
  reviewThreads,
  replyToThread,
  resolveThread,
  requestReviews,
  submitReview,
  // Threads on no file are among those `reviewThreads` already returns.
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
