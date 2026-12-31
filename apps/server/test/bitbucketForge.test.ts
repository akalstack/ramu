import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bitbucketApi,
  bitbucketMergeOptions,
  bitbucketSummary,
  bitbucketViewerReview,
  parseBitbucketRemote,
  parseComments,
  parseListPullRequest,
  parsePullRequest,
  parseRepositories,
  parseStatuses,
  pipelineNumber,
  pullRequestAction,
  pullRequestFiles,
  pullRequestTimeline,
  checksFeedback,
  lineComment,
  rerunChecks,
  setThreadStatus,
  submitReview,
  updatePullRequest,
  withdrawReview,
  hasConflicts,
  mergeOptions,
  onePullRequest,
} from '../src/workspace/forge/bitbucket'
import { forgeAdapter } from '../src/workspace/forge/adapter'
import { FILES_PAGE, PATCH_LIMIT } from '../src/workspace/forge/adapter'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { bitbucketCredential } from '../src/workspace/forge/bitbucketCredentials'
import { adapterForOrigin } from '../src/workspace/forge/route'
import { forgetRecentPeople } from '../src/workspace/forge/problems'

it('reads workspace and repository from every bitbucket.org remote form, and nothing else', () => {
  const expected = { workspace: 'acme', slug: 'app' }
  expect(parseBitbucketRemote('https://ahmad@bitbucket.org/acme/app.git')).toEqual(expected)
  expect(parseBitbucketRemote('git@bitbucket.org:acme/app.git')).toEqual(expected)
  expect(parseBitbucketRemote('ssh://git@bitbucket.org/acme/app')).toEqual(expected)
  expect(parseBitbucketRemote('https://github.com/acme/app.git')).toBeNull()
  expect(parseBitbucketRemote('https://bitbucket.org/acme')).toBeNull()
})

it('routes bitbucket.org to its own adapter', async () => {
  expect((await adapterForOrigin('bitbucket.org')).id).toBe('bitbucket')
})

it('maps build statuses and reviewers onto the shared pull request shape', () => {
  const checks = parseStatuses([
    { key: 'b', name: 'test', state: 'FAILED', url: 'https://ci/1' },
    { key: 'a', state: 'SUCCESSFUL' },
    { key: 'c', name: 'deploy', state: 'INPROGRESS' },
    { key: 'd', name: 'lint', state: 'STOPPED' },
  ])
  expect(checks.map((check) => [check.name, check.state])).toEqual([
    ['a', 'success'],
    ['deploy', 'pending'],
    ['lint', 'skipped'],
    ['test', 'failure'],
  ])
  // A stopped build gave no verdict, so a held merge waits for one instead of going past it.
  expect(checks.filter((check) => check.cancelled).map((check) => check.name)).toEqual(['lint'])
  const raw = {
    id: 7,
    title: 'Fix login',
    state: 'OPEN' as const,
    source: { branch: { name: 'fix' }, commit: { hash: 'abc123' } },
    destination: { branch: { name: 'main' } },
    links: { html: { href: 'https://bitbucket.org/acme/app/pull-requests/7' } },
    participants: [
      { role: 'REVIEWER', approved: true, state: 'approved' },
      { role: 'REVIEWER', approved: false, state: 'changes_requested' },
    ],
  }
  expect(parsePullRequest(raw, checks)).toMatchObject({
    number: 7,
    state: 'open',
    baseBranch: 'main',
    headBranch: 'fix',
    headCommit: 'abc123',
    reviewDecision: 'changes-requested',
  })
  expect(parsePullRequest({ ...raw, state: 'MERGED', participants: [] }, []).reviewDecision).toBeNull()
})

const listRow = {
  id: 3,
  title: 'Add search',
  state: 'OPEN' as const,
  source: { branch: { name: 's' }, repository: { full_name: 'acme/app' } },
  destination: { branch: { name: 'main' }, repository: { full_name: 'acme/app' } },
  links: { html: { href: 'https://bitbucket.org/acme/app/pull-requests/3' } },
  author: { uuid: '{ana}', nickname: 'ana' },
  reviewers: [{ uuid: '{bo}', nickname: 'bo' }],
  participants: [{ role: 'REVIEWER', approved: true, user: { uuid: '{bo}', nickname: 'bo' } }],
  updated_on: '2026-01-02T00:00:00Z',
}

it('says who a pull request still waits on, and who asked for changes', () => {
  const reviewers = [
    { uuid: '{bo}', nickname: 'bo' },
    { uuid: '{cy}', nickname: 'cy' },
  ]
  const pending = parseListPullRequest(
    { ...listRow, reviewers, participants: [{ role: 'REVIEWER', approved: false, user: reviewers[1] }] },
    { uuid: '{ana}' },
  )
  // Bitbucket's list does not say how many approvals a branch needs, so it names who was asked.
  expect(pending.waiting).toMatchObject({ approvals: null, from: ['bo', 'cy'] })
  const changes = parseListPullRequest(
    {
      ...listRow,
      reviewers,
      participants: [{ role: 'REVIEWER', approved: false, state: 'changes_requested', user: reviewers[1] }],
    },
    { uuid: '{ana}' },
  )
  expect(changes.waiting).toMatchObject({ changesBy: ['cy'] })
  expect(parseListPullRequest(listRow, { uuid: '{ana}' }).waiting).toBeUndefined()
})

it('lists pull requests grouped by the viewer’s part in them, leaving unknown facts unknown', () => {
  expect(parseListPullRequest(listRow, { uuid: '{ana}' })).toMatchObject({
    number: 3,
    author: 'ana',
    fork: false,
    reviewDecision: 'approved',
    checks: null,
    mergeable: 'unknown',
    openThreads: null,
    requestedReviewers: ['bo'],
    group: 'mine',
    updatedAt: Date.parse('2026-01-02T00:00:00Z'),
  })
  expect(parseListPullRequest(listRow, { uuid: '{bo}' }).group).toBe('review')
  const fork = { ...listRow, source: { ...listRow.source, repository: { full_name: 'eve/app' } } }
  expect(parseListPullRequest(fork, null)).toMatchObject({ group: 'other', fork: true })
})

it('offers the target branch’s merge strategies and explains what blocks the merge', () => {
  const pr = {
    ...listRow,
    destination: { ...listRow.destination, branch: { name: 'main', merge_strategies: ['squash', 'fast_forward'] } },
  }
  const clean = { checks: [], conflicts: false, permission: 'write' }
  expect(bitbucketMergeOptions(pr, clean)).toEqual({
    methods: ['squash', 'rebase'],
    blockers: [],
    canDeleteBranch: true,
  })
  expect(bitbucketMergeOptions(listRow, clean).methods).toEqual(['squash', 'merge', 'rebase'])
  expect(
    bitbucketMergeOptions(
      { ...pr, draft: true, close_source_branch: true },
      { checks: [{ name: 'ci', state: 'failure', url: null }], conflicts: true, permission: 'read' },
    ),
  ).toEqual({
    methods: ['squash', 'rebase'],
    blockers: [
      'It is a draft. Mark it ready for review first.',
      'It has conflicts with its base branch.',
      'Some checks are failing.',
      'This account cannot merge into this repository.',
    ],
    canDeleteBranch: false,
  })
})

