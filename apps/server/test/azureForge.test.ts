import { MERGE_WAIT, REVIEW_REFUSED, RULE_BLOCKERS } from '@ramu/shared/mergeWait'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReviewVerdict } from '@ramu/shared/types'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { forgetRecentPeople } from '../src/workspace/forge/problems'
import {
  azureApi,
  azureMergeOptions,
  azureViewerReview,
  htmlText,
  parseAzureRemote,
  parseChecks,
  parseListPullRequest,
  parsePullRequest,
  parseRepositories,
  parseThreads,
  mergeOptions,
  pullRequestAction,
  pullRequestFiles,
  pullRequestTimeline,
  reviewDecision,
  comment,
  editComment,
  lineComment,
  react,
  rerunChecks,
  setThreadStatus,
  updatePullRequest,
  withdrawReview,
  submitReview,
  verdictOfVote,
} from '../src/workspace/forge/azure'
import { FILES_PAGE, forgeAdapter } from '../src/workspace/forge/adapter'
import { AzureCredentials, azureCredential } from '../src/workspace/forge/azureCredentials'
import { BitbucketCredentials } from '../src/workspace/forge/bitbucketCredentials'
import { HostCredentialStore } from '../src/credentials/store'
import { adapterFor, adapterForOrigin } from '../src/workspace/forge/route'

const repo = { organization: 'acme', project: 'Web App', repo: 'site' }
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it('reads organization, project and repository from every Azure Repos remote form, and nothing else', () => {
  const expected = { organization: 'acme', project: 'Web App', repo: 'site' }
  expect(parseAzureRemote('https://dev.azure.com/acme/Web%20App/_git/site')).toEqual(expected)
  expect(parseAzureRemote('https://acme@dev.azure.com/acme/Web%20App/_git/site')).toEqual(expected)
  expect(parseAzureRemote('https://acme.visualstudio.com/Web%20App/_git/site')).toEqual(expected)
  expect(parseAzureRemote('https://acme.visualstudio.com/DefaultCollection/Web%20App/_git/site')).toEqual(expected)
  expect(parseAzureRemote('git@ssh.dev.azure.com:v3/acme/Web%20App/site')).toEqual(expected)
  expect(parseAzureRemote('ssh://git@ssh.dev.azure.com/v3/acme/Web%20App/site')).toEqual(expected)
  expect(parseAzureRemote('acme@vs-ssh.visualstudio.com:v3/acme/Web%20App/site')).toEqual(expected)
  // A repository named like its project may leave the project out.
  expect(parseAzureRemote('https://dev.azure.com/acme/_git/site')).toEqual({ ...expected, project: 'site' })
  expect(parseAzureRemote('https://user:secret@dev.azure.com/acme/p/_git/site')).toBeNull()
  expect(parseAzureRemote('https://github.com/acme/site.git')).toBeNull()
  expect(parseAzureRemote('https://dev.azure.com/acme/p')).toBeNull()
  expect(parseAzureRemote('https://dev.azure.com/acme/%2E%2E/_git/site')).toBeNull()
})

it('routes Azure DevOps origins and checkouts to their own adapter', async () => {
  expect((await adapterForOrigin('dev.azure.com')).id).toBe('azure')
  expect((await adapterForOrigin('acme.visualstudio.com')).id).toBe('azure')
  const dir = mkdtempSync(join(tmpdir(), 'ramu-azure-route-'))
  dirs.push(dir)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@ssh.dev.azure.com:v3/acme/web/site'], { cwd: dir })
  expect((await adapterFor(dir)).id).toBe('azure')
})

it('reads the latest status per context and every build policy as checks', () => {
  const checks = parseChecks(
    [
      { id: 1, state: 'pending', context: { name: 'lint', genre: 'ci' } },
      { id: 2, state: 'failed', context: { name: 'lint', genre: 'ci' }, targetUrl: 'https://ci/2' },
      { id: 3, state: 'succeeded', context: { name: 'scan' } },
    ],
    [
      {
        status: 'rejected',
        configuration: { type: { id: '0609b952-1397-4640-95ec-e00a01b2c241' }, settings: { displayName: 'PR build' } },
        context: { buildId: 42 },
      },
      {
        status: 'notApplicable',
        configuration: { type: { id: '0609b952-1397-4640-95ec-e00a01b2c241' } },
      },
      // Reviewer counts and other policies are not builds.
      { status: 'rejected', configuration: { type: { id: 'reviewers', displayName: 'Minimum reviewers' } } },
    ],
    repo,
  )
  expect(checks).toEqual([
    { name: 'ci/lint', state: 'failure', url: 'https://ci/2' },
    { name: 'PR build', state: 'failure', url: 'https://dev.azure.com/acme/Web%20App/_build/results?buildId=42' },
    { name: 'scan', state: 'success', url: null },
  ])
})

it('maps votes and required reviewers onto the shared review decision and pull request shape', () => {
  expect(reviewDecision([{ vote: 10 }, { vote: -5 }])).toBe('changes-requested')
  expect(reviewDecision([{ vote: 10 }, { vote: 0, isRequired: true }])).toBe('review-required')
  expect(reviewDecision([{ vote: 5 }, { vote: 0 }])).toBe('approved')
  expect(reviewDecision([{ vote: 0 }])).toBe('review-required')
  expect(reviewDecision([])).toBeNull()
  const pr = parsePullRequest(
    {
      pullRequestId: 7,
      title: 'Fix login',
      status: 'completed',
      isDraft: false,
      sourceRefName: 'refs/heads/fix/login',
      targetRefName: 'refs/heads/main',
      lastMergeSourceCommit: { commitId: 'abc123' },
    },
    [],
    repo,
  )
  expect(pr).toMatchObject({
    number: 7,
    url: 'https://dev.azure.com/acme/Web%20App/_git/site/pullrequest/7',
    state: 'merged',
    baseBranch: 'main',
    headBranch: 'fix/login',
    headCommit: 'abc123',
    reviewDecision: null,
  })
  expect(pr).not.toHaveProperty('mergeable')
  const conflicting = parsePullRequest(
    {
      pullRequestId: 7,
      title: 'Fix login',
      status: 'active',
      sourceRefName: 'refs/heads/fix/login',
      targetRefName: 'refs/heads/main',
      mergeStatus: 'conflicts',
    },
    [],
    repo,
  )
  expect(conflicting.mergeable).toBe('conflicts')
})

const listRow = {
  pullRequestId: 7,
  title: 'Fix login',
  status: 'active' as const,
  sourceRefName: 'refs/heads/fix/login',
  targetRefName: 'refs/heads/main',
  lastMergeSourceCommit: { commitId: 'abc123' },
  createdBy: { id: 'u-ana', displayName: 'Ana' },
  reviewers: [
    { id: 'u-bo', displayName: 'Bo', vote: 10 },
    { id: 'g-team', displayName: 'Web Team', vote: 0, isContainer: true },
  ],
  mergeStatus: 'conflicts' as const,
  creationDate: '2026-01-02T00:00:00Z',
}

