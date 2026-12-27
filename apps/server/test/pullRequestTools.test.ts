import { beforeEach, expect, it, vi } from 'vitest'
import type { PullRequestThread, PullRequestWrite } from '@ramu/shared/types'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentService } from '../src/agent'
import type { Workspace } from '../src/workspace/workspace'
import type { PullRequestIndex } from '../src/background/pullRequestIndex'
import { PullRequestWrites } from '../src/background/pullRequestWrites'
import { registerPullRequestTools } from '../src/background/pullRequestTools'
import * as forge from '../src/workspace/forge'
import { git } from '../src/workspace/git'

vi.mock('../src/workspace/forge', () => ({
  reviewThreads: vi.fn(),
  pullRequestConversation: vi.fn(),
  pullRequestStatus: vi.fn(),
  listPullRequests: vi.fn(),
}))
vi.mock('../src/workspace/git', () => ({ git: vi.fn() }))

type Reply = { isError?: boolean; content: { text: string }[] }
const url = 'https://github.com/o/r/pull/7'

function link(owner: string | null, watch: (cwd: string, repoId: string, url: string, sessionId: string) => unknown) {
  const tools = new Map<string, (args: Record<string, unknown>) => Promise<Reply>>()
  const server = { registerTool: (name: string, _def: unknown, run: never) => tools.set(name, run) }
  let following = owner
  const watches = {
    watchCreated: vi.fn(),
    status: () => ({ sessionId: following, threads: [] }),
    watch: vi.fn(async (cwd: string, repoId: string, prUrl: string, sessionId: string) => {
      await watch(cwd, repoId, prUrl, sessionId)
      following = sessionId
    }),
  }
  registerPullRequestTools(
    server as unknown as McpServer,
    'session',
    {
      place: async () => ({
        taskId: 'task',
        cwd: '/repo',
        repoId: 'repo',
        repoName: 'web',
        url,
        number: 7,
        title: 'Fix',
      }),
    } as unknown as PullRequestWrites,
    { get: () => ({ taskId: 'task' }) } as unknown as AgentService,
    { getTask: () => ({ id: 'task' }) } as unknown as Workspace,
    { link: vi.fn(), linksOf: () => [], withAnswers: (pr: unknown) => pr } as unknown as PullRequestIndex,
    watches,
  )
  return { call: () => tools.get('pull_request_link')!({ pullRequest: '7' }), watches }
}

it('follows a linked pull request checked out here unless another thread follows it', async () => {
  const free = link(null, () => {})
  expect(JSON.parse((await free.call()).content[0]!.text)).toEqual({ linked: [], following: true })
  expect(free.watches.watch).toHaveBeenCalledWith('/repo', 'repo', url, 'session')

  const taken = link('other', () => {})
  expect(JSON.parse((await taken.call()).content[0]!.text)).toEqual({ linked: [], following: false })
  expect(taken.watches.watch).not.toHaveBeenCalled()

  // Linking still works for a pull request whose branch is not checked out here.
  const elsewhere = link(null, () => {
    throw new Error('This branch no longer has that open pull request.')
  })
  const reply = await elsewhere.call()
  expect(reply.isError).toBeUndefined()
  expect(JSON.parse(reply.content[0]!.text)).toEqual({ linked: [], following: false })
})

function opening(access: 'full' | 'edits', allowed = true, repos = ['web'], availability?: 'signed-out') {
  const tools = new Map<string, (args: Record<string, unknown>, extra: { signal: AbortSignal }) => Promise<Reply>>()
  const server = { registerTool: (name: string, _def: unknown, run: never) => tools.set(name, run) }
  const asked = vi.fn(async () => allowed)
  const create = vi.fn(async () => ({
    availability: 'ready' as const,
    pullRequest: { url, number: 7, title: 'Fix' } as never,
  }))
  const agents = {
    get: () => ({ taskId: 'task', covers: ['/'], settings: { access } }),
    requestPermission: asked,
  } as unknown as AgentService
  const workspace = {
    listBindings: () =>
      repos.map((name) => ({ taskId: 'task', repoId: `${name}-id`, repoName: name, cwd: `/${name}` })),
  } as unknown as Workspace
  registerPullRequestTools(
    server as unknown as McpServer,
    'session',
    new PullRequestWrites(
      workspace,
      agents,
      () => {},
      async () => {},
    ),
    agents,
    workspace,
    { link: vi.fn(), linksOf: () => [], withAnswers: (pr: unknown) => pr } as unknown as PullRequestIndex,
    { status: () => ({ sessionId: null, threads: [] }), watch: vi.fn(), watchCreated: vi.fn() },
    {
      draft: async () => ({ title: 'x', body: 'y', base: 'main', branch: 'fix-login', issue: null }),
      create,
      ...(availability ? { availability: async () => availability } : {}),
    },
  )
  const callTool = async (name: string, args: Record<string, unknown>) => {
    const reply = await tools.get(name)!(args, { signal: new AbortController().signal })
    return reply.isError ? { error: reply.content[0]!.text } : JSON.parse(reply.content[0]!.text)
  }
  const call = async (args: Record<string, unknown>) => {
    const reply = await tools.get('pull_request_open')!(args, { signal: new AbortController().signal })
    return reply.isError ? { error: reply.content[0]!.text } : JSON.parse(reply.content[0]!.text)
  }
  return { call, callTool, asked, create }
}