it('threads replies under their top-level comment and trusts only the author, reviewers, the viewer and apps', () => {
  const threads = parseComments(
    [
      {
        id: 1,
        content: { raw: 'Handle empty input' },
        inline: { path: 'src/search.ts', to: 12, outdated: true },
        user: { uuid: '{bo}', nickname: 'bo' },
        resolution: { type: 'resolved' },
        created_on: '2026-01-02T00:00:00Z',
      },
      { id: 2, content: { raw: 'Done' }, parent: { id: 1 }, user: { uuid: '{ana}', nickname: 'ana' } },
      { id: 3, content: { raw: 'Deep reply' }, parent: { id: 2 }, user: { uuid: '{eve}', nickname: 'eve' } },
      { id: 4, content: { raw: 'Why?' }, user: { uuid: '{eve}', nickname: 'eve' } },
      { id: 5, content: { raw: 'Gone' }, deleted: true },
      { id: 6, content: { raw: 'Draft' }, pending: true },
      { id: 7, content: { raw: 'Scan passed' }, user: { uuid: '{app}', nickname: 'scanner', type: 'app_user' } },
      { id: 8, content: { raw: 'Note to self' }, user: { uuid: '{me}', nickname: 'me' } },
    ],
    listRow,
    { uuid: '{me}' },
  )
  expect(threads.map((thread) => [thread.id, thread.resolved, thread.outdated])).toEqual([
    ['1', true, true],
    ['4', false, false],
    ['7', false, false],
    ['8', false, false],
  ])
  expect(threads[0]).toMatchObject({ path: 'src/search.ts', line: 12 })
  expect(threads[0]!.comments.map((comment) => [comment.id, comment.author, comment.trusted])).toEqual([
    ['1', 'bo', true],
    ['2', 'ana', true],
    ['3', 'eve', false],
  ])
  expect(threads[2]!.comments[0]).toMatchObject({ bot: true, trusted: true })
  expect(threads[3]!.comments[0]!.trusted).toBe(true)
})

it('treats a merge whose reply was lost as done when Bitbucket shows it merged, and refuses to reopen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-bitbucket-merge-'))
  execFileSync('git', ['init', '-q', '-b', 's'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:acme/app.git'], { cwd: dir })
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
  let mergedAfter = true
  let reads = 0
  let refusal = ''
  const merges: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = url.replace('https://api.bitbucket.org/2.0/repositories/acme/app', '')
      if (path === '/pullrequests/3/merge') {
        merges.push(JSON.parse(String(init?.body)))
        if (refusal) return new Response(refusal, { status: 400 })
        return new Response('', { status: 502 })
      }
      if (path === '/pullrequests/3') {
        reads++
        return new Response(JSON.stringify({ ...listRow, state: reads > 1 && mergedAfter ? 'MERGED' : 'OPEN' }))
      }
      return new Response('', { status: 404 })
    }),
  )
  const url = 'https://bitbucket.org/acme/app/pull-requests/3'
  try {
    await expect(
      pullRequestAction(dir, url, { kind: 'merge', method: 'rebase', deleteBranch: true }),
    ).resolves.toBeUndefined()
    expect(merges[0]).toEqual({ type: 'pullrequest', merge_strategy: 'fast_forward', close_source_branch: true })
    mergedAfter = false
    reads = 0
    await expect(pullRequestAction(dir, url, { kind: 'merge', method: 'merge', deleteBranch: false })).rejects.toThrow(
      'Bitbucket answered 502',
    )
    const sent = merges.length
    await expect(
      pullRequestAction(dir, url, { kind: 'merge', method: 'merge', deleteBranch: false, head: 'fff0000' }),
    ).rejects.toThrow('New commits arrived')
    expect(merges).toHaveLength(sent)
    refusal = '{"type":"error","error":{"message":"2 approvals\\nare needed on main"}}'
    const now = { kind: 'merge', method: 'merge', deleteBranch: false, withoutReview: true } as const
    await expect(pullRequestAction(dir, url, now)).rejects.toThrow('2 approvals are needed on main')
    await expect(pullRequestAction(dir, url, { kind: 'reopen' })).rejects.toThrow('cannot reopen')
    await expect(pullRequestAction(dir, url, { kind: 'update-branch' })).rejects.toThrow('cannot update')
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('never keeps the account name Bitbucket puts in clone addresses', () => {
  const [repo] = parseRepositories([
    {
      full_name: 'acme/app',
      is_private: true,
      links: { clone: [{ name: 'https', href: 'https://ahmad@bitbucket.org/acme/app.git' }] },
    },
  ])
  expect(repo).toMatchObject({ fullName: 'acme/app', private: true, cloneUrl: 'https://bitbucket.org/acme/app.git' })
})

it('signs API tokens with the account email and access tokens as bearer, and explains a refused credential', async () => {
  const seen: string[] = []
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    seen.push(String((init?.headers as Record<string, string>).Authorization))
    return seen.length === 3 ? new Response('', { status: 401 }) : new Response('{"username":"ahmad"}')
  }) as unknown as typeof globalThis.fetch
  await bitbucketApi({ email: 'a@b.co', token: 'tok', fetch }, '/user')
  await bitbucketApi({ token: 'workspace-token', fetch }, '/user')
  expect(seen[0]).toBe(`Basic ${Buffer.from('a@b.co:tok').toString('base64')}`)
  expect(seen[1]).toBe('Bearer workspace-token')
  await expect(bitbucketApi({ token: 'old', fetch }, '/user')).rejects.toThrow(/did not accept/)
})

it('uses an API token from the environment, else an access token', async () => {
  expect(await bitbucketCredential({ BITBUCKET_EMAIL: 'a@b.co', BITBUCKET_API_TOKEN: 't' })).toEqual({
    email: 'a@b.co',
    token: 't',
    source: 'environment',
  })
  expect(await bitbucketCredential({ BITBUCKET_ACCESS_TOKEN: 'w' })).toEqual({ token: 'w', source: 'environment' })
  expect(await bitbucketCredential({})).toBeNull()
})

it('reads the build number of a Pipelines result from its status link only', () => {
  expect(pipelineNumber('https://bitbucket.org/acme/app/pipelines/results/12')).toBe(12)
  expect(pipelineNumber('https://ci.example.com/acme/app/pipelines/results/12')).toBeNull()
  expect(pipelineNumber(null)).toBeNull()
})