it('says which required reviewers a pull request still waits on', () => {
  const waitingOn = parseListPullRequest(
    {
      ...listRow,
      reviewers: [
        { id: 'u-bo', displayName: 'Bo', vote: 10 },
        { id: 'u-cy', displayName: 'Cy', vote: 0, isRequired: true },
        { id: 'u-di', displayName: 'Di', vote: 0 },
      ],
    },
    repo,
    'u-ana',
  )
  // Only the reviewers the branch policy requires, and only those yet to vote.
  expect(waitingOn.waiting).toMatchObject({ approvals: 1, from: ['Cy'], changesBy: [] })
  // An approved pull request with nobody required waits on no one.
  expect(parseListPullRequest(listRow, repo, 'u-ana').waiting).toBeUndefined()
})

it('lists pull requests grouped by the viewer’s part in them, with their merge status', () => {
  expect(parseListPullRequest(listRow, repo, 'u-ana')).toMatchObject({
    number: 7,
    url: 'https://dev.azure.com/acme/Web%20App/_git/site/pullrequest/7',
    author: 'Ana',
    fork: false,
    reviewDecision: 'approved',
    checks: null,
    mergeable: 'conflicts',
    openThreads: null,
    requestedReviewers: ['Bo', 'Web Team'],
    group: 'mine',
    updatedAt: Date.parse('2026-01-02T00:00:00Z'),
  })
  expect(parseListPullRequest(listRow, repo, 'u-bo').group).toBe('review')
  expect(parseListPullRequest({ ...listRow, forkSource: {}, mergeStatus: 'queued' }, repo, null)).toMatchObject({
    group: 'other',
    fork: true,
    mergeable: 'unknown',
  })
})

it('offers the merge types branch policy allows and explains what blocks completion', () => {
  const limit = {
    status: 'approved' as const,
    configuration: {
      type: { id: 'FA4E907D-C16B-4A4C-9DFA-4916E5D171AB' },
      isBlocking: true,
      settings: { allowSquash: true, allowNoFastForward: false, allowRebase: true },
    },
  }
  const clean = { ...listRow, mergeStatus: 'succeeded' as const }
  expect(azureMergeOptions(clean, [], [limit])).toEqual({
    methods: ['squash', 'rebase'],
    blockers: [],
    canDeleteBranch: true,
  })
  expect(azureMergeOptions(clean, [], []).methods).toEqual(['squash', 'merge', 'rebase'])
  const options = azureMergeOptions(
    { ...listRow, isDraft: true },
    [{ name: 'Build', state: 'failure', url: null }],
    [
      limit,
      { status: 'queued', configuration: { type: { id: 'fd2167ab-b0be-447a-8ec8-39368250530e' }, isBlocking: true } },
      { status: 'running', configuration: { type: { id: '0609b952-1397-4640-95ec-e00a01b2c241' }, isBlocking: true } },
      { status: 'queued', configuration: { type: { id: 'c6a1889d-b943-4856-b76f-9e46bb6b0df2' }, isBlocking: true } },
      { status: 'rejected', configuration: { type: { id: 'work-item-policy' }, isBlocking: true } },
      { status: 'queued', configuration: { type: { id: 'optional-policy' }, isBlocking: false } },
    ],
  )
  expect(options.blockers).toEqual([
    'It is a draft. Publish it for review first.',
    'It has conflicts with its target branch.',
    'Some checks are failing.',
    MERGE_WAIT.reviewRequired,
    RULE_BLOCKERS.comments,
    RULE_BLOCKERS.other,
    'Required builds are still running.',
  ])
})

it('reads threads without system notes, resolved by status, with every member’s comment trusted', () => {
  const threads = parseThreads([
    {
      id: 1,
      status: 'fixed',
      threadContext: { filePath: '/src/a.ts', rightFileStart: { line: 12 } },
      comments: [
        { id: 1, content: ' Handle null ', author: { displayName: 'Rina' }, publishedDate: '2026-01-02T00:00:00Z' },
        { id: 2, content: 'Done', author: { displayName: 'Ana' } },
      ],
    },
    { id: 2, status: 'active', comments: [{ id: 1, content: 'Ahmad voted 10', commentType: 'system' }] },
    { id: 3, status: 'active', isDeleted: true, comments: [{ id: 1, content: 'gone' }] },
    { id: 4, status: 'active', comments: [{ id: 1, content: 'Why?', author: { displayName: 'Eve' } }] },
    {
      id: 5,
      comments: [{ id: 1, content: 'Build passed', author: { displayName: 'Web App Build Service (acme)' } }],
    },
  ])
  expect(threads.map((thread) => [thread.id, thread.resolved, thread.resolvable, thread.outdated])).toEqual([
    ['1', true, true, false],
    ['4', false, true, false],
    ['5', false, false, false],
  ])
  expect(threads[0]).toMatchObject({ path: 'src/a.ts', line: 12 })
  expect(threads[0]!.comments[0]).toEqual({
    id: '1/1',
    author: 'Rina',
    bot: false,
    trusted: true,
    body: 'Handle null',
    createdAt: Date.parse('2026-01-02T00:00:00Z'),
  })
  expect(threads[2]!.comments[0]!.bot).toBe(true)
})

it('treats a completion whose reply was lost as done when Azure DevOps shows it completed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-azure-merge-'))
  dirs.push(dir)
  execFileSync('git', ['init', '-q', '-b', 'fix/login'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'https://dev.azure.com/acme/Web%20App/_git/site'], { cwd: dir })
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'pat')
  let completedAfter = true
  let reads = 0
  const patches: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('https://dev.azure.com/acme/Web%20App/_apis/git/repositories/site/pullrequests/7?')) {
        if (init?.method === 'PATCH') {
          patches.push(JSON.parse(String(init.body)))
          return new Response('', { status: 502 })
        }
        reads++
        return new Response(
          JSON.stringify({ ...listRow, status: reads > 1 && completedAfter ? 'completed' : 'active' }),
        )
      }
      return new Response('', { status: 404 })
    }),
  )
  const url = 'https://dev.azure.com/acme/Web%20App/_git/site/pullrequest/7'
  try {
    await expect(
      pullRequestAction(dir, url, { kind: 'merge', method: 'squash', deleteBranch: true }),
    ).resolves.toBeUndefined()
    expect(patches[0]).toEqual({
      status: 'completed',
      lastMergeSourceCommit: { commitId: 'abc123' },
      completionOptions: { mergeStrategy: 'squash', deleteSourceBranch: true },
    })
    completedAfter = false
    reads = 0
    await expect(pullRequestAction(dir, url, { kind: 'merge', method: 'merge', deleteBranch: false })).rejects.toThrow(
      'Azure DevOps answered 502',
    )
    await expect(pullRequestAction(dir, url, { kind: 'update-branch' })).rejects.toThrow('cannot update')
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('never keeps the organization Azure puts in clone addresses, and skips disabled repositories', () => {
  const repos = parseRepositories([
    {
      name: 'site',
      remoteUrl: 'https://acme@dev.azure.com/acme/Web%20App/_git/site',
      project: { name: 'Web App', visibility: 'private', lastUpdateTime: '2026-10-01T00:00:00Z' },
    },
    { name: 'old', remoteUrl: 'https://dev.azure.com/acme/x/_git/old', isDisabled: true, project: { name: 'x' } },
  ])
  expect(repos).toEqual([
    {
      fullName: 'Web App/site',
      description: null,
      private: true,
      cloneUrl: 'https://dev.azure.com/acme/Web%20App/_git/site',
      updatedAt: Date.parse('2026-10-01T00:00:00Z'),
    },
  ])
})

it('reads work item descriptions as text', () => {
  expect(htmlText('<div>Steps:<br>1. Open &amp; log in</div><p>Expect &lt;ok&gt;</p>')).toBe(
    'Steps:\n1. Open & log in\nExpect <ok>',
  )
})

it('signs requests with the token only, to dev.azure.com with an API version, and explains a refused token', async () => {
  const seen: { url: string; auth: string }[] = []
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    seen.push({ url, auth: String((init?.headers as Record<string, string>).Authorization) })
    // A refused token gets a sign-in page with 203.
    return seen.length === 2 ? new Response('<html>', { status: 203 }) : new Response('{"value":[]}')
  }) as unknown as typeof globalThis.fetch
  await azureApi({ token: 'pat', fetch }, '/acme/_apis/git/repositories?$top=1')
  expect(seen[0]).toEqual({
    url: 'https://dev.azure.com/acme/_apis/git/repositories?$top=1&api-version=7.1',
    auth: `Basic ${Buffer.from(':pat').toString('base64')}`,
  })
  await expect(azureApi({ token: 'old', fetch }, '/acme/_apis/connectionData')).rejects.toThrow(/did not accept/)
})

