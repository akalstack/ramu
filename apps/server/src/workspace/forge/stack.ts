// Stacked pull requests on any hosting service: which layers a rebase would move, rebasing every open layer onto the
// one below in a throwaway worktree, and merging the stack bottom-up through the service's own merge.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scopeFor } from '@ramu/shared/forgeScopes'
import { stackRebasePrompt } from '@ramu/shared/pullRequestStacks'
import type {
  ForgeProblem,
  MergeMethod,
  PullRequestStack,
  PullRequestStackLayer,
  PullRequestStackOperation,
  PullRequestStackRebase,
  PullRequestStackStep,
} from '@ramu/shared/types'
import { GitError, git, publishRemote } from '../git'
import type { ForgeAdapter } from './adapter'
import { forgeProblem } from './problems'
import { PUSH_REFUSED } from './revert'

type MissingPermission = Extract<ForgeProblem, { kind: 'missing-permission' }>

/** What a rebase that conflicts hands to the thread that resolves it. */
export type StackRebaseOutcome =
  | Exclude<PullRequestStackRebase, { kind: 'conflicts' }>
  | (Extract<PullRequestStackRebase, { kind: 'conflicts' }> & { prompt: string })

/** Told each time a layer moves to another step, so the strip shows it in place. */
export type StackProgress = (number: number, step: PullRequestStackStep) => void

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

async function remoteOf(cwd: string): Promise<string> {
  const { remote } = await publishRemote(cwd, null)
  if (!remote) throw new Error('This repository has no remote to push the stack to.')
  return remote
}

/** Fetches each branch that still exists on the remote; a deleted one (a merged layer's) is left out. */
async function fetchBranches(cwd: string, remote: string, branches: readonly string[]): Promise<Set<string>> {
  const fetched = new Set<string>()
  // One at a time: a branch the remote no longer has would fail a fetch of all of them together.
  for (const branch of new Set(branches)) {
    const ok = await git(cwd, [
      'fetch',
      '--quiet',
      '--no-tags',
      remote,
      `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`,
    ]).then(
      () => true,
      () => false,
    )
    if (ok) fetched.add(branch)
  }
  return fetched
}

const oidOf = async (cwd: string, ref: string) =>
  (await git(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).catch(() => '')).trim() || null

const isAncestor = (cwd: string, ancestor: string, of: string) =>
  git(cwd, ['merge-base', '--is-ancestor', ancestor, of]).then(
    () => true,
    () => false,
  )

/** The commit a merged or closed layer's branch was at, which the layer above it was built on. */
async function lastHeadOf(cwd: string, remote: string, layer: PullRequestStackLayer): Promise<string | null> {
  const tracked = await oidOf(cwd, `refs/remotes/${remote}/${layer.headBranch}`)
  if (tracked && layer.state === 'open') return tracked
  if (layer.headCommit) {
    if (await oidOf(cwd, layer.headCommit)) return layer.headCommit
    // A deleted branch's last commit is still fetched by its id where the service allows it.
    await git(cwd, ['fetch', '--quiet', '--no-tags', remote, layer.headCommit]).catch(() => {})
    if (await oidOf(cwd, layer.headCommit)) return layer.headCommit
  }
  return tracked
}

/**
 * The open layers whose branch does not contain the layer below as it is on the remote now, or that sit on a merged or
 * closed layer: what Rebase stack would move. Fetches the stack's branches.
 */
export async function staleLayers(cwd: string, stack: PullRequestStack): Promise<number[]> {
  const remote = await remoteOf(cwd)
  await fetchBranches(
    cwd,
    remote,
    stack.layers.filter((layer) => !layer.fork).map((layer) => layer.headBranch),
  )
  const stale: number[] = []
  for (const [index, layer] of stack.layers.entries()) {
    const below = stack.layers[index - 1]
    if (layer.state !== 'open' || layer.fork || !below) continue
    if (below.state !== 'open') {
      stale.push(layer.number)
      continue
    }
    const [head, base] = await Promise.all([
      oidOf(cwd, `refs/remotes/${remote}/${layer.headBranch}`),
      oidOf(cwd, `refs/remotes/${remote}/${below.headBranch}`),
    ])
    if (head && base && !(await isAncestor(cwd, base, head))) stale.push(layer.number)
  }
  return stale
}

