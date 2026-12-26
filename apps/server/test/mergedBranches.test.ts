import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { deleteMergedBranches } from '../src/background/mergedBranches'
import { git } from '../src/workspace/git'

let dir: string, root: string
const branches = async (cwd: string) =>
  (await git(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).split('\n').filter(Boolean)

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-branches-'))
  root = join(dir, 'shop')
  await git(dir, ['init', '-q', '--bare', '-b', 'main', join(dir, 'origin.git')])
  await git(dir, ['clone', '-q', join(dir, 'origin.git'), root])
  for (const [key, value] of [
    ['user.email', 'ana@example.com'],
    ['user.name', 'Ana'],
    ['commit.gpgsign', 'false'],
  ])
    await git(root, ['config', key!, value!])
  await git(root, ['checkout', '-q', '-b', 'main'])
  writeFileSync(join(root, 'a'), 'a')
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-q', '-m', 'a'])
  await git(root, ['push', '-q', '-u', 'origin', 'main'])
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('deletes only Ramu’s merged branches that nothing uses, and never a remote one', async () => {
  for (const name of ['ramu/merged', 'ramu/kept', 'ramu/checked-out', 'feature/mine']) await git(root, ['branch', name])
  await git(root, ['push', '-q', 'origin', 'ramu/merged'])
  await git(root, ['worktree', 'add', '-q', join(dir, 'tree'), 'ramu/checked-out'])
  await git(root, ['checkout', '-q', '-b', 'ramu/unmerged'])
  writeFileSync(join(root, 'b'), 'b')
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-q', '-m', 'b'])
  await git(root, ['push', '-q', 'origin', 'ramu/unmerged'])
  await git(root, ['checkout', '-q', 'main'])

  const start = (await git(root, ['rev-parse', 'main'])).trim()
  const made = new Map(['ramu/merged', 'ramu/kept', 'ramu/checked-out', 'ramu/unmerged'].map((name) => [name, start]))
  expect(await deleteMergedBranches(root, new Map(), new Set())).toEqual([])
  expect(await deleteMergedBranches(root, made, new Set(['ramu/kept']))).toEqual(['ramu/merged'])
  expect(await branches(root)).toEqual(['feature/mine', 'main', 'ramu/checked-out', 'ramu/kept', 'ramu/unmerged'])
  expect(await branches(join(dir, 'origin.git'))).toEqual(['main', 'ramu/merged', 'ramu/unmerged'])
})

it('tells Ramu’s branches by its record, never by their name', async () => {
  const start = (await git(root, ['rev-parse', 'main'])).trim()
  for (const name of ['feat/ramu-made', 'feat/mine', 'ramu/mine']) await git(root, ['branch', name])
  expect(await deleteMergedBranches(root, new Map([['feat/ramu-made', start]]), new Set())).toEqual(['feat/ramu-made'])
  expect(await branches(root)).toEqual(['feat/mine', 'main', 'ramu/mine'])
})

it('keeps a branch the person made again under a name Ramu used before', async () => {
  const start = (await git(root, ['rev-parse', 'main'])).trim()
  await git(root, ['commit', '-q', '--allow-empty', '-m', 'later'])
  await git(root, ['push', '-q', 'origin', 'main'])
  await git(root, ['branch', 'feat/login'])
  expect(await deleteMergedBranches(root, new Map([['feat/login', start]]), new Set())).toEqual([])
  expect(await branches(root)).toContain('feat/login')
})