it('carries the end of each failed Pipelines step log, fetched from storage without the credential', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-bitbucket-logs-'))
  const run = (...args: string[]) => execFileSync('git', args, { cwd: dir })
  run('init', '-q', '-b', 'fix')
  run('-c', 'user.email=a@b.co', '-c', 'user.name=A', 'commit', '-q', '--allow-empty', '-m', 'start')
  run('remote', 'add', 'origin', 'git@bitbucket.org:acme/app.git')
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
  const storage: (string | undefined)[] = []
  const log = [
    ...Array.from({ length: 100 }, (_, i) => `line ${i}`),
    '\u001b[31mError: expected 2, got 3\u001b[0m',
  ].join('\n')
  const json = (value: unknown) => new Response(JSON.stringify(value))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('https://logs.example/')) {
        storage.push((init?.headers as Record<string, string> | undefined)?.Authorization)
        return new Response(log)
      }
      const path = url.replace('https://api.bitbucket.org/2.0/repositories/acme/app', '')
      if (path.startsWith('/pullrequests?'))
        return json({
          values: [
            {
              id: 7,
              title: 'Fix login',
              state: 'OPEN',
              source: { branch: { name: 'fix' } },
              destination: { branch: { name: 'main' } },
              links: { html: { href: 'https://bitbucket.org/acme/app/pull-requests/7' } },
            },
          ],
        })
      if (path.startsWith('/pullrequests/7/statuses'))
        return json({
          values: [
            {
              key: 'p',
              name: 'Pipeline #12',
              state: 'FAILED',
              url: 'https://bitbucket.org/acme/app/pipelines/results/12',
            },
          ],
        })
      if (path === '/pipelines/12') return json({ uuid: '{p-1}' })
      if (path.startsWith('/pipelines/%7Bp-1%7D/steps/?'))
        return json({
          values: [
            { uuid: '{s-1}', name: 'Test', state: { result: { name: 'FAILED' } } },
            { uuid: '{s-2}', name: 'Lint', state: { result: { name: 'SUCCESSFUL' } } },
          ],
        })
      if (path === '/pipelines/%7Bp-1%7D/steps/%7Bs-1%7D/log')
        return new Response(null, { status: 302, headers: { location: 'https://logs.example/s1' } })
      return new Response('', { status: 404 })
    }),
  )
  try {
    const prompt = await checksFeedback(dir)
    expect(prompt).toContain('- Pipeline #12 (https://bitbucket.org/acme/app/pipelines/results/12)')
    expect(prompt).toContain('Test (pipeline #12):\n```\n')
    expect(prompt).toContain('Error: expected 2, got 3\n```')
    expect(prompt).not.toContain('line 0\n')
    expect(prompt).not.toContain('\u001b')
    expect(storage).toEqual([undefined])
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('lists a pull request’s files from its diffstat with each file’s hunks from the diff, following its redirect', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-bitbucket-files-'))
  execFileSync('git', ['init', '-q', '-b', 's'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:acme/app.git'], { cwd: dir })
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
  const base = 'https://api.bitbucket.org/2.0/repositories/acme/app'
  const huge = `+${'x'.repeat(PATCH_LIMIT)}`
  const diff = [
    'diff --git a/src/a.ts b/src/a.ts',
    'index 1..2 100644',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1 +1 @@',
    '-old',
    '+new',
    'diff --git a/lib/old.ts b/lib/new.ts',
    'similarity index 90%',
    'rename from lib/old.ts',
    'rename to lib/new.ts',
    '--- a/lib/old.ts',
    '+++ b/lib/new.ts',
    '@@ -2 +2 @@',
    '+more',
    'diff --git a/gone.ts b/gone.ts',
    'deleted file mode 100644',
    '--- a/gone.ts',
    '+++ /dev/null',
    '@@ -1 +0,0 @@',
    '-bye',
    'diff --git a/gen.json b/gen.json',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/gen.json',
    '@@ -0,0 +1 @@',
    huge,
    'diff --git a/logo.png b/logo.png',
    'Binary files a/logo.png and b/logo.png differ',
    '',
  ].join('\n')
  let next: string | undefined
  const seen: { url: string; auth: string | null }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      seen.push({ url, auth: new Headers(init?.headers).get('authorization') })
      if (url === `${base}/pullrequests/3/diffstat?pagelen=${FILES_PAGE}`)
        return new Response(
          JSON.stringify({
            values: [
              {
                status: 'modified',
                lines_added: 1,
                lines_removed: 1,
                old: { path: 'src/a.ts' },
                new: { path: 'src/a.ts' },
              },
              {
                status: 'renamed',
                lines_added: 1,
                lines_removed: 0,
                old: { path: 'lib/old.ts' },
                new: { path: 'lib/new.ts' },
              },
              { status: 'removed', lines_added: 0, lines_removed: 1, old: { path: 'gone.ts' }, new: null },
              { status: 'added', lines_added: 1, lines_removed: 0, old: null, new: { path: 'gen.json' } },
              { status: 'merge conflict', old: { path: 'logo.png' }, new: { path: 'logo.png' } },
            ],
            ...(next ? { next } : {}),
          }),
        )
      if (url === `${base}/pullrequests/3/diff`)
        return new Response('', { status: 302, headers: { location: `${base}/diff/acme/app:abc%0Ddef` } })
      if (url === `${base}/diff/acme/app:abc%0Ddef`) return new Response(diff)
      return new Response('', { status: 404 })
    }),
  )
  const url = 'https://bitbucket.org/acme/app/pull-requests/3'
  try {
    const { files, more } = await pullRequestFiles(dir, url)
    expect(more).toBe(false)
    expect(files.slice(0, 3)).toEqual([
      { path: 'src/a.ts', status: 'modified', additions: 1, deletions: 1, patch: '@@ -1 +1 @@\n-old\n+new' },
      {
        path: 'lib/new.ts',
        previousPath: 'lib/old.ts',
        status: 'renamed',
        additions: 1,
        deletions: 0,
        patch: '@@ -2 +2 @@\n+more',
      },
      { path: 'gone.ts', status: 'removed', additions: 0, deletions: 1, patch: '@@ -1 +0,0 @@\n-bye' },
    ])
    expect(files[3]).toMatchObject({ path: 'gen.json', status: 'added', truncated: true })
    expect(files[3]!.patch).toHaveLength(PATCH_LIMIT)
    expect(files[4]).toEqual({ path: 'logo.png', status: 'changed', additions: 0, deletions: 0, patch: null })
    // The redirect stays on the API, so the credential goes with it.
    expect(seen.find((entry) => entry.url.includes('/diff/acme'))?.auth).toBe('Bearer workspace-token')
    next = `${base}/pullrequests/3/diffstat?page=2`
    expect((await pullRequestFiles(dir, url)).more).toBe(true)
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('reads a pull request’s activity as its timeline, oldest first, with state changes and pushes against the update before', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-bitbucket-timeline-'))
  execFileSync('git', ['init', '-q', '-b', 's'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:acme/app.git'], { cwd: dir })
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 8, 10, minute)).toISOString()
  const ana = { username: 'ana' }
  const bo = { nickname: 'bo' }
  const update = (minute: number, state: string, hash: string) => ({
    update: { state, date: at(minute), author: ana, source: { commit: { hash } } },
  })
  // Newest first, as Bitbucket lists it.
  let activity: unknown[] = [
    update(9, 'MERGED', 'b2'),
    update(8, 'OPEN', 'b2'),
    update(7, 'DECLINED', 'b2'),
    update(6, 'OPEN', 'b2'),
    { changes_request: { date: at(5), user: bo } },
    { approval: { date: at(4), user: bo } },
    { comment: { id: 3, deleted: true, content: { raw: 'gone' }, user: bo, created_on: at(3) } },
    {
      comment: {
        id: 2,
        content: { raw: `${'Please rename this. '.repeat(20)}\nMore` },
        user: bo,
        created_on: at(2),
        links: { html: { href: 'https://bitbucket.org/acme/app/pull-requests/3/_/diff#comment-2' } },
      },
    },
    update(1, 'OPEN', 'a1'),
  ]
  const requested: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requested.push(url)
      return new Response(JSON.stringify({ values: activity }))
    }),
  )
  try {
    const events = await pullRequestTimeline(dir, 'https://bitbucket.org/acme/app/pull-requests/3')
    expect(requested).toEqual([
      'https://api.bitbucket.org/2.0/repositories/acme/app/pullrequests/3/activity?pagelen=50',
    ])
    expect(events.map((event) => [event.kind, event.actor, event.verdict ?? null])).toEqual([
      ['comment', 'bo', null],
      ['review', 'bo', 'approved'],
      ['review', 'bo', 'changes-requested'],
      ['commit', 'ana', null],
      ['closed', 'ana', null],
      ['reopened', 'ana', null],
      ['merged', 'ana', null],
    ])
    expect(events[0]).toMatchObject({
      at: Date.parse(at(2)),
      url: 'https://bitbucket.org/acme/app/pull-requests/3/_/diff#comment-2',
    })
    expect(events[0]!.text).toHaveLength(200)
    expect(events[0]!.text?.endsWith('…')).toBe(true)
    expect(events[3]!.at).toBe(Date.parse(at(6)))
    // The oldest update read is only the baseline, so an unchanged one shows nothing.
    activity = [update(2, 'OPEN', 'a1'), update(1, 'OPEN', 'a1')]
    expect(await pullRequestTimeline(dir, 'https://bitbucket.org/acme/app/pull-requests/3')).toEqual([])
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

/** A checkout on bitbucket.org/acme/app and a fake Bitbucket that records every request. */
function fakeBitbucket(answer: (method: string, path: string) => Response | undefined) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-bitbucket-write-'))
  execFileSync('git', ['init', '-q', '-b', 's'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:acme/app.git'], { cwd: dir })
  vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
  const calls: [string, string, unknown][] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const path = url.replace('https://api.bitbucket.org/2.0/repositories/acme/app', '')
      calls.push([method, path, init?.body ? JSON.parse(String(init.body)) : undefined])
      return answer(method, path) ?? new Response(JSON.stringify({ id: 1 }))
    }),
  )
  return {
    dir,
    calls,
    done: () => {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

const prUrl = 'https://bitbucket.org/acme/app/pull-requests/3'

it('takes back whichever verdict the account gave, and says when it gave none', async () => {
  let approved = true
  const fake = fakeBitbucket((method, path) => {
    if (method !== 'DELETE') return undefined
    if (path === '/pullrequests/3/approve' && approved) return new Response(null, { status: 204 })
    return new Response('', { status: 404 })
  })
  try {
    await expect(withdrawReview(fake.dir, prUrl)).resolves.toBeUndefined()
    expect(fake.calls.map((call) => call[1]).sort()).toEqual([
      '/pullrequests/3/approve',
      '/pullrequests/3/request-changes',
    ])
    approved = false
    await expect(withdrawReview(fake.dir, prUrl)).rejects.toThrow('nothing to take back')
  } finally {
    fake.done()
  }
})

it('comments on the old version from its line, reopens by removing the resolution, and refuses what Bitbucket lacks', async () => {
  const fake = fakeBitbucket((method, path) =>
    path === '/pullrequests/3' ? new Response(JSON.stringify(listRow)) : undefined,
  )
  try {
    await expect(lineComment(fake.dir, prUrl, { path: 'a.ts', line: 4, side: 'old', body: 'Why?' })).resolves.toBe('1')
    expect(fake.calls.at(-1)).toEqual([
      'POST',
      '/pullrequests/3/comments',
      { content: { raw: 'Why?' }, inline: { path: 'a.ts', from: 4 } },
    ])
    await setThreadStatus(fake.dir, prUrl, '12', 'active')
    expect(fake.calls.at(-1)).toEqual(['DELETE', '/pullrequests/3/comments/12/resolve', undefined])
    await pullRequestAction(fake.dir, prUrl, { kind: 'draft' })
    expect(fake.calls.at(-1)).toEqual(['PUT', '/pullrequests/3', { title: 'Add search', draft: true }])
    await updatePullRequest(fake.dir, prUrl, { body: 'New', base: 'next' })
    expect(fake.calls.at(-1)).toEqual([
      'PUT',
      '/pullrequests/3',
      { title: 'Add search', description: 'New', destination: { branch: { name: 'next' } } },
    ])
    const before = fake.calls.length
    const review = {
      verdict: 'approve' as const,
      body: '',
      comments: [{ id: 'c', path: 'a.ts', line: 2, body: 'x', suggestion: 'y' }],
    }
    await expect(submitReview(fake.dir, prUrl, review)).rejects.toThrow('Bitbucket has no suggested changes.')
    await expect(updatePullRequest(fake.dir, prUrl, { labels: { add: ['bug'], remove: [] } })).rejects.toThrow(
      'Bitbucket has no labels.',
    )
    await expect(forgeAdapter('bitbucket').react(fake.dir, prUrl, '1', 'heart', false)).rejects.toThrow(
      'Bitbucket has no reactions.',
    )
    await expect(
      pullRequestAction(fake.dir, prUrl, { kind: 'auto-merge', method: 'merge', deleteBranch: false }),
    ).rejects.toThrow('Bitbucket has no merging automatically')
    await expect(setThreadStatus(fake.dir, prUrl, '12', 'by-design')).rejects.toThrow('thread statuses')
    // Only the auto-merge read the pull request; nothing was written.
    expect(fake.calls.slice(before).filter((call) => call[0] !== 'GET')).toEqual([])
  } finally {
    fake.done()
  }
})

it('starts the source branch’s pipeline again only when its latest run failed', async () => {
  let result = 'FAILED'
  const fake = fakeBitbucket((method, path) => {
    if (path === '/pullrequests/3') return new Response(JSON.stringify(listRow))
    if (method === 'GET' && path.startsWith('/pipelines/?'))
      return new Response(
        JSON.stringify({ values: [{ uuid: '{p}', state: { name: 'COMPLETED', result: { name: result } } }] }),
      )
    return undefined
  })
  try {
    await expect(rerunChecks(fake.dir, prUrl)).resolves.toMatchObject({ restarted: 1 })
    expect(fake.calls.find((call) => call[1].startsWith('/pipelines/?'))?.[1]).toBe(
      '/pipelines/?target.branch=s&sort=-created_on&pagelen=1',
    )
    expect(fake.calls.at(-1)).toEqual([
      'POST',
      '/pipelines/',
      { target: { type: 'pipeline_ref_target', ref_type: 'branch', ref_name: 's' } },
    ])
    result = 'SUCCESSFUL'
    await expect(rerunChecks(fake.dir, prUrl)).resolves.toMatchObject({ restarted: 0, running: 0 })
    expect(fake.calls.at(-1)?.[0]).toBe('GET')
  } finally {
    fake.done()
  }
})

it('trusts commenters found among the workspace members, as GitHub trusts organization members', () => {
  const comment = (id: number, uuid: string) => ({ id, content: { raw: 'Look here' }, user: { uuid, nickname: uuid } })
  const [colleague, stranger] = parseComments(
    [comment(1, '{colleague}'), comment(2, '{stranger}')],
    listRow,
    { uuid: '{me}' },
    new Set(['{colleague}']),
  )
  expect(colleague!.comments[0]!.trusted).toBe(true)
  expect(stranger!.comments[0]!.trusted).toBe(false)
})

it('offers default reviewers first and everyone who took part, and asks a default reviewer who has not', async () => {
  const fake = fakeBitbucket((method, path) => {
    if (path === '/effective-default-reviewers?pagelen=100')
      return new Response(
        JSON.stringify({
          values: [
            { user: { uuid: '{dee}', nickname: 'dee', display_name: 'Dee Ray' } },
            { user: { uuid: '{ana}', nickname: 'ana' } },
          ],
        }),
      )
    if (path === '/pullrequests/3') return new Response(JSON.stringify(listRow))
    if (path.startsWith('/pullrequests/3/comments'))
      return new Response(JSON.stringify({ values: [{ id: 1, user: { uuid: '{cy}', nickname: 'cy' } }] }))
    return undefined
  })
  try {
    const found = await forgeAdapter('bitbucket').pullRequestCandidates(fake.dir, prUrl)
    // The author never reviews their own pull request; Bitbucket has no assignees, labels or milestones.
    expect(found.reviewers).toEqual([
      { login: 'dee', name: 'Dee Ray', suggested: true },
      { login: 'bo' },
      { login: 'cy' },
    ])
    expect(found).toMatchObject({ assignees: null, labels: null, milestones: null })
    expect(found.current.reviewers).toEqual(['bo'])
    await forgeAdapter('bitbucket').requestReviews(fake.dir, prUrl, ['dee'])
    expect(fake.calls.at(-1)).toEqual([
      'PUT',
      '/pullrequests/3',
      { title: 'Add search', reviewers: [{ uuid: '{bo}' }, { uuid: '{dee}' }] },
    ])
    await expect(updatePullRequest(fake.dir, prUrl, { milestone: '1' })).rejects.toThrow('Bitbucket has no milestones.')
  } finally {
    fake.done()
  }
})

it('offers the workspace’s members after those who took part, and asks one who is new to the pull request', async () => {
  let listable = true
  const fake = fakeBitbucket((method, path) => {
    if (path === 'https://api.bitbucket.org/2.0/workspaces/acme/members?pagelen=100')
      return listable
        ? new Response(
            JSON.stringify({
              values: [
                { user: { uuid: '{ana}', nickname: 'ana' } },
                { user: { uuid: '{bo}', nickname: 'bo' } },
                { user: { uuid: '{eve}', nickname: 'eve', display_name: 'Eve Park' } },
                { user: { uuid: '{ci}', nickname: 'ci-runner', type: 'app_user' } },
              ],
              next: 'https://api.bitbucket.org/2.0/workspaces/acme/members?pagelen=100&page=2',
            }),
          )
        : new Response('', { status: 403 })
    // The second hundred, past what the list shows at first.
    if (path === 'https://api.bitbucket.org/2.0/workspaces/acme/members?pagelen=100&page=2')
      return new Response(
        JSON.stringify({
          values: [{ user: { uuid: '{zed}', nickname: 'zed', display_name: 'Zed Ng' } }],
          next: 'https://elsewhere.example/members?page=3',
        }),
      )
    if (path === '/effective-default-reviewers?pagelen=100') return new Response(JSON.stringify({ values: [] }))
    if (path === '/pullrequests/3') return new Response(JSON.stringify(listRow))
    if (path.startsWith('/pullrequests/3/comments')) return new Response(JSON.stringify({ values: [] }))
    return undefined
  })
  try {
    // The author, someone already listed and apps are left out.
    const found = await forgeAdapter('bitbucket').pullRequestCandidates(fake.dir, prUrl)
    expect(found.reviewers).toEqual([{ login: 'bo' }, { login: 'eve', name: 'Eve Park' }])
    await forgeAdapter('bitbucket').requestReviews(fake.dir, prUrl, ['Eve Park'])
    expect(fake.calls.at(-1)).toEqual([
      'PUT',
      '/pullrequests/3',
      { title: 'Add search', reviewers: [{ uuid: '{bo}' }, { uuid: '{eve}' }] },
    ])
    // Typing searches every member, page after page on the API and never a next page elsewhere.
    expect(await forgeAdapter('bitbucket').searchPeople!(fake.dir, prUrl, 'zed')).toEqual([
      { login: 'zed', name: 'Zed Ng' },
    ])
    expect(fake.calls.some((call) => call[1].includes('elsewhere'))).toBe(false)
    expect(await forgeAdapter('bitbucket').searchPeople!(fake.dir, prUrl, 'ana')).toEqual([])
    await forgeAdapter('bitbucket').requestReviews(fake.dir, prUrl, ['Zed Ng'])
    expect(fake.calls.at(-1)).toEqual([
      'PUT',
      '/pullrequests/3',
      { title: 'Add search', reviewers: [{ uuid: '{bo}' }, { uuid: '{zed}' }] },
    ])
    // A credential that may not list members still offers who took part, and names whom it cannot find.
    listable = false
    expect((await forgeAdapter('bitbucket').pullRequestCandidates(fake.dir, null)).reviewers).toEqual([])
    await expect(forgeAdapter('bitbucket').requestReviews(fake.dir, prUrl, ['eve'])).rejects.toThrow(
      'member of its workspace',
    )
  } finally {
    fake.done()
  }
})

it('reports the viewer’s own approval or change request, so the page can offer to take it back', () => {
  const bo = { uuid: '{bo}', nickname: 'bo' }
  expect(parseListPullRequest(listRow, bo).viewerReview).toEqual({ verdict: 'approve', current: true })
  const changes = parseListPullRequest(
    { ...listRow, participants: [{ role: 'REVIEWER', approved: false, state: 'changes_requested', user: bo }] },
    bo,
  )
  expect(changes.viewerReview).toEqual({ verdict: 'request-changes', current: true })
  expect(parseListPullRequest(listRow, { uuid: '{ana}' }).viewerReview).toBeUndefined()
})

it('requests changes as its own status, and refuses a vote only Azure DevOps has before anything posts', async () => {
  const fake = fakeBitbucket(() => undefined)
  try {
    await submitReview(fake.dir, prUrl, { verdict: 'request-changes', body: '', comments: [] })
    expect(fake.calls).toEqual([['POST', '/pullrequests/3/request-changes', undefined]])
    await expect(submitReview(fake.dir, prUrl, { verdict: 'reject', body: 'No', comments: [] })).rejects.toThrow(
      'Bitbucket has no “reject” vote.',
    )
    expect(fake.calls).toHaveLength(1)
  } finally {
    fake.done()
  }
})

it('extracts viewer review time and post-review commits, replies and re-requests from Bitbucket activity', () => {
  const me = { uuid: '{bo}', nickname: 'bo' }
  const ana = { uuid: '{ana}', nickname: 'ana' }
  const t = (iso: string) => Date.parse(iso)
  // Bitbucket returns activity newest-first.
  const activity = [
    {
      update: {
        date: '2026-11-01T13:00:00Z',
        author: ana,
        source: { commit: { hash: 'h2' } },
        changes: { reviewers: { added: [me] } },
      },
    },
    {
      update: {
        date: '2026-11-01T11:00:00Z',
        author: ana,
        source: { commit: { hash: 'h2' } },
      },
    },
    {
      changes_request: { date: '2026-11-01T10:00:00Z', user: me },
    },
    {
      update: {
        date: '2026-11-01T08:00:00Z',
        author: ana,
        source: { commit: { hash: 'h1' } },
      },
    },
  ]
  const comments = [
    { id: 1, user: me, created_on: '2026-11-01T09:50:00Z', content: { raw: 'Fix this' } },
    { id: 2, parent: { id: 1 }, user: ana, created_on: '2026-11-01T12:00:00Z', content: { raw: 'Done' } },
    { id: 3, user: ana, created_on: '2026-11-01T12:30:00Z', content: { raw: 'Unrelated note' } },
  ]
  const rawPr = {
    participants: [{ role: 'REVIEWER', approved: false, state: 'changes_requested', user: me }],
    source: { branch: { name: 'feat' }, commit: { hash: 'h2' } },
    updated_on: '2026-11-01T13:00:00Z',
  }
  expect(bitbucketViewerReview(rawPr, me, activity, comments)).toEqual({
    verdict: 'request-changes',
    current: false,
    reviewedAt: t('2026-11-01T10:00:00Z'),
    latestCommitAt: t('2026-11-01T11:00:00Z'),
    latestReplyAt: t('2026-11-01T12:00:00Z'),
    replyCount: 1,
    reRequestedAt: t('2026-11-01T13:00:00Z'),
  })
  // Falls back to participant.participated_on when the approval event fell off the activity page.
  expect(
    bitbucketViewerReview(
      {
        participants: [
          { role: 'REVIEWER', approved: true, state: 'approved', user: me, participated_on: '2026-11-01T10:00:00Z' },
        ],
        source: { branch: { name: 'feat' }, commit: { hash: 'h1' } },
        updated_on: '2026-11-01T10:00:00Z',
      },
      me,
      [],
      [],
    ),
  ).toEqual({
    verdict: 'approve',
    current: true,
    reviewedAt: t('2026-11-01T10:00:00Z'),
  })
  // Comment-only review with no activity after it still sets verdict='comment' and reviewedAt.
  expect(
    bitbucketViewerReview(
      { participants: [], source: { branch: { name: 'feat' }, commit: { hash: 'h1' } } },
      me,
      [],
      [{ id: 1, user: me, created_on: '2026-11-01T09:50:00Z', content: { raw: 'Looks close' } }],
    ),
  ).toEqual({
    verdict: 'comment',
    current: true,
    reviewedAt: t('2026-11-01T09:50:00Z'),
  })
})

describe('when the token may not list the workspace’s members', () => {
  beforeEach(() => forgetRecentPeople())
  const recentPullRequests = {
    values: [
      {
        ...listRow,
        id: 9,
        updated_on: '2026-12-10T10:00:00Z',
        author: { uuid: '{kim}', nickname: 'kim', display_name: 'Kim Lee' },
        reviewers: [],
        participants: [
          { role: 'REVIEWER', user: { uuid: '{bo}', nickname: 'bo' }, participated_on: '2026-12-10T11:00:00Z' },
          { role: 'PARTICIPANT', user: { uuid: '{ci}', nickname: 'ci', type: 'app_user' } },
        ],
      },
      {
        ...listRow,
        id: 8,
        updated_on: '2026-11-01T10:00:00Z',
        author: { uuid: '{old}', nickname: 'old' },
        reviewers: [{ uuid: '{ana}', nickname: 'ana' }],
        participants: [],
      },
    ],
  }
  const answering = (members: Response) =>
    fakeBitbucket((method, path) => {
      if (path === 'https://api.bitbucket.org/2.0/workspaces/acme/members?pagelen=100') return members.clone()
      if (path.startsWith('/pullrequests?state=OPEN&state=MERGED&state=DECLINED&state=SUPERSEDED&sort=-updated_on'))
        return new Response(JSON.stringify(recentPullRequests))
      if (path === '/effective-default-reviewers?pagelen=100') return new Response(JSON.stringify({ values: [] }))
      if (path === '/pullrequests/3') return new Response(JSON.stringify(listRow))
      if (path.startsWith('/pullrequests/3/comments')) return new Response(JSON.stringify({ values: [] }))
      return undefined
    })

  it('names the missing scope and offers the latest pull requests’ people, newest first', async () => {
    const fake = answering(new Response('', { status: 403 }))
    try {
      const found = await forgeAdapter('bitbucket').pullRequestCandidates(fake.dir, prUrl)
      expect(found.problems).toEqual([
        {
          kind: 'missing-permission',
          host: 'bitbucket',
          scope: 'read:workspace:bitbucket',
          what: 'people',
          place: 'acme',
        },
      ])
      expect(found.peopleFrom).toBe('recent-pull-requests')
      // The pull request's own reviewer first, then the recent people by when they took part; never its author (ana
      // wrote this one) or an app.
      expect(found.reviewers.map((person) => person.login)).toEqual(['bo', 'kim', 'old'])
      // Typing searches the same people, and someone found there can be asked.
      expect(await forgeAdapter('bitbucket').searchPeople!(fake.dir, prUrl, 'kim')).toEqual([
        { login: 'kim', name: 'Kim Lee' },
      ])
      await forgeAdapter('bitbucket').requestReviews(fake.dir, prUrl, ['kim'])
      expect(fake.calls.at(-1)).toEqual([
        'PUT',
        '/pullrequests/3',
        { title: 'Add search', reviewers: [{ uuid: '{bo}' }, { uuid: '{kim}' }] },
      ])
    } finally {
      fake.done()
    }
  })

  it('offers Retry, not a missing permission, when Bitbucket fails', async () => {
    const fake = answering(new Response('', { status: 502 }))
    try {
      const found = await forgeAdapter('bitbucket').pullRequestCandidates(fake.dir, prUrl)
      expect(found.problems).toEqual([{ kind: 'unavailable', host: 'bitbucket', what: 'people' }])
      expect(found.reviewers.map((person) => person.login)).toEqual(['bo', 'kim', 'old'])
    } finally {
      fake.done()
    }
  })

  it('says why checks are missing instead of showing none', async () => {
    const fake = fakeBitbucket((method, path) => {
      if (path === '/pullrequests/3') return new Response(JSON.stringify(listRow))
      if (path.startsWith('/pullrequests/3/statuses')) return new Response('', { status: 403 })
      return undefined
    })
    try {
      const status = await forgeAdapter('bitbucket').pullRequestStatus(fake.dir, prUrl)
      expect(status.pullRequest?.problems).toEqual([
        { kind: 'missing-permission', host: 'bitbucket', scope: 'read:pipeline:bitbucket', what: 'checks' },
      ])
    } finally {
      fake.done()
    }
  })
})

/** The body Bitbucket sends with a 403 for a token that lacks a scope. */
const lacksScope = (required: string[], granted: string[]) =>
  new Response(
    JSON.stringify({
      type: 'error',
      error: { message: 'Your credentials lack one or more required privilege scopes.', detail: { required, granted } },
    }),
    { status: 403 },
  )
const GRANTED = ['read:user:bitbucket', 'read:repository:bitbucket', 'read:pullrequest:bitbucket']

it('reads the missing scope from Bitbucket’s own 403 body', async () => {
  forgetRecentPeople()
  const fake = fakeBitbucket((method, path) => {
    if (path === 'https://api.bitbucket.org/2.0/workspaces/acme/members?pagelen=100')
      return lacksScope(['read:workspace:bitbucket'], GRANTED)
    // A scope the table would not guess for default reviewers, to show the body wins.
    if (path === '/effective-default-reviewers?pagelen=100') return lacksScope(['read:project:bitbucket'], GRANTED)
    if (path === '/pullrequests/3') return new Response(JSON.stringify(listRow))
    if (path.startsWith('/pullrequests/3/comments')) return new Response(JSON.stringify({ values: [] }))
    return undefined
  })
  try {
    const found = await forgeAdapter('bitbucket').pullRequestCandidates(fake.dir, prUrl)
    expect(found.problems).toEqual(
      expect.arrayContaining([
        { kind: 'missing-permission', host: 'bitbucket', scope: 'read:project:bitbucket', what: 'default-reviewers' },
        {
          kind: 'missing-permission',
          host: 'bitbucket',
          scope: 'read:workspace:bitbucket',
          what: 'people',
          place: 'acme',
        },
      ]),
    )
  } finally {
    fake.done()
  }
})

describe('checking a connected Bitbucket token’s scopes', () => {
  const saved = { list: () => [], recordLogin: () => {} }
  const checking = (answer: (path: string) => Response | undefined) => {
    vi.stubEnv('BITBUCKET_ACCESS_TOKEN', 'workspace-token')
    const paths: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const path = url.replace('https://api.bitbucket.org/2.0', '')
        paths.push(path)
        return answer(path) ?? new Response(JSON.stringify({ values: [] }))
      }),
    )
    return paths
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('takes every missing scope from what a refused workspace read says the token holds', async () => {
    checking((path) =>
      path === '/user'
        ? new Response(JSON.stringify({ uuid: '{me}', nickname: 'me' }))
        : path === '/user/workspaces?pagelen=1'
          ? lacksScope(['read:workspace:bitbucket'], GRANTED)
          : undefined,
    )
    const summary = await bitbucketSummary(true, saved, { BITBUCKET_ACCESS_TOKEN: 'workspace-token' })
    expect(summary).toMatchObject({ login: 'me', state: 'ok' })
    expect(summary.missingScopes).toEqual([
      'write:repository:bitbucket',
      'write:pullrequest:bitbucket',
      'read:workspace:bitbucket',
      'read:pipeline:bitbucket',
      'write:pipeline:bitbucket',
      'read:issue:bitbucket',
    ])
  })

  it('probes repositories and pull requests in the first workspace it can see', async () => {
    const paths = checking((path) => {
      if (path === '/user') return new Response(JSON.stringify({ uuid: '{me}', nickname: 'me' }))
      if (path === '/user/workspaces?pagelen=1')
        return new Response(JSON.stringify({ values: [{ workspace: { slug: 'acme' } }] }))
      if (path.startsWith('/workspaces/acme/pullrequests/'))
        return lacksScope(['read:pullrequest:bitbucket'], ['read:user:bitbucket', 'read:workspace:bitbucket'])
      return undefined
    })
    const summary = await bitbucketSummary(true, saved, { BITBUCKET_ACCESS_TOKEN: 'workspace-token' })
    expect(paths).toContain('/repositories/acme?pagelen=1')
    expect(paths).toContain('/workspaces/acme/pullrequests/%7Bme%7D?pagelen=1')
    expect(summary.missingScopes).toContain('read:pullrequest:bitbucket')
    expect(summary.missingScopes).not.toContain('read:workspace:bitbucket')
  })

  it('reports nothing missing when the old endpoint is simply gone', async () => {
    checking((path) =>
      path === '/user'
        ? new Response(JSON.stringify({ uuid: '{me}', nickname: 'me' }))
        : new Response('{"type":"error","error":{"message":"There is no API hosted at this URL"}}', { status: 404 }),
    )
    const summary = await bitbucketSummary(true, saved, { BITBUCKET_ACCESS_TOKEN: 'workspace-token' })
    expect(summary.missingScopes).toBeUndefined()
  })
})