/**
 * Rebases each open layer of `stack` onto the layer below, bottom-up, in a throwaway worktree, and force-pushes each
 * with a lease on the commit it was read at, so a push someone made meanwhile is never overwritten. A layer on a
 * merged or closed one moves onto that layer's base and is retargeted there. The bottom open layer, with no pull
 * request under it, stays where it is. The first layer that conflicts stops the run with its files and the prompt for
 * a thread to finish it; layers above it are left as they were.
 */
export async function rebaseStack(
  cwd: string,
  stack: PullRequestStack,
  adapter: ForgeAdapter,
  progress: StackProgress = () => {},
): Promise<StackRebaseOutcome> {
  let pushing = false
  try {
    const remote = await remoteOf(cwd)
    const fetched = await fetchBranches(cwd, remote, [
      ...stack.layers.filter((layer) => !layer.fork).map((layer) => layer.headBranch),
      ...stack.layers.map((layer) => layer.baseBranch),
    ])
    const tracked = (branch: string) => `refs/remotes/${remote}/${branch}`
    // Where each layer's branch was before this run, and where it is after.
    const before = new Map<number, string | null>()
    const after = new Map<number, string>()
    for (const layer of stack.layers) before.set(layer.number, layer.fork ? null : await lastHeadOf(cwd, remote, layer))
    const rebased: number[] = []
    const current: number[] = []
    const dir = await mkdtemp(join(tmpdir(), 'ramu-stack-'))
    const first = stack.layers.map((layer) => before.get(layer.number)).find(Boolean)
    if (!first) throw new Error('None of this stack’s branches could be read from the remote.')
    await git(cwd, ['worktree', 'add', '--quiet', '--detach', dir, first])
    try {
      for (const [index, layer] of stack.layers.entries()) {
        if (layer.state !== 'open') continue
        const below = stack.layers[index - 1]
        const head = before.get(layer.number)
        if (layer.fork || !head || !fetched.has(layer.headBranch)) {
          // A fork's branch cannot be pushed to from here; nothing above it can be built on it either.
          if (layer.fork) break
          throw new Error(`#${layer.number}’s branch ${layer.headBranch} is no longer on the remote.`)
        }
        if (!below) {
          after.set(layer.number, head)
          current.push(layer.number)
          progress(layer.number, 'up-to-date')
          continue
        }
        progress(layer.number, 'running')
        const landed = below.state !== 'open'
        const newBase = landed ? below.baseBranch : below.headBranch
        const onto = landed
          ? await oidOf(cwd, tracked(below.baseBranch))
          : (after.get(below.number) ?? (await oidOf(cwd, tracked(below.headBranch))))
        if (!onto) throw new Error(`The branch ${newBase} under #${layer.number} could not be read.`)
        const oldBelow = before.get(below.number)
        // The commits this layer was built on: the layer below as it was. Where that is unknown, the point it left it.
        const upstream =
          oldBelow && (await isAncestor(cwd, oldBelow, head))
            ? oldBelow
            : (await git(cwd, ['merge-base', onto, head])).trim()
        const moved = after.has(below.number) && after.get(below.number) !== oldBelow
        let newHead = head
        if (moved || landed || !(await isAncestor(cwd, onto, head))) {
          await git(dir, ['checkout', '--quiet', '--detach', head])
          try {
            await git(dir, ['rebase', '--quiet', '--no-verify', '--onto', onto, upstream])
          } catch (error) {
            const files = lines(await git(dir, ['diff', '--name-only', '--diff-filter=U']).catch(() => ''))
            await git(dir, ['rebase', '--abort']).catch(() => {})
            if (!files.length) throw error
            progress(layer.number, 'conflicts')
            return {
              kind: 'conflicts',
              number: layer.number,
              branch: layer.headBranch,
              files,
              rebased,
              prompt: stackRebasePrompt({ layer, onto: `${remote}/${newBase}`, upstream, files }),
            }
          }
          newHead = (await git(dir, ['rev-parse', 'HEAD'])).trim()
        }
        if (newHead !== head) {
          pushing = true
          await git(cwd, [
            'push',
            '--quiet',
            '--no-verify',
            `--force-with-lease=refs/heads/${layer.headBranch}:${head}`,
            remote,
            `${newHead}:refs/heads/${layer.headBranch}`,
          ])
          pushing = false
          rebased.push(layer.number)
        } else current.push(layer.number)
        // A layer whose base was merged now targets what it merged into.
        if (landed && layer.baseBranch !== newBase) await adapter.updatePullRequest(cwd, layer.url, { base: newBase })
        after.set(layer.number, newHead)
        progress(layer.number, newHead !== head ? 'done' : 'up-to-date')
      }
    } finally {
      await git(cwd, ['worktree', 'remove', '--force', dir]).catch(() => {})
      await rm(dir, { recursive: true, force: true }).catch(() => {})
      await git(cwd, ['worktree', 'prune']).catch(() => {})
    }
    return { kind: 'rebased', rebased, current }
  } catch (error) {
    const problem = permissionProblem(adapter, error, pushing)
    if (problem) return { kind: 'missing-permission', problem }
    throw error
  }
}

