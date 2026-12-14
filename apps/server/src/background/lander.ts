// A repository's lander: it takes the threads waiting in the repository's line together, merges their branches onto
// main in a worktree of its own, and runs the full suite once for the whole batch. A failing batch is bisected so only
// the branch at fault goes back to its thread; the rest land. Main only ever fast-forwards. When main here and on the Git
// host have both moved on, both hold landed work, so the lander joins them itself before the batch.
import { isConnectionError } from '../providers/connectionError'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { bisectBatch, checksAfterUpdate } from '@ramu/shared/landing'
import { blamedBranches, PRE_LAND_REVIEW, reviewFailure, type LandingFinding } from '@ramu/shared/landingReview'
import {
  PREVIEW_DIFF_LIMIT,
  type LandingPreview,
  type LandingPreviewFile,
  type LandingPreviewThread,
} from '@ramu/shared/landingPreview'
import type { DeliveryStep } from '@ramu/shared/ship'
import { clipText } from '@ramu/shared/text'
import { inScope } from '@ramu/shared/threadScope'
import { commitBranchInfo, currentBranch, git, headOid, operation, publishRemote } from '../workspace/git'
import {
  dedupeKeyed,
  fastForward,
  regenerate,
  settleConflicts,
  unmerged,
  type CheckRun,
  type ConflictSettling,
  type LandResult,
} from './delivery'
import type { TestFile } from './flakyRetry'

/** A thread's branch waiting in the batch. */
export interface BatchBranch {
  /** The caller's name for it, used for steps and results. */
  id: string
  /** The thread's checkout. */
  cwd: string
  /** Its thread's title: the commit message for work it left uncommitted, and the merge's subject. */
  message: string
  /** Added to its merge commit's message, such as that the person let it land without its checks. */
  note?: string
  /**
   * The branch to land when it is not the one checked out at `cwd`, as for a thread in the project's own checkout
   * that committed on a branch and switched back. The checkout and what it holds uncommitted are left alone.
   */
  ref?: string
}

/** A suite run on one candidate commit; `command` names what failed. */
export interface SuiteRun extends CheckRun {
  command: string
  /**
   * The suite could not be run for a reason outside the batch, such as the Git host running none of its CI jobs: the
   * batch stays in line with this reason instead of a branch being blamed.
   */
  wait?: string
}

/** Bisecting stops when a run in it could not be run at all, so no branch is blamed for the host. */
class SuiteWait extends Error {
  constructor(readonly reason: string) {
    super(reason)
  }
}

export interface BatchInput {
  root: string
  /** The lander's own worktree for this repository; made on first use and reused, so installs stay warm. */
  workdir: string
  branches: BatchBranch[]
  push: boolean
  /** The full suite: the project's checks, in order. */
  checks: string[]
  /** The cheap check run instead when main moved under a verified batch without touching its files. */
  quickCheck: string | null
  settle?: ConflictSettling
  /** Runs one command in a checkout: generators and the quick check. */
  run(cwd: string, command: string): Promise<CheckRun>
  /**
   * Runs the full suite on the candidate checked out in `cwd` at `oid`, which merges the batch onto main at `base`:
   * here, or on the repository's CI.
   */
  suite(cwd: string, oid: string, checks: string[], base: string): Promise<SuiteRun>
  /**
   * When a batch's suite failed only in some test files, bisecting reruns just those files on each part instead of the
   * whole suite: `find` names them in the failed candidate's checkout, `run` runs them in a part's.
   */
  failingTests?: {
    find(cwd: string, output: string): Promise<TestFile[] | null>
    run(cwd: string, files: TestFile[]): Promise<SuiteRun>
  }
  /** Told as each step starts, for every branch it concerns. */
  onStep?(ids: string[], step: DeliveryStep): void
  /**
   * Told as a new try at landing starts after the first: the branches merged in it, and whether bisecting tries them
   * to find the one at fault.
   */
  onAttempt?(ids: string[], bisecting: boolean): void
  /**
   * The pre-land review of the candidate's change from `base` to `oid`, run beside the suite. Its findings, or null
   * when the project does not review or the review could not run. A blocking finding sends the branches that changed
   * its file back to their threads; the rest are checked again without them.
   */
  review?(base: string, oid: string): Promise<LandingFinding[] | null>
  /** The person stopped the batch: it ends before main moves, and the branches not landed yet come back as stopped. */
  signal?: AbortSignal
}

