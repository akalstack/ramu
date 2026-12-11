import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ForgeCheck,
  MergeOptions,
  PullRequestAction,
  PullRequestInfo,
  PullRequestStack,
  PullRequestStackLayer,
  PullRequestStackStep,
} from '@ramu/shared/types'
import type { ForgeAdapter } from '../src/workspace/forge/adapter'
import { GithubApiError } from '../src/workspace/forge/githubApi'
import { StackOperations, mergeStack, rebaseStack, staleLayers } from '../src/workspace/forge/stack'

const url = (number: number) => `https://github.com/o/r/pull/${number}`
const layer = (number: number, head: string, base: string, extra: Partial<PullRequestStackLayer> = {}) => ({
  number,
  title: `Layer ${number}`,
  url: url(number),
  state: 'open' as const,
  draft: false,
  checks: 'success' as const,
  baseBranch: base,
  headBranch: head,
  fork: false,
  ...extra,
})
const stackOf = (...layers: PullRequestStackLayer[]): PullRequestStack => ({
  layers,
  current: 0,
  missing: null,
  branchesAbove: 0,
})

describe('rebasing a stack in real repositories', () => {
  let root: string, remote: string, cwd: string
  const run = (dir: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' }).trim()
  const write = (name: string, text: string) => writeFileSync(join(cwd, name), text)
  const commit = (name: string, text: string, message: string) => {
    write(name, text)
    run(cwd, 'add', name)
    run(cwd, 'commit', '-qm', message)
  }
  const remoteLog = (range: string) => run(remote, 'log', '--format=%s', range).split('\n').filter(Boolean)
  const tip = (branch: string) => run(remote, 'rev-parse', branch)
  const adapter = (extra: Partial<ForgeAdapter> = {}) =>
    ({ id: 'github', updatePullRequest: vi.fn(async () => {}), ...extra }) as unknown as ForgeAdapter & {
      updatePullRequest: ReturnType<typeof vi.fn>
    }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ramu-stack-'))
    remote = join(root, 'remote.git')
    cwd = join(root, 'checkout')
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote])
    execFileSync('git', ['clone', '-q', remote, cwd], { stdio: 'ignore' })
    run(cwd, 'checkout', '-q', '-b', 'main')
    run(cwd, 'config', 'user.name', 't')
    run(cwd, 'config', 'user.email', 't@t')
    commit('app.txt', 'app\n', 'base')
    // Three layers: a on main, b on a, c on b.
    run(cwd, 'checkout', '-q', '-b', 'a')
    commit('a.txt', 'a\n', 'A')
    run(cwd, 'checkout', '-q', '-b', 'b')
    commit('b.txt', 'one\ntwo\n', 'B')
    run(cwd, 'checkout', '-q', '-b', 'c')
    commit('c.txt', 'c\n', 'C')
    run(cwd, 'push', '-q', 'origin', 'main', 'a', 'b', 'c')
    run(cwd, 'checkout', '-q', 'main')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('carries every layer above a changed one onto it, pushing each with a lease', async () => {
    run(cwd, 'checkout', '-q', 'a')
    commit('a2.txt', 'more\n', 'A more')
    run(cwd, 'push', '-q', 'origin', 'a')
    run(cwd, 'checkout', '-q', 'main')
    const stack = stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a'), layer(3, 'c', 'b'))
    expect(await staleLayers(cwd, stack)).toEqual([2])
    const steps: [number, PullRequestStackStep][] = []

    const outcome = await rebaseStack(cwd, stack, adapter(), (number, step) => steps.push([number, step]))

    expect(outcome).toEqual({ kind: 'rebased', rebased: [2, 3], current: [1] })
    expect(remoteLog('main..c')).toEqual(['C', 'B', 'A more', 'A'])
    expect(run(remote, 'merge-base', '--is-ancestor', 'b', 'c') === '').toBe(true)
    expect(steps).toEqual([
      [1, 'up-to-date'],
      [2, 'running'],
      [2, 'done'],
      [3, 'running'],
      [3, 'done'],
    ])
    expect(await staleLayers(cwd, stack)).toEqual([])
    // The person's checkout keeps its branch and has no worktree left behind.
    expect(run(cwd, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main')
    expect(run(cwd, 'worktree', 'list').split('\n')).toHaveLength(1)
  })

  it('moves the layer on a squash-merged one onto its base without its commits, and retargets it', async () => {
    const oldA = tip('a')
    run(cwd, 'merge', '-q', '--squash', 'a')
    run(cwd, 'commit', '-qm', 'A (#1)')
    run(cwd, 'push', '-q', 'origin', 'main')
    run(cwd, 'push', '-q', 'origin', '--delete', 'a')
    const host = adapter()
    const stack = stackOf(
      layer(1, 'a', 'main', { state: 'merged', headCommit: oldA }),
      layer(2, 'b', 'a'),
      layer(3, 'c', 'b'),
    )

    const outcome = await rebaseStack(cwd, stack, host)

    expect(outcome).toEqual({ kind: 'rebased', rebased: [2, 3], current: [] })
    expect(remoteLog('main..b')).toEqual(['B'])
    expect(remoteLog('main..c')).toEqual(['C', 'B'])
    expect(host.updatePullRequest).toHaveBeenCalledTimes(1)
    expect(host.updatePullRequest).toHaveBeenCalledWith(cwd, url(2), { base: 'main' })
  })

  it('stops at the first layer that conflicts, names its files and leaves the layers above alone', async () => {
    run(cwd, 'checkout', '-q', 'a')
    commit('b.txt', 'other\nlines\n', 'A touches b')
    run(cwd, 'push', '-q', 'origin', 'a')
    run(cwd, 'checkout', '-q', 'main')
    const before = tip('c')
    const stack = stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a'), layer(3, 'c', 'b'))

    const outcome = await rebaseStack(cwd, stack, adapter())

    expect(outcome).toMatchObject({ kind: 'conflicts', number: 2, branch: 'b', files: ['b.txt'], rebased: [] })
    expect(outcome.kind === 'conflicts' && outcome.prompt).toContain('git rebase --onto origin/a')
    expect(tip('c')).toBe(before)
    expect(run(cwd, 'worktree', 'list').split('\n')).toHaveLength(1)
  })

  it('says nothing needed moving when every layer already sits on the one below', async () => {
    const before = tip('c')
    const outcome = await rebaseStack(
      cwd,
      stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a'), layer(3, 'c', 'b')),
      adapter(),
    )
    expect(outcome).toEqual({ kind: 'rebased', rebased: [], current: [1, 2, 3] })
    expect(tip('c')).toBe(before)
  })

  it('names the missing permission when the remote refuses the push', async () => {
    run(cwd, 'checkout', '-q', 'a')
    commit('a2.txt', 'more\n', 'A more')
    run(cwd, 'push', '-q', 'origin', 'a')
    run(cwd, 'checkout', '-q', 'main')
    const hook = join(remote, 'hooks', 'pre-receive')
    writeFileSync(hook, '#!/bin/sh\necho "Permission to o/r.git denied to someone." >&2\nexit 1\n')
    chmodSync(hook, 0o755)

    const outcome = await rebaseStack(cwd, stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a')), adapter())

    expect(outcome).toMatchObject({ kind: 'missing-permission', problem: { host: 'github', what: 'push' } })
  })
})

/** A hosting service the test drives: each pull request's state, base and checks, changed by what the run does. */
function service(
  layers: { number: number; checks?: ForgeCheck['state'][][]; queue?: boolean; blockers?: string[] }[],
  refuse?: Partial<Record<'merge' | 'retarget', Error>>,
) {
  const prs = new Map(
    layers.map((entry) => [
      url(entry.number),
      { ...entry, state: 'open' as PullRequestInfo['state'], base: '', reads: 0, queued: false },
    ]),
  )
  const calls: string[] = []
  const adapter = {
    id: 'github',
    updatePullRequest: vi.fn(async (_cwd: string, target: string, update: { base?: string }) => {
      if (refuse?.retarget) throw refuse.retarget
      calls.push(`retarget ${target.split('/').pop()} ${update.base}`)
      prs.get(target)!.base = update.base ?? ''
    }),
    pullRequestStatus: vi.fn(async (_cwd: string, target: string) => {
      const pr = prs.get(target)!
      const sequence = pr.checks ?? [['success']]
      const states = sequence[Math.min(pr.reads++, sequence.length - 1)]!
      // A queued pull request merges on the read after it joined the queue.
      if (pr.queued) pr.state = 'merged'
      return {
        availability: 'ready',
        pullRequest: {
          state: pr.state,
          mergeable: 'clean',
          checks: states.map((state, index) => ({ name: `check ${index}`, state, url: null })),
        },
      }
    }),
    mergeOptions: vi.fn(async (_cwd: string, target: string): Promise<MergeOptions> => ({
      methods: ['squash', 'merge'],
      blockers: prs.get(target)!.blockers ?? [],
      canDeleteBranch: true,
      ...(prs.get(target)!.queue ? { queue: true, methods: [] } : {}),
    })),
    pullRequestAction: vi.fn(async (_cwd: string, target: string, action: PullRequestAction) => {
      if (refuse?.merge) throw refuse.merge
      const pr = prs.get(target)!
      calls.push(`merge ${target.split('/').pop()} ${action.kind === 'merge' ? action.method : ''}`)
      if (pr.queue) pr.queued = true
      else pr.state = 'merged'
    }),
    mergeQueueRemoval: vi.fn(async () => null),
  } as unknown as ForgeAdapter
  return { adapter, calls }
}

describe('merging a stack', () => {
  const three = stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a'), layer(3, 'c', 'b'))
  const fast = { pollMs: 0, settleMs: 0 }

  it('merges bottom-up, retargeting each layer to the trunk once the one below merged and waiting for its checks', async () => {
    const { adapter, calls } = service([
      { number: 1 },
      { number: 2, checks: [['pending'], ['pending', 'success'], ['success', 'success']] },
      { number: 3 },
    ])
    const steps: string[] = []

    const outcome = await mergeStack(cwd(), three, adapter, (number, step) => steps.push(`${number} ${step}`), {
      ...fast,
      method: 'merge',
    })

    expect(outcome).toEqual({ kind: 'merged', merged: [1, 2, 3] })
    expect(calls).toEqual(['merge 1 merge', 'retarget 2 main', 'merge 2 merge', 'retarget 3 main', 'merge 3 merge'])
    expect(steps).toContain('2 checks')
    expect(steps.at(-1)).toBe('3 done')
  })

  it('stops at the first layer whose checks fail and merges nothing above it', async () => {
    const { adapter, calls } = service([
      { number: 1 },
      { number: 2, checks: [['pending'], ['failure']] },
      { number: 3 },
    ])

    const outcome = await mergeStack(cwd(), three, adapter, () => {}, fast)

    expect(outcome).toMatchObject({
      kind: 'stopped',
      number: 2,
      merged: [1],
      reason: { text: 'Checks failed on #{0}.', values: { '0': '2' } },
    })
    expect(calls).toEqual(['merge 1 squash', 'retarget 2 main'])
  })

  it('names what the service still requires instead of merging', async () => {
    const { adapter } = service([{ number: 1, blockers: ['It needs an approving review.'] }, { number: 2 }])

    const outcome = await mergeStack(cwd(), stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a')), adapter, () => {}, fast)

    expect(outcome).toMatchObject({
      kind: 'stopped',
      number: 1,
      merged: [],
      reason: { text: '#{0} can’t be merged yet: {1}', values: { '0': '1', '1': 'It needs an approving review.' } },
    })
  })

  it('joins the merge queue where the branch has one and waits for the queue to merge it', async () => {
    const { adapter, calls } = service([
      { number: 1, queue: true },
      { number: 2, queue: true },
    ])
    const steps: string[] = []

    const outcome = await mergeStack(
      cwd(),
      stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a')),
      adapter,
      (number, step) => steps.push(`${number} ${step}`),
      fast,
    )

    expect(outcome).toEqual({ kind: 'merged', merged: [1, 2] })
    expect(steps).toContain('1 queued')
    expect(calls).toEqual(['merge 1 merge', 'retarget 2 main', 'merge 2 merge'])
  })

  it('names the missing permission when the service refuses the merge', async () => {
    const { adapter } = service([{ number: 1 }, { number: 2 }], {
      merge: new GithubApiError('Resource not accessible by personal access token', 403),
    })

    const outcome = await mergeStack(cwd(), stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a')), adapter, () => {}, fast)

    expect(outcome).toMatchObject({
      kind: 'stopped',
      number: 1,
      problem: { kind: 'missing-permission', host: 'github', what: 'write-pull-requests' },
    })
  })
})

describe('stack operations', () => {
  it('reads one operation from every layer and refuses a second while it runs', () => {
    const operations = new StackOperations()
    const stack = stackOf(layer(1, 'a', 'main'), layer(2, 'b', 'a'))
    const { operation, progress, end } = operations.begin('repo', 'merge', stack)
    progress(2, 'checks')
    expect(operations.of('repo', url(1))).toBe(operation)
    expect(operation.layers.map((entry) => entry.step)).toEqual(['waiting', 'checks'])
    expect(() => operations.begin('repo', 'rebase', stack)).toThrow('already running')
    end('done')
    expect(operations.of('repo', url(2))?.state).toBe('done')
    expect(() => operations.begin('repo', 'rebase', stack)).not.toThrow()
  })
})

/** Merging goes through the service alone; the checkout it is given is only passed along. */
const cwd = () => '/nowhere'
