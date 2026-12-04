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
