import { afterEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { adapterFor, adapterForOrigin } from '../src/workspace/forge/route'
import { azureRepositoryOf } from '../src/workspace/forge/azure'
import { forgetForgeRemote } from '../src/workspace/forge/github'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function checkout(remote: string | null) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-forge-route-'))
  dirs.push(dir)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  if (remote) execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: dir })
  return dir
}

it('routes a checkout to the adapter for its remote and keeps GitHub for anything else', async () => {
  expect((await adapterFor(checkout('git@gitlab.com:group/sub/app.git'))).id).toBe('gitlab')
  expect((await adapterFor(checkout('git@bitbucket.org:team/app.git'))).id).toBe('bitbucket')
  expect((await adapterFor(checkout('https://dev.azure.com/org/proj/_git/app'))).id).toBe('azure')
  expect((await adapterForOrigin('github.com')).id).toBe('github')
  expect((await adapterFor(checkout('https://github.com/owner/app.git'))).id).toBe('github')
  expect((await adapterFor(checkout('https://git.example.com/owner/app.git'))).id).toBe('github')
  expect((await adapterFor(checkout(null))).id).toBe('github')
})

it('finds the service and then its repository from one read of the remote, until Ramu changes it', async () => {
  const dir = checkout('https://dev.azure.com/org/proj/_git/app')
  expect((await adapterFor(dir)).id).toBe('azure')
  // Changed outside Ramu: the answer read a moment ago still stands, so the service's own lookup ran no Git command.
  execFileSync('git', ['remote', 'set-url', 'origin', 'https://dev.azure.com/org/proj/_git/other'], { cwd: dir })
  expect((await azureRepositoryOf(dir))?.repo).toBe('app')
  forgetForgeRemote(dir)
  expect((await azureRepositoryOf(dir))?.repo).toBe('other')
})