function permissionProblem(adapter: ForgeAdapter, error: unknown, pushing: boolean): MissingPermission | null {
  if (pushing && error instanceof GitError && PUSH_REFUSED.test(error.stderr))
    return { kind: 'missing-permission', host: adapter.id, scope: scopeFor(adapter.id, 'push'), what: 'push' }
  const problem = forgeProblem(adapter.id, 'write-pull-requests', error)
  return problem.kind === 'missing-permission' ? problem : null
}

/** How merging a stack ended: every open layer merged, or the layer it stopped at and why. */
export type StackMergeOutcome =
  | { kind: 'merged'; merged: number[] }
  | {
      kind: 'stopped'
      number: number
      merged: number[]
      reason?: { text: string; values: Record<string, string> }
      problem?: MissingPermission
    }

export interface StackMergeOptions {
  /** The method to merge each layer with, where the repository allows it; its first allowed one otherwise. */
  method?: MergeMethod | null
  /** How often a layer's checks are read again while they run. */
  pollMs?: number
  /** How long one layer may wait for its checks or the merge queue before the run stops. */
  layerTimeoutMs?: number
  /** How long a layer may show no checks at all after its retarget before it counts as having none. */
  settleMs?: number
  signal?: AbortSignal
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })

/**
 * Merges the open layers of `stack` bottom-up. Each layer above the first is retargeted to the branch the stack lands
 * on once the one below merged, then waits for its checks (the service's required checks block it through its own
 * merge options) and merges, joining the merge queue where the branch has one and waiting for the queue to merge it.
 * Stops at the first layer that fails, is closed or would need more than checks, naming it.
 */