it('opens a pull request through Ramu’s own path, moving commits off the base branch, and asks first outside Full access', async () => {
  const full = opening('full')
  expect(await full.call({ title: 'Fix login', body: 'Fixes it. Tested with pnpm test.' })).toMatchObject({
    opened: true,
    url,
    branch: 'fix-login',
  })
  expect(full.asked).not.toHaveBeenCalled()
  expect(full.create).toHaveBeenCalledWith('task', 'web-id', {
    title: 'Fix login',
    body: 'Fixes it. Tested with pnpm test.',
    base: 'main',
    draft: false,
    branch: 'fix-login',
  })

  const declined = opening('edits', false)
  expect(await declined.call({ title: 'Fix login', body: 'b' })).toMatchObject({ opened: false })
  expect(declined.asked).toHaveBeenCalledOnce()
  expect(declined.create).not.toHaveBeenCalled()

  // Into another base, the current branch is the pull request's head, with no new branch.
  const other = opening('full')
  await other.call({ title: 't', body: 'b', base: 'release' })
  expect(other.create).toHaveBeenCalledWith('task', 'web-id', { title: 't', body: 'b', base: 'release', draft: false })

  expect(await opening('full', true, ['api', 'web']).call({ title: 't', body: 'b' })).toEqual({
    error: 'Pass repository, one of: api, web.',
  })
})

it('pushes and asks nothing where the repository’s service cannot be used', async () => {
  const signedOut = opening('edits', true, ['web'], 'signed-out')
  expect(await signedOut.call({ title: 't', body: 'b' })).toMatchObject({ opened: false })
  expect(signedOut.asked).not.toHaveBeenCalled()
  expect(signedOut.create).not.toHaveBeenCalled()
})

const thread = (
  id: string,
  comments: [string, string][],
  extra: Partial<PullRequestThread> = {},
): PullRequestThread => ({
  id,
  path: 'src/a.ts',
  line: 10,
  outdated: false,
  resolved: false,
  resolvable: true,
  comments: comments.map(([author, body], index) => ({
    id: `${id}-${index}`,
    author,
    bot: false,
    trusted: true,
    body,
    createdAt: index,
  })),
  ...extra,
})

function tooling(role: 'author' | 'reviewer', service: 'github' | 'bitbucket' = 'github') {
  const tools = new Map<string, (args: Record<string, unknown>) => Promise<Reply>>()
  const server = { registerTool: (name: string, _def: unknown, run: never) => tools.set(name, run) }
  const requested: PullRequestWrite[] = []
  const place = {
    taskId: 'task',
    cwd: '/repo',
    repoId: 'repo',
    repoName: 'web',
    url,
    number: 7,
    title: 'Fix',
    service,
    author: role === 'author' ? 'me' : 'ana',
    account: 'me',
    role,
  }
  registerPullRequestTools(
    server as unknown as McpServer,
    'session',
    {
      place: async () => place,
      postedIds: () => ['ramu-said'],
      request: async (_session: string, _ref: string | undefined, write: PullRequestWrite) => {
        requested.push(write)
        return { state: 'waiting', what: 'x', cardId: 'card', role }
      },
    } as unknown as PullRequestWrites,
    { get: () => ({ taskId: 'task' }) } as unknown as AgentService,
    { getTask: () => ({ id: 'task' }) } as unknown as Workspace,
    { link: vi.fn(), linksOf: () => [], withAnswers: (pr: unknown) => pr } as unknown as PullRequestIndex,
    {
      status: () => ({ sessionId: null, threads: [] }),
      watch: vi.fn(),
      watchCreated: vi.fn(),
      drafts: { postedIds: () => [] },
    },
  )
  const call = async (name: string, args: Record<string, unknown>) => {
    const reply = await tools.get(name)!(args)
    return reply.isError ? { error: reply.content[0]!.text } : JSON.parse(reply.content[0]!.text)
  }
  return { call, requested, tools }
}