it("uses the Azure CLI's token from the environment, with its organization", async () => {
  expect(await azureCredential({ AZURE_DEVOPS_EXT_PAT: 'p', AZURE_DEVOPS_ORG: 'acme' })).toEqual({
    token: 'p',
    organization: 'acme',
    source: 'environment',
  })
  expect(await azureCredential({})).toBeNull()
})

it('keeps hosting secrets in the credential store and only the shown field in state', async () => {
  const secrets = new Map<string, string>()
  const store = new HostCredentialStore(async (_service, key) => ({
    setPassword: async (value: string) => void secrets.set(key, value),
    getPassword: async () => secrets.get(key) ?? null,
    deletePassword: async () => secrets.delete(key),
  }))
  store.verify = async () => {}
  const state = new Map<string, unknown>()
  const get = (key: string, fallback: unknown) => (state.get(key) ?? fallback) as never
  const set = (key: string, value: unknown) => void state.set(key, value)
  const azure = new AzureCredentials(get, set, store)
  expect(azure.list()).toEqual([])
  const id = await azure.save({ organization: 'acme', token: 'secret-pat' }, 'Ana')
  expect(azure.list()).toMatchObject([{ id, name: 'acme', login: 'Ana' }])
  expect(JSON.stringify([...state.values()])).not.toContain('secret-pat')
  expect(await new AzureCredentials(get, set, store).read(id)).toEqual({ organization: 'acme', token: 'secret-pat' })
  await azure.remove(id)
  expect(azure.list()).toEqual([])
  expect(secrets.size).toBe(0)
  // Bitbucket keeps its accounts under the key its single credential used.
  const bitbucket = new BitbucketCredentials(get, set, store)
  await bitbucket.save({ email: 'a@b.co', token: 'tok' }, 'ana')
  expect(state.get('bitbucket-credential')).toMatchObject({ accounts: [{ name: 'a@b.co' }] })
  expect(bitbucket.list()).toMatchObject([{ name: 'a@b.co' }])
})

