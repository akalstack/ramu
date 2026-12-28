import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HostCredentialStore } from '../src/credentials/store'
import { GitlabCredentials, configureGitlabCredentials } from '../src/workspace/forge/gitlabCredentials'
import { FILES_PAGE, PATCH_LIMIT, forgeAdapter } from '../src/workspace/forge/adapter'
import { forgetRecentPeople } from '../src/workspace/forge/problems'
import {
  approvedBySomeone,
  diffLine,
  gitlabJobLog,
  noteBody,
  notePosition,
  react,
  rerunChecks,
  setThreadStatus,
  updatePullRequest,
  withdrawReview,
  gitlabViewerReview,
  withViewerReview,
  submitReview,
  gitlabApi,
  gitlabMergeOptions,
  gitlabMergeability,
  gitlabSummary,
  gitlabReviewRequests,
  gitlabSignedIn,
  gitlabSignIns,
  gitlabToken,
  jobState,
  parseDiscussions,
  parseJobs,
  gitlabMergeRules,
  parseListMergeRequest,
  parseMergeRequest,
  parseProjects,
  pullRequestAction,
  pullRequestFiles,
  pullRequestTimeline,
  mergeQueueRemoval,
  readyTitle,
  setGitlabVariables,
  gitlabVariableNames,
  mergedPullRequest as gitlabMergedPullRequest,
  nativeRevert as gitlabNativeRevert,
} from '../src/workspace/forge/gitlab'

it('reports the latest attempt of each pipeline job, and allowed failures do not fail the merge request', () => {
  expect(
    parseJobs([
      { id: 1, name: 'test', status: 'failed', web_url: 'https://gitlab.com/a/b/-/jobs/1' },
      { id: 3, name: 'test', status: 'success', web_url: 'https://gitlab.com/a/b/-/jobs/3' },
      { id: 2, name: 'lint', status: 'failed', allow_failure: true },
      { id: 4, name: 'deploy', status: 'manual' },
      { id: 5, name: 'build', status: 'running' },
    ]),
  ).toEqual([
    { name: 'build', state: 'pending', url: null },
    { name: 'deploy', state: 'skipped', url: null },
    { name: 'lint', state: 'skipped', url: null },
    { name: 'test', state: 'success', url: 'https://gitlab.com/a/b/-/jobs/3' },
  ])
  expect(jobState({ status: 'failed' })).toBe('failure')
})

it('maps a merge request onto the shared pull request shape', () => {
  const raw = {
    iid: 7,
    title: 'Add search',
    web_url: 'https://gitlab.com/a/b/-/merge_requests/7',
    state: 'opened' as const,
    draft: true,
    target_branch: 'main',
    source_branch: 'feature/search',
    sha: 'abc',
    detailed_merge_status: 'not_approved',
  }
  expect(parseMergeRequest(raw, false, [])).toEqual({
    number: 7,
    title: 'Add search',
    url: raw.web_url,
    state: 'open',
    draft: true,
    baseBranch: 'main',
    headBranch: 'feature/search',
    headCommit: 'abc',
    mergeable: 'blocked',
    reviewDecision: 'review-required',
    checks: [],
  })
  expect(parseMergeRequest({ ...raw, has_conflicts: true }, false, []).mergeable).toBe('conflicts')
  expect(parseMergeRequest({ ...raw, state: 'merged' }, true, []).state).toBe('merged')
  expect(parseMergeRequest(raw, true, []).reviewDecision).toBe('approved')
  expect(parseMergeRequest({ ...raw, detailed_merge_status: 'requested_changes' }, true, []).reviewDecision).toBe(
    'changes-requested',
  )
})

it('reads a gitlab.com job trace as the plain log', () => {
  const esc = String.fromCharCode(27)
  const trace = [
    `2026-11-15T03:17:20.275282Z 00O ${esc}[0KRunning with gitlab-runner 19.6.0${esc}[0;m`,
    `2026-11-15T03:17:20.275358Z 00O section_start:1794712640:prepare_executor\r${esc}[0K`,
    `2026-11-15T03:17:20.275360Z 00O+${esc}[0K${esc}[36;1mPreparing the "docker+machine" executor${esc}[0;m`,
    '2026-11-15T03:17:49.100000Z 00O section_end:1794712669:prepare_executor',
    `${esc}[0Ksection_start:1794712670:step_script[collapsed=true]\r${esc}[0KExecuting "step_script"`,
    '2026-11-15T03:18:04.000000Z 01O $ uv run pytest',
    '2026-11-15T03:18:04.100000Z 01O     def test_broken_on_purpose():',
    '2026-11-15T03:18:04.200000Z 01E ',
    `2026-11-15T03:18:04.300000Z 00O ${esc}[31;1mERROR: Job failed: exit code 1${esc}[0;m`,
  ].join('\n')
  expect(gitlabJobLog(trace)).toBe(
    [
      'Running with gitlab-runner 19.6.0',
      'Preparing the "docker+machine" executor',
      'Executing "step_script"',
      '$ uv run pytest',
      '    def test_broken_on_purpose():',
      '',
      'ERROR: Job failed: exit code 1',
    ].join('\n'),
  )
})

it('counts a merge request approved only once someone has approved it', () => {
  // A project with no approval rules answers `approved: true` before anyone has looked at the merge request.
  expect(approvedBySomeone({ approved: true, approved_by: [] })).toBe(false)
  expect(approvedBySomeone({ approved: true, approved_by: [{ user: { username: 'bo' } }] })).toBe(true)
  expect(approvedBySomeone({ approved: false, approved_by: [{ user: { username: 'bo' } }] })).toBe(false)
  expect(approvedBySomeone(null)).toBe(false)
})

it('lists merge requests with their author, reviewers and the viewer’s part in them', () => {
  const raw = {
    iid: 4,
    title: 'Draft: Add search',
    web_url: 'https://gitlab.com/a/b/-/merge_requests/4',
    state: 'opened' as const,
    draft: true,
    target_branch: 'main',
    source_branch: 'search',
    sha: 'abc',
    detailed_merge_status: 'need_rebase',
    author: { id: 1, username: 'Ana' },
    reviewers: [{ id: 2, username: 'bo' }],
    updated_at: '2026-01-02T00:00:00Z',
    source_project_id: 9,
    target_project_id: 9,
  }
  expect(parseListMergeRequest(raw, 'ana')).toMatchObject({
    number: 4,
    author: 'Ana',
    fork: false,
    checks: null,
    mergeable: 'behind',
    openThreads: null,
    requestedReviewers: ['bo'],
    group: 'mine',
    updatedAt: Date.parse('2026-01-02T00:00:00Z'),
  })
  expect(parseListMergeRequest(raw, 'bo').group).toBe('review')
  expect(parseListMergeRequest({ ...raw, source_project_id: 3 }, null)).toMatchObject({ group: 'other', fork: true })
  expect(gitlabMergeability({ has_conflicts: true, detailed_merge_status: 'mergeable' })).toBe('conflicts')
  expect(gitlabMergeability({ detailed_merge_status: 'checking' })).toBe('unknown')
  expect(gitlabMergeability({ detailed_merge_status: 'not_approved' })).toBe('blocked')
  expect(readyTitle('Draft: Add search')).toBe('Add search')
  expect(readyTitle('[WIP] Add search')).toBe('Add search')
  expect(readyTitle('Drafting docs')).toBe('Drafting docs')
})

