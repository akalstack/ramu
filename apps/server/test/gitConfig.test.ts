import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { repositoryRemoteUrls } from '../src/workspace/gitConfig'

let base: string
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'ignore' })

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'ramu-git-config-'))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

it('reads every remote url the way Git wrote them', () => {
  const repo = join(base, 'repo')
  mkdirSync(repo)
  git(repo, 'init', '-q')
  git(repo, 'remote', 'add', 'origin', 'https://github.com/acme/app.git')
  git(repo, 'remote', 'add', 'upstream', 'git@github.com:shared/app.git')
  git(repo, 'config', 'user.name', 'Ada')
  expect(repositoryRemoteUrls(repo)).toEqual(['https://github.com/acme/app.git', 'git@github.com:shared/app.git'])
})

it('reads the main repository config from a linked worktree', () => {
  const repo = join(base, 'repo')
  mkdirSync(repo)
  git(repo, 'init', '-q')
  git(repo, 'remote', 'add', 'origin', 'https://example.com/acme/app.git')
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init')
  git(repo, 'worktree', 'add', '-q', join(base, 'linked'))
  expect(repositoryRemoteUrls(join(base, 'linked'))).toEqual(['https://example.com/acme/app.git'])
})

it('handles quoting, comments, case, continuation and the older section form', () => {
  const repo = join(base, 'hand')
  mkdirSync(join(repo, '.git'), { recursive: true })
  writeFileSync(
    join(repo, '.git', 'config'),
    [
      '[core]',
      '\turl = https://not-a-remote.example/x',
      '[remote "origin"]',
      '\tURL = "https://example.com/a b.git" ; a comment',
      '\tfetch = +refs/heads/*:refs/remotes/origin/*',
      '[remote.legacy]',
      '\turl = https://example.com/\\',
      'legacy.git # trailing',
      '[branch "main"]',
      '\turl = https://not-a-remote.example/y',
    ].join('\n'),
  )
  expect(repositoryRemoteUrls(repo)).toEqual(['https://example.com/a b.git', 'https://example.com/legacy.git'])
})

it('is empty outside a repository or when .git points nowhere', () => {
  expect(repositoryRemoteUrls(base)).toEqual([])
  const broken = join(base, 'broken')
  mkdirSync(broken)
  writeFileSync(join(broken, '.git'), 'gitdir: ../missing\n')
  expect(repositoryRemoteUrls(broken)).toEqual([])
})
