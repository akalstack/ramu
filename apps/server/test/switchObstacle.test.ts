import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { git, switchObstacle } from '../src/workspace/git'

let root: string, repo: string

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'ramu-switch-'))
  repo = join(root, 'repo')
  await git(root, ['init', '-b', 'main', repo])
  await git(repo, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-m', 'first'])
  await git(repo, ['branch', 'free'])
  await git(repo, ['worktree', 'add', '-b', 'taken', join(root, 'other')])
})
afterAll(() => rm(root, { recursive: true, force: true }))

it('allows a switch only when nothing would travel along and the branch is free', async () => {
  expect(await switchObstacle(repo, 'free')).toBeNull()
  expect(await switchObstacle(repo, 'taken')).toBe('elsewhere')
  expect(await switchObstacle(repo, 'deleted')).toBe('missing')
  await writeFile(join(repo, 'new.txt'), 'work')
  expect(await switchObstacle(repo, 'free')).toBe('changes')
})
