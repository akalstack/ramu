import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as azure from '../src/workspace/forge/azure'
import * as bitbucket from '../src/workspace/forge/bitbucket'
import * as gitlab from '../src/workspace/forge/gitlab'

let dir: string
let answers: Record<string, unknown>
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-commits-between-'))
  execFileSync('git', ['init', '-q', '-b', 'fix'], { cwd: dir })
  answers = {}
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const found = Object.entries(answers).find(([part]) => url.includes(part))
      return found ? new Response(JSON.stringify(found[1])) : new Response('', { status: 404 })
    }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})
const origin = (url: string) => execFileSync('git', ['remote', 'add', 'origin', url], { cwd: dir })

it('counts a GitLab merge request’s new commits, and none after a rebase dropped the old head', async () => {
  origin('git@gitlab.com:a/b.git')
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  const url = 'https://gitlab.com/a/b/-/merge_requests/4'
  answers = { 'compare?from=old&to=new': { commits: [{}, {}] }, 'compare?from=new&to=old': { commits: [] } }
  expect(await gitlab.commitsBetween(dir, url, 'old', 'new')).toBe(2)
  answers['compare?from=new&to=old'] = { commits: [{}] }
  expect(await gitlab.commitsBetween(dir, url, 'old', 'new')).toBeNull()
})

it('counts a Bitbucket pull request’s new commits, and none after a rebase dropped the old head', async () => {
  origin('git@bitbucket.org:acme/app.git')
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
  const url = 'https://bitbucket.org/acme/app/pull-requests/3'
  answers = { 'include=new&exclude=old': { values: [{}, {}, {}] }, 'include=old&exclude=new': { values: [] } }
  expect(await bitbucket.commitsBetween(dir, url, 'old', 'new')).toBe(3)
  answers['include=old&exclude=new'] = { values: [{}] }
  expect(await bitbucket.commitsBetween(dir, url, 'old', 'new')).toBeNull()
})

it('counts an Azure DevOps pull request’s new commits in its own list', async () => {
  origin('git@ssh.dev.azure.com:v3/acme/web/site')
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'token')
  const url = 'https://dev.azure.com/acme/web/_git/site/pullrequest/7'
  answers = { '/pullrequests/7/commits': { value: ['new', 'mid', 'old'].map((commitId) => ({ commitId })) } }
  expect(await azure.commitsBetween(dir, url, 'old', 'new')).toBe(2)
  expect(await azure.commitsBetween(dir, url, 'rewritten', 'new')).toBeNull()
  expect(await azure.commitsBetween(dir, url, 'old', 'newer')).toBeNull()
})
