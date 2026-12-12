// Landing a thread's work on the default branch without a pull request: the "Merged to main (no PR)" finish line.
// Ramu does every step itself, outside the thread's access, so an agent never merges or pushes main by hand.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { dedupeKeys, mergeKeyedConflicts } from '@ramu/shared/conflicts'
import { PRE_LAND_REVIEW, reviewFailure, type LandingFinding } from '@ramu/shared/landingReview'
import type { DeliveryStep } from '@ramu/shared/ship'
import { clipText } from '@ramu/shared/text'
import { inScope } from '@ramu/shared/threadScope'
import { commitBranchInfo, currentBranch, git, headOid, operation, publishRemote } from '../workspace/git'

/** How a check run went: the project's test or build command, as committed on the default branch. */
export interface CheckRun {
  ok: boolean
  output: string
  /**
   * It failed only in its tests and passed when they ran again: the test files rerun, relative to the checkout, or an
   * empty list when the whole command ran again.
   */
  flaky?: string[]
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
  /** Files a conflict in which Ramu settles itself: rebuilt by a command, or merged by key. */
  settle?: ConflictSettling
  /** Told as each step starts, for the thread's row and the line's view. */
  onStep?(step: DeliveryStep): void
  /**
   * The pre-land review of the change from main at `base` to `oid`, run beside the checks. Its findings, or null when
   * the project does not review or the review could not run; a blocking finding fails the landing like a check.
   */
  review?(base: string, oid: string): Promise<LandingFinding[] | null>
  /** The person stopped the delivery: it ends before main moves, with the thread's branch as it was. */
  signal?: AbortSignal
}

export interface ConflictSettling {
  /** Generated files: the default branch's copy is taken, then `run` rebuilds them from the merged sources. */
  generated: { files: string[]; run: string }[]
  /**
   * One `key: value,` entry per line, such as translation catalogs: both sides' keys are kept, and a key both sides
   * gave is kept once, with the default branch's value.
   */
  keyed: string[]
}

export type LandResult =
  | {
      kind: 'landed'
      branch: string
      defaultBranch: string
      oid: string
      pushed: boolean
      /** The files the landing changed on the default branch. */
      files: string[]
      /** Conflicted files Ramu settled itself: rebuilt, or merged by key. */
      settled: string[]
      /** Keys both sides gave different values in keyed files, where Ramu kept the default branch's. */
      keptMain: number
      /** The landing's own change on the default branch, from one commit to another, which Revert takes back. */
      from?: string
      to?: string
    }
  /** Nothing on the thread's branch that main lacks. */
  | { kind: 'nothing' }
  /** Merging main in stopped on these files; the thread's branch is as it was. */
  | { kind: 'conflict'; branch: string; defaultBranch: string; files: string[] }
  | { kind: 'checks'; command: string; output: string }
  /** Something only a person can sort out, such as main checked out with changes in the way. */
  | { kind: 'blocked'; reason: string }
  /** Nothing wrong with the thread's branch: main moved or needs attention itself, so it stays in line and Ramu tries again. */
  | { kind: 'wait'; reason: string }
  /** Stopped before it landed; main and the thread's branch are as they were. */
  | { kind: 'stopped' }

const CHECK_OUTPUT = 4000
/** Times main may move under a landing (a person's commit, a push from elsewhere) before it gives up. */
const ATTEMPTS = 3

