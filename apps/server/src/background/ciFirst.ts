// CI first: in a repository whose CI runs on pushes to main, the lander verifies a batch here with only the quick check
// and the tests related to what changed, lands it, and lets CI run the full suite on main. This module reads what
// that needs from the batch's own commit, and asks the Git host whether a run's jobs ever ran.
import { join, relative } from 'node:path'
import { checkKinds } from '@ramu/shared/chat/deliveryTimeline'
import { ciOutage, CI_QUEUE_LIMIT, type StallReason } from '@ramu/shared/ciOutage'
import { ciRunsOnPush, relatedTestRuns, type CiFile } from '@ramu/shared/landing'
import type { CheckName } from '@ramu/shared/ship'
import { ciJobs, followsCommitChecks } from '../workspace/forge'
import { git } from '../workspace/git'
import { packageDirOf, packageManagerOf, testScriptOf } from './flakyRetry'

/** Where CI configuration lives in a repository, for every host Ramu knows. */
export const CI_FILES = ['.github/workflows', '.gitlab-ci.yml', 'azure-pipelines.yml', 'bitbucket-pipelines.yml']
/** Configuration files read per commit; a repository with more workflows than this has CI on main anyway. */
const CI_FILES_READ = 30

/** The repository's CI configuration as committed at `oid`. */
async function ciFilesAt(root: string, oid: string): Promise<CiFile[]> {
  const listed = (await git(root, ['ls-tree', '-r', '--name-only', oid, '--', ...CI_FILES]).catch(() => ''))
    .split('\n')
    .filter((path) => /\.ya?ml$/.test(path))
    .slice(0, CI_FILES_READ)
  return Promise.all(
    listed.map(async (path) => ({ path, text: await git(root, ['show', `${oid}:${path}`]).catch(() => '') })),
  )
}

/**
 * Whether CI runs on main after a push and Ramu can read its result there, so a batch may land before the full suite
 * and still have a failure handed back.
 */
export async function ciOnMain(root: string, oid: string, branch: string): Promise<boolean> {
  if (!(await followsCommitChecks(root))) return false
  return ciRunsOnPush(await ciFilesAt(root, oid), branch)
}

/**
 * The commands a CI-first batch runs here, in order: the suite's installs (so the quick check sees the batch's
 * dependencies), the quick check, then the tests related to what the batch changed since `base`, each in its package.
 */
export async function ciFirstRuns(input: {
  cwd: string
  base: string
  oid: string
  checks: readonly string[]
  quickCheck: string
}): Promise<{ cwd: string; command: string; name?: CheckName }[]> {
  const installs = input.checks.filter((command) => checkKinds(command).every((kind) => kind === 'install'))
  const changed = (await git(input.cwd, ['diff', '--name-only', input.base, input.oid]).catch(() => ''))
    .split('\n')
    .filter(Boolean)
  const dirs = new Set(changed.map((file) => relative(input.cwd, packageDirOf(input.cwd, join(input.cwd, file)))))
  const related = relatedTestRuns({
    changed,
    packages: [...dirs].map((dir) => ({ dir, test: testScriptOf(join(input.cwd, dir)) })),
    base: input.base,
    packageManager: packageManagerOf(input.cwd),
  })
  return [
    ...installs.map((command) => ({ cwd: input.cwd, command })),
    { cwd: input.cwd, command: input.quickCheck },
    ...related.map((run) => ({
      cwd: join(input.cwd, run.dir),
      command: run.command,
      name: {
        role: 'related' as const,
        files: changed.filter((file) => !run.dir || file.startsWith(`${run.dir}/`)).length,
        ...(related.length > 1 && run.dir ? { dir: run.dir } : {}),
      },
    })),
  ]
}

/** Whether a commit's CI trouble is the Git host's, and which host, or null when its jobs ran (or it cannot tell). */
export async function hostOutage(
  root: string,
  oid: string,
  now = Date.now(),
): Promise<{ host: string; reason: StallReason; jobs: string[] } | null> {
  const found = await ciJobs(root, oid).catch(() => null)
  if (!found) return null
  const outage = ciOutage(found.jobs, now, CI_QUEUE_LIMIT)
  return outage ? { host: found.host, ...outage } : null
}