/** Times main may move under a verified batch before the lander gives up on this round. */
const ATTEMPTS = 3
const OUTPUT_TAIL = 4000

interface Merged {
  branch: BatchBranch
  name: string
  /** The candidate after this branch's merge. */
  oid: string
  settled: string[]
  /** Keys this branch and main both gave different values in keyed files, where main's value was kept. */
  keptMain: number
}

interface Candidate {
  oid: string
  merged: Merged[]
  conflicts: { branch: BatchBranch; name: string; files: string[] }[]
  nothing: BatchBranch[]
  /** A generator that failed while settling or rebuilding; the batch fails like a failing suite. */
  failed?: SuiteRun
  /** Conflicts Ramu settled itself across the batch. */
  settledCount: number
}

const isAncestor = (cwd: string, older: string, newer: string) =>
  git(cwd, ['merge-base', '--is-ancestor', older, newer]).then(
    () => true,
    () => false,
  )

const changedFiles = async (cwd: string, from: string, to: string) =>
  (await git(cwd, ['diff', '--name-only', from, to]).catch(() => '')).split('\n').filter(Boolean)

const clip = (error: unknown) =>
  clipText((error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim(), 400)

/** The end of a log, where the failure usually is. */
const tail = (text: string) => {
  const trimmed = text.trim()
  return trimmed.length > OUTPUT_TAIL ? `…${trimmed.slice(-OUTPUT_TAIL)}` : trimmed
}

/**
 * Lands a batch of threads' branches on the repository's default branch. Each branch gets its own result: landed (with
 * the commit main moved to), nothing to land, a conflict with its files, a failing check with the log's end, or blocked.
 */
export async function landBatch(input: BatchInput): Promise<Map<string, LandResult>> {
  const results = new Map<string, LandResult>()
  const { root } = input
  const defaultBranch = (await commitBranchInfo(root)).defaultBranch
  const ready: { branch: BatchBranch; name: string }[] = []
  for (const branch of input.branches) {
    const prepared = await prepare(branch, defaultBranch)
    if (typeof prepared === 'string') ready.push({ branch, name: prepared })
    else results.set(branch.id, prepared)
  }
  if (!ready.length || !defaultBranch) return results
  const { remote } = await publishRemote(root, defaultBranch)
  const pushing = input.push && remote !== null
  const remoteRef = remote ? `refs/remotes/${remote}/${defaultBranch}` : null
  let pending = ready
  /** A batch that passed but found main moved before it landed, so a clean update needs only the quick check. */
  let verified: { base: string; oid: string; ids: string } | null = null
  let moves = 0
  let tries = 0
  const step = (items: { branch: BatchBranch }[], name: DeliveryStep) =>
    input.onStep?.(
      items.map((item) => item.branch.id),
      name,
    )

  const stopAll = (items: { branch: BatchBranch }[]) => {
    for (const item of items) results.set(item.branch.id, { kind: 'stopped' })
  }
  while (pending.length) {
    if (input.signal?.aborted) {
      stopAll(pending)
      break
    }
    if (tries++)
      input.onAttempt?.(
        pending.map((item) => item.branch.id),
        false,
      )
    step(pending, 'merging')
    const base = await resolveBase()
    if (typeof base !== 'string' || !base) {
      for (const item of pending)
        results.set(item.branch.id, {
          ...(base && typeof base === 'object'
            ? { kind: 'wait' as const, reason: base.reason }
            : { kind: 'blocked' as const, reason: 'The repository has no main branch to land on.' }),
        })
      break
    }
    const candidate = await build(base, pending)
    if (input.signal?.aborted) {
      stopAll(pending)
      break
    }
    for (const conflict of candidate.conflicts)
      results.set(conflict.branch.id, { kind: 'conflict', branch: conflict.name, defaultBranch, files: conflict.files })
    for (const branch of candidate.nothing) results.set(branch.id, { kind: 'nothing' })
    pending = candidate.merged.map(({ branch, name }) => ({ branch, name }))
    if (!candidate.merged.length) break

    const ids = candidate.merged.map((item) => item.branch.id).join('\0')
    // Started before the checks and read once they pass, so it adds no wait while they are slower.
    const reviewing = candidate.failed ? undefined : input.review?.(base, candidate.oid).catch(() => null)
    let outcome: SuiteRun
    if (candidate.failed) outcome = candidate.failed
    else if (
      verified &&
      verified.ids === ids &&
      checksAfterUpdate({
        conflicts: candidate.settledCount,
        incoming: await changedFiles(root, verified.base, base),
        own: await changedFiles(root, verified.base, verified.oid),
      }) === 'quick'
    ) {
      step(candidate.merged, 'checking')
      outcome = input.quickCheck
        ? { ...(await input.run(input.workdir, input.quickCheck)), command: input.quickCheck }
        : { ok: true, output: '', command: '' }
    } else {
      step(candidate.merged, 'checking')
      outcome = await input.suite(input.workdir, candidate.oid, input.checks, base)
    }
    if (outcome.wait) {
      for (const item of candidate.merged) results.set(item.branch.id, { kind: 'wait', reason: outcome.wait })
      break
    }

    // The last moment a stop applies: from here main moves.
    if (input.signal?.aborted) {
      stopAll(candidate.merged)
      break
    }
    if (outcome.ok && reviewing) {
      const findings = await reviewing
      if (input.signal?.aborted) {
        stopAll(candidate.merged)
        break
      }
      if (findings?.some((finding) => finding.severity === 'blocking')) {
        const owners = await Promise.all(
          candidate.merged.map(async (item) => ({
            id: item.branch.id,
            files: await changedFiles(input.workdir, `${item.oid}^1`, item.oid),
          })),
        )
        const blamed = new Set(blamedBranches(findings, owners))
        for (const item of candidate.merged)
          if (blamed.has(item.branch.id))
            results.set(item.branch.id, {
              kind: 'checks',
              command: PRE_LAND_REVIEW,
              output: tail(reviewFailure(findings)),
            })
        pending = candidate.merged
          .filter((item) => !blamed.has(item.branch.id))
          .map(({ branch, name }) => ({ branch, name }))
        verified = null
        continue
      }
    }
    if (outcome.ok) {
      step(candidate.merged, 'landing')
      const landed = await moveMain(candidate.oid)
      if (landed === 'moved') {
        verified = { base, oid: candidate.oid, ids }
        if (++moves >= ATTEMPTS) {
          for (const item of candidate.merged)
            results.set(item.branch.id, {
              kind: 'wait',
              reason: `${defaultBranch} kept moving while Ramu landed this work, so it tries again shortly.`,
            })
          break
        }
        continue
      }
      if (typeof landed === 'object') {
        for (const item of candidate.merged) results.set(item.branch.id, landed)
        break
      }
      await recordLanded(candidate.merged, candidate.oid, landed)
      break
    }

    if (candidate.merged.length === 1) {
      const only = candidate.merged[0]!
      results.set(only.branch.id, { kind: 'checks', command: outcome.command, output: tail(outcome.output) })
      break
    }
    // Find the branch at fault, land what passed before it, and try the rest again as a new batch.
    step(candidate.merged, 'bisecting')
    const runs = new Map<number, { oid: string; outcome: SuiteRun }>([
      [candidate.merged.length, { oid: candidate.oid, outcome }],
    ])
    // The worktree still holds the failed candidate, where the files its failure names are found. A part that passes
    // only those files has not passed the suite, so it lands with the rest of the batch after a full run, not alone.
    const narrowed = outcome.output ? await input.failingTests?.find(input.workdir, outcome.output) : null
    let bisected: { culprit: number; passing: number }
    try {
      bisected = await bisectBatch(candidate.merged.length, async (prefix) => {
        input.onAttempt?.(
          candidate.merged.slice(0, prefix).map((item) => item.branch.id),
          true,
        )
        const part = await build(
          base,
          candidate.merged.slice(0, prefix).map(({ branch, name }) => ({ branch, name })),
        )
        const result =
          part.failed ??
          (narrowed?.length
            ? await input.failingTests!.run(input.workdir, narrowed)
            : await input.suite(input.workdir, part.oid, input.checks, base))
        if (result.wait) throw new SuiteWait(result.wait)
        runs.set(prefix, { oid: part.oid, outcome: result })
        return result.ok
      })
    } catch (error) {
      if (!(error instanceof SuiteWait)) throw error
      for (const item of candidate.merged) results.set(item.branch.id, { kind: 'wait', reason: error.reason })
      break
    }
    const { culprit, passing } = bisected
    const fault = candidate.merged[culprit]!
    const failure = runs.get(culprit + 1)?.outcome ?? outcome
    results.set(fault.branch.id, { kind: 'checks', command: failure.command, output: tail(failure.output) })
    const good = candidate.merged.slice(0, passing)
    const goodRun = runs.get(passing)
    let next = candidate.merged.slice(culprit + 1)
    if (input.signal?.aborted) {
      stopAll([...good, ...next])
      break
    }
    if (good.length && narrowed?.length) next = [...good, ...next]
    else if (good.length && goodRun) {
      step(good, 'landing')
      const landed = await moveMain(goodRun.oid)
      if (typeof landed === 'object') {
        for (const item of [...good, ...next]) results.set(item.branch.id, landed)
        break
      }
      if (landed === 'moved') next = [...good, ...next]
      else await recordLanded(good, goodRun.oid, landed)
    }
    pending = next.map(({ branch, name }) => ({ branch, name }))
    verified = null
  }
  return results

  /** Commits what a thread left, and names the branch it lands; a result when it cannot join the batch. */
  async function prepare(branch: BatchBranch, main: string | null): Promise<string | LandResult> {
    if (branch.ref) {
      if (!main) return { kind: 'blocked', reason: 'The repository has no main branch to land on.' }
      if (!(await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch.ref}`]).catch(() => '')).trim())
        return { kind: 'blocked', reason: `The thread’s branch ${branch.ref} is gone.` }
      return branch.ref
    }
    const name = await currentBranch(branch.cwd)
    if (!name) return { kind: 'blocked', reason: 'The thread’s checkout is not on a branch.' }
    if (await operation(branch.cwd))
      return { kind: 'blocked', reason: 'A merge or rebase is in progress in the thread’s checkout.' }
    if (!main) return { kind: 'blocked', reason: 'The repository has no main branch to land on.' }
    if (name === main) return { kind: 'blocked', reason: `The thread works on ${main} itself, so it lands on its own.` }
    if ((await git(branch.cwd, ['status', '--porcelain'])).trim()) {
      await git(branch.cwd, ['add', '-A'])
      try {
        await git(branch.cwd, ['commit', '--quiet', '-m', branch.message])
      } catch (error) {
        return { kind: 'checks', command: 'git commit', output: clip(error) }
      }
    }
    return name
  }

  /**
   * Main as the batch starts from it: the Git host's copy when it is ahead, else this host's, else both joined by a
   * merge. A reason when main itself needs a person, which keeps the batch waiting rather than handing its branches back.
   */
  async function resolveBase(): Promise<string | { reason: string } | null> {
    const local = (
      await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${defaultBranch}`]).catch(() => '')
    ).trim()
    if (!pushing) return local || null
    await git(root, ['fetch', '--quiet', '--no-tags', remote!, `+refs/heads/${defaultBranch}:${remoteRef}`]).catch(
      () => {},
    )
    const upstream = (await git(root, ['rev-parse', '--verify', '--quiet', remoteRef!]).catch(() => '')).trim()
    if (!upstream || !local) return upstream || local || null
    if (await isAncestor(root, local, upstream)) return upstream
    if (await isAncestor(root, upstream, local)) return local
    return reconcile(local, upstream)
  }

  /** Merges the Git host's main into this host's in the lander's worktree; the result lands with the batch. */
  async function reconcile(local: string, upstream: string): Promise<string | { reason: string }> {
    const cwd = input.workdir
    const attention = (detail: string) => ({
      reason: `${defaultBranch} itself needs attention: ${defaultBranch} here and on the Git host have both moved on and ${detail}. Merge ${remote}/${defaultBranch} into ${defaultBranch} here; the threads stay in line and land once it is sorted.`,
    })
    await checkoutDetached(root, cwd, local)
    try {
      await git(cwd, [
        'merge',
        '--no-ff',
        '--no-edit',
        '-m',
        `Merge ${remote}/${defaultBranch} into ${defaultBranch}`,
        upstream,
      ])
    } catch (error) {
      if (!(await operation(cwd))) return attention(`merging them failed: ${clip(error)}`)
      const files = await unmerged(cwd)
      const done = await settleConflicts(cwd, { ...input, onStep: undefined }, files, 'ours')
      if (!done || 'kind' in done) {
        await git(cwd, ['merge', '--abort']).catch(() => {})
        return attention(
          done === false
            ? `they conflict in ${clipText(files.join(', '), 300)}`
            : `${done.command} failed while joining them`,
        )
      }
    }
    await dedupeKeyed(cwd, input.settle?.keyed ?? [], local)
    return (await headOid(cwd)) ?? attention('the merge left no commit')
  }

  /** Merges each branch in order onto `base` in the lander's worktree, then rebuilds generated files once. */
  async function build(base: string, items: { branch: BatchBranch; name: string }[]): Promise<Candidate> {
    await checkoutDetached(root, input.workdir, base)
    const candidate: Candidate = { oid: base, merged: [], conflicts: [], nothing: [], settledCount: 0 }
    const cwd = input.workdir
    for (const item of items) {
      const head = item.branch.ref
        ? (
            await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${item.branch.ref}`]).catch(() => '')
          ).trim()
        : await headOid(item.branch.cwd)
      if (!head || (await isAncestor(cwd, head, 'HEAD'))) {
        candidate.nothing.push(item.branch)
        continue
      }
      const settled: string[] = []
      let keptMain = 0
      try {
        await git(cwd, [
          'merge',
          '--no-ff',
          '--no-edit',
          '-m',
          [item.branch.message, item.branch.note, `Merge ${item.name}`].filter(Boolean).join('\n\n'),
          head,
        ])
      } catch (error) {
        if (!(await operation(cwd))) {
          candidate.failed = { ok: false, command: `git merge ${item.name}`, output: clip(error) }
          break
        }
        const files = await unmerged(cwd)
        // The candidate is main, so main's side of each merge is "ours".
        const done = await settleConflicts(cwd, { ...input, onStep: undefined }, files, 'ours')
        if (!done || 'kind' in done) {
          await git(cwd, ['merge', '--abort']).catch(() => {})
          if (done === false) candidate.conflicts.push({ ...item, files })
          else candidate.failed = { ok: false, command: done.command, output: done.output }
          if (done !== false) break
          continue
        }
        settled.push(...files)
        candidate.settledCount += files.length
        keptMain += done.kept
      }
      // Main's value wins for a key it and the branch both gave; one two branches in the batch both added keeps the first.
      keptMain += await dedupeKeyed(cwd, input.settle?.keyed ?? [], base)
      candidate.merged.push({ ...item, oid: (await headOid(cwd))!, settled, keptMain })
    }
    // Generated files follow their sources across the whole batch, conflict or not.
    if (!candidate.failed && candidate.merged.length && input.settle?.generated.length) {
      const failed = await regenerate(cwd, input.run, input.settle.generated)
      if (failed) candidate.failed = { ok: false, command: failed.command, output: failed.output }
      else if ((await git(cwd, ['status', '--porcelain'])).trim())
        await git(cwd, ['commit', '--quiet', '-m', 'Regenerate generated files'])
    }
    candidate.oid = (await headOid(cwd)) ?? base
    return candidate
  }

  /** Pushes the verified candidate when landing pushes, then fast-forwards main here. */
  async function moveMain(oid: string): Promise<'moved' | boolean | Extract<LandResult, { kind: 'blocked' | 'wait' }>> {
    if (pushing) {
      try {
        await git(root, ['push', '--quiet', remote!, `${oid}:refs/heads/${defaultBranch}`])
      } catch (error) {
        if (/\b(rejected|non-fast-forward|fetch first)\b/i.test(String(error))) return 'moved'
        // The Git host could not be reached (the network dropped, the Mac just woke): nothing is wrong with the work,
        // which passed its checks, so it stays in line and lands once the host answers again.
        if (unreachable(error))
          return {
            kind: 'wait',
            reason: `The Git host could not be reached to push ${defaultBranch}: ${clip(error)}. The work stays in line and lands once it answers.`,
          }
        return { kind: 'blocked', reason: `The push to ${defaultBranch} failed: ${clip(error)}` }
      }
      await git(root, ['update-ref', remoteRef!, oid]).catch(() => {})
      // Pushed is landed; a checkout of main here with changes in the way catches up later.
      await fastForward(root, defaultBranch!, oid).catch(() => 'moved')
      return true
    }
    const moved = await fastForward(root, defaultBranch!, oid)
    if (moved === 'done') return false
    if (moved === 'moved') return 'moved'
    return { kind: 'blocked', reason: moved }
  }

  async function recordLanded(items: Merged[], oid: string, pushed: boolean): Promise<void> {
    for (const item of items) {
      const files = await changedFiles(input.workdir, `${item.oid}^1`, item.oid)
      results.set(item.branch.id, {
        kind: 'landed',
        branch: item.name,
        defaultBranch: defaultBranch!,
        oid,
        pushed,
        files,
        settled: [...new Set(item.settled)],
        keptMain: item.keptMain,
        from: `${item.oid}^1`,
        to: item.oid,
      })
    }
  }
}

export interface PreviewInput {
  root: string
  /** A folder for the temporary checkout; made and removed by the preview. */
  workdir: string
  branches: (BatchBranch & { taskId: string })[]
  settle?: ConflictSettling
}

/**
 * What landing `branches` would put on main now: they are merged in order onto main in a temporary checkout, as the
 * lander merges them, and the combined change comes back. A branch that conflicts is named and left out, as the lander
 * would hand it back; keyed files are settled as on landing, and generated files are left as merged, since the lander
 * rebuilds them. Nothing changes: main, the threads' branches and their checkouts stay as they were, and the checkout
 * is removed.
 */
export async function previewBatch(
  input: PreviewInput,
): Promise<Omit<LandingPreview, 'repoId' | 'repo' | 'at'> | null> {
  const { root } = input
  const defaultBranch = (await commitBranchInfo(root)).defaultBranch
  if (!defaultBranch) return null
  const local = (
    await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${defaultBranch}`]).catch(() => '')
  ).trim()
  const { remote } = await publishRemote(root, defaultBranch)
  const upstream = remote
    ? (
        await git(root, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${defaultBranch}`]).catch(() => '')
      ).trim()
    : ''
  // Main as the lander would start from it: the Git host's copy when it is ahead of this host's.
  const base = upstream && local && (await isAncestor(root, local, upstream)) ? upstream : local || upstream
  if (!base) return null
  const cwd = input.workdir
  await mkdir(dirname(cwd), { recursive: true })
  await git(root, ['worktree', 'add', '--quiet', '--detach', cwd, base])
  try {
    const threads: LandingPreviewThread[] = []
    const generated = new Set<string>()
    let keptMain = 0
    // Generated files keep what the merge made of them; the lander rebuilds them as it lands.
    const settle = input.settle
    const merged = async () => {
      const files = await unmerged(cwd)
      const done = await settleConflicts(cwd, { settle, run: async () => ({ ok: true, output: '' }) }, files, 'ours')
      if (!done || 'kind' in done) return null
      for (const file of files) if (settle?.generated.some((entry) => inScope(file, entry.files))) generated.add(file)
      return done.kept
    }
    for (const branch of input.branches) {
      const thread: LandingPreviewThread = { taskId: branch.taskId, title: branch.message }
      threads.push(thread)
      if ((await git(branch.cwd, ['status', '--porcelain']).catch(() => '')).trim()) thread.uncommitted = true
      const head = await headOid(branch.cwd)
      if (!head || (await isAncestor(cwd, head, 'HEAD'))) {
        thread.nothing = true
        continue
      }
      try {
        await git(cwd, ['merge', '--no-ff', '--no-edit', '-m', `Preview ${branch.message}`, head])
      } catch {
        if (!(await operation(cwd))) {
          thread.conflict = []
          continue
        }
        const files = await unmerged(cwd)
        const kept = await merged()
        if (kept === null) {
          await git(cwd, ['merge', '--abort']).catch(() => {})
          thread.conflict = files
          continue
        }
        keptMain += kept
      }
      keptMain += await dedupeKeyed(cwd, settle?.keyed ?? [], base)
    }
    const numstat = await git(cwd, ['diff', '--numstat', '-z', base, 'HEAD']).catch(() => '')
    const files: LandingPreviewFile[] = []
    const fields = numstat.split('\0')
    for (let index = 0; index < fields.length; index++) {
      const field = fields[index]!
      if (!field) continue
      const [added = '', removed = '', path = ''] = field.split('\t')
      // A rename lists its old and new paths as the next two fields.
      const name = path || (fields[(index += 2)] ?? '')
      files.push({
        path: name,
        added: Number(added) || 0,
        removed: Number(removed) || 0,
        ...(added === '-' ? { binary: true } : {}),
      })
    }
    const diff = await git(cwd, ['diff', '--no-ext-diff', '--no-color', base, 'HEAD']).catch(() => '')
    return {
      defaultBranch,
      base,
      threads,
      files,
      diff: diff.length > PREVIEW_DIFF_LIMIT ? diff.slice(0, PREVIEW_DIFF_LIMIT) : diff,
      truncated: diff.length > PREVIEW_DIFF_LIMIT,
      generated: [...generated],
      keptMain,
    }
  } finally {
    await git(root, ['worktree', 'remove', '--force', '--', cwd]).catch(() => rm(cwd, { recursive: true, force: true }))
    await git(root, ['worktree', 'prune']).catch(() => {})
  }
}

export interface RevertInput {
  root: string
  workdir: string
  /** The landing's own change: Revert applies its reverse on top of the default branch as it is now. */
  from: string
  to: string
  message: string
  push: boolean
}

/**
 * Takes a landing back with one revert commit on the default branch, made in the lander's worktree and moved like a
 * landing: main only fast-forwards, and it is pushed when the landing was. Work that landed after it stays; a revert
 * that clashes with it needs a person.
 */
export async function revertLanding(
  input: RevertInput,
): Promise<{ kind: 'reverted'; branch: string; oid: string; pushed: boolean } | { kind: 'blocked'; reason: string }> {
  const { root } = input
  const defaultBranch = (await commitBranchInfo(root)).defaultBranch
  if (!defaultBranch) return { kind: 'blocked', reason: 'The repository has no main branch.' }
  const { remote } = await publishRemote(root, defaultBranch)
  const pushing = input.push && remote !== null
  const remoteRef = remote ? `refs/remotes/${remote}/${defaultBranch}` : null
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (pushing)
      await git(root, ['fetch', '--quiet', '--no-tags', remote!, `+refs/heads/${defaultBranch}:${remoteRef}`]).catch(
        () => {},
      )
    const local = (
      await git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${defaultBranch}`]).catch(() => '')
    ).trim()
    const upstream = pushing
      ? (await git(root, ['rev-parse', '--verify', '--quiet', remoteRef!]).catch(() => '')).trim()
      : ''
    const base = upstream && local && (await isAncestor(root, local, upstream)) ? upstream : local || upstream
    if (!base) return { kind: 'blocked', reason: 'The repository has no main branch.' }
    await checkoutDetached(root, input.workdir, base)
    const cwd = input.workdir
    const patch = await git(cwd, ['diff', '--binary', '--full-index', input.from, input.to])
    if (!patch.trim()) return { kind: 'blocked', reason: 'The landing changed nothing to revert.' }
    try {
      await git(cwd, ['apply', '--reverse', '--3way', '--index', '-'], { input: patch })
    } catch (error) {
      await git(cwd, ['reset', '--quiet', '--hard']).catch(() => {})
      return {
        kind: 'blocked',
        reason: `Later work on ${defaultBranch} changed the same lines, so it cannot be reverted cleanly: ${clip(error)}`,
      }
    }
    if (!(await git(cwd, ['status', '--porcelain'])).trim())
      return { kind: 'blocked', reason: `${defaultBranch} no longer holds this landing’s change.` }
    await git(cwd, ['commit', '--quiet', '-m', input.message])
    const oid = (await headOid(cwd))!
    if (pushing) {
      try {
        await git(root, ['push', '--quiet', remote!, `${oid}:refs/heads/${defaultBranch}`])
      } catch (error) {
        if (/\b(rejected|non-fast-forward|fetch first)\b/i.test(String(error))) continue
        return { kind: 'blocked', reason: `The push to ${defaultBranch} failed: ${clip(error)}` }
      }
      await git(root, ['update-ref', remoteRef!, oid]).catch(() => {})
      await fastForward(root, defaultBranch, oid).catch(() => 'moved')
      return { kind: 'reverted', branch: defaultBranch, oid, pushed: true }
    }
    const moved = await fastForward(root, defaultBranch, oid)
    if (moved === 'done') return { kind: 'reverted', branch: defaultBranch, oid, pushed: false }
    if (moved !== 'moved') return { kind: 'blocked', reason: moved }
  }
  return { kind: 'blocked', reason: `${defaultBranch} kept moving; try Revert again in a moment.` }
}