export const ahead = async (cwd: string, base: string, head = 'HEAD') =>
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
  const settled: string[] = []
  let keptMain = 0
  // Merging main in moves the thread's branch; a stop puts it back where the thread left it.
  const start = await headOid(cwd)
  const stopped = async (): Promise<LandResult> => {
    if (start && (await headOid(cwd)) !== start) await git(cwd, ['reset', '--quiet', '--hard', start]).catch(() => {})
    return { kind: 'stopped' }
  }
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (input.signal?.aborted) return stopped()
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
        input.onStep?.('merging')
        try {
          await git(cwd, ['merge', '--no-edit', '--no-autostash', base])
        } catch (error) {
          if (!(await operation(cwd))) return { kind: 'blocked', reason: clip(error) }
          const files = await unmerged(cwd)
          const done = await settleConflicts(cwd, input, files, 'theirs')
          if (!done || 'kind' in done) {
            await git(cwd, ['merge', '--abort']).catch(() => {})
            if (done) return done
            return { kind: 'conflict', branch, defaultBranch, files }
          }
          settled.push(...files)
          keptMain += done.kept
        }
        keptMain += await dedupeKeyed(cwd, input.settle?.keyed ?? [], base)
      }
      if (!(await ahead(cwd, `refs/heads/${defaultBranch}`))) return { kind: 'nothing' }
    } else if (pushing && bases.length > 1 && (await ahead(cwd, 'HEAD', remoteRef!))) {
      // Working on main itself: someone pushed to it meanwhile, so their commits come in first.
      try {
        await git(cwd, ['merge', '--no-edit', '--no-autostash', remoteRef!])
      } catch (error) {
        if (!(await operation(cwd))) return { kind: 'blocked', reason: clip(error) }
        const files = await unmerged(cwd)
        await git(cwd, ['merge', '--abort']).catch(() => {})
        return { kind: 'conflict', branch, defaultBranch, files }
      }
    }
    // On main itself, a head the Git host already has is nothing to land, never a landing as main's own tip.
    if (branch === defaultBranch && pushing && bases.length > 1 && !(await ahead(cwd, remoteRef!)))
      return { kind: 'nothing' }
    const head = await headOid(cwd)
    // Started before the checks and read after them, so it adds no wait while they are slower.
    const reviewing =
      branch !== defaultBranch && head ? input.review?.(bases.at(-1)!, head).catch(() => null) : undefined
    if (input.checks.length) input.onStep?.('checking')
    for (const command of input.checks) {
      if (input.signal?.aborted) return stopped()
      const result = await input.run(cwd, command)
      if (input.signal?.aborted) return stopped()
      if (!result.ok) return { kind: 'checks', command, output: clipText(result.output.trim(), CHECK_OUTPUT) }
    }
    const findings = await reviewing
    if (input.signal?.aborted) return stopped()
    if (findings?.some((finding) => finding.severity === 'blocking'))
      return { kind: 'checks', command: PRE_LAND_REVIEW, output: clipText(reviewFailure(findings), CHECK_OUTPUT) }
    const oid = await headOid(cwd)
    if (!oid) return { kind: 'blocked', reason: 'The thread’s branch has no commits.' }
    // The last moment a stop applies: from here main moves.
    if (input.signal?.aborted) return stopped()
    input.onStep?.('landing')
    const before = (
      await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${defaultBranch}`]).catch(() => '')
    ).trim()
    const files = before
      ? (await git(root, ['diff', '--name-only', before, oid]).catch(() => '')).split('\n').filter(Boolean)
      : []
    if (branch !== defaultBranch) {
      const moved = await fastForward(root, defaultBranch, oid)
      if (moved === 'moved') continue
      if (moved !== 'done') return { kind: 'blocked', reason: moved }
    }
    const landed = {
      kind: 'landed' as const,
      branch,
      defaultBranch,
      oid,
      files,
      settled: [...new Set(settled)],
      keptMain,
      ...(before ? { from: before, to: oid } : {}),
    }
    if (!pushing) return { ...landed, pushed: false }
    try {
      await git(root, ['push', '--quiet', remote, `${oid}:refs/heads/${defaultBranch}`])
      // The remote-tracking ref follows, so the next landing and Source Control see main as pushed.
      await git(root, ['update-ref', remoteRef!, oid]).catch(() => {})
      return { ...landed, pushed: true }
    } catch (error) {
      // Rejected because the host's main moved: merge it in and try again. Anything else is the person's to fix.
      if (/\b(rejected|non-fast-forward|fetch first)\b/i.test(String(error))) continue
      return {
        kind: 'blocked',
        reason: `Merged into ${defaultBranch} here, but the push failed: ${clip(error)}`,
      }
    }
  }
  return {
    kind: 'wait',
    reason: `${defaultBranch} kept moving while Ramu landed this work, so it tries again shortly.`,
  }
}

export const unmerged = async (cwd: string) =>
  (await git(cwd, ['diff', '--name-only', '--diff-filter=U']).catch(() => '')).split('\n').filter(Boolean)

/**
 * Settles a merge that stopped on conflicts when every conflicted file is one Ramu can settle: a generated file takes
 * the default branch's copy (`main` names its side of the merge) and is rebuilt by its command once all are settled,
 * and a keyed file keeps both sides' keys, with the default branch's value for a key both gave. Then the merge is
 * committed; `kept` counts the keys where main's value won. False when any file needs a person or the thread; a failing
 * generator is a check.
 */
export async function settleConflicts(
  cwd: string,
  input: Pick<LandInput, 'settle' | 'run' | 'onStep'>,
  files: string[],
  main: 'ours' | 'theirs',
): Promise<{ kept: number } | false | Extract<LandResult, { kind: 'checks' }>> {
  const settle = input.settle
  if (!settle || !files.length) return false
  const generators = settle.generated.filter((entry) => files.some((file) => inScope(file, entry.files)))
  const plan = files.map((file) =>
    settle.keyed.length && inScope(file, settle.keyed)
      ? ('keyed' as const)
      : generators.some((entry) => inScope(file, entry.files))
        ? ('generated' as const)
        : null,
  )
  if (plan.some((kind) => kind === null)) return false
  let kept = 0
  for (const [index, file] of files.entries()) {
    if (plan[index] === 'keyed') {
      const text = await readFile(join(cwd, file), 'utf8').catch(() => null)
      const merged = text === null ? null : mergeKeyedConflicts(text, main === 'ours' ? 'current' : 'incoming')
      if (merged === null) return false
      await writeFile(join(cwd, file), merged.text)
      kept += merged.kept
    } else await git(cwd, ['checkout', `--${main}`, '--', file])
    await git(cwd, ['add', '--', file])
  }
  if (generators.length) {
    input.onStep?.('regenerating')
    const failed = await regenerate(cwd, input.run, generators)
    if (failed) return failed
  }
  try {
    await git(cwd, ['commit', '--no-edit', '--quiet'])
  } catch (error) {
    return { kind: 'checks', command: 'git commit', output: clip(error) }
  }
  return { kept }
}

/**
 * After a merge, keeps each key of the keyed files once: Git merges two sides that added one key in different places
 * cleanly, and the file then gives it twice, which fails the build. The default branch's value (its copy at `main`) is
 * kept. The fix is folded into the merge commit just made. Answers how many keys had differing values.
 */
export async function dedupeKeyed(cwd: string, keyed: string[], main: string): Promise<number> {
  if (!keyed.length) return 0
  const files = (await git(cwd, ['diff', '--name-only', main, 'HEAD']).catch(() => ''))
    .split('\n')
    .filter((file) => file && inScope(file, keyed))
  let kept = 0
  const fixed: string[] = []
  for (const file of files) {
    const text = await readFile(join(cwd, file), 'utf8').catch(() => null)
    if (text === null) continue
    const before = await git(cwd, ['show', `${main}:${file}`]).catch(() => null)
    const result = dedupeKeys(text, before)
    if (!result.removed) continue
    await writeFile(join(cwd, file), result.text)
    await git(cwd, ['add', '--', file])
    kept += result.kept
    fixed.push(file)
  }
  if (!fixed.length) return 0
  const parents = (await git(cwd, ['rev-list', '--parents', '-n', '1', 'HEAD'])).trim().split(' ').length - 1
  await git(
    cwd,
    parents > 1
      ? ['commit', '--amend', '--no-edit', '--quiet', '--no-verify']
      : ['commit', '--quiet', '--no-verify', '-m', `Keep one entry per key in ${fixed.join(', ')}`],
  )
  return kept
}

/** Runs generators and stages what they wrote; the first one that fails is returned as a failing check. */
export async function regenerate(
  cwd: string,
  run: LandInput['run'],
  generators: ConflictSettling['generated'],
): Promise<Extract<LandResult, { kind: 'checks' }> | null> {
  for (const generator of generators) {
    const result = await run(cwd, generator.run)
    if (!result.ok)
      return { kind: 'checks', command: generator.run, output: clipText(result.output.trim(), CHECK_OUTPUT) }
  }
  await git(cwd, ['add', '-A'])
  return null
}

/**
 * Moves the default branch forward to `oid`. Where it is checked out, that checkout fast-forwards, which Git refuses
 * when its own changes are in the way; elsewhere the ref moves only if it still points where it did.
 */
export async function fastForward(root: string, branch: string, oid: string): Promise<'done' | 'moved' | string> {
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