it('lists the latest iteration’s files with renames, without diffs when it names no commits, and says when more follow', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-azure-files-'))
  dirs.push(dir)
  execFileSync('git', ['init', '-q', '-b', 'fix/login'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'https://dev.azure.com/acme/Web%20App/_git/site'], { cwd: dir })
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'pat')
  const base = 'https://dev.azure.com/acme/Web%20App/_apis/git/repositories/site/pullrequests/7/iterations'
  let nextTop: number | undefined
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === `${base}?api-version=7.1`) return new Response(JSON.stringify({ value: [{ id: 1 }, { id: 3 }] }))
      if (url === `${base}/3/changes?$top=${FILES_PAGE}&api-version=7.1`)
        return new Response(
          JSON.stringify({
            changeEntries: [
              { item: { path: '/src', gitObjectType: 'tree' }, changeType: 'edit' },
              { item: { path: '/src/a.ts', gitObjectType: 'blob' }, changeType: 'edit' },
              {
                item: { path: '/src/new.ts', gitObjectType: 'blob' },
                changeType: 'edit, rename',
                originalPath: '/src/old.ts',
              },
              { item: { path: '/README.md', gitObjectType: 'blob' }, changeType: 'add' },
              { item: { path: '/gone.ts', gitObjectType: 'blob' }, changeType: 'delete' },
              { item: { path: '/odd.ts', gitObjectType: 'blob' }, changeType: 'undelete' },
            ],
            ...(nextTop ? { nextSkip: FILES_PAGE, nextTop } : {}),
          }),
        )
      return new Response('', { status: 404 })
    }),
  )
  const url = 'https://dev.azure.com/acme/Web%20App/_git/site/pullrequest/7'
  const none = { additions: 0, deletions: 0, patch: null }
  try {
    expect(await pullRequestFiles(dir, url)).toEqual({
      files: [
        { path: 'src/a.ts', status: 'modified', ...none },
        { path: 'src/new.ts', previousPath: 'src/old.ts', status: 'renamed', ...none },
        { path: 'README.md', status: 'added', ...none },
        { path: 'gone.ts', status: 'removed', ...none },
        { path: 'odd.ts', status: 'changed', ...none },
      ],
      more: false,
    })
    nextTop = 100
    expect((await pullRequestFiles(dir, url)).more).toBe(true)
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('builds each file’s patch and counts from its versions at the merge base and the source commit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-azure-patches-'))
  dirs.push(dir)
  execFileSync('git', ['init', '-q', '-b', 'fix/login'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'https://dev.azure.com/acme/Web%20App/_git/site'], { cwd: dir })
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'pat')
  const repo = 'https://dev.azure.com/acme/Web%20App/_apis/git/repositories/site'
  const base = `${repo}/pullrequests/7/iterations`
  const texts: Record<string, string> = {
    'base:/src/a.ts': 'one\ntwo\nthree\n',
    'head:/src/a.ts': 'one\n2\nthree\nfour\n',
    'base:/src/old.ts': 'keep\n',
    'head:/src/new.ts': 'keep\nmore\n',
    'head:/README.md': '# Site\n',
    'base:/gone.ts': 'bye\n',
    'base:/logo.png': 'PNG\x00\x00',
    'head:/logo.png': 'PNG\x00\x01',
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === `${base}?api-version=7.1`)
        return new Response(
          JSON.stringify({
            value: [
              { id: 1, sourceRefCommit: { commitId: 'old' }, commonRefCommit: { commitId: 'base' } },
              { id: 2, sourceRefCommit: { commitId: 'head' }, commonRefCommit: { commitId: 'base' } },
            ],
          }),
        )
      if (url === `${base}/2/changes?$top=${FILES_PAGE}&api-version=7.1`)
        return new Response(
          JSON.stringify({
            changeEntries: [
              { item: { path: '/src/a.ts' }, changeType: 'edit' },
              { item: { path: '/src/new.ts' }, changeType: 'edit, rename', originalPath: '/src/old.ts' },
              { item: { path: '/README.md' }, changeType: 'add' },
              { item: { path: '/gone.ts' }, changeType: 'delete' },
              { item: { path: '/logo.png' }, changeType: 'edit' },
              { item: { path: '/missing.ts' }, changeType: 'edit' },
            ],
          }),
        )
      const item = new URL(url)
      if (item.pathname.endsWith('/site/items')) {
        const text = texts[`${item.searchParams.get('versionDescriptor.version')}:${item.searchParams.get('path')}`]
        return text === undefined ? new Response('', { status: 404 }) : new Response(text)
      }
      return new Response('', { status: 404 })
    }),
  )
  try {
    const { files } = await pullRequestFiles(dir, 'https://dev.azure.com/acme/Web%20App/_git/site/pullrequest/7')
    expect(files).toEqual([
      {
        path: 'src/a.ts',
        status: 'modified',
        additions: 2,
        deletions: 1,
        patch: '@@ -1,3 +1,4 @@\n one\n-two\n+2\n three\n+four',
      },
      {
        path: 'src/new.ts',
        previousPath: 'src/old.ts',
        status: 'renamed',
        additions: 1,
        deletions: 0,
        patch: '@@ -1 +1,2 @@\n keep\n+more',
      },
      { path: 'README.md', status: 'added', additions: 1, deletions: 0, patch: '@@ -0,0 +1 @@\n+# Site' },
      { path: 'gone.ts', status: 'removed', additions: 0, deletions: 1, patch: '@@ -1 +0,0 @@\n-bye' },
      // A binary file, and one that cannot be read, stay listed without a patch.
      { path: 'logo.png', status: 'modified', additions: 0, deletions: 0, patch: null },
      { path: 'missing.ts', status: 'modified', additions: 0, deletions: 0, patch: null },
    ])
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

it('reads a pull request’s threads as its timeline: comments, votes, reviewers, status and pushes, oldest first', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-azure-timeline-'))
  dirs.push(dir)
  execFileSync('git', ['init', '-q', '-b', 'fix/login'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'https://dev.azure.com/acme/Web%20App/_git/site'], { cwd: dir })
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'pat')
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 8, 10, minute)).toISOString()
  const identities = { '1': { displayName: 'Ana' }, '2': { displayName: 'Bo' }, '3': { displayName: 'Cy' } }
  const system = (id: number, minute: number, properties: Record<string, string>) => ({
    id,
    publishedDate: at(minute),
    identities,
    properties: Object.fromEntries(Object.entries(properties).map(([key, value]) => [key, { $value: value }])),
    comments: [
      {
        id: 1,
        commentType: 'system',
        content: 'Microsoft.VisualStudio.Services.TFS updated',
        publishedDate: at(minute),
      },
    ],
  })
  let threads: unknown[] = [
    system(10, 9, {
      CodeReviewThreadType: 'StatusUpdate',
      CodeReviewStatus: 'Completed',
      CodeReviewStatusUpdatedByIdentity: '1',
    }),
    system(11, 8, {
      CodeReviewThreadType: 'StatusUpdate',
      CodeReviewStatus: 'Active',
      CodeReviewStatusUpdatedByIdentity: '1',
    }),
    system(12, 7, {
      CodeReviewThreadType: 'StatusUpdate',
      CodeReviewStatus: 'Abandoned',
      CodeReviewStatusUpdatedByIdentity: '1',
    }),
    system(13, 6, { CodeReviewThreadType: 'RefUpdate', CodeReviewRefUpdatedByIdentity: '1' }),
    system(14, 5, { CodeReviewThreadType: 'VoteUpdate', CodeReviewVoteResult: '-10', CodeReviewVotedByIdentity: '3' }),
    system(15, 4, { CodeReviewThreadType: 'VoteUpdate', CodeReviewVoteResult: '0', CodeReviewVotedByIdentity: '2' }),
    system(16, 3, { CodeReviewThreadType: 'VoteUpdate', CodeReviewVoteResult: '5', CodeReviewVotedByIdentity: '2' }),
    system(17, 2, {
      CodeReviewThreadType: 'ReviewersUpdate',
      CodeReviewReviewersUpdatedAddedIdentity: '[2,3]',
      CodeReviewReviewersUpdatedByIdentity: '1',
    }),
    system(18, 2, { CodeReviewThreadType: 'PolicyStatusUpdate' }),
    { id: 19, isDeleted: true, comments: [{ id: 1, commentType: 'text', content: 'gone', publishedDate: at(1) }] },
    {
      id: 20,
      publishedDate: at(1),
      comments: [
        {
          id: 1,
          commentType: 'text',
          content: `${'Rename this. '.repeat(20)}\nMore`,
          publishedDate: at(1),
          author: { displayName: 'Bo' },
        },
        { id: 2, commentType: 'text', content: 'Done', publishedDate: at(4), author: { displayName: 'Ana' } },
        { id: 3, commentType: 'text', content: 'old', isDeleted: true, publishedDate: at(4) },
      ],
    },
  ]
  const requested: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requested.push(url)
      return new Response(JSON.stringify({ value: threads }))
    }),
  )
  const url = 'https://dev.azure.com/acme/Web%20App/_git/site/pullrequest/7'
  try {
    const events = await pullRequestTimeline(dir, url)
    expect(requested).toEqual([
      'https://dev.azure.com/acme/Web%20App/_apis/git/repositories/site/pullrequests/7/threads?api-version=7.1',
    ])
    expect(events.map((event) => [event.kind, event.actor, event.verdict ?? null])).toEqual([
      ['comment', 'Bo', null],
      ['review-requested', 'Ana', null],
      ['review-requested', 'Ana', null],
      ['review', 'Bo', 'approved'],
      ['comment', 'Ana', null],
      ['review', 'Cy', 'changes-requested'],
      ['commit', 'Ana', null],
      ['closed', 'Ana', null],
      ['reopened', 'Ana', null],
      ['merged', 'Ana', null],
    ])
    expect([events[1]!.text, events[2]!.text]).toEqual(['Bo', 'Cy'])
    expect(events[0]).toMatchObject({ at: Date.parse(at(1)), url: `${url}?discussionId=20` })
    expect(events[0]!.text).toHaveLength(200)
    expect(events[0]!.text?.endsWith('…')).toBe(true)
    threads = Array.from({ length: 60 }, (_, i) => ({
      id: i,
      comments: [{ id: 1, commentType: 'text', content: `note ${i}`, publishedDate: at(60 - i) }],
    }))
    const latest = await pullRequestTimeline(dir, url)
    expect(latest).toHaveLength(50)
    expect([latest[0]!.text, latest[49]!.text]).toEqual(['note 49', 'note 0'])
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

/** A checkout on the Web App project's `site` repository and a fake Azure DevOps that records every request. */
function fakeAzure(answer: (method: string, path: string) => Response | undefined) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-azure-write-'))
  dirs.push(dir)
  execFileSync('git', ['init', '-q', '-b', 'fix/login'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'https://dev.azure.com/acme/Web%20App/_git/site'], { cwd: dir })
  vi.stubEnv('AZURE_DEVOPS_EXT_PAT', 'pat')
  const calls: [string, string, unknown][] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const path = url.replace('https://dev.azure.com/acme', '').replace('/Web%20App/_apis', '')
      calls.push([method, path, init?.body ? JSON.parse(String(init.body)) : undefined])
      return (
        answer(method, path.replace(/[?&]api-version=[^&]*$/, '')) ??
        new Response(method === 'GET' ? '{"value":[]}' : '{}')
      )
    }),
  )
  return {
    dir,
    calls,
    done: () => {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    },
  }
}

