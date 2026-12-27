// Merging a pull request's base branch into it with Git, where the hosting service cannot: in the folder that has the
// branch checked out, or apart from every folder someone works in. Nothing here switches a folder's branch or
// force-pushes.
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PullRequestSummary } from '@ramu/shared/types'
import { branchExists, branches, git, publishRemote, status } from '../git'
import { pushRunningHooks } from '../pushHooks'

type Branches = Pick<PullRequestSummary, 'number' | 'headBranch' | 'baseBranch'>

export type MergeBaseOutcome =
  | { kind: 'pushed' }
  /** The merge stopped on these files; it is still in progress in `folder` when there is one. */
  | { kind: 'conflicts'; files: string[]; remote: string; folder?: string; branch?: string }

const pathExists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  )

/** The folder that has a branch checked out, among the repository's own folder and its worktrees. */
export async function folderOf(cwd: string, branch: string): Promise<string | null> {
  const folder = (await branches(cwd)).find((entry) => entry.name === branch)?.worktree
  // Git still names a worktree whose folder was removed by hand.
  return folder && (await pathExists(folder)) ? folder : null
}

export async function remoteOf(cwd: string, branch: string): Promise<string> {
  const { remote } = await publishRemote(cwd, branch)
  if (!remote) throw new Error('This repository has no remote to update from.')
  return remote
}

const fetchBoth = async (cwd: string, pr: Branches) => {
  const remote = await remoteOf(cwd, pr.headBranch)
  const refs = [pr.headBranch, pr.baseBranch].map((name) => `+refs/heads/${name}:refs/remotes/${remote}/${name}`)
  await git(cwd, ['fetch', '--no-tags', remote, ...refs])
  return remote
}

const conflicted = async (cwd: string) =>
  (await git(cwd, ['diff', '--name-only', '--diff-filter=U', '-z']).catch(() => '')).split('\0').filter(Boolean)

/** Merges the base into HEAD; the files it conflicts in, none when it went through. */
async function merge(cwd: string, ref: string, options: string[] = []): Promise<string[]> {
  try {
    await git(cwd, ['merge', '--no-edit', '--no-autostash', ...options, ref])
    return []
  } catch (error) {
    const files = await conflicted(cwd)
    if (!files.length) throw error
    return files
  }
}

/**
 * Merges the base in `folder`, which has the pull request's branch checked out, and pushes. Null when the folder is in
 * use (uncommitted changes, or a merge or rebase in progress) or its branch went another way than the one pushed.
 */
export async function mergeBaseIn(folder: string, pr: Branches): Promise<MergeBaseOutcome | null> {
  const now = await status(folder)
  if (now.operation || now.entries.length || now.branch !== pr.headBranch) return null
  const remote = await fetchBoth(folder, pr)
  // Commits pushed from elsewhere come first, or the push at the end would be refused.
  const ahead = await git(folder, ['merge', '--ff-only', `refs/remotes/${remote}/${pr.headBranch}`]).then(
    () => true,
    () => false,
  )
  if (!ahead) return null
  const files = await merge(folder, `refs/remotes/${remote}/${pr.baseBranch}`)
  if (files.length) return { kind: 'conflicts', files, remote, folder }
  await pushRunningHooks(folder, () => git(folder, ['push', remote, `HEAD:refs/heads/${pr.headBranch}`]))
  return { kind: 'pushed' }
}

/**
 * Merges the base in a worktree of its own, from the branch as it is on the remote, and pushes. With `keep`, a folder
 * the worktree is made in, a merge that conflicts stays there on a branch of its own for an agent to finish; otherwise
 * nothing is left behind.
 */
export async function mergeBaseApart(cwd: string, pr: Branches, keep?: string): Promise<MergeBaseOutcome> {
  const remote = await fetchBoth(cwd, pr)
  const head = `refs/remotes/${remote}/${pr.headBranch}`
  let branch: string | undefined
  let folder: string
  if (keep) {
    const stem = `pr-${pr.number}-conflicts`
    for (let index = 1; ; index++) {
      branch = index === 1 ? stem : `${stem}-${index}`
      folder = join(keep, branch)
      if (!(await pathExists(folder)) && !(await branchExists(cwd, branch))) break
    }
    await git(cwd, ['worktree', 'add', '--quiet', '--no-track', '-b', branch, folder, head])
  } else {
    folder = await mkdtemp(join(tmpdir(), 'ramu-update-'))
    await git(cwd, ['worktree', 'add', '--quiet', '--detach', folder, head])
  }
  let stays = false
  try {
    // The repository's hooks belong to its own work and need its dependencies, which this folder does not have.
    const files = await merge(folder, `refs/remotes/${remote}/${pr.baseBranch}`, ['--no-verify'])
    if (files.length) {
      stays = !!keep
      return { kind: 'conflicts', files, remote, ...(keep ? { folder, branch } : {}) }
    }
    await git(folder, ['push', '--quiet', '--no-verify', remote, `HEAD:refs/heads/${pr.headBranch}`])
    return { kind: 'pushed' }
  } finally {
    if (!stays) {
      await git(cwd, ['worktree', 'remove', '--force', folder]).catch(() => {})
      await rm(folder, { recursive: true, force: true }).catch(() => {})
      await git(cwd, ['worktree', 'prune']).catch(() => {})
      if (branch) await git(cwd, ['branch', '-D', branch]).catch(() => {})
    }
  }
}