export async function mergeStack(
  cwd: string,
  stack: PullRequestStack,
  adapter: ForgeAdapter,
  progress: StackProgress = () => {},
  options: StackMergeOptions = {},
): Promise<StackMergeOutcome> {
  const pollMs = options.pollMs ?? 15_000
  const layerTimeoutMs = options.layerTimeoutMs ?? 60 * 60_000
  const settleMs = options.settleMs ?? 2 * 60_000
  const layers = stack.layers.filter((layer) => layer.state === 'open')
  const landing = layers[0]?.baseBranch
  const merged: number[] = []
  const stop = (layer: PullRequestStackLayer, text: string, values: Record<string, string> = {}) => {
    progress(layer.number, 'failed')
    return {
      kind: 'stopped' as const,
      number: layer.number,
      merged,
      reason: { text, values: { '0': String(layer.number), ...values } },
    }
  }
  for (const [index, layer] of layers.entries()) {
    progress(layer.number, 'running')
    try {
      if (index > 0 && landing && layer.baseBranch !== landing)
        await adapter.updatePullRequest(cwd, layer.url, { base: landing })
      const started = Date.now()
      let queuedAt: number | null = null
      for (;;) {
        if (options.signal?.aborted) return stop(layer, 'Stopped before #{0} merged.')
        if (Date.now() - started > layerTimeoutMs)
          return stop(layer, 'Stopped waiting for #{0} after {1} minutes.', {
            '1': String(Math.round(layerTimeoutMs / 60_000)),
          })
        const pr = (await adapter.pullRequestStatus(cwd, layer.url)).pullRequest
        if (!pr) return stop(layer, '#{0} could not be read.')
        if (pr.state === 'merged') break
        if (pr.state === 'closed') return stop(layer, '#{0} was closed.')
        if (queuedAt !== null) {
          const removal = await adapter.mergeQueueRemoval?.(cwd, layer.url).catch(() => null)
          if (removal && removal.at >= queuedAt) return stop(layer, '#{0} was taken out of the merge queue.')
          await sleep(pollMs, options.signal)
          continue
        }
        const checks = pr.checks.filter((check) => check.state !== 'skipped')
        if (checks.some((check) => check.state === 'failure')) return stop(layer, 'Checks failed on #{0}.')
        if (pr.mergeable === 'conflicts')
          return stop(layer, '#{0} conflicts with {1}. Rebase the stack first.', { '1': landing ?? '' })
        const settling = !checks.length && Date.now() - started < settleMs
        if (checks.some((check) => check.state === 'pending') || pr.mergeable === 'unknown' || settling) {
          progress(layer.number, 'checks')
          await sleep(pollMs, options.signal)
          continue
        }
        const merge = await adapter.mergeOptions(cwd, layer.url)
        const method =
          options.method && merge.methods.includes(options.method) ? options.method : (merge.methods[0] ?? 'merge')
        if (merge.queue) {
          // The queue runs the required checks itself and merges in its turn, with the method it is set to.
          await adapter.pullRequestAction(cwd, layer.url, { kind: 'merge', method, deleteBranch: false })
          queuedAt = Date.now()
          progress(layer.number, 'queued')
          continue
        }
        if (merge.blockers.length) return stop(layer, '#{0} can’t be merged yet: {1}', { '1': merge.blockers[0]! })
        progress(layer.number, 'running')
        // The branch stays: deleting it here would close the layer above before it is retargeted.
        await adapter.pullRequestAction(cwd, layer.url, { kind: 'merge', method, deleteBranch: false })
        break
      }
      merged.push(layer.number)
      progress(layer.number, 'done')
    } catch (error) {
      const problem = permissionProblem(adapter, error, false)
      progress(layer.number, 'failed')
      if (problem) return { kind: 'stopped', number: layer.number, merged, problem }
      // The caller words it, with secrets taken out, as the reason the run stopped at this layer.
      throw error
    }
  }
  return { kind: 'merged', merged }
}

/** How long a finished operation stays readable, so the strip and an agent can see how it ended. */
const KEPT_MS = 30 * 60_000

/** The stack rebases and merges running or lately run on this host, each readable from any of its layers. */
export class StackOperations {
  private readonly byLayer = new Map<string, PullRequestStackOperation>()

  private key(repoId: string, url: string) {
    return `${repoId}\n${url}`
  }

  /** The latest operation on any layer of a stack that has `url`, while it runs or was kept. */
  of(repoId: string, url: string): PullRequestStackOperation | null {
    const operation = this.byLayer.get(this.key(repoId, url)) ?? null
    if (operation?.finishedAt && Date.now() - operation.finishedAt > KEPT_MS) return null
    return operation
  }

  /** Starts recording one; refuses while another runs on any of its layers. */
  begin(repoId: string, kind: PullRequestStackOperation['kind'], stack: PullRequestStack) {
    const layers = stack.layers.filter((layer) => layer.state === 'open')
    for (const layer of stack.layers)
      if (this.of(repoId, layer.url)?.state === 'running')
        throw new Error('A rebase or merge is already running on this stack.')
    const operation: PullRequestStackOperation = {
      kind,
      state: 'running',
      layers: layers.map((layer) => ({ number: layer.number, url: layer.url, step: 'waiting' })),
      startedAt: Date.now(),
    }
    for (const layer of stack.layers) this.byLayer.set(this.key(repoId, layer.url), operation)
    const progress: StackProgress = (number, step) => {
      const entry = operation.layers.find((layer) => layer.number === number)
      if (entry) entry.step = step
    }
    const end = (state: 'done' | 'failed', extra: Partial<PullRequestStackOperation> = {}) => {
      Object.assign(operation, extra, { state, finishedAt: Date.now() })
    }
    return { operation, progress, end }
  }
}

/** The host's one record of stack operations, shared by the person's buttons and the agents' tools. */
export const stackOperations = new StackOperations()