const prUrl = 'https://dev.azure.com/acme/Web%20App/_git/site/pullrequest/7'
const pr = '/git/repositories/site/pullrequests/7'
const json = (value: unknown) => new Response(JSON.stringify(value))

it('maps every thread status onto Azure DevOps’s own, and keeps comment ids as thread/comment', async () => {
  const fake = fakeAzure((method, path) =>
    method === 'POST' && path === `${pr}/threads` ? json({ id: 31, comments: [{ id: 1 }] }) : undefined,
  )
  try {
    for (const status of ['active', 'resolved', 'wont-fix', 'by-design', 'closed'] as const)
      await setThreadStatus(fake.dir, prUrl, '5', status)
    expect(fake.calls.map((call) => call[2])).toEqual([
      { status: 'active' },
      { status: 'fixed' },
      { status: 'wontFix' },
      { status: 'byDesign' },
      { status: 'closed' },
    ])
    await expect(comment(fake.dir, prUrl, 'Tests pass')).resolves.toBe('31/1')
    expect(fake.calls.at(-1)?.[2]).toEqual({
      comments: [{ parentCommentId: 0, content: 'Tests pass', commentType: 1 }],
      status: 'active',
    })
    await lineComment(fake.dir, prUrl, { path: 'src/a.ts', line: 9, startLine: 7, body: 'Use', suggestion: 'x()' })
    expect(fake.calls.at(-1)?.[2]).toMatchObject({
      comments: [{ content: 'Use\n\n```suggestion\nx()\n```' }],
      threadContext: {
        filePath: '/src/a.ts',
        rightFileStart: { line: 7, offset: 1 },
        rightFileEnd: { line: 9, offset: 1 },
      },
    })
    await lineComment(fake.dir, prUrl, { path: 'src/a.ts', line: 3, side: 'old', body: 'Gone' })
    expect(fake.calls.at(-1)?.[2]).toMatchObject({
      threadContext: { leftFileStart: { line: 3 }, leftFileEnd: { line: 3 } },
    })
    await editComment(fake.dir, prUrl, '31/2', 'Edited')
    expect(fake.calls.at(-1)).toEqual(['PATCH', `${pr}/threads/31/comments/2?api-version=7.1`, { content: 'Edited' }])
    await expect(editComment(fake.dir, prUrl, '31', 'x')).rejects.toThrow('not an Azure DevOps comment id')
  } finally {
    fake.done()
  }
})

it('likes through the preview endpoint, refuses other reactions and assignees, and resets the vote to withdraw', async () => {
  const fake = fakeAzure((method, path) => {
    if (path === '/_apis/connectionData') return json({ authenticatedUser: { id: 'u-me' } })
    return undefined
  })
  try {
    await react(fake.dir, prUrl, '31/2', 'thumbs-up', true)
    expect(fake.calls.at(-1)).toEqual([
      'DELETE',
      `${pr}/threads/31/comments/2/likes?api-version=7.1-preview.1`,
      undefined,
    ])
    await expect(react(fake.dir, prUrl, '31/2', 'heart', false)).rejects.toThrow('only likes')
    await expect(updatePullRequest(fake.dir, prUrl, { assignees: { add: ['bo'], remove: [] } })).rejects.toThrow(
      'Azure DevOps has no assignees.',
    )
    await withdrawReview(fake.dir, prUrl)
    expect(fake.calls.at(-1)).toEqual(['PUT', `${pr}/reviewers/u-me?api-version=7.1`, { vote: 0 }])
    await updatePullRequest(fake.dir, prUrl, {
      title: 'T',
      base: 'next',
      labels: { add: ['bug'], remove: ['old one'] },
    })
    expect(fake.calls.slice(-3)).toEqual([
      ['PATCH', `${pr}?api-version=7.1`, { title: 'T', targetRefName: 'refs/heads/next' }],
      ['POST', `${pr}/labels?api-version=7.1-preview.1`, { name: 'bug' }],
      ['DELETE', `${pr}/labels/old%20one?api-version=7.1-preview.1`, undefined],
    ])
  } finally {
    fake.done()
  }
})

it('sets auto-complete as the viewer and queues only failed build validations again', async () => {
  const build = '0609b952-1397-4640-95ec-e00a01b2c241'
  const fake = fakeAzure((method, path) => {
    if (path === '/_apis/connectionData') return json({ authenticatedUser: { id: 'u-me' } })
    if (method === 'GET' && path === pr) return json({ ...listRow, repository: { project: { id: 'p1' } } })
    if (path.startsWith('/policy/evaluations?'))
      return json({
        value: [
          { evaluationId: 'e1', status: 'rejected', configuration: { type: { id: build } } },
          { evaluationId: 'e2', status: 'approved', configuration: { type: { id: build } } },
          { evaluationId: 'e3', status: 'broken', configuration: { type: { id: build } } },
          { evaluationId: 'e4', status: 'rejected', configuration: { type: { id: 'other' } } },
        ],
      })
    return undefined
  })
  try {
    await pullRequestAction(fake.dir, prUrl, { kind: 'auto-merge', method: 'squash', deleteBranch: true })
    expect(fake.calls.at(-1)).toEqual([
      'PATCH',
      `${pr}?api-version=7.1`,
      {
        autoCompleteSetBy: { id: 'u-me' },
        completionOptions: { mergeStrategy: 'squash', deleteSourceBranch: true },
      },
    ])
    await expect(rerunChecks(fake.dir, prUrl)).resolves.toMatchObject({ restarted: 2, refused: [] })
    expect(fake.calls.slice(-2)).toEqual([
      ['PATCH', '/policy/evaluations/e1?api-version=7.1-preview.1', undefined],
      ['PATCH', '/policy/evaluations/e3?api-version=7.1-preview.1', undefined],
    ])
  } finally {
    fake.done()
  }
})