beforeEach(() => {
  vi.mocked(forge.pullRequestConversation).mockResolvedValue([])
  vi.mocked(forge.pullRequestStatus).mockResolvedValue({
    availability: 'ready',
    pullRequest: { url, number: 7, headCommit: 'head' } as never,
  })
})

it('says who wrote each comment and which threads wait on the person, from the reviewer’s side', async () => {
  vi.mocked(forge.reviewThreads).mockResolvedValue([
    thread('T1', [
      ['me', 'Handle the empty list.'],
      ['ana', 'Done.'],
    ]),
    {
      ...thread('T2', [['ana', 'Why?']]),
      comments: [{ id: 'ramu-said', author: 'me', bot: false, trusted: true, body: 'Ramu wrote this', createdAt: 0 }],
    },
    thread('T3', [['bo', 'Nice']], { resolved: true }),
  ])
  const { call } = tooling('reviewer')
  const all = await call('pull_request_threads', {})
  expect(all).toMatchObject({
    role: 'reviewer',
    account: 'me',
    total: 3,
    replyOutcomes: ['resolved', 'follow-up', 'question', 'skipped'],
  })
  expect(
    all.threads.map((t: { startedBy: string; awaitingAnswer: boolean }) => [t.startedBy, t.awaitingAnswer]),
  ).toEqual([
    ['you', true],
    ['ramu', false],
    ['other', false],
  ])
  expect(all.threads[0].comments.map((c: { from: string }) => c.from)).toEqual(['you', 'other'])
  const awaiting = await call('pull_request_threads', { only: 'awaiting' })
  expect(awaiting.threads.map((t: { threadId: string }) => t.threadId)).toEqual(['T1'])
})

it('pages long reviews and finds an outdated thread’s line in today’s file', async () => {
  vi.mocked(forge.reviewThreads).mockResolvedValue(
    Array.from({ length: 35 }, (_, index) =>
      thread(
        `T${index}`,
        [['ana', 'x']],
        index === 0 ? { outdated: true, line: null, originalLine: 2, originalCommit: 'old' } : {},
      ),
    ),
  )
  vi.mocked(git).mockImplementation(async (_cwd, args) =>
    args[1] === 'old:src/a.ts' ? 'a\nb\nc\nd' : 'new\nlines\na\nb\nc\nd',
  )
  const { call } = tooling('author')
  const first = await call('pull_request_threads', {})
  expect(first).toMatchObject({ total: 35, page: 1, nextPage: 2, role: 'author' })
  expect(first.threads).toHaveLength(30)
  expect(first.threads[0]).toMatchObject({ outdated: true, writtenOnLine: 2, currentLine: 4 })
  const second = await call('pull_request_threads', { page: 2 })
  expect(second.threads).toHaveLength(5)
  expect(second.nextPage).toBeUndefined()
  expect(second.conversation).toBeUndefined()
})

it('one comment tool for the pull request and for a line, one edit tool that also deletes, and withdraw as a verdict', async () => {
  const { call, requested, tools } = tooling('reviewer')
  expect([...tools.keys()]).not.toContain('pull_request_line_comment')
  expect([...tools.keys()]).not.toContain('pull_request_delete_comment')
  expect([...tools.keys()]).not.toContain('pull_request_withdraw_review')
  await call('pull_request_comment', { body: 'Overall fine.' })
  await call('pull_request_comment', { body: 'Simpler:', path: 'a.ts', line: 4, suggestion: 'return []' })
  expect(await call('pull_request_comment', { body: 'x', path: 'a.ts' })).toEqual({
    error: 'Give both path and line, or neither.',
  })
  await call('pull_request_edit_comment', { commentId: 'C1', body: 'Better words.' })
  await call('pull_request_edit_comment', { commentId: 'C1', delete: true })
  await call('pull_request_review', { verdict: 'withdraw' })
  expect(requested).toEqual([
    { kind: 'comment', body: 'Overall fine.' },
    { kind: 'line-comment', comment: { path: 'a.ts', line: 4, body: 'Simpler:', suggestion: 'return []' } },
    { kind: 'edit-comment', commentId: 'C1', body: 'Better words.' },
    { kind: 'delete-comment', commentId: 'C1' },
    { kind: 'withdraw-review' },
  ])
})

