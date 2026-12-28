import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { targetGroups, type PullRequestTarget } from '../src/workspace/forge/adapter'
import { clearEtagCache } from '../src/workspace/forge/githubApi'
import { pullRequestMarks } from '../src/workspace/forge'

let dir: string
let answer: (url: string, body: { query: string; variables: Record<string, unknown> } | null) => unknown
let asked: string[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-marks-'))
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nif [ "$1" = auth ]; then echo token-from-gh; exit 0; fi\nexit 1\n')
  chmodSync(join(bin, 'gh'), 0o755)
  vi.stubEnv('PATH', `${bin}:${process.env.PATH ?? ''}`)
  vi.stubEnv('GITLAB_TOKEN', 'gitlab-token')
  vi.stubEnv('BITBUCKET_EMAIL', 'me@example.com')
  vi.stubEnv('BITBUCKET_API_TOKEN', 'bitbucket-token')
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'azure-token')
  clearEtagCache()
  asked = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      asked.push(String(url))
      const found = answer(String(url), init?.body ? JSON.parse(String(init.body)) : null)
      return found instanceof Response ? found : new Response(JSON.stringify(found), { status: 200 })
    }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

const checkout = (name: string, remote: string) => {
  const cwd = join(dir, name)
  execFileSync('git', ['init', '-q', '-b', 'feature', cwd])
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd })
  return cwd
}

it('asks GitHub once for every repository of an account, and one missing pull request leaves the others', async () => {
  const app = checkout('app', 'https://github.com/acme/app.git')
  const site = checkout('site', 'https://github.com/acme/site.git')
  const targets = [
    { cwd: app, url: 'https://github.com/acme/app/pull/7' },
    { cwd: app, url: 'https://github.com/acme/app/pull/8' },
    { cwd: site, url: 'https://github.com/acme/site/pull/7' },
  ]
  answer = (_url, body) => {
    expect(body!.variables).toEqual({ o0: 'acme', n0: 'app', o1: 'acme', n1: 'site' })
    return {
      data: { r0: { p7: { state: 'OPEN' }, p8: null }, r1: { p7: { state: 'MERGED' } } },
      errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a PullRequest with the number of 8.' }],
    }
  }
  const marks = await pullRequestMarks(targets)
  expect(asked).toEqual(['https://api.github.com/graphql'])
  expect([...marks.keys()]).toEqual([targets[0], targets[2]])
  expect(marks.get(targets[0]!)).not.toEqual(marks.get(targets[2]!))
})

it('leaves every pull request to its own read when GitHub refuses the query for now', async () => {
  const cwd = checkout('app', 'https://github.com/acme/app.git')
  answer = () => ({ errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] })
  const targets = [{ cwd, url: 'https://github.com/acme/app/pull/7' }]
  expect((await pullRequestMarks(targets)).size).toBe(0)
  // Held until the limit resets, so it is not asked again meanwhile.
  expect((await pullRequestMarks(targets)).size).toBe(0)
  expect(asked).toHaveLength(1)
})

it('counts the jobs of a finished GitLab pipeline as covered, and of a running one as not', async () => {
  const cwd = checkout('lab', 'https://gitlab.com/acme/app.git')
  const targets = [5, 6].map((iid) => ({ cwd, url: `https://gitlab.com/acme/app/-/merge_requests/${iid}` }))
  answer = (_url, body) => {
    expect(body!.variables).toEqual({ path: 'acme/app', iids: ['5', '6'] })
    const node = (iid: string, status: string) => ({ iid, headPipeline: { status } })
    return { data: { project: { mergeRequests: { nodes: [node('5', 'SUCCESS'), node('6', 'RUNNING')] } } } }
  }
  const marks = await pullRequestMarks(targets)
  expect(asked).toEqual(['https://gitlab.com/api/graphql'])
  expect(targets.map((target) => marks.get(target)!.checks)).toEqual([true, false])
  // A server that lacks a field answers with errors alone.
  answer = () => ({ errors: [{ message: "Field 'approved' doesn't exist on type 'MergeRequest'" }] })
  expect((await pullRequestMarks(targets)).size).toBe(0)
})

it('asks Bitbucket for a repository’s pull requests in one list, and still reads their builds', async () => {
  const cwd = checkout('bucket', 'git@bitbucket.org:acme/app.git')
  const targets = [5, 6].map((id) => ({ cwd, url: `https://bitbucket.org/acme/app/pull-requests/${id}` }))
  answer = (url) => {
    const query = new URL(url).searchParams
    expect(query.get('q')).toBe('(id=5 OR id=6)')
    expect(query.getAll('state')).toEqual(['OPEN', 'MERGED', 'DECLINED', 'SUPERSEDED'])
    return { values: [{ id: 5, state: 'OPEN' }] }
  }
  const marks = await pullRequestMarks(targets)
  expect(asked).toHaveLength(1)
  expect([...marks]).toEqual([[targets[0], { mark: '{"id":5,"state":"OPEN"}', checks: false }]])
})

it('leaves an Azure DevOps pull request that is off the active list to its own read', async () => {
  const cwd = checkout('azure', 'https://dev.azure.com/acme/web/_git/site')
  const targets = [5, 6].map((id) => ({ cwd, url: `https://dev.azure.com/acme/web/_git/site/pullrequest/${id}` }))
  answer = (url) => {
    expect(url).toContain('searchCriteria.status=active')
    return { value: [{ pullRequestId: 5, status: 'active', title: 'A' }] }
  }
  const marks = await pullRequestMarks(targets)
  expect(asked).toHaveLength(1)
  expect([...marks.keys()]).toEqual([targets[0]])
  expect(marks.get(targets[0]!)!.checks).toBe(false)
})

it('never puts two accounts in one group, and splits a long one', () => {
  const target = (url: string): PullRequestTarget => ({ cwd: '/a', url })
  const found = [1, 2, 3, 3].map((id, index) => ({ target: target(String(index)), access: 'one', id }))
  const groups = targetGroups([...found, { target: target('other'), access: 'two', id: 1 }], (access) => access, 2)
  expect(groups.map(({ access, targets }) => [access, [...targets.keys()]])).toEqual([
    ['one', [1, 2]],
    ['one', [3]],
    ['two', [1]],
  ])
  expect(groups[1]!.targets.get(3)).toHaveLength(2)
})