it('offers the reviewers and the project team, reads the labels, and asks a team member not yet reviewing', async () => {
  const fake = fakeAzure((method, path) => {
    if (path === '/_apis/projects/Web%20App') return json({ defaultTeam: { id: 'team-1' } })
    if (method === 'POST' && path === '/_apis/IdentityPicker/Identities')
      return json({
        results: [
          {
            identities: [
              { localId: 'u-zed', displayName: 'Zed Ng', signInAddress: 'zed@acme.dev', entityType: 'User' },
              { displayName: 'Never Joined', mail: 'nj@acme.dev', entityType: 'User' },
              { localId: 'u-ana', displayName: 'Ana', entityType: 'User' },
            ],
          },
        ],
      })
    if (path === '/_apis/projects/Web%20App/teams/team-1/members?$top=200')
      return json({
        value: [
          {
            identity: { id: 'u-dee', displayName: 'Dee Ray', uniqueName: 'dee@acme.dev', imageUrl: 'https://x/d.png' },
          },
          { identity: { id: 'g-1', displayName: 'Web Team', isContainer: true } },
          { identity: { id: 'u-ana', displayName: 'Ana' } },
        ],
      })
    if (method === 'GET' && path === pr)
      return json({
        pullRequestId: 7,
        title: 'Login',
        status: 'active',
        sourceRefName: 'refs/heads/fix/login',
        targetRefName: 'refs/heads/main',
        createdBy: { id: 'u-ana', displayName: 'Ana' },
        reviewers: [{ id: 'u-bo', displayName: 'Bo', vote: 0 }],
      })
    if (path === `${pr}/labels`)
      return json({
        value: [
          { name: 'ui', active: true },
          { name: 'old', active: false },
        ],
      })
    return undefined
  })
  try {
    const found = await forgeAdapter('azure').pullRequestCandidates(fake.dir, prUrl)
    expect(found.reviewers).toEqual([
      { login: 'Bo' },
      { login: 'Dee Ray', name: 'dee@acme.dev', avatarUrl: 'https://x/d.png' },
    ])
    expect(found).toMatchObject({ assignees: null, labels: [], milestones: null })
    expect(found.current).toEqual({ reviewers: ['Bo'], assignees: [], labels: ['ui'], milestone: null })
    await forgeAdapter('azure').requestReviews(fake.dir, prUrl, ['dee@acme.dev'])
    expect(fake.calls.at(-1)?.slice(0, 3)).toEqual(['PUT', `${pr}/reviewers/u-dee?api-version=7.1`, { vote: 0 }])
    // Typing searches the organization's directory, as Azure DevOps's own reviewer box does: someone who never joined
    // the organization has no id to ask, and the author cannot review.
    expect(await forgeAdapter('azure').searchPeople!(fake.dir, prUrl, 'ze')).toEqual([
      { login: 'Zed Ng', name: 'zed@acme.dev' },
    ])
    expect(fake.calls.at(-2)?.slice(0, 3)).toMatchObject([
      'POST',
      expect.stringContaining('IdentityPicker'),
      { query: 'ze' },
    ])
    // Someone found there, outside the project's team, can be asked.
    await forgeAdapter('azure').requestReviews(fake.dir, prUrl, ['Zed Ng'])
    expect(fake.calls.at(-1)?.slice(0, 3)).toEqual(['PUT', `${pr}/reviewers/u-zed?api-version=7.1`, { vote: 0 }])
    await expect(forgeAdapter('azure').requestReviews(fake.dir, prUrl, ['Nobody'])).rejects.toThrow(
      'no one in this organization named Nobody',
    )
    await expect(forgeAdapter('azure').updatePullRequest(fake.dir, prUrl, { milestone: '1' })).rejects.toThrow(
      'Azure DevOps has no milestones.',
    )
  } finally {
    fake.done()
  }
})

it('casts each of Azure DevOps’s votes, closing the summary only when the vote approves', async () => {
  const fake = fakeAzure((method, path) => {
    if (path === '/_apis/connectionData') return json({ authenticatedUser: { id: 'u-me' } })
    if (method === 'POST' && path === `${pr}/threads`) return json({ id: 40, comments: [{ id: 1 }] })
    return undefined
  })
  try {
    const votes: [ReviewVerdict, number][] = [
      ['approve', 10],
      ['approve-with-suggestions', 5],
      ['request-changes', -5],
      ['reject', -10],
    ]
    for (const [verdict, vote] of votes) {
      await submitReview(fake.dir, prUrl, { verdict, body: 'Summary', comments: [] })
      const [summary, cast] = fake.calls.filter((call) => call[0] !== 'GET').slice(-2)
      expect(summary?.[2]).toMatchObject({ status: vote > 0 ? 'closed' : 'active' })
      expect(cast).toEqual(['PUT', `${pr}/reviewers/u-me?api-version=7.1`, { vote }])
    }
  } finally {
    fake.done()
  }
})

it('reads the viewer’s own vote as their review, so the page can offer to reset it', () => {
  expect([10, 5, 0, -5, -10].map(verdictOfVote)).toEqual([
    'approve',
    'approve-with-suggestions',
    null,
    'request-changes',
    'reject',
  ])
  const waiting = { ...listRow, reviewers: [{ id: 'u-bo', displayName: 'Bo', vote: -5 }] }
  expect(parseListPullRequest(waiting, repo, 'u-bo').viewerReview).toEqual({
    verdict: 'request-changes',
    current: true,
  })
  expect(parseListPullRequest(listRow, repo, 'u-ana').viewerReview).toBeUndefined()
})

it('extracts viewer review time and post-review commits, replies and re-requests from Azure threads', () => {
  const t = (iso: string) => Date.parse(iso)
  const threads = [
    {
      id: 1,
      publishedDate: '2026-11-01T10:00:00Z',
      properties: {
        CodeReviewThreadType: { $value: 'VoteUpdate' },
        CodeReviewVoteResult: { $value: -5 },
        CodeReviewVotedByIdentity: { $value: '1' },
      },
      identities: { '1': { id: 'u-bo', displayName: 'Bo' } },
    },
    {
      id: 2,
      publishedDate: '2026-11-01T11:00:00Z',
      properties: {
        CodeReviewThreadType: { $value: 'RefUpdate' },
        CodeReviewRefUpdatedByIdentity: { $value: '1' },
      },
      identities: { '1': { id: 'u-ana', displayName: 'Ana' } },
    },
    {
      id: 3,
      publishedDate: '2026-11-01T09:50:00Z',
      comments: [
        {
          id: 1,
          commentType: 'text',
          content: 'Please add a test',
          publishedDate: '2026-11-01T09:50:00Z',
          author: { id: 'u-bo', displayName: 'Bo' },
        },
        {
          id: 2,
          commentType: 'text',
          content: 'Added!',
          publishedDate: '2026-11-01T12:00:00Z',
          author: { id: 'u-ana', displayName: 'Ana' },
        },
      ],
    },
    {
      id: 4,
      publishedDate: '2026-11-01T12:30:00Z',
      comments: [
        {
          id: 1,
          commentType: 'text',
          content: 'Unrelated thread',
          publishedDate: '2026-11-01T12:30:00Z',
          author: { id: 'u-cy', displayName: 'Cy' },
        },
      ],
    },
    {
      id: 5,
      publishedDate: '2026-11-01T13:00:00Z',
      properties: {
        CodeReviewThreadType: { $value: 'VoteUpdate' },
        CodeReviewVoteResult: { $value: 0 },
        CodeReviewVotedByIdentity: { $value: '1' },
        CodeReviewVotedByInitiatorIdentity: { $value: '2' },
      },
      identities: {
        '1': { id: 'u-bo', displayName: 'Bo' },
        '2': { id: 'u-ana', displayName: 'Ana' },
      },
    },
  ]
  expect(azureViewerReview(threads, 'u-bo', 'request-changes')).toEqual({
    verdict: 'request-changes',
    current: false,
    reviewedAt: t('2026-11-01T10:00:00Z'),
    latestCommitAt: t('2026-11-01T11:00:00Z'),
    latestReplyAt: t('2026-11-01T12:00:00Z'),
    replyCount: 1,
    reRequestedAt: t('2026-11-01T13:00:00Z'),
  })
  // When no review timestamp is found in threads, reviewedAt is omitted so callers fall back safely.
  expect(azureViewerReview([], 'u-bo', 'approve')).toEqual({ verdict: 'approve', current: true })
})