it('says an opened pull request conflicts, asks once for its two commits, and leaves an unread answer unknown', async () => {
  let base = 'base-1'
  let conflicts: object[] | null = [{ path: 'yarn.lock', scenario: 'content' }]
  let asked = 0
  const row = () => ({
    ...listRow,
    state: 'OPEN',
    source: { ...listRow.source, commit: { hash: 'head' } },
    destination: { ...listRow.destination, commit: { hash: base } },
  })
  const fake = fakeBitbucket((_method, path) => {
    if (path === '/pullrequests/3') return new Response(JSON.stringify(row()))
    if (path === '/pullrequests/3/conflicts') {
      asked++
      return conflicts ? new Response(JSON.stringify({ values: conflicts })) : new Response('', { status: 500 })
    }
    // The files of a pull request no longer say which of them conflict.
    if (path.startsWith('/pullrequests/3/diffstat'))
      return new Response(JSON.stringify({ values: [{ status: 'modified' }] }))
    return new Response(JSON.stringify({ values: [] }))
  })
  const url = listRow.links.html.href
  const opened = async () => (await onePullRequest(fake.dir, url)).pullRequests[0]!.mergeable
  try {
    expect(await opened()).toBe('conflicts')
    expect(await opened()).toBe('conflicts')
    expect(asked).toBe(1)
    // The list says so too without asking, for as long as neither branch moved.
    expect(parseListPullRequest(row() as never, null).mergeable).toBe('conflicts')
    expect((await mergeOptions(fake.dir, url)).blockers).toContain('It has conflicts with its base branch.')
    expect(asked).toBe(1)
    base = 'base-2'
    expect(parseListPullRequest(row() as never, null).mergeable).toBe('unknown')
    conflicts = null
    expect(await opened()).toBe('unknown')
    await expect(hasConflicts(fake.dir, url)).rejects.toThrow()
    conflicts = []
    expect(await hasConflicts(fake.dir, url)).toBe(false)
    expect(await opened()).toBe('unknown')
  } finally {
    fake.done()
  }
})