/**
 * A lander checkout this repository kept elsewhere, such as on the home disk before the lander moved beside the
 * project: it holds a full install, so it goes once the new one exists. Only folders named like a lander's are touched.
 */
export async function removeMovedLanders(root: string, workdir: string): Promise<void> {
  const listed = await git(root, ['worktree', 'list', '--porcelain']).catch(() => '')
  const name = basename(workdir)
  const kept = realPath(workdir)
  for (const line of listed.split('\n')) {
    if (!line.startsWith('worktree ')) continue
    const path = line.slice('worktree '.length)
    if (path === workdir || realPath(path) === kept || basename(path) !== name || basename(dirname(path)) !== 'landers')
      continue
    await git(root, ['worktree', 'remove', '--force', '--', path]).catch(() => {})
  }
}

function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/** Puts the lander's worktree at `oid`, detached and clean; ignored files such as installed packages stay. */
async function checkoutDetached(root: string, workdir: string, oid: string): Promise<void> {
  if (!existsSync(join(workdir, '.git'))) {
    await mkdir(dirname(workdir), { recursive: true })
    await git(root, ['worktree', 'prune']).catch(() => {})
    await git(root, ['worktree', 'add', '--quiet', '--detach', workdir, oid])
    await removeMovedLanders(root, workdir)
    return
  }
  if (await operation(workdir)) await git(workdir, ['merge', '--abort']).catch(() => {})
  await git(workdir, ['reset', '--quiet', '--hard'])
  await git(workdir, ['checkout', '--quiet', '--detach', '--force', oid])
  await git(workdir, ['clean', '-fdq'])
}

/** A push that failed because the Git host could not be reached, not because it refused. */
export function unreachable(error: unknown): boolean {
  return (
    isConnectionError(error) ||
    /could not resolve host|unable to access|failed to connect|connection timed out|operation timed out|remote end hung up|early EOF|connection reset|network is unreachable/i.test(
      String(error),
    )
  )
}
