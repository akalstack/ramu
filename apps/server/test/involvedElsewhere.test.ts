import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { gitlabInvolvedPullRequests, gitlabProjectOf } from '../src/workspace/forge/gitlab'
import { standInCheckout } from '../src/workspace/forge/standIn'
import { bitbucketInvolvedPullRequests } from '../src/workspace/forge/bitbucket'
import { azureInvolvedPullRequests } from '../src/workspace/forge/azure'

afterEach(() => vi.unstubAllEnvs())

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

it('lists Bitbucket pull requests the account opened anywhere and reviews in its recent repositories', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'bb-token')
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
  const asked: string[] = []
  const fetch = vi.fn(async (address: string) => {
    const url = new URL(address)
    const path = url.pathname.replace('/2.0', '')
    if (path === '/user') return json(me)
    if (path === `/pullrequests/${encodeURIComponent('{me}')}` || path === '/pullrequests/{me}')
      return json({ values: [pull(1, 'ws/site', me)] })
    if (path === '/repositories') return json({ values: [{ full_name: 'ws/site' }, { full_name: 'ws/api' }] })
    asked.push(`${path} ${url.searchParams.get('q')}`)
    return json({ values: path.includes('/api/') ? [pull(5, 'ws/api', { uuid: '{budi}' }, [me])] : [] })
  })
  const found = await bitbucketInvolvedPullRequests({ fetch: fetch as unknown as typeof globalThis.fetch })
  expect(found.map((row) => [row.repository, row.remote, row.pr.number, row.pr.group])).toEqual([
    ['ws/site', 'https://bitbucket.org/ws/site.git', 1, 'mine'],
    ['ws/api', 'https://bitbucket.org/ws/api.git', 5, 'review'],
  ])
  expect(asked).toEqual([
    '/repositories/ws/site/pullrequests state="OPEN" AND reviewers.uuid="{me}"',
    '/repositories/ws/api/pullrequests state="OPEN" AND reviewers.uuid="{me}"',
  ])
})

it('is empty when Bitbucket is not connected', async () => {
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', '')
  vi.stubEnv('BITBUCKET_EMAIL', '')
  const fetch = vi.fn()
  expect(await bitbucketInvolvedPullRequests({ fetch: fetch as unknown as typeof globalThis.fetch })).toEqual([])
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
