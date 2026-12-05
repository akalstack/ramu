import { expect, it, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentService } from '../src/agent'
import type { Workspace } from '../src/workspace/workspace'
import type { PullRequestIndex } from '../src/background/pullRequestIndex'
import type { PullRequestWrites } from '../src/background/pullRequestWrites'
import { registerPullRequestTools } from '../src/background/pullRequestTools'

type Reply = { isError?: boolean; content: { text: string }[] }
const url = 'https://github.com/o/r/pull/7'

function link(owner: string | null, watch: (cwd: string, repoId: string, url: string, sessionId: string) => unknown) {
  const tools = new Map<string, (args: Record<string, unknown>) => Promise<Reply>>()
  const server = { registerTool: (name: string, _def: unknown, run: never) => tools.set(name, run) }
  let following = owner
  const watches = {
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
      place: async () => ({ cwd: '/repo', repoId: 'repo', url, number: 7, title: 'Fix' }),
    } as unknown as PullRequestWrites,
    { get: () => ({ taskId: 'task' }) } as unknown as AgentService,
    { getTask: () => ({ id: 'task' }) } as unknown as Workspace,
    { link: vi.fn(), linksOf: () => [] } as unknown as PullRequestIndex,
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

function opening(access: 'full' | 'edits', allowed = true, repos = ['web']) {
  const tools = new Map<string, (args: Record<string, unknown>, extra: { signal: AbortSignal }) => Promise<Reply>>()
  const server = { registerTool: (name: string, _def: unknown, run: never) => tools.set(name, run) }
  const asked = vi.fn(async () => allowed)
  const create = vi.fn(async () => ({
    availability: 'ready' as const,
    pullRequest: { url, number: 7, title: 'Fix' } as never,
  }))
  registerPullRequestTools(
    server as unknown as McpServer,
    'session',
    {} as unknown as PullRequestWrites,
    {
      get: () => ({ taskId: 'task', covers: ['/'], settings: { access } }),
      requestPermission: asked,
    } as unknown as AgentService,
    {
      listBindings: () => repos.map((name) => ({ repoId: `${name}-id`, repoName: name, cwd: `/${name}` })),
    } as unknown as Workspace,
    { link: vi.fn(), linksOf: () => [] } as unknown as PullRequestIndex,
    { status: () => ({ sessionId: null, threads: [] }), watch: vi.fn() },
    {
      draft: async () => ({ title: 'x', body: 'y', base: 'main', branch: 'fix-login', issue: null }),
      create,
    },
  )
  const call = async (args: Record<string, unknown>) => {
    const reply = await tools.get('pull_request_open')!(args, { signal: new AbortController().signal })
    return reply.isError ? { error: reply.content[0]!.text } : JSON.parse(reply.content[0]!.text)
  }
  return { call, asked, create }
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
