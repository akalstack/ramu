// Landing a thread's work on the default branch without a pull request: the "Merged to main (no PR)" finish line.
// Ramu does every step itself, outside the thread's access, so an agent never merges or pushes main by hand.
import { clipText } from '@ramu/shared/text'
import { commitBranchInfo, currentBranch, git, headOid, operation, publishRemote } from '../workspace/git'

/** How a check run went: the project's test or build command, as committed on the default branch. */
export interface CheckRun {
  ok: boolean
  output: string
}

export interface LandInput {
  /** The thread's checkout: its worktree, or the repository itself in the current checkout. */
  cwd: string
  /** The repository's own folder, where the default branch's refs live. */
  root: string
  /** Commit message for work the thread left uncommitted. */
  message: string
  push: boolean
  /** The project's checks in this checkout, in order; an empty list runs none. */
  checks: string[]
  run(cwd: string, command: string): Promise<CheckRun>
}

export type LandResult =
  | { kind: 'landed'; branch: string; defaultBranch: string; oid: string; pushed: boolean }
  /** Nothing on the thread's branch that main lacks. */
  | { kind: 'nothing' }
  /** Merging main in stopped on these files; the thread's branch is as it was. */
  | { kind: 'conflict'; branch: string; defaultBranch: string; files: string[] }
  | { kind: 'checks'; command: string; output: string }
  /** Something only a person can sort out, such as main checked out with changes in the way. */
  | { kind: 'blocked'; reason: string }

const CHECK_OUTPUT = 4000
/** Times main may move under a landing (a person's commit, a push from elsewhere) before it gives up. */
const ATTEMPTS = 3

const ahead = async (cwd: string, base: string, head = 'HEAD') =>
  Number((await git(cwd, ['rev-list', '--count', `${base}..${head}`]).catch(() => '0')).trim()) || 0

/** The worktree that has `branch` checked out, if any; Git refuses to move a branch under one. */
async function checkedOutAt(root: string, branch: string): Promise<string | null> {
  const out = await git(root, ['worktree', 'list', '--porcelain', '-z'])
  let path: string | null = null
  for (const line of out.split('\0')) {
    if (line.startsWith('worktree ')) path = line.slice('worktree '.length)
    else if (line === `branch refs/heads/${branch}`) return path
  }
  return null
}

/** Whether the checkout has work main lacks: uncommitted changes, or commits not on the default branch. */
export async function hasWork(cwd: string, root: string): Promise<boolean> {
  if ((await git(cwd, ['status', '--porcelain'])).trim()) return true
  const defaultBranch = (await commitBranchInfo(root)).defaultBranch
  if (!defaultBranch) return (await headOid(cwd)) !== null
  return (await ahead(cwd, `refs/heads/${defaultBranch}`)) > 0
}

/**
 * Commits what the thread left, merges the default branch (and the Git host's copy of it when pushing) into the
 * thread's branch, runs the checks there, then fast-forwards the default branch to the result and pushes it. Main
 * only ever fast-forwards, so a landing that finds main moved starts over from the merge.
 */
