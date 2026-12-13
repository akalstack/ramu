import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { forgetGitlabActivityCache, gitlabInvolvedPullRequests, gitlabProjectOf } from '../src/workspace/forge/gitlab'
import { standInCheckout } from '../src/workspace/forge/standIn'
import {
  bitbucketInvolvedPullRequests,
  forgetBitbucketActivityCache,
  forgetBitbucketRepositories,
  searchRepositories,
} from '../src/workspace/forge/bitbucket'
import { azureInvolvedPullRequests, forgetAzureActivityCache } from '../src/workspace/forge/azure'
import { ReviewActivityCache } from '../src/workspace/forge/reviewActivityCache'

afterEach(() => {
  vi.unstubAllEnvs()
  forgetGitlabActivityCache()
  forgetBitbucketActivityCache()
  forgetBitbucketRepositories()
  vi.unstubAllGlobals()
  forgetAzureActivityCache()
})

const json = (value: unknown) => new Response(JSON.stringify(value))

it('lists GitLab merge requests the account opened, is assigned or reviews, once each, with their remote', async () => {
  const env = { GLAB_CONFIG_DIR: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent', GITLAB_TOKEN: 'glpat-env' }
  const mr = (iid: number, project: string, author: string, reviewers: string[] = []) => ({
    iid,
    title: `Change ${iid}`,
    web_url: `https://gitlab.com/${project}/-/merge_requests/${iid}`,
    state: 'opened',
    target_branch: 'main',
    source_branch: `b${iid}`,
    author: { username: author },
    reviewers: reviewers.map((username) => ({ username })),
    references: { full: `${project}!${iid}` },
  })
  const fetch = vi.fn(async (address: string) => {
    const url = new URL(address)
    if (url.pathname === '/api/v4/user') return json({ username: 'ada' })
    if (url.pathname.startsWith('/api/v4/projects/')) return json([])
    const scope = url.searchParams.get('scope')
    if (scope === 'created_by_me') return json([mr(1, 'team/apps/site', 'ada')])
    if (scope === 'assigned_to_me') return json([mr(1, 'team/apps/site', 'ada'), mr(3, 'ops/infra', 'budi')])
    expect(url.searchParams.get('reviewer_username')).toBe('ada')
    return json([mr(2, 'friend/lib', 'budi', ['ada'])])
  })
  const found = await gitlabInvolvedPullRequests({ env, fetch: fetch as unknown as typeof globalThis.fetch })
  expect(found.map((row) => [row.repository, row.remote, row.pr.number, row.pr.group])).toEqual([
    ['team/apps/site', 'https://gitlab.com/team/apps/site.git', 1, 'mine'],
    ['friend/lib', 'https://gitlab.com/friend/lib.git', 2, 'review'],
    ['ops/infra', 'https://gitlab.com/ops/infra.git', 3, 'other'],
  ])
  expect(found.every((row) => row.service === 'gitlab' && row.origin === 'gitlab.com' && row.viewer === 'ada')).toBe(
    true,
  )
})

it('lists Bitbucket pull requests the account opened and reviews, workspace by workspace', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token')
  const asked: string[] = []
  const fetch = vi.fn(async (address: string) => {
    const url = new URL(address)
    const path = url.pathname.replace('/2.0', '')
    if (path === '/user') return json(me)
    if (path === '/user/workspaces') return json({ values: [{ workspace: { slug: 'ws' } }] })
    if (path === '/workspaces/ws/pullrequests/%7Bme%7D') return json({ values: [pull(1, 'ws/site', me)] })
    if (path === '/repositories/ws')
      return json({
        values: [
          { full_name: 'ws/site', updated_on: '2026-12-01T00:00:00Z' },
          { full_name: 'ws/api', updated_on: '2026-12-02T00:00:00Z' },
        ],
      })
    asked.push(`${path} ${url.searchParams.get('q')}`)
    return json({ values: path.includes('/api/') ? [pull(5, 'ws/api', { uuid: '{budi}' }, [me])] : [] })
  })
  const found = await bitbucketInvolvedPullRequests({ fetch: fetch as unknown as typeof globalThis.fetch })
  expect(found.problems).toEqual([])
  expect(found.rows.map((row) => [row.repository, row.remote, row.pr.number, row.pr.group])).toEqual([
    ['ws/site', 'https://bitbucket.org/ws/site.git', 1, 'mine'],
    ['ws/api', 'https://bitbucket.org/ws/api.git', 5, 'review'],
  ])
  // The most recently changed repository first.
  expect(asked).toEqual([
    '/repositories/ws/api/pullrequests state="OPEN" AND reviewers.uuid="{me}"',
    '/repositories/ws/site/pullrequests state="OPEN" AND reviewers.uuid="{me}"',
  ])
  // Nothing goes to the addresses Bitbucket removed.
  const paths = fetch.mock.calls.map(([address]) => new URL(address).pathname)
  expect(paths).not.toContain('/2.0/repositories')
  expect(paths).not.toContain('/2.0/pullrequests/%7Bme%7D')
})

