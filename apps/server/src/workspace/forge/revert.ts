// Opening a pull request that reverts a merged one, on every hosting service: the service's own revert where it has one
// (GitLab), otherwise `git revert` in a throwaway worktree, pushed to a new branch and opened as a pull request.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeFor } from '@ramu/shared/forgeScopes'
import { revertBody, revertConflictPrompt, revertTitle } from '@ramu/shared/pullRequestRevert'
import type { MergedPullRequest, PullRequestRevert } from '@ramu/shared/types'
import { GitError, git, publishRemote } from '../git'
import type { ForgeAdapter } from './adapter'
import { forgeProblem } from './problems'
import { adapterFor } from './route'

/** What a revert that conflicts hands to the thread that resolves it. */
export type RevertOutcome =
  | Exclude<PullRequestRevert, { kind: 'conflicts' }>
  | (Extract<PullRequestRevert, { kind: 'conflicts' }> & { prompt: string })

/** A push the service refused for want of permission, as Git's transports word it. */
export const PUSH_REFUSED =
  /Permission to .* denied|returned error: 403|not allowed to push|You are not allowed|insufficient permission|access denied|HTTP Basic: Access denied/i

/** A branch name for the revert that is free here and on the remote: `revert-<number>`, then `-2`, `-3`… */
async function freeBranch(cwd: string, remote: string, number: number): Promise<string> {
  const stem = `revert-${number}`
  const [local, remoteHeads] = await Promise.all([
    git(cwd, ['for-each-ref', '--format=%(refname:short)', `refs/heads/${stem}*`]).catch(() => ''),
    git(cwd, ['ls-remote', '--heads', remote, `${stem}*`]).catch(() => ''),
  ])
  const taken = new Set([
    ...local.split('\n').map((line) => line.trim()),
    ...remoteHeads.split('\n').map((line) => line.split('\trefs/heads/')[1]?.trim() ?? ''),
  ])
  for (let index = 1; ; index++) {
    const name = index === 1 ? stem : `${stem}-${index}`
    if (!taken.has(name)) return name
  }
}

/**
 * The `git revert` that undoes what the merge put on the base: a merge commit against its first parent; a rebase
 * merge's run of commits when the base's last commits carry the pull request's commit titles; otherwise the single
 * (squashed) commit. Reverted without committing, so the revert lands as one commit with its own message.
 */
export async function revertArguments(cwd: string, merged: MergedPullRequest): Promise<string[]> {
  const sha = merged.mergeCommit
  const parents = (await git(cwd, ['rev-list', '--parents', '-n', '1', sha])).trim().split(/\s+/).length - 1
  if (parents > 1) return ['revert', '--no-commit', '-m', '1', sha]
  const count = merged.commitTitles.length
  if (count > 1) {
    const titles = (await git(cwd, ['log', '--first-parent', '--format=%s', '-n', String(count), sha]).catch(() => ''))
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .reverse()
    if (titles.length === count && titles.every((title, index) => title === merged.commitTitles[index]))
      return ['revert', '--no-commit', `${sha}~${count}..${sha}`]
  }
  return ['revert', '--no-commit', sha]
}

/**
 * Opens a pull request reverting the merged pull request `url` of the checkout `cwd`, titled `Revert “<title>”` and
 * linking back to it. A revert that does not apply to the base as it is now keeps its branch at the base and comes back
 * with the conflicted files and the prompt for a thread to finish it. A permission the account lacks comes back named
 * instead of thrown, so every caller can say which one.
 */
export async function revertPullRequest(cwd: string, url: string, given?: ForgeAdapter): Promise<RevertOutcome> {
  const adapter = given ?? (await adapterFor(cwd))
  let pushing = false
  try {
    const merged = await adapter.mergedPullRequest(cwd, url)
    const title = revertTitle(merged.title)
    const body = revertBody(merged)
    const { remote } = await publishRemote(cwd, null)
    if (!remote) throw new Error('This repository has no remote to push the revert to.')
    const branch = await freeBranch(cwd, remote, merged.number)
    const native = await adapter.nativeRevert?.(cwd, merged, { branch, title, body })
    if (native) return { kind: 'opened', ...native, title, branch, native: true }
    const base = merged.baseBranch
    await git(cwd, ['fetch', '--quiet', remote, `+refs/heads/${base}:refs/remotes/${remote}/${base}`])
    // A merge commit the base no longer reaches (a force-push) is still fetched by its id where the service allows it.
    await git(cwd, ['cat-file', '-e', `${merged.mergeCommit}^{commit}`]).catch(() =>
      git(cwd, ['fetch', '--quiet', remote, merged.mergeCommit]),
    )
    const dir = await mkdtemp(join(tmpdir(), 'ramu-revert-'))
    let keepBranch = false
    await git(cwd, ['worktree', 'add', '--quiet', '-b', branch, dir, `${remote}/${base}`])
    try {
      const args = await revertArguments(dir, merged)
      try {
        await git(dir, args)
      } catch (error) {
        const files = (await git(dir, ['diff', '--name-only', '--diff-filter=U']).catch(() => ''))
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
        if (!files.length) throw error
        // The branch stays at the base for the thread that resolves it; this worktree goes.
        keepBranch = true
        return {
          kind: 'conflicts',
          title,
          branch,
          base,
          files,
          prompt: revertConflictPrompt({ merged, title, body, branch, files, command: `git ${args.join(' ')}` }),
        }
      }
      if (!(await git(dir, ['diff', '--cached', '--name-only'])).trim())
        throw new Error(
          `${base} no longer has these changes, so there is nothing to revert. It may be reverted already.`,
        )
      // The repository's hooks belong to its own work; a revert of merged code runs none of them.
      await git(dir, ['commit', '--quiet', '--no-verify', '-m', title, '-m', body])
      pushing = true
      await git(dir, ['push', '--quiet', '--no-verify', remote, `HEAD:refs/heads/${branch}`])
      pushing = false
      const status = await adapter.createPullRequest(dir, { title, body, base, draft: false })
      const opened = status.pullRequest
      if (!opened)
        throw new Error(`The revert was pushed to ${branch}, but the service did not return its pull request.`)
      return { kind: 'opened', url: opened.url, number: opened.number, title, branch, native: false }
    } finally {
      await git(cwd, ['worktree', 'remove', '--force', dir]).catch(() => {})
      await rm(dir, { recursive: true, force: true }).catch(() => {})
      await git(cwd, ['worktree', 'prune']).catch(() => {})
      // A pushed or failed revert needs no local branch; a conflicted one waits for its thread.
      if (!keepBranch) await git(cwd, ['branch', '-D', branch]).catch(() => {})
    }
  } catch (error) {
    if (pushing && error instanceof GitError && PUSH_REFUSED.test(error.stderr))
      return {
        kind: 'missing-permission',
        problem: { kind: 'missing-permission', host: adapter.id, scope: scopeFor(adapter.id, 'push'), what: 'push' },
      }
    const problem = forgeProblem(adapter.id, 'write-pull-requests', error)
    if (problem.kind === 'missing-permission') return { kind: 'missing-permission', problem }
    throw error
  }
}