it('leaves a pipeline that is already going alone, and reports one Bitbucket would not start', async () => {
  let state: object = { name: 'IN_PROGRESS' }
  const fake = fakeBitbucket((method, path) => {
    if (path === '/pullrequests/3') return new Response(JSON.stringify(listRow))
    if (method === 'GET' && path.startsWith('/pipelines/?'))
      return new Response(JSON.stringify({ values: [{ uuid: '{p}', state }] }))
    if (method === 'POST') return new Response('{"error":{"message":"No access"}}', { status: 403 })
    return undefined
  })
  try {
    await expect(rerunChecks(fake.dir, prUrl)).resolves.toEqual({ restarted: 0, later: [], running: 1, refused: [] })
    expect(fake.calls.some((call) => call[0] === 'POST')).toBe(false)
    state = { name: 'COMPLETED', result: { name: 'FAILED' } }
    const refused = await rerunChecks(fake.dir, prUrl)
    expect(refused).toMatchObject({ restarted: 0, running: 0 })
    expect(refused.refused).toHaveLength(1)
  } finally {
    fake.done()
  }
})

it('lists whose turn a pull request is, with no request beyond the comments it already reads', async () => {
  const user = (name: string) => ({ uuid: `{${name}}`, nickname: name })
  const says = (id: number, name: string, minute: number, parent?: number) => ({
    id,
    content: { raw: 'Text' },
    user: user(name),
    created_on: `2026-01-02T00:0${minute}:00Z`,
    ...(parent ? { parent: { id: parent } } : { inline: { path: 'src/a.ts', to: 4 } }),
  })
  const comments = [says(1, 'bo', 1), says(2, 'bo', 2), says(3, 'ana', 5, 1)]
  const row = {
    ...listRow,
    participants: [
      {
        role: 'REVIEWER',
        approved: false,
        state: 'changes_requested',
        participated_on: '2026-01-02T00:03:00Z',
        user: user('bo'),
      },
    ],
  }
  const fake = fakeBitbucket((_method, path) => {
    if (path === 'https://api.bitbucket.org/2.0/user') return new Response(JSON.stringify(user('ana')))
    if (path.startsWith('/pullrequests/3/comments')) return new Response(JSON.stringify({ values: comments }))
    if (path.startsWith('/pullrequests/3/statuses')) return new Response(JSON.stringify({ values: [] }))
    if (path.startsWith('/pullrequests?')) return new Response(JSON.stringify({ values: [row] }))
    return undefined
  })
  try {
    const read = async () => {
      const list = await forgeAdapter('bitbucket').listPullRequests(fake.dir, { includeClosed: false })
      return list.pullRequests[0]!
    }
    expect(await read()).toMatchObject({
      openThreads: 2,
      changesRequestedAt: Date.parse('2026-01-02T00:03:00Z'),
      answers: { waiting: 1, on: ['bo'] },
    })
    expect(fake.calls.filter((call) => call[1].startsWith('/pullrequests/3/')).length).toBe(2)
    comments.push(says(4, 'ana', 6, 2))
    expect((await read()).answers).toEqual({
      waiting: 0,
      on: ['bo'],
      repliedAt: Date.parse('2026-01-02T00:06:00Z'),
    })
  } finally {
    fake.done()
  }
})

it('reads one by its link, and tells none with that number from a repository it cannot see', async () => {
  let found = true
  let visible = true
  const fake = fakeBitbucket((_method, path) => {
    if (path.endsWith('/2.0/user')) return new Response(JSON.stringify({ uuid: '{ana}', nickname: 'ana' }))
    if (path === '/pullrequests/3') return new Response(JSON.stringify(listRow), { status: found ? 200 : 404 })
    if (path === '') return new Response('{}', { status: visible ? 200 : 404 })
    return new Response('{"values":[]}')
  })
  try {
    const read = () => forgeAdapter('bitbucket').onePullRequest(fake.dir, prUrl)
    expect(await read()).toMatchObject({ availability: 'ready', pullRequests: [{ number: 3 }] })
    found = false
    expect(await read()).toMatchObject({ availability: 'ready', pullRequests: [] })
    visible = false
    await expect(read()).rejects.toThrow()
  } finally {
    fake.done()
  }
})