const me = { uuid: '{me}', username: 'ada' }
const pull = (id: number, repo: string, author: object, reviewers: object[] = []) => ({
  id,
  title: `Change ${id}`,
  state: 'OPEN',
  source: { branch: { name: `b${id}` }, repository: { full_name: repo } },
  destination: { branch: { name: 'main' }, repository: { full_name: repo } },
  links: { html: { href: `https://bitbucket.org/${repo}/pull-requests/${id}` } },
  author,
  reviewers,
})
/** The body Bitbucket sends with a 403 for a token that lacks a scope. */
const lacksWorkspace = () =>
  new Response(
    JSON.stringify({
      type: 'error',
      error: {
        message: 'Your credentials lack one or more required privilege scopes.',
        detail: { required: ['read:workspace:bitbucket'], granted: ['read:pullrequest:bitbucket'] },
      },
    }),
    { status: 403 },
  )

it('searches the workspaces of the repositories Ramu knows when the token may not list its own', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token')
  const fetch = vi.fn(async (address: string) => {
    const path = new URL(address).pathname.replace('/2.0', '')
    if (path === '/user') return json(me)
    if (path === '/user/workspaces') return lacksWorkspace()
    if (path === '/workspaces/lmesh/pullrequests/%7Bme%7D') return json({ values: [pull(7, 'lmesh/app', me)] })
    if (path === '/repositories/lmesh') return json({ values: [{ full_name: 'lmesh/app' }] })
    if (path === '/repositories/lmesh/app/pullrequests')
      return json({ values: [pull(8, 'lmesh/app', { uuid: '{x}' }, [me])] })
    return json({ values: [] })
  })
  const found = await bitbucketInvolvedPullRequests({
    fetch: fetch as unknown as typeof globalThis.fetch,
    // Known twice, from a project and from a search: one workspace, read once.
    repositories: ['lmesh/app', 'LMesh/app'],
  })
  expect(found.rows.map((row) => [row.repository, row.pr.number, row.pr.group])).toEqual([
    ['lmesh/app', 7, 'mine'],
    ['lmesh/app', 8, 'review'],
  ])
  expect(found.problems).toEqual([
    { kind: 'missing-permission', host: 'bitbucket', scope: 'read:workspace:bitbucket', what: 'repositories' },
  ])
  const authored = fetch.mock.calls.filter(([address]) => address.includes('/pullrequests/%7Bme%7D'))
  expect(authored).toHaveLength(1)
})

it('asks no more for what the token lacks the scope for, still saying what it lacks, until the token changes', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token')
  const fetch = vi.fn(async (address: string) => {
    const path = new URL(address).pathname.replace('/2.0', '')
    if (path === '/user') return json(me)
    if (path === '/user/workspaces') return lacksWorkspace()
    return json({ values: [] })
  })
  const workspaceReads = () => fetch.mock.calls.filter(([address]) => address.includes('/user/workspaces')).length
  const search = () =>
    bitbucketInvolvedPullRequests({
      fetch: fetch as unknown as typeof globalThis.fetch,
      repositories: ['lmesh/app'],
    })
  const lacks = {
    kind: 'missing-permission',
    host: 'bitbucket',
    scope: 'read:workspace:bitbucket',
    what: 'repositories',
  }
  expect((await search()).problems).toEqual([lacks])
  expect((await search()).problems).toEqual([lacks])
  expect(workspaceReads()).toBe(1)
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token-with-more-scopes')
  await search()
  expect(workspaceReads()).toBe(2)
})