it('offers the project’s merge method with squash, and explains what blocks the merge', () => {
  const mr = {
    iid: 4,
    title: 'Add search',
    web_url: 'u',
    state: 'opened' as const,
    target_branch: 'main',
    source_branch: 's',
    detailed_merge_status: 'mergeable',
    source_project_id: 1,
    target_project_id: 1,
    user: { can_merge: true },
  }
  expect(gitlabMergeOptions({ merge_method: 'merge', squash_option: 'default_off' }, mr)).toEqual({
    methods: ['squash', 'merge'],
    blockers: [],
    canDeleteBranch: true,
  })
  expect(gitlabMergeOptions({ merge_method: 'ff', squash_option: 'never' }, mr).methods).toEqual(['rebase'])
  expect(gitlabMergeOptions({ squash_option: 'always' }, mr).methods).toEqual(['squash'])
  const blocked = gitlabMergeOptions(
    {},
    {
      ...mr,
      draft: true,
      detailed_merge_status: 'discussions_not_resolved',
      head_pipeline: { status: 'failed' },
      user: { can_merge: false },
      force_remove_source_branch: true,
    },
  )
  expect(blocked.blockers).toEqual([
    'It is a draft. Mark it ready for review first.',
    'Every discussion must be resolved first.',
    'Some checks are failing.',
    'This account cannot merge into this project.',
  ])
  expect(blocked.canDeleteBranch).toBe(false)
})

it('reads discussions as threads, trusting the author, reviewers, developers and bots only', () => {
  const threads = parseDiscussions(
    [
      { id: 'sys', notes: [{ id: 1, body: 'changed the title', system: true }] },
      {
        id: 'd1',
        notes: [
          {
            id: 2,
            body: ' Handle empty input ',
            resolvable: true,
            resolved: true,
            author: { id: 10, username: 'bo' },
            position: { new_path: 'src/search.ts', new_line: 12 },
            created_at: '2026-01-02T00:00:00Z',
          },
          { id: 3, body: 'Fixed', resolvable: true, resolved: true, author: { id: 11, username: 'ana' } },
        ],
      },
      {
        id: 'd2',
        notes: [
          { id: 4, body: 'Please also do X', resolvable: true, resolved: false, author: { id: 20, username: 'eve' } },
          { id: 5, body: 'Seconded', resolvable: true, resolved: false, author: { id: 21, username: 'dev' } },
          { id: 6, body: 'Coverage 80%', author: { id: 22, username: 'project_9_bot_1a2b' } },
        ],
      },
      { id: 'd3', notes: [{ id: 7, body: 'Nice', author: { id: 20, username: 'eve' } }] },
    ],
    { author: { id: 11, username: 'ana' }, reviewers: [{ id: 10, username: 'bo' }] },
    new Set([21]),
  )
  expect(threads.map((thread) => [thread.id, thread.resolved, thread.resolvable, thread.outdated])).toEqual([
    ['d1', true, true, false],
    ['d2', false, true, false],
    ['d3', false, false, false],
  ])
  expect(threads[0]).toMatchObject({ path: 'src/search.ts', line: 12 })
  expect(threads[0]!.comments[0]).toEqual({
    id: '2',
    author: 'bo',
    bot: false,
    trusted: true,
    body: 'Handle empty input',
    createdAt: Date.parse('2026-01-02T00:00:00Z'),
  })
  expect(threads[1]!.comments.map((comment) => [comment.author, comment.trusted, comment.bot])).toEqual([
    ['eve', false, false],
    ['dev', true, false],
    ['project_9_bot_1a2b', true, true],
  ])
})

it('treats a merge whose reply was lost as done when GitLab shows it merged, and fails otherwise', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-gitlab-merge-'))
  execFileSync('git', ['init', '-q', '-b', 'search'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@gitlab.com:a/b.git'], { cwd: dir })
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  let mergedAfter = true
  let reads = 0
  let refusal = ''
  const merges: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === 'https://gitlab.com/api/v4/projects/a%2Fb/merge_requests/4/merge') {
        merges.push(JSON.parse(String(init?.body)))
        if (refusal) return new Response(refusal, { status: 405 })
        return new Response('', { status: 502 })
      }
      if (url === 'https://gitlab.com/api/v4/projects/a%2Fb/merge_requests/4') {
        reads++
        const state = reads > 1 && mergedAfter ? 'merged' : 'opened'
        return new Response(
          JSON.stringify({
            iid: 4,
            title: 't',
            web_url: 'u',
            state,
            sha: 'abc',
            target_branch: 'main',
            source_branch: 'search',
            source_project_id: 1,
            target_project_id: 1,
          }),
        )
      }
      return new Response('', { status: 404 })
    }),
  )
  const url = 'https://gitlab.com/a/b/-/merge_requests/4'
  try {
    await expect(
      pullRequestAction(dir, url, { kind: 'merge', method: 'squash', deleteBranch: true }),
    ).resolves.toBeUndefined()
    expect(merges[0]).toEqual({
      squash: true,
      should_remove_source_branch: true,
      merge_when_pipeline_succeeds: false,
      sha: 'abc',
    })
    mergedAfter = false
    reads = 0
    await expect(pullRequestAction(dir, url, { kind: 'merge', method: 'merge', deleteBranch: false })).rejects.toThrow(
      'GitLab answered 502',
    )
    refusal = '{"message":"405 Method Not Allowed"}'
    const now = { kind: 'merge', method: 'merge', deleteBranch: false, head: 'abc', withoutReview: true } as const
    await expect(pullRequestAction(dir, url, now)).rejects.toThrow('405 Method Not Allowed')
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('lists only HTTPS clone addresses and treats internal projects as private', () => {
  expect(
    parseProjects([
      {
        path_with_namespace: 'team/app',
        description: '',
        visibility: 'internal',
        http_url_to_repo: 'https://gitlab.com/team/app.git',
        last_activity_at: '2026-01-02T00:00:00Z',
      },
      { path_with_namespace: 'team/odd', description: null, visibility: 'public', http_url_to_repo: 'http://x/y.git' },
    ]),
  ).toEqual([
    {
      fullName: 'team/app',
      description: null,
      private: true,
      cloneUrl: 'https://gitlab.com/team/app.git',
      updatedAt: Date.parse('2026-01-02T00:00:00Z'),
    },
  ])
})

it('sends the token only to the project origin and never echoes a failed response', async () => {
  const seen: { url: string; headers: Record<string, string>; redirect?: string }[] = []
  const reply = (status: number, body: string): typeof fetch =>
    (async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string>, redirect: init.redirect })
      return new Response(body, { status })
    }) as typeof fetch
  await expect(
    gitlabApi({ origin: 'gitlab.com', token: 't', fetch: reply(200, '{"username":"ana"}') }, '/user'),
  ).resolves.toEqual({ username: 'ana' })
  expect(seen[0]).toEqual({
    url: 'https://gitlab.com/api/v4/user',
    headers: { 'PRIVATE-TOKEN': 't', Accept: 'application/json' },
    redirect: 'error',
  })
  await expect(
    gitlabApi({ origin: 'gitlab.com', token: 't', fetch: reply(401, 'token t is bad') }, '/user'),
  ).rejects.toMatchObject({ availability: 'signed-out', message: expect.not.stringContaining('token t') })
  await expect(gitlabApi({ origin: 'gitlab.com', token: 't', fetch: reply(500, 'secret') }, '/user')).rejects.toThrow(
    'GitLab answered 500',
  )
})