const azureMembersRefused = (team: Response) =>
  fakeAzure((method, path) => {
    if (path === '/_apis/projects/Web%20App') return team.clone()
    if (method === 'POST' && path === '/_apis/IdentityPicker/Identities') return team.clone()
    if (path === '/git/repositories/site/pullrequests?searchCriteria.status=all&$top=50')
      return json({
        value: [
          {
            pullRequestId: 9,
            creationDate: '2026-12-10T10:00:00Z',
            createdBy: { id: 'u-kim', displayName: 'Kim Lee', uniqueName: 'kim@acme.dev' },
            reviewers: [{ id: 'g-1', displayName: 'Web Team', isContainer: true, vote: 0 }],
          },
          {
            pullRequestId: 8,
            creationDate: '2026-11-01T10:00:00Z',
            closedDate: '2026-11-02T10:00:00Z',
            createdBy: { id: 'u-old', displayName: 'Old Hand' },
            reviewers: [{ id: 'u-ana', displayName: 'Ana', vote: 10 }],
          },
        ],
      })
    if (method === 'GET' && path === pr)
      return json({
        pullRequestId: 7,
        title: 'Login',
        status: 'active',
        sourceRefName: 'refs/heads/fix/login',
        targetRefName: 'refs/heads/main',
        createdBy: { id: 'u-ana', displayName: 'Ana' },
        reviewers: [],
      })
    return undefined
  })

it('names the missing scope when the token may not read the team, and offers the latest pull requests’ people', async () => {
  forgetRecentPeople()
  const fake = azureMembersRefused(new Response('', { status: 401 }))
  try {
    const found = await forgeAdapter('azure').pullRequestCandidates(fake.dir, prUrl)
    expect(found.problems).toEqual([
      {
        kind: 'missing-permission',
        host: 'azure',
        scope: 'Project and Team (Read)',
        what: 'people',
        place: 'Web App',
        origin: 'acme',
      },
    ])
    expect(found.peopleFrom).toBe('recent-pull-requests')
    // Newest first, never the pull request's author (Ana) or a team.
    expect(found.reviewers).toEqual([{ login: 'Kim Lee', name: 'kim@acme.dev' }, { login: 'Old Hand' }])
    // Typing searches the same people when the directory refuses too, and someone found there can be asked.
    expect(await forgeAdapter('azure').searchPeople!(fake.dir, prUrl, 'kim')).toEqual([
      { login: 'Kim Lee', name: 'kim@acme.dev' },
    ])
    await forgeAdapter('azure').requestReviews(fake.dir, prUrl, ['Kim Lee'])
    expect(fake.calls.at(-1)?.slice(0, 3)).toEqual(['PUT', `${pr}/reviewers/u-kim?api-version=7.1`, { vote: 0 }])
  } finally {
    fake.done()
  }
})

it('offers Retry, not a missing permission, when Azure DevOps fails to send the team', async () => {
  forgetRecentPeople()
  const fake = azureMembersRefused(new Response('', { status: 500 }))
  try {
    const found = await forgeAdapter('azure').pullRequestCandidates(fake.dir, prUrl)
    expect(found.problems).toEqual([{ kind: 'unavailable', host: 'azure', what: 'people' }])
    expect(found.reviewers.map((person) => person.login)).toEqual(['Kim Lee', 'Old Hand'])
  } finally {
    fake.done()
  }
})

it('re-queues what it can when one build is refused, and counts builds already going', async () => {
  const build = '0609b952-1397-4640-95ec-e00a01b2c241'
  let states: Record<string, string> = { e1: 'rejected', e2: 'broken', e3: 'running' }
  const fake = fakeAzure((method, path) => {
    if (method === 'GET' && path === pr) return json({ ...listRow, repository: { project: { id: 'p1' } } })
    if (path.startsWith('/policy/evaluations?'))
      return json({
        value: Object.entries(states).map(([evaluationId, status]) => ({
          evaluationId,
          status,
          configuration: { type: { id: build } },
        })),
      })
    if (method === 'PATCH' && path.includes('/e2')) return new Response('{"message":"No access"}', { status: 403 })
    return undefined
  })
  try {
    const partial = await rerunChecks(fake.dir, prUrl)
    expect(partial).toMatchObject({ restarted: 1, later: [], running: 1 })
    expect(partial.refused).toHaveLength(1)
    states = { e1: 'queued', e2: 'running', e3: 'approved' }
    const sent = fake.calls.filter((call) => call[0] === 'PATCH').length
    await expect(rerunChecks(fake.dir, prUrl)).resolves.toEqual({ restarted: 0, later: [], running: 2, refused: [] })
    expect(fake.calls.filter((call) => call[0] === 'PATCH')).toHaveLength(sent)
  } finally {
    fake.done()
  }
})

it('lists whose turn a pull request is, and when a reviewer last voted to wait', async () => {
  const says = (id: number, name: string, minute: number) => ({
    id,
    commentType: 'text',
    content: 'Text',
    publishedDate: `2026-01-02T00:0${minute}:00Z`,
    author: { id: `u-${name.toLowerCase()}`, displayName: name },
  })
  const vote = (value: number, minute: number) => ({
    id: 90 + minute,
    publishedDate: `2026-01-02T00:0${minute}:00Z`,
    properties: { CodeReviewThreadType: { $value: 'VoteUpdate' }, CodeReviewVoteResult: { $value: value } },
    comments: [],
  })
  const open = { id: 5, status: 'active', threadContext: { filePath: '/a.ts' }, comments: [says(1, 'Bo', 1)] }
  const fake = fakeAzure((_method, path) => {
    if (path === '/_apis/connectionData') return json({ authenticatedUser: { id: 'u-ana' } })
    if (path.startsWith('/git/repositories/site/pullrequests?'))
      return json({ value: [{ ...listRow, reviewers: [{ id: 'u-bo', displayName: 'Bo', vote: -5 }] }] })
    if (path === `${pr}/threads`) return json({ value: [open, vote(-5, 2), vote(10, 4)] })
    return undefined
  })
  try {
    const read = async () => {
      const list = await forgeAdapter('azure').listPullRequests(fake.dir, { includeClosed: false })
      return list.pullRequests[0]!
    }
    expect(await read()).toMatchObject({
      reviewDecision: 'changes-requested',
      openThreads: 1,
      changesRequestedAt: Date.parse('2026-01-02T00:02:00Z'),
      answers: { waiting: 1, on: [] },
    })
    open.comments.push(says(2, 'Ana', 5))
    expect((await read()).answers).toEqual({
      waiting: 0,
      on: ['Bo'],
      repliedAt: Date.parse('2026-01-02T00:05:00Z'),
    })
  } finally {
    fake.done()
  }
})