it('takes a 404 from Bitbucket for a bug to log and a read to retry, never an empty answer', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token')
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const fetch = vi.fn(async (address: string) => {
    const path = new URL(address).pathname.replace('/2.0', '')
    if (path === '/user') return json(me)
    if (path === '/user/workspaces') return json({ values: [{ workspace: { slug: 'ws' } }] })
    if (path === '/workspaces/ws/pullrequests/%7Bme%7D')
      return new Response('{"type":"error","error":{"message":"There is no API hosted at this URL"}}', { status: 404 })
    return json({ values: [] })
  })
  try {
    const found = await bitbucketInvolvedPullRequests({ fetch: fetch as unknown as typeof globalThis.fetch })
    expect(found.problems).toEqual([{ kind: 'unavailable', host: 'bitbucket', what: 'pull-requests' }])
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('404 for /workspaces/ws/pullrequests/%7Bme%7D'))
  } finally {
    logged.mockRestore()
  }
})

it('lists repositories to clone per workspace, from those Ramu knows when the token may not list workspaces', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token')
  const repository = (name: string, updated: string) => ({
    full_name: name,
    is_private: true,
    updated_on: updated,
    links: { clone: [{ name: 'https', href: `https://x@bitbucket.org/${name}.git` }] },
  })
  const fetch = vi.fn(async (address: string) => {
    const url = new URL(address)
    const path = url.pathname.replace('/2.0', '')
    if (path === '/user/workspaces') return lacksWorkspace()
    if (path === '/repositories/lmesh') {
      expect(url.searchParams.get('role')).toBe('member')
      return json({
        values: [repository('lmesh/app', '2026-12-01T00:00:00Z'), repository('lmesh/web', '2026-12-05T00:00:00Z')],
      })
    }
    return new Response('', { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  await bitbucketInvolvedPullRequests({ repositories: ['lmesh/app'] }).catch(() => undefined)
  const found = await searchRepositories('')
  expect(found.map((repo) => [repo.fullName, repo.cloneUrl])).toEqual([
    ['lmesh/web', 'https://bitbucket.org/lmesh/web.git'],
    ['lmesh/app', 'https://bitbucket.org/lmesh/app.git'],
  ])
})

it('says what the token lacks when no workspace can be searched for repositories to clone', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => lacksWorkspace()),
  )
  await expect(searchRepositories('')).rejects.toThrow(/read:workspace/)
})

it('is empty when Bitbucket is not connected', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', '')
  vi.stubEnv('BITBUCKET_EMAIL', '')
  const fetch = vi.fn()
  expect(await bitbucketInvolvedPullRequests({ fetch: fetch as unknown as typeof globalThis.fetch })).toEqual({
    rows: [],
    problems: [],
  })
  expect(fetch).not.toHaveBeenCalled()
})

it('lists Azure DevOps pull requests the account created or reviews across each organization', async () => {
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'az-token')
  vi.stubEnv('AZURE_DEVOPS_ORG', 'acme')
  const pull = (id: number, project: string, repo: string, createdBy: string, reviewers: string[] = []) => ({
    pullRequestId: id,
    title: `Change ${id}`,
    status: 'active',
    sourceRefName: `refs/heads/b${id}`,
    targetRefName: 'refs/heads/main',
    createdBy: { id: createdBy, displayName: createdBy },
    reviewers: reviewers.map((reviewer) => ({ id: reviewer, displayName: reviewer, vote: 0 })),
    repository: { name: repo, project: { name: project } },
  })
  const fetch = vi.fn(async (address: string) => {
    const url = new URL(address)
    if (url.pathname.endsWith('/_apis/connectionData'))
      return json({ authenticatedUser: { id: 'me', providerDisplayName: 'Ada' } })
    const organization = decodeURIComponent(url.pathname.split('/')[1]!)
    if (url.searchParams.get('searchCriteria.creatorId') === 'me')
      return json({ value: organization === 'acme' ? [pull(1, 'Web Platform', 'site', 'me')] : [] })
    expect(url.searchParams.get('searchCriteria.reviewerId')).toBe('me')
    return json({ value: organization === 'other' ? [pull(2, 'Ops', 'infra', 'budi', ['me'])] : [] })
  })
  const found = await azureInvolvedPullRequests(['other', 'ACME'], {
    fetch: fetch as unknown as typeof globalThis.fetch,
  })
  expect(found.map((row) => [row.repository, row.remote, row.pr.url, row.pr.group])).toEqual([
    [
      'acme/Web Platform/site',
      'https://dev.azure.com/acme/Web%20Platform/_git/site',
      'https://dev.azure.com/acme/Web%20Platform/_git/site/pullrequest/1',
      'mine',
    ],
    [
      'other/Ops/infra',
      'https://dev.azure.com/other/Ops/_git/infra',
      'https://dev.azure.com/other/Ops/_git/infra/pullrequest/2',
      'review',
    ],
  ])
  // The connection's organization and one named by a project here, searched once each.
  expect(fetch.mock.calls.filter(([address]) => String(address).includes('connectionData'))).toHaveLength(2)
})