export async function landOnMain(input: LandInput): Promise<LandResult> {
  const { cwd, root } = input
  const branch = await currentBranch(cwd)
  if (!branch) return { kind: 'blocked', reason: 'The thread’s checkout is not on a branch.' }
  if (await operation(cwd))
    return { kind: 'blocked', reason: 'A merge or rebase is in progress in the thread’s checkout.' }
  const defaultBranch = (await commitBranchInfo(root)).defaultBranch
  if (!defaultBranch) return { kind: 'blocked', reason: 'The repository has no main branch to land on.' }
  if ((await git(cwd, ['status', '--porcelain'])).trim()) {
    await git(cwd, ['add', '-A'])
    try {
      await git(cwd, ['commit', '--quiet', '-m', input.message])
    } catch (error) {
      // A commit hook that refuses is a failing check the thread can fix.
      return { kind: 'checks', command: 'git commit', output: clip(error) }
    }
  }
  const { remote } = await publishRemote(root, defaultBranch)
  const pushing = input.push && remote !== null
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const remoteRef = remote ? `refs/remotes/${remote}/${defaultBranch}` : null
    if (pushing)
      await git(root, ['fetch', '--quiet', '--no-tags', remote, `+refs/heads/${defaultBranch}:${remoteRef}`]).catch(
        () => {},
      )
    const bases = [
      `refs/heads/${defaultBranch}`,
      ...(pushing && (await git(root, ['rev-parse', '--verify', '--quiet', remoteRef!]).catch(() => '')).trim()
        ? [remoteRef!]
        : []),
    ]
    if (branch !== defaultBranch) {
      for (const base of bases) {
        if (!(await ahead(cwd, 'HEAD', base))) continue
        try {
          await git(cwd, ['merge', '--no-edit', '--no-autostash', base])
        } catch (error) {
          if (!(await operation(cwd))) return { kind: 'blocked', reason: clip(error) }
          const files = (await git(cwd, ['diff', '--name-only', '--diff-filter=U']).catch(() => ''))
            .split('\n')
            .filter(Boolean)
          await git(cwd, ['merge', '--abort']).catch(() => {})
          return { kind: 'conflict', branch, defaultBranch, files }
        }
      }
      if (!(await ahead(cwd, `refs/heads/${defaultBranch}`))) return { kind: 'nothing' }
    } else if (pushing && bases.length > 1 && (await ahead(cwd, 'HEAD', remoteRef!))) {
      // Working on main itself: someone pushed to it meanwhile, so their commits come in first.
      try {
        await git(cwd, ['merge', '--no-edit', '--no-autostash', remoteRef!])
      } catch (error) {
        if (!(await operation(cwd))) return { kind: 'blocked', reason: clip(error) }
        const files = (await git(cwd, ['diff', '--name-only', '--diff-filter=U']).catch(() => ''))
          .split('\n')
          .filter(Boolean)
        await git(cwd, ['merge', '--abort']).catch(() => {})
        return { kind: 'conflict', branch, defaultBranch, files }
      }
    }
    for (const command of input.checks) {
      const result = await input.run(cwd, command)
      if (!result.ok) return { kind: 'checks', command, output: clipText(result.output.trim(), CHECK_OUTPUT) }
    }
    const oid = await headOid(cwd)
    if (!oid) return { kind: 'blocked', reason: 'The thread’s branch has no commits.' }
    if (branch !== defaultBranch) {
      const moved = await fastForward(root, defaultBranch, oid)
      if (moved === 'moved') continue
      if (moved !== 'done') return { kind: 'blocked', reason: moved }
    }
    if (!pushing) return { kind: 'landed', branch, defaultBranch, oid, pushed: false }
    try {
      await git(root, ['push', '--quiet', remote, `${oid}:refs/heads/${defaultBranch}`])
      // The remote-tracking ref follows, so the next landing and Source Control see main as pushed.
      await git(root, ['update-ref', remoteRef!, oid]).catch(() => {})
      return { kind: 'landed', branch, defaultBranch, oid, pushed: true }
    } catch (error) {
      // Rejected because the host's main moved: merge it in and try again. Anything else is the person's to fix.
      if (/\b(rejected|non-fast-forward|fetch first)\b/i.test(String(error))) continue
      return {
        kind: 'blocked',
        reason: `Merged into ${defaultBranch} here, but the push failed: ${clip(error)}`,
      }
    }
  }
  return { kind: 'blocked', reason: `${defaultBranch} kept moving while Ramu landed this work. Try again shortly.` }
}

/**
 * Moves the default branch forward to `oid`. Where it is checked out, that checkout fast-forwards, which Git refuses
 * when its own changes are in the way; elsewhere the ref moves only if it still points where it did.
 */
async function fastForward(root: string, branch: string, oid: string): Promise<'done' | 'moved' | string> {
  const ref = `refs/heads/${branch}`
  const before = (await git(root, ['rev-parse', '--verify', '--quiet', ref]).catch(() => '')).trim()
  if (
    before &&
    !(await git(root, ['merge-base', '--is-ancestor', before, oid]).then(
      () => true,
      () => false,
    ))
  )
    return 'moved'
  const at = await checkedOutAt(root, branch)
  if (!at) {
    try {
      await git(root, ['update-ref', '-m', 'ramu: land on main', ref, oid, ...(before ? [before] : [])])
      return 'done'
    } catch {
      return 'moved'
    }
  }
  if (await operation(at)) return `A merge or rebase is in progress where ${branch} is checked out (${at}).`
  try {
    await git(at, ['merge', '--ff-only', '--quiet', oid])
    return 'done'
  } catch (error) {
    return `${branch} is checked out at ${at} with changes that the merge would overwrite. Commit or stash them there, then ship again. (${clip(error)})`
  }
}

/**
 * Removes a delivered thread's worktree and its branch, now that its commits are on main. Git refuses a worktree
 * with changes; a branch is deleted only when nothing on it is missing from main or the Git host.
 */
export async function removeDelivered(root: string, cwd: string, branch: string | null): Promise<void> {
  await git(root, ['worktree', 'remove', '--', cwd])
  if (!branch) return
  const kept = await git(root, [
    'rev-list',
    '--count',
    `refs/heads/${branch}`,
    '--not',
    `--exclude=refs/heads/${branch}`,
    '--branches',
    '--remotes',
  ])
    .then((out) => Number(out.trim()) || 0)
    .catch(() => 1)
  if (!kept) await git(root, ['branch', '-D', '--', branch]).catch(() => {})
}

const clip = (error: unknown) =>
  clipText((error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim(), 400)
