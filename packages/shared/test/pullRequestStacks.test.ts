import { describe, expect, it } from 'vitest'
import {
  activeStackLayer,
  pullRequestStack,
  stackMergeable,
  stackNeedsRebase,
  stackOperationText,
  stackPlaces,
  stackRebaseText,
} from '../src/pullRequestStacks'
import type { PullRequestSummary } from '../src/types'

const pr = (
  number: number,
  head: string,
  base: string,
  extra: Partial<PullRequestSummary> = {},
): PullRequestSummary => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  state: 'open',
  draft: false,
  baseBranch: base,
  headBranch: head,
  author: 'me',
  fork: false,
  reviewDecision: null,
  checks: 'success',
  mergeable: 'clean',
  openThreads: 0,
  requestedReviewers: [],
  group: 'mine',
  updatedAt: number,
  ...extra,
})
const url = (number: number) => `https://github.com/o/r/pull/${number}`
const numbers = (rows: { number: number }[]) => rows.map((row) => row.number)

describe('pullRequestStack', () => {
  const chain = [pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'b'), pr(4, 'd', 'c'), pr(9, 'x', 'main')]

  it('builds the chain bottom first from any layer', () => {
    for (const number of [1, 2, 3, 4]) {
      const stack = pullRequestStack(chain, url(number), 'main')!
      expect(numbers(stack.layers)).toEqual([1, 2, 3, 4])
      expect(stack.current).toBe(number - 1)
      expect(stack.missing).toBeNull()
    }
  })

  it('leaves a pull request with nothing under or over it out', () => {
    expect(pullRequestStack(chain, url(9), 'main')).toBeNull()
    expect(stackPlaces(chain, 'main').has(url(9))).toBe(false)
  })

  it('gives each open member its place for the list', () => {
    const places = stackPlaces(chain, 'main')
    expect(places.get(url(2))).toEqual({ position: 2, total: 4 })
    expect(places.get(url(4))).toEqual({ position: 4, total: 4 })
  })

  it('keeps a merged lower layer the open ones still sit on, and stops under it', () => {
    const rows = [pr(1, 'a', 'main', { state: 'merged' }), pr(2, 'b', 'a'), pr(3, 'c', 'b'), pr(0, 'main', 'old')]
    const stack = pullRequestStack(rows, url(3), 'main')!
    expect(numbers(stack.layers)).toEqual([1, 2, 3])
    expect(stackNeedsRebase(stack)).toBe(true)
    expect(stackMergeable(stack)).toBe(false)
  })

  it('prefers the open pull request when a branch name was reused', () => {
    const rows = [pr(1, 'a', 'main', { state: 'closed', updatedAt: 99 }), pr(5, 'a', 'main'), pr(6, 'b', 'a')]
    expect(numbers(pullRequestStack(rows, url(6), 'main')!.layers)).toEqual([5, 6])
  })

  it('never stacks on a fork, whose branch lives in the fork', () => {
    const rows = [pr(1, 'a', 'main', { fork: true }), pr(2, 'b', 'a')]
    expect(pullRequestStack(rows, url(2), 'main')).toBeNull()
  })

  it('names a missing middle the bottom still targets', () => {
    const rows = [pr(3, 'c', 'b'), pr(4, 'd', 'c')]
    const stack = pullRequestStack(rows, url(4), 'main')!
    expect(numbers(stack.layers)).toEqual([3, 4])
    expect(stack.missing).toBe('b')
    expect(stackMergeable(stack)).toBe(false)
  })

  it('does not treat a release pull request from the trunk as a layer', () => {
    const rows = [pr(1, 'main', 'production'), pr(2, 'b', 'main')]
    expect(pullRequestStack(rows, url(2), 'main')).toBeNull()
    expect(pullRequestStack(rows, url(2))).toBeNull()
  })

  it('follows one line upward and counts a split above', () => {
    const rows = [pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'b'), pr(4, 'c2', 'b')]
    const stack = pullRequestStack(rows, url(1), 'main')!
    expect(numbers(stack.layers)).toEqual([1, 2])
    expect(stack.branchesAbove).toBe(2)
    expect(numbers(pullRequestStack(rows, url(4), 'main')!.layers)).toEqual([1, 2, 4])
  })

  it('survives a cycle of branch names', () => {
    const rows = [pr(1, 'a', 'b'), pr(2, 'b', 'a')]
    expect(numbers(pullRequestStack(rows, url(1))!.layers)).toEqual([2, 1])
  })

  it('needs a rebase when the host found a stale layer, and merges only non-draft open layers', () => {
    const stack = pullRequestStack(chain, url(1), 'main')!
    expect(stackNeedsRebase(stack)).toBe(false)
    expect(stackNeedsRebase(stack, [3])).toBe(true)
    expect(stackMergeable(stack)).toBe(true)
    const drafted = pullRequestStack([pr(1, 'a', 'main'), pr(2, 'b', 'a', { draft: true })], url(1), 'main')!
    expect(stackMergeable(drafted)).toBe(false)
  })
})

describe('stack operation text', () => {
  it('names the moving layer only while running', () => {
    const operation = {
      kind: 'merge' as const,
      state: 'running' as const,
      layers: [
        { number: 1, url: url(1), step: 'done' as const },
        { number: 2, url: url(2), step: 'checks' as const },
      ],
      startedAt: 1,
    }
    expect(activeStackLayer(operation)).toBe(2)
    expect(stackOperationText(operation)).toBeNull()
    expect(activeStackLayer({ ...operation, state: 'done' })).toBeNull()
    expect(stackOperationText({ ...operation, state: 'done' })).toEqual([
      'Merged {0} pull requests of the stack.',
      { '0': '1' },
    ])
  })

  it('says how a rebase went', () => {
    expect(stackRebaseText({ kind: 'rebased', rebased: [], current: [1, 2] })[0]).toBe(
      'Every layer is already on the one below.',
    )
    expect(
      stackRebaseText({ kind: 'conflicts', number: 3, branch: 'c', files: ['x'], rebased: [2], taskId: 't' }),
    ).toEqual([
      '#{0} conflicts with the layer below in {1} files. A new thread resolves them; then rebase the stack again.',
      { '0': '3', '1': '1' },
    ])
  })
})
