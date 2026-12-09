// Set up CI: repository checks, queued branch protection when the CI pull request opens, and reading/writing the
// workflow file in an agent thread's checkout without any hardcoded stack template.
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { CI_CHECK, ciPath, type CiForge, type CiPreview, type CiProtection } from '@ramu/shared/ciWorkflow'
import { forgeRemoteOf, requireCheck } from '../forge'
import { requirePipeline } from '../forge/gitlab'
import { kindOfOrigin } from '../forge/route'
import { commitBranchInfo, git, publishRemote } from '../git'

/** Whether `path` exists in the commit `ref`. */
const existsAt = (root: string, ref: string, path: string) =>
  git(root, ['cat-file', '-e', `${ref}:${path}`]).then(
    () => true,
    () => false,
  )

/** The forge whose CI file fits this repository; one without a remote gets GitHub Actions when no remote is required. */
async function forgeOf(root: string, remoteRequired: boolean): Promise<CiForge> {
  const remote = await forgeRemoteOf(root)
  if (!remote) {
    if (remoteRequired) throw new Error('Publish this repository to GitHub or GitLab before setting up CI.')
    return 'github'
  }
  const kind = await kindOfOrigin(remote.origin)
  if (kind !== 'github' && kind !== 'gitlab')
    throw new Error(
      'Set up CI writes GitHub Actions or GitLab CI; set up pipelines for this repository on its own site.',
    )
  return kind
}

/** App state listing the repositories Ramu created on a forge, where requiring CI breaks no one's habits. */
export const CREATED_REPOSITORIES = 'created-repositories'

/** App state listing CI setup threads whose next opened pull request should apply branch protection. */
export const PENDING_CI_PROTECTION = 'ci-pending-protection'

interface PendingCiProtection {
  taskId: string
  repoId: string
}

interface AppState {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
}

/** Remembers that Ramu created this repository on its Git host, so Set up CI offers to require CI on it. */
export function noteCreatedRepository(state: AppState, repoId: string): void {
  const created = state.getAppState<string[]>(CREATED_REPOSITORIES, [])
  if (!created.includes(repoId)) state.setAppState(CREATED_REPOSITORIES, [...created, repoId].slice(-500))
}

/**
 * Records that the person asked to require CI before merging when `taskId` opens its pull request in `repoId`.
 * Agents cannot change branch protection directly; the server consumes this entry when the pull request opens.
 */
export function queueCiProtection(state: AppState, taskId: string, repoId: string): void {
  const pending = state.getAppState<PendingCiProtection[]>(PENDING_CI_PROTECTION, [])
  if (pending.some((entry) => entry.taskId === taskId && entry.repoId === repoId)) return
  state.setAppState(PENDING_CI_PROTECTION, [...pending, { taskId, repoId }].slice(-100))
}

/**
 * Applies queued branch protection when a CI setup thread opens or links its pull request. Returns null when nothing
 * was queued for `(taskId, repoId)`.
 */
export async function applyPendingCiProtection(
  state: AppState,
  taskId: string,
  repoId: string,
  root: string,
): Promise<CiProtection | null> {
  const pending = state.getAppState<PendingCiProtection[]>(PENDING_CI_PROTECTION, [])
  if (!pending.some((entry) => entry.taskId === taskId && entry.repoId === repoId)) return null
  state.setAppState(
    PENDING_CI_PROTECTION,
    pending.filter((entry) => !(entry.taskId === taskId && entry.repoId === repoId)),
  )
  try {
    const forge = await forgeOf(root, true)
    const defaultBranch = (await commitBranchInfo(root)).defaultBranch ?? 'main'
    return await protect(root, forge, defaultBranch)
  } catch (error) {
    return { state: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
}

/** What Set up CI targets for a repository, read from the last fetched default branch without asking the network. */
export async function ciPreview(root: string): Promise<Omit<CiPreview, 'requireByDefault'>> {
  const forge = await forgeOf(root, true)
  const path = ciPath(forge)
  const defaultBranch = (await commitBranchInfo(root)).defaultBranch ?? 'main'
  const { remote } = await publishRemote(root, defaultBranch)
  const tracked = remote ? `refs/remotes/${remote}/${defaultBranch}` : null
  const ref = tracked && (await existsAt(root, tracked, '')) ? tracked : 'HEAD'
  return {
    forge,
    path,
    defaultBranch,
    exists: await existsAt(root, ref, path),
  }
}

/** Requires the CI check before merging. The pull request is already open, so a refusal is reported, not thrown. */
async function protect(root: string, forge: CiForge, branch: string): Promise<CiProtection> {
  try {
    if (forge === 'gitlab') return { state: await requirePipeline(root) }
    if (forge !== 'github') return { state: 'unsupported' }
    return { state: await requireCheck(root, branch, CI_CHECK) }
  } catch (error) {
    return { state: 'failed', message: error instanceof Error ? error.message : String(error) }
  }
}

async function assertNotSymlink(path: string): Promise<void> {
  const info = await lstat(path).catch(() => null)
  if (info?.isSymbolicLink()) throw new Error('Refusing to follow a symbolic link for the CI workflow file.')
}

/**
 * Inspects or writes the CI workflow file in an agent thread's checkout. Symbolic links along the target path are
 * never followed outside the checkout.
 */
export async function checkoutCi(
  checkout: string,
  content?: string,
): Promise<{
  forge: CiForge
  path: string
  defaultBranch: string
  requiredCheck: string
  written: boolean
  existing: string | null
}> {
  const root = (await git(checkout, ['rev-parse', '--show-toplevel'])).trim()
  const forge = await forgeOf(root, false)
  const path = ciPath(forge)
  const defaultBranch = (await commitBranchInfo(root)).defaultBranch ?? 'main'
  const parts = path.split('/')
  let current = root
  for (const part of parts) {
    current = join(current, part)
    await assertNotSymlink(current)
  }
  const target = join(root, path)
  const existing = await readFile(target, 'utf8').catch(() => null)
  if (content === undefined) {
    return {
      forge,
      path,
      defaultBranch,
      requiredCheck: CI_CHECK,
      written: false,
      existing: existing !== null ? existing.slice(0, 20_000) : null,
    }
  }
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, content.endsWith('\n') ? content : `${content}\n`, 'utf8')
  return {
    forge,
    path,
    defaultBranch,
    requiredCheck: CI_CHECK,
    written: true,
    existing: existing !== null ? existing.slice(0, 20_000) : null,
  }
}