it('uses a glab OAuth sign-in kept in the keyring, refreshing it through glab when it expires', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-glab-oauth-'))
  try {
    const host = (expiry: string) =>
      `hosts:\n  gitlab.com:\n    use_keyring: true\n    is_oauth2: "true"\n    oauth2_expiry_date: "${expiry}"\n`
    writeFileSync(join(dir, 'config.yml'), host(new Date(Date.now() + 3_600_000).toISOString()))
    // A stand-in glab: records each call and hands out the keyring token.
    const calls = join(dir, 'calls')
    const fake = join(dir, 'glab')
    writeFileSync(fake, `#!/bin/sh\necho "$*" >> "${calls}"\n[ "$1" = config ] && echo oauth-token\nexit 0\n`)
    chmodSync(fake, 0o755)
    const env = { GLAB_CONFIG_DIR: dir, PATH: process.env.PATH }
    expect(await gitlabSignIns(env, fake)).toEqual(new Map([['gitlab.com', { token: 'oauth-token', oauth: true }]]))
    expect(readFileSync(calls, 'utf8')).toBe('config get token --host gitlab.com\n')
    // An expired token is refreshed by an authenticated glab request before the token is read again.
    writeFileSync(join(dir, 'config.yml'), host(new Date(Date.now() - 60_000).toISOString()))
    writeFileSync(calls, '')
    await gitlabSignIns({ ...env, GLAB_CONFIG_DIR: `${dir}/` }, fake)
    expect(readFileSync(calls, 'utf8')).toBe('api --hostname gitlab.com user\nconfig get token --host gitlab.com\n')
    // Without glab there is no way to read the keyring, so the host is not offered.
    expect(await gitlabSignIns(env, null)).toEqual(new Map())
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('sends an OAuth token as a bearer token', async () => {
  let headers: Record<string, string> = {}
  const fetcher = (async (_url: string, init: RequestInit) => {
    headers = init.headers as Record<string, string>
    return new Response('{}', { status: 200 })
  }) as typeof fetch
  await gitlabApi({ origin: 'gitlab.com', token: 'o', oauth: true, fetch: fetcher }, '/user')
  expect(headers).toEqual({ Authorization: 'Bearer o', Accept: 'application/json' })
})

it('uses GITLAB_TOKEN only for gitlab.com or the server GITLAB_HOST names', async () => {
  const env = { GLAB_CONFIG_DIR: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent', GITLAB_TOKEN: 'env-token' }
  expect(await gitlabToken('gitlab.com', env)).toEqual({ token: 'env-token', source: 'environment' })
  expect(await gitlabToken('code.example.com', env)).toBeNull()
  expect(await gitlabToken('code.example.com', { ...env, GITLAB_HOST: 'https://code.example.com/' })).toEqual({
    token: 'env-token',
    source: 'environment',
  })
})

it('lists the GitLab servers a host can use and checks who each sign-in is without returning tokens', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-glab-'))
  try {
    writeFileSync(join(dir, 'config.yml'), 'hosts:\n  gitlab.example.com:\n    token: glpat-secret\n')
    const env = { GLAB_CONFIG_DIR: dir, GITLAB_TOKEN: 'glpat-env' }
    const listed = await gitlabSummary(false, { env, hasCli: true })
    expect(listed).toEqual({
      cli: 'installed',
      accounts: [
        { origin: 'gitlab.example.com', source: 'cli', login: null, state: 'unchecked' },
        { origin: 'gitlab.com', source: 'environment', login: null, state: 'unchecked' },
      ],
    })
    const fetch = vi.fn(async (url: string) =>
      url.startsWith('https://gitlab.com/')
        ? new Response('', { status: 401 })
        : new Response(JSON.stringify({ username: 'ahxar' }), { status: 200 }),
    )
    const checked = await gitlabSummary(true, {
      env,
      hasCli: false,
      fetch: fetch as unknown as typeof globalThis.fetch,
    })
    expect(checked.cli).toBe('no-cli')
    expect(checked.accounts[0]).toMatchObject({ login: 'ahxar', state: 'ok' })
    expect(checked.accounts[1]).toMatchObject({ state: 'failed', error: expect.stringContaining('expired') })
    expect(JSON.stringify(checked)).not.toContain('glpat')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('lists open merge requests where the signed-in account is a reviewer, on each server it signs in to', async () => {
  const env = { GLAB_CONFIG_DIR: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent', GITLAB_TOKEN: 'glpat-env' }
  expect(await gitlabSignedIn({ GLAB_CONFIG_DIR: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent' })).toBe(false)
  expect(await gitlabSignedIn(env)).toBe(true)
  const urls: URL[] = []
  const fetch = vi.fn(async (address: string, init?: RequestInit) => {
    const url = new URL(address)
    urls.push(url)
    expect(new Headers(init?.headers).get('PRIVATE-TOKEN')).toBe('glpat-env')
    if (url.pathname === '/api/v4/user') return new Response(JSON.stringify({ username: 'ada' }))
    return new Response(
      JSON.stringify([
        {
          iid: 7,
          title: 'Add billing export',
          web_url: 'https://gitlab.com/acme/shop/-/merge_requests/7',
          state: 'opened',
          target_branch: 'main',
          source_branch: 'billing-export',
          author: { id: 2, username: 'budi' },
          reviewers: [{ id: 1, username: 'ada' }],
          references: { full: 'acme/shop!7' },
        },
      ]),
    )
  })
  const found = await gitlabReviewRequests({ env, fetch: fetch as unknown as typeof globalThis.fetch })
  expect(found.origins).toEqual(['gitlab.com'])
  expect(found.requests).toEqual([
    {
      origin: 'gitlab.com',
      project: 'acme/shop',
      pr: expect.objectContaining({
        number: 7,
        url: 'https://gitlab.com/acme/shop/-/merge_requests/7',
        author: 'budi',
        headBranch: 'billing-export',
        group: 'review',
      }),
    },
  ])
  const list = urls.find((url) => url.pathname === '/api/v4/merge_requests')!
  expect(Object.fromEntries(list.searchParams)).toMatchObject({
    scope: 'all',
    state: 'opened',
    reviewer_username: 'ada',
  })

  // A server that cannot be read fails the whole look, so its reviews are not later taken for new ones.
  const refused = vi.fn(async () => new Response('', { status: 401 }))
  await expect(gitlabReviewRequests({ env, fetch: refused as unknown as typeof globalThis.fetch })).rejects.toThrow(
    /expired/,
  )
})

it('uses a token saved in Settings for its own server first, and lists it without the secret', async () => {
  const secrets = new Map<string, string>()
  const store = new HostCredentialStore(async (_service, key) => ({
    setPassword: async (value: string) => void secrets.set(key, value),
    getPassword: async () => secrets.get(key) ?? null,
    deletePassword: async () => secrets.delete(key),
  }))
  store.verify = async () => {}
  const state = new Map<string, unknown>()
  const saved = new GitlabCredentials(
    (key, fallback) => (state.get(key) ?? fallback) as never,
    (key, value) => void state.set(key, value),
    store,
  )
  configureGitlabCredentials(saved)
  try {
    const id = await saved.save({ origin: 'code.example.com', token: 'glpat-saved' }, 'ana')
    const env = { GLAB_CONFIG_DIR: '/nonexistent', GITLAB_TOKEN: 'env-token', GITLAB_HOST: 'code.example.com' }
    expect(await gitlabToken('code.example.com', env)).toEqual({ token: 'glpat-saved', source: 'saved' })
    // Another server never gets it.
    expect(await gitlabToken('gitlab.com', { GLAB_CONFIG_DIR: '/nonexistent', GITLAB_TOKEN: 'e' })).toEqual({
      token: 'e',
      source: 'environment',
    })
    const listed = await gitlabSummary(false, { env, hasCli: false, saved })
    expect(listed.accounts).toEqual([{ origin: 'code.example.com', source: 'saved', login: null, state: 'unchecked' }])
    expect(listed.saved).toEqual([{ id, name: 'code.example.com', login: 'ana', selected: true, state: 'unchecked' }])
    expect(JSON.stringify(listed)).not.toContain('glpat')
    await saved.remove(id)
    expect(await gitlabToken('code.example.com', env)).toEqual({ token: 'env-token', source: 'environment' })
  } finally {
    configureGitlabCredentials(null)
  }
})

it('lists CI variable names and writes values protected, masked when GitLab can mask them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-gitlab-variables-'))
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@gitlab.com:a/b.git'], { cwd: dir })
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  const writes: { method: string; url: string; body: unknown }[] = []
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') {
      writes.push({ method: init.method, url, body: JSON.parse(String(init.body)) })
      return new Response('{}')
    }
    return new Response(JSON.stringify([{ key: 'DATABASE_URL', value: 'hidden' }]))
  }) as unknown as typeof fetch
  try {
    expect(await gitlabVariableNames(dir, request)).toEqual(['DATABASE_URL'])
    await setGitlabVariables(dir, { DATABASE_URL: 'postgresql://u:p@h/db', SHORT: 'abc' }, request)
    expect(writes).toEqual([
      {
        method: 'PUT',
        url: 'https://gitlab.com/api/v4/projects/a%2Fb/variables/DATABASE_URL',
        body: { value: 'postgresql://u:p@h/db', protected: true, masked: true },
      },
      {
        method: 'POST',
        url: 'https://gitlab.com/api/v4/projects/a%2Fb/variables',
        body: { key: 'SHORT', value: 'abc', protected: true, masked: false },
      },
    ])
  } finally {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('lists a merge request’s files with counts from their hunks, renames, cut patches and a further page', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-gitlab-files-'))
  execFileSync('git', ['init', '-q', '-b', 'search'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@gitlab.com:a/b.git'], { cwd: dir })
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  const entry = { new_file: false, deleted_file: false, renamed_file: false }
  const huge = `@@ -0,0 +1,2 @@\n+${'x'.repeat(PATCH_LIMIT)}\n+y\n`
  let diffs: unknown[] = [
    { ...entry, old_path: 'src/a.ts', new_path: 'src/a.ts', diff: '@@ -1,2 +1,2 @@\n-old\n+new\n same\n' },
    { ...entry, old_path: 'lib/old.ts', new_path: 'lib/new.ts', renamed_file: true, diff: '' },
    { ...entry, old_path: 'gen.json', new_path: 'gen.json', new_file: true, diff: huge },
    { ...entry, old_path: 'gone.png', new_path: 'gone.png', deleted_file: true, diff: '' },
  ]
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === `https://gitlab.com/api/v4/projects/a%2Fb/merge_requests/4/diffs?per_page=${FILES_PAGE}`
        ? new Response(JSON.stringify(diffs))
        : new Response('', { status: 404 }),
    ),
  )
  const url = 'https://gitlab.com/a/b/-/merge_requests/4'
  try {
    const { files, more } = await pullRequestFiles(dir, url)
    expect(more).toBe(false)
    expect(files[0]).toEqual({
      path: 'src/a.ts',
      status: 'modified',
      additions: 1,
      deletions: 1,
      patch: '@@ -1,2 +1,2 @@\n-old\n+new\n same\n',
    })
    expect(files[1]).toEqual({
      path: 'lib/new.ts',
      previousPath: 'lib/old.ts',
      status: 'renamed',
      additions: 0,
      deletions: 0,
      patch: null,
    })
    expect(files[2]).toMatchObject({ path: 'gen.json', status: 'added', additions: 2, deletions: 0, truncated: true })
    expect(files[2]!.patch).toHaveLength(PATCH_LIMIT)
    expect(files[3]).toMatchObject({ path: 'gone.png', status: 'removed', patch: null })
    diffs = Array.from({ length: FILES_PAGE }, (_, i) => ({ ...entry, old_path: `f${i}`, new_path: `f${i}`, diff: '' }))
    expect((await pullRequestFiles(dir, url)).more).toBe(true)
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('reads a merge request’s notes as its timeline, oldest first, and skips system notes it does not show', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-gitlab-timeline-'))
  execFileSync('git', ['init', '-q', '-b', 'search'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@gitlab.com:a/b.git'], { cwd: dir })
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 8, 10, minute)).toISOString()
  const note = (id: number, body: string, username: string, system = true) => ({
    id,
    body,
    system,
    created_at: at(id),
    author: { id, username },
  })
  // Newest first, as the request asks for.
  let notes: unknown[] = [
    note(9, 'reopened', 'ana'),
    note(8, 'closed', 'ana'),
    note(7, 'merged', 'ana'),
    note(6, 'changed the description', 'ana'),
    note(5, 'marked this merge request as **ready**', 'ana'),
    note(4, 'added 2 commits\n\n<ul><li>abc1234 - Fix the export</li><li>def5678 - Add a test</li></ul>', 'ana'),
    note(3, 'requested review from @bo and @cy.d', 'ana'),
    note(2, 'approved this merge request', 'bo'),
    note(1, `\n${'Looks good. '.repeat(30)}\nSecond line`, 'bo', false),
  ]
  const requested: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requested.push(url)
      return new Response(JSON.stringify(notes))
    }),
  )
  try {
    const events = await pullRequestTimeline(dir, 'https://gitlab.com/a/b/-/merge_requests/4#note_1')
    expect(requested).toEqual([
      'https://gitlab.com/api/v4/projects/a%2Fb/merge_requests/4/notes?sort=desc&order_by=created_at&per_page=100',
    ])
    expect(events.map((event) => [event.kind, event.actor, event.verdict ?? event.text ?? null])).toEqual([
      ['comment', 'bo', expect.stringMatching(/^Looks good\. .*…$/)],
      ['review', 'bo', 'approved'],
      ['review-requested', 'ana', 'bo'],
      ['review-requested', 'ana', 'cy.d'],
      ['commit', 'ana', 'Fix the export'],
      ['commit', 'ana', 'Add a test'],
      ['ready', 'ana', null],
      ['merged', 'ana', null],
      ['closed', 'ana', null],
      ['reopened', 'ana', null],
    ])
    expect(events[0]).toMatchObject({ at: Date.parse(at(1)), url: 'https://gitlab.com/a/b/-/merge_requests/4#note_1' })
    expect(events[0]!.text).toHaveLength(200)
    notes = Array.from({ length: 60 }, (_, i) => note(60 - i, `comment ${60 - i}`, 'bo', false))
    const latest = await pullRequestTimeline(dir, 'https://gitlab.com/a/b/-/merge_requests/4')
    expect(latest).toHaveLength(50)
    expect([latest[0]!.text, latest[49]!.text]).toEqual(['comment 11', 'comment 60'])
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

const refs = { base_sha: 'b', start_sha: 's', head_sha: 'h' }
const hunk = ['@@ -10,4 +10,5 @@', ' same', '-gone', '+added', '+more', ' after'].join('\n')

it('places diff notes with both numbers on unchanged lines and line codes on each end of a range', () => {
  expect(diffLine(hunk, 10, 'new')).toEqual({
    added: false,
    oldLine: 10,
    newLine: 10,
    oldPosition: 10,
    newPosition: 10,
  })
  expect(diffLine(hunk, 11, 'new')).toMatchObject({ added: true, oldLine: null, newLine: 11, oldPosition: 12 })
  expect(diffLine(hunk, 11, 'old')).toMatchObject({ added: false, oldLine: 11, newLine: null })
  expect(diffLine(hunk, 40, 'new')).toBeNull()
  const diffs = [
    { old_path: 'a.ts', new_path: 'a.ts', new_file: false, deleted_file: false, renamed_file: false, diff: hunk },
  ]
  const range = notePosition(refs, { path: 'a.ts', line: 12, startLine: 10, body: 'x' }, diffs)
  expect(range).toMatchObject({ position_type: 'text', head_sha: 'h', new_line: 12 })
  const lineRange = range.line_range as { start: Record<string, unknown>; end: Record<string, unknown> }
  expect(lineRange.start).toMatchObject({ type: 'old', old_line: 10, new_line: 10 })
  expect(lineRange.end).toMatchObject({ type: 'new', new_line: 12 })
  expect(String(lineRange.end.line_code)).toMatch(/^[0-9a-f]{40}_12_12$/)
  expect(notePosition(refs, { path: 'a.ts', line: 13, body: 'x' }, diffs)).toMatchObject({ old_line: 12, new_line: 13 })
  expect(notePosition(refs, { path: 'a.ts', line: 11, side: 'old', body: 'x' }, diffs)).toMatchObject({ old_line: 11 })
  // A file outside the first page of diffs is placed by its number alone.
  const unseen = notePosition(refs, { path: 'b.ts', line: 4, startLine: 2, body: 'x' }, diffs)
  expect(unseen).toMatchObject({ old_path: 'b.ts', new_path: 'b.ts', new_line: 4 })
  expect(unseen).not.toHaveProperty('line_range')
  expect(noteBody({ body: 'Use this', line: 12, startLine: 10, suggestion: 'one\ntwo' })).toBe(
    'Use this\n\n```suggestion:-2+0\none\ntwo\n```',
  )
  expect(noteBody({ body: 'Plain', line: 3 })).toBe('Plain')
})

/** A checkout on gitlab.com/a/b and a fake GitLab that records every request. */
function fakeGitlab(answer: (method: string, path: string) => Response | undefined) {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-gitlab-write-'))
  execFileSync('git', ['init', '-q', '-b', 'search'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@gitlab.com:a/b.git'], { cwd: dir })
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  const calls: [string, string, unknown][] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      const path = url.replace('https://gitlab.com/api/v4', '').replace('/projects/a%2Fb', '')
      calls.push([method, path, init?.body ? JSON.parse(String(init.body)) : undefined])
      return answer(method, path) ?? new Response('{}')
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

const mrUrl = 'https://gitlab.com/a/b/-/merge_requests/4'
const json = (value: unknown) => new Response(JSON.stringify(value))

it('removes only the account’s own award, and names a withdrawal with no approval', async () => {
  const fake = fakeGitlab((method, path) => {
    if (path === '/user') return json({ id: 7, username: 'me' })
    if (method === 'GET' && path.startsWith('/merge_requests/4/notes/9/award_emoji'))
      return json([
        { id: 1, name: 'thumbsup', user: { id: 8 } },
        { id: 2, name: 'thumbsup', user: { id: 7 } },
        { id: 3, name: 'tada', user: { id: 7 } },
      ])
    if (path === '/merge_requests/4/unapprove') return new Response('', { status: 404 })
    return undefined
  })
  try {
    await react(fake.dir, mrUrl, '9', 'hooray', false)
    expect(fake.calls.at(-1)).toEqual(['POST', '/merge_requests/4/notes/9/award_emoji', { name: 'tada' }])
    await react(fake.dir, mrUrl, '9', 'thumbs-up', true)
    expect(fake.calls.at(-1)).toEqual(['DELETE', '/merge_requests/4/notes/9/award_emoji/2', undefined])
    await expect(react(fake.dir, mrUrl, '9/1', 'eyes', false)).rejects.toThrow('not a GitLab comment id')
    await expect(withdrawReview(fake.dir, mrUrl)).rejects.toThrow('has not approved')
  } finally {
    fake.done()
  }
})

it('resolves and reopens discussions, refusing Azure DevOps’s other statuses', async () => {
  const fake = fakeGitlab(() => undefined)
  try {
    await setThreadStatus(fake.dir, mrUrl, 'abc', 'active')
    await setThreadStatus(fake.dir, mrUrl, 'abc', 'resolved')
    expect(fake.calls.map((call) => call[2])).toEqual([{ resolved: false }, { resolved: true }])
    await expect(setThreadStatus(fake.dir, mrUrl, 'abc', 'wont-fix')).rejects.toThrow(
      'GitLab has no thread statuses besides resolved.',
    )
    expect(fake.calls).toHaveLength(2)
  } finally {
    fake.done()
  }
})

it('drafts by title, merges when the pipeline succeeds, updates fields and retries only a failed pipeline', async () => {
  let pipeline = 'failed'
  const fake = fakeGitlab((method, path) => {
    if (method === 'GET' && path === '/merge_requests/4')
      return json({
        iid: 4,
        title: 'Draft: Add search',
        sha: 'abc',
        source_project_id: 1,
        target_project_id: 1,
        assignees: [{ id: 2, username: 'bo' }],
        head_pipeline: { id: 55, status: pipeline },
      })
    if (path === '/users?username=cy') return json([{ id: 3 }])
    return undefined
  })
  try {
    await pullRequestAction(fake.dir, mrUrl, { kind: 'draft' })
    expect(fake.calls.filter((call) => call[0] === 'PUT')).toEqual([])
    await pullRequestAction(fake.dir, mrUrl, { kind: 'auto-merge', method: 'squash', deleteBranch: true })
    expect(fake.calls.at(-1)).toEqual([
      'PUT',
      '/merge_requests/4/merge',
      {
        squash: true,
        should_remove_source_branch: true,
        auto_merge: true,
        merge_when_pipeline_succeeds: true,
        sha: 'abc',
      },
    ])
    await updatePullRequest(fake.dir, mrUrl, {
      title: 'Search',
      base: 'next',
      labels: { add: ['bug', 'ui'], remove: ['wip'] },
      assignees: { add: ['cy'], remove: ['bo'] },
    })
    expect(fake.calls.at(-1)).toEqual([
      'PUT',
      '/merge_requests/4',
      {
        title: 'Draft: Search',
        target_branch: 'next',
        add_labels: 'bug,ui',
        remove_labels: 'wip',
        assignee_ids: [3],
      },
    ])
    await expect(rerunChecks(fake.dir, mrUrl)).resolves.toMatchObject({ restarted: 1 })
    expect(fake.calls.at(-1)).toEqual(['POST', '/pipelines/55/retry', undefined])
    pipeline = 'success'
    await expect(rerunChecks(fake.dir, mrUrl)).resolves.toMatchObject({ restarted: 0, running: 0 })
    expect(fake.calls.at(-1)?.[1]).toBe('/merge_requests/4')
  } finally {
    fake.done()
  }
})

it('reads what a merge request still needs from GitLab’s own approval rules and merge status', () => {
  // Two approvals asked for in all: one given, one left.
  expect(gitlabMergeRules(1, 1, 'not_approved')).toEqual({ approvals: 2 })
  expect(gitlabMergeRules(0, 0, 'discussions_not_resolved')).toEqual({ approvals: 0, conversations: true })
  // An older GitLab that does not say how many are left leaves the count unknown.
  expect(gitlabMergeRules(undefined, 0, 'not_approved')).toEqual({})
})

it('lists active people, labels and milestones, keeps the author off reviewers, and sets or clears a milestone', async () => {
  const fake = fakeGitlab((method, path) => {
    if (path === '/members/all?per_page=100')
      return json([
        { id: 1, username: 'ana', name: 'Ana Lima', avatar_url: 'https://x/a.png' },
        { id: 2, username: 'bo', name: 'bo' },
        { id: 3, username: 'gone', state: 'blocked' },
        { id: 4, username: 'deploy_bot', bot: true },
      ])
    if (path === '/members/all?query=z%20e&per_page=20')
      return json([
        { id: 9, username: 'zed', name: 'Zed Ng' },
        { id: 2, username: 'bo' },
      ])
    if (path === '/labels?per_page=100') return json([{ name: 'bug', color: '#D73A4A', description: 'Broken' }])
    if (path === '/milestones?state=active&include_ancestors=true&per_page=100')
      return json([{ id: 77, title: 'v2', due_date: '2026-12-31' }])
    if (method === 'GET' && path === '/merge_requests/4')
      return json({
        iid: 4,
        title: 'Search',
        author: { id: 2, username: 'bo' },
        reviewers: [{ id: 1, username: 'ana' }],
        assignees: [{ id: 2, username: 'bo' }],
        labels: ['bug'],
        milestone: { id: 77 },
      })
    return undefined
  })
  try {
    const found = await forgeAdapter('gitlab').pullRequestCandidates(fake.dir, mrUrl)
    expect(found.reviewers).toEqual([{ login: 'ana', name: 'Ana Lima', avatarUrl: 'https://x/a.png' }])
    expect(found.assignees?.map((person) => person.login)).toEqual(['ana', 'bo'])
    expect(found.labels).toEqual([{ name: 'bug', color: 'D73A4A', description: 'Broken' }])
    expect(found.milestones).toEqual([{ id: '77', title: 'v2', dueOn: Date.parse('2026-12-31') }])
    expect(found.current).toEqual({ reviewers: ['ana'], assignees: ['bo'], labels: ['bug'], milestone: '77' })
    // Before a merge request exists there is nothing chosen and no merge request to read.
    const before = fake.calls.length
    expect((await forgeAdapter('gitlab').pullRequestCandidates(fake.dir, null)).current.reviewers).toEqual([])
    expect(fake.calls.slice(before).some((call) => call[1].startsWith('/merge_requests'))).toBe(false)
    // Typing searches every member past the first page; the author still cannot review.
    expect(await forgeAdapter('gitlab').searchPeople!(fake.dir, mrUrl, 'z e')).toEqual([
      { login: 'zed', name: 'Zed Ng' },
    ])
    await updatePullRequest(fake.dir, mrUrl, { milestone: '77' })
    expect(fake.calls.at(-1)).toEqual(['PUT', '/merge_requests/4', { milestone_id: 77 }])
    await updatePullRequest(fake.dir, mrUrl, { milestone: null })
    expect(fake.calls.at(-1)).toEqual(['PUT', '/merge_requests/4', { milestone_id: 0 }])
  } finally {
    fake.done()
  }
})

const readMergeRequestAnswer = (path: string) =>
  path === '/merge_requests/4' ? json({ iid: 4, sha: 'abc', title: 'Add search', diff_refs: null }) : undefined

it('requests changes through GitLab’s GraphQL API, and says when the server is too old for it', async () => {
  let known = true
  const fake = fakeGitlab((method, path) => {
    if (path === 'https://gitlab.com/api/graphql')
      return known
        ? json({ data: { mergeRequestRequestChanges: { errors: [] } } })
        : json({ errors: [{ message: "Field 'mergeRequestRequestChanges' doesn't exist on type 'Mutation'" }] })
    return readMergeRequestAnswer(path)
  })
  try {
    await submitReview(fake.dir, mrUrl, { verdict: 'request-changes', body: 'Needs tests', comments: [] })
    expect(fake.calls.slice(-2)).toEqual([
      ['POST', '/merge_requests/4/notes', { body: 'Needs tests' }],
      [
        'POST',
        'https://gitlab.com/api/graphql',
        {
          query: expect.stringContaining('mergeRequestRequestChanges(input: { projectPath: $projectPath, iid: $iid })'),
          variables: { projectPath: 'a/b', iid: '4' },
        },
      ],
    ])
    known = false
    await expect(submitReview(fake.dir, mrUrl, { verdict: 'request-changes', body: '', comments: [] })).rejects.toThrow(
      'no “request changes”',
    )
    const before = fake.calls.length
    await expect(submitReview(fake.dir, mrUrl, { verdict: 'reject', body: 'No', comments: [] })).rejects.toThrow(
      'GitLab has no “reject” vote.',
    )
    expect(fake.calls).toHaveLength(before)
  } finally {
    fake.done()
  }
})

it('takes back the account’s standing change request rather than an approval', async () => {
  const fake = fakeGitlab((method, path) => {
    if (path === '/user') return json({ id: 7, username: 'me' })
    if (path === '/merge_requests/4/reviewers')
      return json([
        { user: { username: 'bo' }, state: 'approved' },
        { user: { username: 'Me' }, state: 'requested_changes' },
      ])
    if (path === 'https://gitlab.com/api/graphql')
      return json({ data: { mergeRequestDestroyRequestedChanges: { errors: [] } } })
    return undefined
  })
  try {
    await withdrawReview(fake.dir, mrUrl)
    expect(fake.calls.at(-1)).toMatchObject([
      'POST',
      'https://gitlab.com/api/graphql',
      { query: expect.stringContaining('mergeRequestDestroyRequestedChanges') },
    ])
    expect(fake.calls.some((call) => call[1].endsWith('/unapprove'))).toBe(false)
  } finally {
    fake.done()
  }
})

it('reports the viewer’s own approval or change request from who gave them', () => {
  const row = parseListMergeRequest(
    { iid: 4, title: 'x', state: 'opened', source_branch: 's', target_branch: 'main', web_url: mrUrl } as never,
    'me',
  )
  expect(withViewerReview({ ...row, approvedBy: ['Me'] }, 'me').viewerReview).toEqual({
    verdict: 'approve',
    current: true,
  })
  expect(withViewerReview({ ...row, approvedBy: ['me'], changesRequestedBy: ['me'] }, 'me').viewerReview).toEqual({
    verdict: 'request-changes',
    current: true,
  })
  expect(withViewerReview({ ...row, approvedBy: ['bo'] }, 'me').viewerReview).toBeUndefined()
  expect(withViewerReview({ ...row, approvedBy: ['me'] }, null).viewerReview).toBeUndefined()
  // Preserves richer post-review activity when already populated from discussions.
  const enriched = {
    ...row,
    approvedBy: ['me'],
    viewerReview: { verdict: 'approve' as const, current: true, reviewedAt: 1000 },
  }
  expect(withViewerReview(enriched, 'me').viewerReview).toEqual(enriched.viewerReview)
})

it('extracts viewer review time and post-review commits, replies and re-requests from GitLab discussions', () => {
  const t = (iso: string) => Date.parse(iso)
  const discussions = [
    {
      id: 'sys1',
      notes: [
        {
          id: 1,
          system: true,
          body: 'requested review from @Me',
          author: { id: 2, username: 'bo' },
          created_at: '2026-11-01T09:00:00Z',
        },
        {
          id: 2,
          system: true,
          body: 'requested changes',
          author: { id: 1, username: 'me' },
          created_at: '2026-11-01T10:00:00Z',
        },
        {
          id: 3,
          system: true,
          body: 'added 2 commits',
          author: { id: 2, username: 'bo' },
          created_at: '2026-11-01T11:00:00Z',
        },
        {
          id: 4,
          system: true,
          body: 'requested review from @me and @cy',
          author: { id: 2, username: 'bo' },
          created_at: '2026-11-01T13:00:00Z',
        },
      ],
    },
    {
      id: 'd1',
      notes: [
        {
          id: 10,
          system: false,
          body: 'Check null case',
          author: { id: 1, username: 'me' },
          created_at: '2026-11-01T09:55:00Z',
        },
        {
          id: 11,
          system: false,
          body: 'Fixed in latest push',
          author: { id: 2, username: 'bo' },
          created_at: '2026-11-01T12:00:00Z',
        },
      ],
    },
    {
      id: 'd2',
      notes: [
        {
          id: 20,
          system: false,
          body: 'Unrelated thread',
          author: { id: 3, username: 'cy' },
          created_at: '2026-11-01T12:30:00Z',
        },
      ],
    },
  ]
  expect(gitlabViewerReview(discussions, 'me', { changesRequestedBy: ['me'] })).toEqual({
    verdict: 'request-changes',
    current: false,
    reviewedAt: t('2026-11-01T10:00:00Z'),
    latestCommitAt: t('2026-11-01T11:00:00Z'),
    latestReplyAt: t('2026-11-01T12:00:00Z'),
    replyCount: 1,
    reRequestedAt: t('2026-11-01T13:00:00Z'),
  })
  // Approval with no subsequent activity stays current with reviewedAt set.
  expect(
    gitlabViewerReview(
      [
        {
          id: 's',
          notes: [
            {
              id: 1,
              system: true,
              body: 'approved this merge request',
              author: { id: 1, username: 'me' },
              created_at: '2026-11-01T10:00:00Z',
            },
          ],
        },
      ],
      'me',
      { approvedBy: ['me'] },
    ),
  ).toEqual({ verdict: 'approve', current: true, reviewedAt: t('2026-11-01T10:00:00Z') })
  // When discussions have no timestamp for the viewer's approval, reviewedAt is omitted for safe fallback.
  expect(gitlabViewerReview([], 'me', { approvedBy: ['me'] })).toEqual({ verdict: 'approve', current: true })
})

describe('when the token may not list the project’s members', () => {
  beforeEach(() => forgetRecentPeople())
  const answering = (members: Response) =>
    fakeGitlab((method, path) => {
      if (path === '/members/all?per_page=100') return members.clone()
      if (path.startsWith('/members/all?query=')) return members.clone()
      if (path === '/labels?per_page=100') return json([{ name: 'bug', color: '#d73a4a' }])
      if (path.startsWith('/milestones')) return json([])
      if (path.startsWith('/merge_requests?state=all&order_by=updated_at&sort=desc&per_page=50'))
        return json([
          {
            updated_at: '2026-12-10T10:00:00Z',
            author: { id: 2, username: 'kim', name: 'Kim Lee' },
            reviewers: [{ id: 3, username: 'bo' }],
            assignees: [],
          },
          {
            updated_at: '2026-11-01T10:00:00Z',
            author: { id: 4, username: 'old' },
            reviewers: [{ id: 5, username: 'release_bot', bot: true }],
          },
        ])
      if (path === '/merge_requests/4') return json({ iid: 4, author: { id: 3, username: 'bo' }, reviewers: [] })
      return undefined
    })

  it('names the missing scope, keeps the lists it could read and offers the latest merge requests’ people', async () => {
    const fake = answering(new Response('{"error":"insufficient_scope"}', { status: 403 }))
    try {
      const found = await forgeAdapter('gitlab').pullRequestCandidates(fake.dir, mrUrl)
      expect(found.problems).toEqual([
        {
          kind: 'missing-permission',
          host: 'gitlab',
          scope: 'api',
          what: 'people',
          place: 'a/b',
          origin: 'gitlab.com',
        },
      ])
      expect(found.peopleFrom).toBe('recent-pull-requests')
      // The merge request's author (bo) can be assigned but not asked to review; bots are left out.
      expect(found.reviewers.map((person) => person.login)).toEqual(['kim', 'old'])
      expect(found.assignees?.map((person) => person.login)).toEqual(['kim', 'bo', 'old'])
      expect(found.labels).toEqual([{ name: 'bug', color: 'd73a4a' }])
      expect(await forgeAdapter('gitlab').searchPeople!(fake.dir, mrUrl, 'lee')).toEqual([
        { login: 'kim', name: 'Kim Lee' },
      ])
    } finally {
      fake.done()
    }
  })

  it('offers Retry, not a missing permission, when GitLab fails', async () => {
    const fake = answering(new Response('', { status: 503 }))
    try {
      const found = await forgeAdapter('gitlab').pullRequestCandidates(fake.dir, mrUrl)
      expect(found.problems).toEqual([{ kind: 'unavailable', host: 'gitlab', what: 'people' }])
    } finally {
      fake.done()
    }
  })
})

it('says which scopes Ramu uses that a personal access token lacks', async () => {
  const env = { GLAB_CONFIG_DIR: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent', GITLAB_TOKEN: 'glpat-env' }
  const fetch = vi.fn(async (url: string) =>
    url.endsWith('/personal_access_tokens/self')
      ? json({ scopes: ['read_api', 'read_repository'] })
      : json({ username: 'kim' }),
  )
  const checked = await gitlabSummary(true, { env, hasCli: false, fetch: fetch as unknown as typeof globalThis.fetch })
  expect(checked.accounts[0]).toMatchObject({ login: 'kim', state: 'ok', missingScopes: ['api'] })
})

describe('reverting a merged merge request', () => {
  const merged = {
    iid: 4,
    title: 'Add search',
    web_url: mrUrl,
    state: 'merged',
    sha: 'head',
    target_branch: 'main',
    source_branch: 'search',
    merge_commit_sha: 'm3rge',
    squash_commit_sha: null,
  }

  it('reads the merge commit, and the commits of a fast-forward merge oldest first', async () => {
    const fake = fakeGitlab((_method, path) => {
      if (path === '/merge_requests/4') return json({ ...merged, merge_commit_sha: null })
      if (path.startsWith('/merge_requests/4/commits')) return json([{ title: 'Second' }, { title: 'First' }])
      return undefined
    })
    try {
      expect(await gitlabMergedPullRequest(fake.dir, mrUrl)).toEqual({
        number: 4,
        title: 'Add search',
        url: mrUrl,
        baseBranch: 'main',
        mergeCommit: 'head',
        commitTitles: ['First', 'Second'],
      })
    } finally {
      fake.done()
    }
  })

  it('reverts on GitLab: a branch from the target, the commit reverted onto it, and a merge request', async () => {
    const fake = fakeGitlab((method, path) => {
      if (method === 'POST' && path === '/merge_requests')
        return json({ iid: 9, web_url: 'https://gitlab.com/a/b/-/merge_requests/9' })
      return undefined
    })
    try {
      const input = { branch: 'revert-4', title: 'Revert “Add search”', body: `Reverts ${mrUrl}` }
      const opened = await gitlabNativeRevert(
        fake.dir,
        { number: 4, title: 'Add search', url: mrUrl, baseBranch: 'main', mergeCommit: 'm3rge', commitTitles: [] },
        input,
      )
      expect(opened).toEqual({ url: 'https://gitlab.com/a/b/-/merge_requests/9', number: 9 })
      expect(fake.calls).toEqual([
        ['POST', '/repository/branches', { branch: 'revert-4', ref: 'main' }],
        ['POST', '/repository/commits/m3rge/revert', { branch: 'revert-4' }],
        [
          'POST',
          '/merge_requests',
          {
            source_branch: 'revert-4',
            target_branch: 'main',
            title: input.title,
            description: input.body,
            remove_source_branch: true,
          },
        ],
      ])
    } finally {
      fake.done()
    }
  })

  it('removes its branch and leaves a revert GitLab cannot apply to the local one', async () => {
    const fake = fakeGitlab((method, path) =>
      method === 'POST' && path.endsWith('/revert')
        ? new Response(JSON.stringify({ message: 'Sorry, we cannot revert this commit automatically.' }), {
            status: 400,
          })
        : undefined,
    )
    try {
      const result = await gitlabNativeRevert(
        fake.dir,
        { number: 4, title: 'Add search', url: mrUrl, baseBranch: 'main', mergeCommit: 'm3rge', commitTitles: [] },
        { branch: 'revert-4', title: 't', body: 'b' },
      )
      expect(result).toBeNull()
      expect(fake.calls.at(-1)).toEqual(['DELETE', '/repository/branches/revert-4', undefined])
    } finally {
      fake.done()
    }
  })
})

it('reads the newest merge train removal and its reason from the system notes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-gitlab-train-'))
  execFileSync('git', ['init', '-q', '-b', 'search'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@gitlab.com:a/b.git'], { cwd: dir })
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  let notes: unknown[] = [
    {
      id: 3,
      body: 'removed this merge request from the merge train because the pipeline did not succeed',
      system: true,
      created_at: '2026-11-08T10:03:00Z',
    },
    {
      id: 2,
      body: 'removed this merge request from the merge train because of a person',
      system: false,
      created_at: '2026-11-08T10:02:00Z',
    },
    {
      id: 1,
      body: 'removed this merge request from the merge train',
      system: true,
      created_at: '2026-11-08T10:01:00Z',
    },
  ]
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(notes))),
  )
  try {
    const url = 'https://gitlab.com/a/b/-/merge_requests/4'
    expect(await mergeQueueRemoval(dir, url)).toEqual({
      at: Date.parse('2026-11-08T10:03:00Z'),
      reason: 'the pipeline did not succeed',
    })
    notes = notes.slice(1)
    expect(await mergeQueueRemoval(dir, url)).toEqual({
      at: Date.parse('2026-11-08T10:01:00Z'),
      reason: 'GitLab gave no reason.',
    })
    notes = [{ id: 5, body: 'merged', system: true, created_at: '2026-11-08T10:05:00Z' }]
    expect(await mergeQueueRemoval(dir, url)).toBeNull()
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('retries the failed job of a pipeline whose other jobs are still going, and leaves a healthy one alone', async () => {
  let failed = 'failed'
  const fake = fakeGitlab((method, path) => {
    if (path === '/merge_requests/4')
      return new Response(JSON.stringify({ iid: 4, head_pipeline: { id: 55, status: 'running' } }))
    if (path.startsWith('/pipelines/55/jobs'))
      return new Response(
        JSON.stringify([
          { id: 1, name: 'lint', status: failed },
          { id: 2, name: 'mac', status: 'running' },
        ]),
      )
    return method === 'POST' ? new Response('{}') : undefined
  })
  try {
    await expect(rerunChecks(fake.dir, mrUrl)).resolves.toMatchObject({ restarted: 1, later: [] })
    expect(fake.calls.at(-1)?.slice(0, 2)).toEqual(['POST', '/pipelines/55/retry'])
    failed = 'success'
    await expect(rerunChecks(fake.dir, mrUrl)).resolves.toMatchObject({ restarted: 0, running: 1 })
  } finally {
    fake.done()
  }
})

it('lists whose turn a merge request is; a comment on its own is answered by whatever its author writes next', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-gitlab-answers-'))
  execFileSync('git', ['init', '-q', '-b', 'search'], { cwd: dir })
  execFileSync('git', ['remote', 'add', 'origin', 'git@gitlab.com:a/b.git'], { cwd: dir })
  vi.stubEnv('GLAB_CONFIG_DIR', '/nonexistent')
  vi.stubEnv('GITLAB_HOST', 'gitlab.com')
  vi.stubEnv('GITLAB_TOKEN', 'glpat-test')
  const says = (id: number, username: string, minute: number, extra: object = {}) => ({
    id,
    body: 'Text',
    author: { id: username.length, username },
    created_at: `2026-01-02T00:0${minute}:00Z`,
    ...extra,
  })
  const line = { resolvable: true, resolved: false }
  const talk = { id: 'd1', notes: [says(1, 'bo', 1, line)] }
  const discussions = [
    talk,
    { id: 'd2', individual_note: true, notes: [says(2, 'bo', 2)] },
    { id: 'd3', individual_note: true, notes: [says(3, 'bo', 3, { system: true, body: 'requested changes' })] },
  ]
  const project = 'https://gitlab.com/api/v4/projects/a%2Fb'
  const reply = (url: string): unknown => {
    if (url === 'https://gitlab.com/api/v4/user') return { id: 3, username: 'ana' }
    if (url.startsWith(`${project}/merge_requests?`))
      return [
        {
          iid: 4,
          title: 'Search',
          web_url: 'https://gitlab.com/a/b/-/merge_requests/4',
          state: 'opened',
          target_branch: 'main',
          source_branch: 'search',
          source_project_id: 1,
          target_project_id: 1,
          author: { id: 3, username: 'ana' },
          reviewers: [{ id: 2, username: 'bo' }],
          updated_at: '2026-01-02T00:04:00Z',
        },
      ]
    if (url.startsWith(`${project}/merge_requests/4/discussions`)) return discussions
    if (url.startsWith(`${project}/merge_requests/4/reviewers`))
      return [{ user: { id: 2, username: 'bo' }, state: 'requested_changes' }]
    if (url.startsWith(`${project}/merge_requests/4/approvals`)) return { approved_by: [] }
    if (url === `${project}/merge_requests/4`) return { detailed_merge_status: 'requested_changes' }
    return []
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(JSON.stringify(reply(url)))),
  )
  try {
    const read = async () => {
      const list = await forgeAdapter('gitlab').listPullRequests(dir, { includeClosed: false })
      return list.pullRequests[0]!
    }
    expect(await read()).toMatchObject({
      reviewDecision: 'changes-requested',
      openThreads: 1,
      changesRequestedAt: Date.parse('2026-01-02T00:03:00Z'),
      answers: { waiting: 2, on: [] },
    })
    talk.notes.push(says(5, 'ana', 5, line))
    expect((await read()).answers).toEqual({
      waiting: 0,
      on: ['bo'],
      repliedAt: Date.parse('2026-01-02T00:05:00Z'),
    })
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('reads one by its link, and tells none with that number from a repository it cannot see', async () => {
  let found = true
  let visible = true
  const fake = fakeGitlab((_method, path) => {
    if (path === '/user') return new Response(JSON.stringify({ id: 3, username: 'ana' }))
    if (path === '/merge_requests/4')
      return new Response(
        JSON.stringify({
          iid: 4,
          title: 'Search',
          web_url: mrUrl,
          state: 'merged',
          target_branch: 'main',
          source_branch: 'search',
          source_project_id: 1,
          target_project_id: 1,
          author: { id: 3, username: 'ana' },
          updated_at: '2026-01-02T00:04:00Z',
        }),
        { status: found ? 200 : 404 },
      )
    if (path === '') return new Response('{}', { status: visible ? 200 : 404 })
    return new Response('[]')
  })
  try {
    const read = () => forgeAdapter('gitlab').onePullRequest(fake.dir, mrUrl)
    expect(await read()).toMatchObject({ availability: 'ready', pullRequests: [{ number: 4 }] })
    found = false
    expect(await read()).toMatchObject({ availability: 'ready', pullRequests: [] })
    visible = false
    await expect(read()).rejects.toThrow()
  } finally {
    fake.done()
  }
})