it('reads one by its link, and tells none with that number from a repository it cannot see', async () => {
  let found = true
  let visible = true
  const fake = fakeAzure((_method, path) => {
    if (path === '/_apis/connectionData') return new Response(JSON.stringify({ authenticatedUser: { id: 'u-ana' } }))
    if (path === '/git/repositories/site/pullrequests/7')
      return new Response(JSON.stringify(listRow), { status: found ? 200 : 404 })
    if (path === '/git/repositories/site') return new Response('{}', { status: visible ? 200 : 404 })
    return new Response('{"value":[]}')
  })
  try {
    const read = () =>
      forgeAdapter('azure').onePullRequest(fake.dir, 'https://dev.azure.com/acme/Web%20App/_git/site/pullrequest/7')
    expect(await read()).toMatchObject({ availability: 'ready', pullRequests: [{ number: 7 }] })
    found = false
    expect(await read()).toMatchObject({ availability: 'ready', pullRequests: [] })
    visible = false
    await expect(read()).rejects.toThrow()
  } finally {
    fake.done()
  }
})

describe('completing without a review', () => {
  const now = { kind: 'merge', method: 'squash', deleteBranch: true, head: 'abc123', withoutReview: true } as const
  const bypass = { bypassPolicy: true, bypassReason: 'Merged without review from Ramu.' }
  const asked = { id: 'u-bo', displayName: 'Bo', vote: 0 }
  type Policy = { status: string; configuration: { type: { id: string }; isBlocking: boolean } }
  const reviewPolicy: Policy = {
    status: 'queued',
    configuration: { type: { id: 'fd2167ab-b0be-447a-8ec8-39368250530e' }, isBlocking: true },
  }

  /** A pull request that is completed by the first PATCH unless `refuse` says how Azure DevOps answers it. */
  function served(given: {
    row?: object
    policies?: Policy[] | null
    allowed?: boolean
    refuse?: 'at once' | 'later'
  }) {
    let row: object = {
      ...listRow,
      reviewers: [asked],
      mergeStatus: 'succeeded',
      repository: { id: 'r1', project: { id: 'p1' } },
      ...given.row,
    }
    const fake = fakeAzure((method, path) => {
      if (path === pr && method === 'GET') return json(row)
      if (path === pr && method === 'PATCH') {
        if (fake.calls.filter(([verb]) => verb === 'PATCH').length > 1) return json({})
        if (given.refuse === 'at once') return new Response('{"message":"TF401027: not permitted"}', { status: 403 })
        row = given.refuse
          ? { ...row, mergeStatus: 'rejectedByPolicy', mergeFailureMessage: 'A reviewer is required' }
          : { ...row, status: 'completed' }
        return json(row)
      }
      if (path.startsWith('/policy/evaluations?'))
        return given.policies === null ? new Response('{}', { status: 500 }) : json({ value: given.policies ?? [] })
      if (path.startsWith('/_apis/permissions/')) return json({ value: [given.allowed ?? true] })
      return undefined
    })
    const written = () => fake.calls.filter(([verb]) => verb === 'PATCH').map((call) => call[2])
    return { ...fake, written }
  }
  const options = (missing: object) =>
    expect.objectContaining({ missingReview: { ...missing, base: 'main', head: 'abc123' } })

  it('completes without skipping a policy where nothing requires the reviewer', async () => {
    const fake = served({})
    try {
      expect(await mergeOptions(fake.dir, prUrl)).toEqual(options({ from: ['Bo'], optional: true }))
      await pullRequestAction(fake.dir, prUrl, now)
      expect(fake.written()).toEqual([
        {
          status: 'completed',
          lastMergeSourceCommit: { commitId: 'abc123' },
          completionOptions: { mergeStrategy: 'squash', deleteSourceBranch: true },
        },
      ])
    } finally {
      fake.done()
    }
  })

  it.each([
    ['a policy', { policies: [reviewPolicy] }],
    ['a reviewer marked required by hand', { row: { reviewers: [{ ...asked, isRequired: true }] } }],
  ])('skips the policies, with a reason, for %s when the account may', async (_name, given) => {
    const fake = served(given)
    try {
      expect(await mergeOptions(fake.dir, prUrl)).toEqual(options({ from: ['Bo'], required: true }))
      await pullRequestAction(fake.dir, prUrl, now)
      expect(fake.written()).toMatchObject([{ status: 'completed', completionOptions: bypass }])
    } finally {
      fake.done()
    }
  })

  it.each([
    ['the account may not', { policies: [reviewPolicy], allowed: false }, now, REVIEW_REFUSED.permission],
    ['new commits arrived', { policies: [reviewPolicy] }, { ...now, head: 'abc000' }, MERGE_WAIT.moved],
    ['the policies cannot be read', { policies: null }, now, MERGE_WAIT.notOnlyReview],
    [
      'comments are open too',
      {
        policies: [
          reviewPolicy,
          {
            ...reviewPolicy,
            configuration: { type: { id: 'c6a1889d-b943-4856-b76f-9e46bb6b0df2' }, isBlocking: true },
          },
        ],
      },
      now,
      MERGE_WAIT.notOnlyReview,
    ],
  ])('sends nothing when %s', async (_name, given, action, reason) => {
    const fake = served(given)
    try {
      await expect(pullRequestAction(fake.dir, prUrl, action)).rejects.toThrow(reason)
      expect(fake.written()).toEqual([])
    } finally {
      fake.done()
    }
  })

  it.each([
    ['at once' as const, 'not permitted'],
    ['later' as const, 'A reviewer is required'],
  ])('takes the bypass back off an auto-complete when it is refused %s, and says why', async (refuse, reason) => {
    const completionOptions = { mergeStrategy: 'squash', deleteSourceBranch: true }
    const fake = served({
      policies: [reviewPolicy],
      refuse,
      row: { autoCompleteSetBy: { id: 'u-me' }, completionOptions },
    })
    try {
      await expect(pullRequestAction(fake.dir, prUrl, now)).rejects.toThrow(reason)
      expect(fake.written()).toMatchObject([
        { completionOptions: bypass },
        { completionOptions: { ...completionOptions, bypassPolicy: false } },
      ])
      expect(fake.written()[1]).not.toHaveProperty('autoCompleteSetBy')
    } finally {
      fake.done()
    }
  })
})