it('replies one at a time or several together, with suggestions in the service’s form', async () => {
  const { call, requested } = tooling('reviewer')
  const waiting = await call('pull_request_reply', { threadId: 'T1', body: 'Try this', suggestion: 'x()' })
  expect(waiting.meaning).toMatch(/Waiting in the card for the person/)
  await call('pull_request_reply', {
    replies: [
      { threadId: 'T1', body: 'One' },
      { threadId: 'T2', body: 'Two' },
    ],
  })
  expect(requested).toEqual([
    { kind: 'reply', threadId: 'T1', body: 'Try this\n\n```suggestion\nx()\n```' },
    {
      kind: 'replies',
      replies: [
        { threadId: 'T1', body: 'One' },
        { threadId: 'T2', body: 'Two' },
      ],
    },
  ])
  expect(await call('pull_request_reply', { body: 'no thread' })).toEqual({
    error: 'Give threadId and body, or replies.',
  })
  expect(
    await tooling('reviewer', 'bitbucket').call('pull_request_reply', { threadId: 'T1', body: 'a', suggestion: 'b' }),
  ).toEqual({
    error: 'Bitbucket has no suggested changes.',
  })
})

it('lists pull requests by state, words and a limit per repository, all open ones by default', async () => {
  const tools = new Map<string, (args: Record<string, unknown>) => Promise<Reply>>()
  registerPullRequestTools(
    { registerTool: (name: string, _def: unknown, run: never) => tools.set(name, run) } as unknown as McpServer,
    'session',
    { checkouts: () => [{ cwd: '/repo', repoName: 'r', repoId: 'repo' }] } as unknown as PullRequestWrites,
    {} as unknown as AgentService,
    {} as unknown as Workspace,
    { withAnswers: (pr: unknown) => pr } as unknown as PullRequestIndex,
    { status: () => ({ sessionId: null, threads: [] }), watch: vi.fn(), watchCreated: vi.fn() },
  )
  const pr = (number: number, state: string, title: string, author: string) => ({
    number,
    state,
    title,
    author,
    url: `https://github.com/o/r/pull/${number}`,
    group: 'mine',
    headBranch: `branch-${number}`,
    baseBranch: 'main',
  })
  vi.mocked(forge.listPullRequests).mockImplementation(
    async (_cwd, options) =>
      ({
        service: 'github',
        viewer: 'me',
        pullRequests: [
          pr(1, 'open', 'Fix login', 'ana'),
          pr(2, 'open', 'Add search', 'ben'),
          ...(options?.includeClosed
            ? [pr(3, 'merged', 'Old login fix', 'ana'), pr(4, 'closed', 'Drop it', 'ben')]
            : []),
        ],
      }) as never,
  )
  const list = async (args: Record<string, unknown>) => {
    const [repo] = JSON.parse((await tools.get('pull_request_list')!(args)).content[0]!.text)
    return { numbers: repo.pullRequests.map((entry: { number: number }) => entry.number), more: repo.more }
  }
  expect(await list({})).toEqual({ numbers: [1, 2], more: undefined })
  expect(vi.mocked(forge.listPullRequests)).toHaveBeenLastCalledWith('/repo', { includeClosed: false })
  expect(await list({ includeClosed: true })).toEqual({ numbers: [1, 2, 3, 4], more: undefined })
  expect(await list({ state: 'merged' })).toEqual({ numbers: [3], more: undefined })
  expect(await list({ state: 'open', includeClosed: true })).toEqual({ numbers: [1, 2], more: undefined })
  expect(await list({ query: 'LOGIN', includeClosed: true })).toEqual({ numbers: [1, 3], more: undefined })
  expect(await list({ query: 'ben' })).toEqual({ numbers: [2], more: undefined })
  expect(await list({ query: 'branch-1' })).toEqual({ numbers: [1], more: undefined })
  expect(await list({ limit: 1, includeClosed: true })).toEqual({ numbers: [1], more: 3 })
})