it('reaches a repository no project holds through a folder that has only its remote', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ramu-stand-in-'))
  try {
    const dir = await standInCheckout(folder, 'https://gitlab.com/team/apps/site.git')
    expect(await gitlabProjectOf(dir)).toEqual({ origin: 'gitlab.com', path: 'team/apps/site' })
    // The same repository comes back to the same folder; a moved remote is followed.
    expect(await standInCheckout(folder, 'https://gitlab.com/team/apps/site.git')).toBe(dir)
    expect(readdirSync(folder)).toHaveLength(1)
    // No template: no sample hooks are copied in.
    expect(existsSync(join(dir, '.git', 'hooks'))).toBe(false)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

it('caches per-PR post-review activity by URL and fingerprint, and never caches failures', async () => {
  let clock = 1000
  const cache = new ReviewActivityCache<number>(60_000, 10, () => clock)
  let calls = 0
  expect(await cache.read('u/1', 'fp1', async () => ++calls)).toBe(1)
  // Same fingerprint within TTL reuses cached value.
  expect(await cache.read('u/1', 'fp1', async () => ++calls)).toBe(1)
  // Fingerprint change invalidates immediately.
  expect(await cache.read('u/1', 'fp2', async () => ++calls)).toBe(2)
  // Expiry invalidates after TTL.
  clock += 60_000
  expect(await cache.read('u/1', 'fp2', async () => ++calls)).toBe(3)
  // Failures are never cached.
  await expect(cache.read('u/2', 'fp1', async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
  expect(await cache.read('u/2', 'fp1', async () => 99)).toBe(99)
})

it('enriches reviewed outside Bitbucket PRs with post-review activity and reuses the cache', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token')
  const me = { uuid: '{me}', username: 'ada' }
  const pull = {
    id: 94,
    title: 'Add spec endpoint',
    state: 'OPEN',
    updated_on: '2026-12-10T10:00:00Z',
    source: { branch: { name: 'feat' }, commit: { hash: 'h1' }, repository: { full_name: 'ws/bop' } },
    destination: { branch: { name: 'main' }, repository: { full_name: 'ws/bop' } },
    links: { html: { href: 'https://bitbucket.org/ws/bop/pull-requests/94' } },
    author: { uuid: '{budi}', username: 'budi' },
    reviewers: [me],
    participants: [{ role: 'REVIEWER', approved: true, state: 'approved', user: me }],
  }
  let activityReads = 0
  const fetch = vi.fn(async (address: string) => {
    const url = new URL(address)
    const path = url.pathname.replace('/2.0', '')
    if (path === '/user') return json(me)
    if (path === '/user/workspaces') return json({ values: [{ workspace: { slug: 'ws' } }] })
    if (path === '/workspaces/ws/pullrequests/%7Bme%7D') return json({ values: [] })
    if (path === '/repositories/ws') return json({ values: [{ full_name: 'ws/bop' }] })
    if (path === '/repositories/ws/bop/pullrequests') return json({ values: [pull] })
    if (path === '/repositories/ws/bop/pullrequests/94/activity') {
      activityReads++
      return json({ values: [{ approval: { date: '2026-12-10T09:00:00Z', user: me } }] })
    }
    if (path === '/repositories/ws/bop/pullrequests/94/comments') return json({ values: [] })
    return json({ values: [] })
  })
  const first = await bitbucketInvolvedPullRequests({ fetch: fetch as unknown as typeof globalThis.fetch })
  expect(first.rows[0]?.pr.viewerReview).toEqual({
    verdict: 'approve',
    current: true,
    reviewedAt: Date.parse('2026-12-10T09:00:00Z'),
  })
  // Second refresh with same updated_on + headCommit hits the cache.
  await bitbucketInvolvedPullRequests({ fetch: fetch as unknown as typeof globalThis.fetch })
  expect(activityReads).toBe(1)
})
