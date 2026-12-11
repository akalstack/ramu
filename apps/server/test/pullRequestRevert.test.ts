import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ForgeStatus, MergedPullRequest } from '@ramu/shared/types'
import { revertOutcomeText } from '@ramu/shared/pullRequestRevert'
import type { ForgeAdapter } from '../src/workspace/forge/adapter'
import { ForgeError } from '../src/workspace/forge/github'
import { revertPullRequest } from '../src/workspace/forge/revert'

let root: string, remote: string, cwd: string
const run = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' }).trim()
const write = (name: string, text: string) => writeFileSync(join(cwd, name), text)
const URL_7 = 'https://github.com/o/r/pull/7'

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-revert-'))
  remote = join(root, 'remote.git')
  cwd = join(root, 'checkout')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote])
  execFileSync('git', ['clone', '-q', remote, cwd], { stdio: 'ignore' })
  run(cwd, 'checkout', '-q', '-b', 'main')
  run(cwd, 'config', 'user.name', 't')
  run(cwd, 'config', 'user.email', 't@t')
  write('app.txt', 'one\ntwo\nthree\n')
  write('other.txt', 'other\n')
  run(cwd, 'add', '-A')
  run(cwd, 'commit', '-qm', 'base')
  run(cwd, 'push', '-q', '-u', 'origin', 'main')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** A hosting service that answers from the test: what merged, and the pull request it opens. */
function host(merged: MergedPullRequest, extra: Partial<ForgeAdapter> = {}) {
  const createPullRequest = vi.fn(
    async (_cwd: string, input: { title: string; base: string }) =>
      ({
        pullRequest: { url: 'https://github.com/o/r/pull/8', number: 8, title: input.title },
      }) as unknown as ForgeStatus,
  )
  const adapter = {
    id: 'github',
    mergedPullRequest: vi.fn(async () => merged),
    createPullRequest,
    ...extra,
  } as unknown as ForgeAdapter
  return { adapter, createPullRequest }
}
const merged = (mergeCommit: string, commitTitles: string[] = []): MergedPullRequest => ({
  number: 7,
  title: 'Add four',
  url: URL_7,
  baseBranch: 'main',
  mergeCommit,
  commitTitles,
})
const remoteFile = (branch: string, path: string) => run(remote, 'show', `${branch}:${path}`)