function stacking(access: 'full' | 'edits', allowed = true) {
  const tools = new Map<string, (args: Record<string, unknown>, extra: { signal: AbortSignal }) => Promise<Reply>>()
  const server = { registerTool: (name: string, _def: unknown, run: never) => tools.set(name, run) }
  const asked = vi.fn(async () => allowed)
  const layer = (number: number, head: string, base: string, state: 'open' | 'merged' = 'open') => ({
    number,
    title: `Layer ${number}`,
    url: `https://github.com/o/r/pull/${number}`,
    state,
    draft: false,
    checks: 'success' as const,
    headBranch: head,
    baseBranch: base,
    fork: false,
  })
  const stack = vi.fn(async () => ({
    stack: {
      layers: [layer(6, 'a', 'main', 'merged'), layer(7, 'b', 'a'), layer(8, 'c', 'b')],
      current: 1,
      missing: null,
      branchesAbove: 0,
    },
    stale: [7, 8],
    operation: null,
  }))
  const rebaseStack = vi.fn(async () => ({
    kind: 'missing-permission' as const,
    problem: { kind: 'missing-permission' as const, host: 'github' as const, scope: 'repo', what: 'push' as const },
  }))
  const mergeStack = vi.fn()
  registerPullRequestTools(
    server as unknown as McpServer,
    'session',
    {
      place: async () => ({
        taskId: 'task',
        cwd: '/repo',
        repoId: 'repo',
        repoName: 'web',
        url,
        number: 7,
        title: 'Fix',
      }),
    } as unknown as PullRequestWrites,
    {
      get: () => ({ taskId: 'task', covers: ['/'], settings: { access } }),
      requestPermission: asked,
    } as unknown as AgentService,
    {
      projectIdOf: () => 'project',
    } as unknown as Workspace,
    { link: vi.fn(), linksOf: () => [], withAnswers: (pr: unknown) => pr } as unknown as PullRequestIndex,
    { status: () => ({ sessionId: null, threads: [] }), watch: vi.fn(), watchCreated: vi.fn() },
    { draft: vi.fn(), create: vi.fn(), stack, rebaseStack, mergeStack },
  )
  const call = async (name: string, args: Record<string, unknown>) => {
    const reply = await tools.get(name)!(args, { signal: new AbortController().signal })
    return reply.isError ? { error: reply.content[0]!.text } : JSON.parse(reply.content[0]!.text)
  }
  return { call, asked, rebaseStack, mergeStack }
}

it('reads a stack bottom first, with what a rebase would move and whether it can merge', async () => {
  const { call } = stacking('full')
  expect(await call('pull_request_stack', { pullRequest: '7' })).toMatchObject({
    position: '2 of 3',
    layers: [{ number: 6, state: 'merged' }, { number: 7, head: 'b', base: 'a' }, { number: 8 }],
    stale: [7, 8],
    needsRebase: true,
    mergeable: false,
    operation: null,
  })
})

it('asks before rebasing or merging a stack outside Full access, and names a missing permission', async () => {
  const declined = stacking('edits', false)
  expect(await declined.call('pull_request_stack_merge', { pullRequest: '7' })).toMatchObject({ started: false })
  expect(await declined.call('pull_request_stack_rebase', { pullRequest: '7' })).toMatchObject({ rebased: false })
  expect(declined.asked).toHaveBeenCalledTimes(2)
  expect(declined.mergeStack).not.toHaveBeenCalled()
  expect(declined.rebaseStack).not.toHaveBeenCalled()

  const full = stacking('full')
  const outcome = await full.call('pull_request_stack_rebase', { pullRequest: '7' })
  expect(full.asked).not.toHaveBeenCalled()
  expect(full.rebaseStack).toHaveBeenCalledWith('task', 'repo', url, 'project', { access: 'full' })
  expect(outcome).toMatchObject({ kind: 'missing-permission', problem: { scope: 'repo' } })
  expect(outcome.note).toContain('missing repo')
})

it('names the missing field when a pull request call arrives without its required input', async () => {
  const { call, callTool, create } = opening('full')
  expect(await call({})).toEqual({ error: expect.stringMatching(/^Missing title and body/) })
  expect(await call({ title: 'Fix' })).toEqual({ error: expect.stringMatching(/^Missing body/) })
  expect(create).not.toHaveBeenCalled()
  expect(await callTool('pull_request_merge', {})).toEqual({ error: expect.stringMatching(/^Missing method/) })
})