describe('reverting a merged pull request', () => {
  it('reverts a merge commit against its first parent, pushes a branch and opens the pull request', async () => {
    run(cwd, 'checkout', '-q', '-b', 'feature')
    write('app.txt', 'one\ntwo\nthree\nfour\n')
    run(cwd, 'commit', '-qam', 'Add four')
    run(cwd, 'checkout', '-q', 'main')
    run(cwd, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #7', 'feature')
    run(cwd, 'push', '-q', 'origin', 'main')
    const { adapter, createPullRequest } = host(merged(run(cwd, 'rev-parse', 'HEAD')))

    const outcome = await revertPullRequest(cwd, URL_7, adapter)

    expect(outcome).toEqual({
      kind: 'opened',
      url: 'https://github.com/o/r/pull/8',
      number: 8,
      title: 'Revert “Add four”',
      branch: 'revert-7',
      native: false,
    })
    expect(remoteFile('revert-7', 'app.txt')).toBe('one\ntwo\nthree')
    expect(run(remote, 'log', '-1', '--format=%B', 'revert-7')).toContain(`Reverts ${URL_7}`)
    expect(createPullRequest.mock.calls[0]![1]).toMatchObject({
      title: 'Revert “Add four”',
      base: 'main',
      draft: false,
    })
    // Nothing is left behind in the person's checkout: no branch, no worktree, and their branch is untouched.
    expect(run(cwd, 'branch', '--list', 'revert-7')).toBe('')
    expect(run(cwd, 'worktree', 'list').split('\n')).toHaveLength(1)
    expect(run(cwd, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main')
  })

  it('reverts a squashed commit, and names the next free branch when revert-7 is taken', async () => {
    write('app.txt', 'one\ntwo\nthree\nfour\n')
    run(cwd, 'commit', '-qam', 'Add four (#7)')
    run(cwd, 'push', '-q', 'origin', 'main')
    run(cwd, 'push', '-q', 'origin', 'main:refs/heads/revert-7')
    const { adapter } = host(merged(run(cwd, 'rev-parse', 'HEAD')))

    const outcome = await revertPullRequest(cwd, URL_7, adapter)

    expect(outcome).toMatchObject({ kind: 'opened', branch: 'revert-7-2' })
    expect(remoteFile('revert-7-2', 'app.txt')).toBe('one\ntwo\nthree')
  })

  it('reverts every commit of a rebase merge as one commit', async () => {
    write('app.txt', 'one\ntwo\nthree\nfour\n')
    run(cwd, 'commit', '-qam', 'Add four')
    write('other.txt', 'other\nmore\n')
    run(cwd, 'commit', '-qam', 'Add more')
    run(cwd, 'push', '-q', 'origin', 'main')
    const { adapter } = host(merged(run(cwd, 'rev-parse', 'HEAD'), ['Add four', 'Add more']))

    await revertPullRequest(cwd, URL_7, adapter)

    expect(remoteFile('revert-7', 'app.txt')).toBe('one\ntwo\nthree')
    expect(remoteFile('revert-7', 'other.txt')).toBe('other')
    expect(run(remote, 'rev-list', '--count', 'main..revert-7')).toBe('1')
  })

  it('hands a revert that conflicts with later work to a thread, keeping its branch at the base', async () => {
    write('app.txt', 'one\ntwo\nthree\nfour\n')
    run(cwd, 'commit', '-qam', 'Add four (#7)')
    const sha = run(cwd, 'rev-parse', 'HEAD')
    write('app.txt', 'one\ntwo\nthree\nfour, changed later\n')
    run(cwd, 'commit', '-qam', 'Change four')
    run(cwd, 'push', '-q', 'origin', 'main')
    const { adapter, createPullRequest } = host(merged(sha))

    const outcome = await revertPullRequest(cwd, URL_7, adapter)

    expect(outcome).toMatchObject({ kind: 'conflicts', branch: 'revert-7', base: 'main', files: ['app.txt'] })
    expect(outcome.kind === 'conflicts' && outcome.prompt).toContain(`git revert --no-commit ${sha}`)
    expect(outcome.kind === 'conflicts' && outcome.prompt).toContain('- app.txt')
    expect(run(cwd, 'rev-parse', 'revert-7')).toBe(run(cwd, 'rev-parse', 'origin/main'))
    expect(run(cwd, 'worktree', 'list').split('\n')).toHaveLength(1)
    expect(createPullRequest).not.toHaveBeenCalled()
    expect(revertOutcomeText({ kind: 'conflicts', title: '', branch: '', base: '', files: ['app.txt'] })[1]).toEqual({
      '0': 'app.txt',
    })
  })

  it('names the missing permission when the remote refuses the push', async () => {
    write('app.txt', 'one\ntwo\nthree\nfour\n')
    run(cwd, 'commit', '-qam', 'Add four (#7)')
    run(cwd, 'push', '-q', 'origin', 'main')
    const hook = join(remote, 'hooks', 'pre-receive')
    writeFileSync(hook, '#!/bin/sh\necho "Permission to o/r.git denied to someone." >&2\nexit 1\n')
    chmodSync(hook, 0o755)
    const { adapter, createPullRequest } = host(merged(run(cwd, 'rev-parse', 'HEAD')))

    const outcome = await revertPullRequest(cwd, URL_7, adapter)

    expect(outcome).toMatchObject({ kind: 'missing-permission', problem: { host: 'github', what: 'push' } })
    expect(createPullRequest).not.toHaveBeenCalled()
    expect(run(cwd, 'branch', '--list', 'revert-7')).toBe('')
  })

  it('names the missing permission when the service refuses to open the pull request', async () => {
    write('app.txt', 'one\ntwo\nthree\nfour\n')
    run(cwd, 'commit', '-qam', 'Add four (#7)')
    run(cwd, 'push', '-q', 'origin', 'main')
    const { adapter } = host(merged(run(cwd, 'rev-parse', 'HEAD')), {
      createPullRequest: vi.fn(async () => {
        throw new ForgeError('This account does not have permission for that.', null, 403)
      }),
    })

    expect(await revertPullRequest(cwd, URL_7, adapter)).toMatchObject({
      kind: 'missing-permission',
      problem: { host: 'github', what: 'write-pull-requests' },
    })
  })

  it('uses the service’s own revert where it has one, and the local one when it cannot apply it', async () => {
    write('app.txt', 'one\ntwo\nthree\nfour\n')
    run(cwd, 'commit', '-qam', 'Add four (!7)')
    run(cwd, 'push', '-q', 'origin', 'main')
    const sha = run(cwd, 'rev-parse', 'HEAD')
    const nativeRevert = vi.fn(async (_cwd: string, _merged: MergedPullRequest, _input: { branch: string }) => ({
      url: 'https://gitlab.com/g/p/-/merge_requests/9',
      number: 9,
    }))
    const gitlab = host(merged(sha), { id: 'gitlab', nativeRevert } as Partial<ForgeAdapter>)

    expect(await revertPullRequest(cwd, URL_7, gitlab.adapter)).toMatchObject({
      kind: 'opened',
      number: 9,
      native: true,
    })
    expect(nativeRevert.mock.calls[0]![2]).toMatchObject({ branch: 'revert-7', title: 'Revert “Add four”' })
    expect(gitlab.createPullRequest).not.toHaveBeenCalled()
    expect(existsSync(join(remote, 'refs', 'heads', 'revert-7'))).toBe(false)

    const declined = host(merged(sha), { id: 'gitlab', nativeRevert: vi.fn(async () => null) } as Partial<ForgeAdapter>)
    expect(await revertPullRequest(cwd, URL_7, declined.adapter)).toMatchObject({ kind: 'opened', native: false })
    expect(remoteFile('revert-7', 'app.txt')).toBe('one\ntwo\nthree')
  })

  it('refuses a pull request that is not merged, and one whose changes are already gone', async () => {
    const notMerged = host(merged('x'), {
      mergedPullRequest: vi.fn(async () => {
        throw new Error('This pull request is not merged, so there is nothing to revert.')
      }),
    })
    await expect(revertPullRequest(cwd, URL_7, notMerged.adapter)).rejects.toThrow('not merged')

    write('app.txt', 'one\ntwo\nthree\nfour\n')
    run(cwd, 'commit', '-qam', 'Add four (#7)')
    const sha = run(cwd, 'rev-parse', 'HEAD')
    run(cwd, 'revert', '--no-edit', sha)
    run(cwd, 'push', '-q', 'origin', 'main')
    // Reverting a revert's original again finds nothing left once main already undid it.
    const again = host(merged(sha))
    const outcome = await revertPullRequest(cwd, URL_7, again.adapter).catch((error: Error) => error)
    expect(outcome instanceof Error ? outcome.message : outcome.kind).toMatch(/nothing to revert/)
    expect(readFileSync(join(cwd, 'app.txt'), 'utf8')).toBe('one\ntwo\nthree\n')
  })
})
