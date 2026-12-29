import { expect, it, vi } from 'vitest'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { z } from 'zod'
import { HEARTBEAT_MS, ToolRegistry } from '../src/agent/toolRegistry'

it('defers optional schemas, discovers newly registered tools and validates invocation through real MCP', async () => {
  const server = new McpServer({ name: 'ramu', version: 'test' })
  const registry = new ToolRegistry(server, true)
  const called: number[] = []
  registry.server.registerTool(
    'routine_run_now',
    { description: 'Run an existing routine now', inputSchema: { id: z.number().int().positive() } },
    ({ id }) => {
      called.push(id)
      return { content: [{ type: 'text', text: 'ran' }] }
    },
  )
  registry.server.registerTool('memory_read', { description: 'Read a shared memory', inputSchema: {} }, () => ({
    content: [],
  }))
  registry.expose()
  const client = new Client({ name: 'test', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(left), client.connect(right)])
  try {
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(['tool_search', 'tool_invoke'])
    const found = await client.callTool({ name: 'tool_search', arguments: { query: 'run routine' } })
    expect(found.content).toEqual([expect.objectContaining({ text: expect.stringContaining('routine_run_now') })])
    const invalid = await client.callTool({
      name: 'tool_invoke',
      arguments: { name: 'routine_run_now', arguments: { id: -1 } },
    })
    expect(invalid.isError).toBe(true)
    expect(called).toEqual([])
    const valid = await client.callTool({
      name: 'tool_invoke',
      arguments: { name: 'routine_run_now', arguments: { id: 2 } },
    })
    expect(valid.isError).not.toBe(true)
    expect(called).toEqual([2])
    expect((await registry.invoke('provider_shell', {}, {})).isError).toBe(true)
  } finally {
    await client.close()
    await server.close()
  }
})

it('catalogs only registered capabilities and preserves handler scope errors', async () => {
  const registry = new ToolRegistry(new McpServer({ name: 'ramu', version: 'test' }), true)
  registry.server.registerTool('memory_read', { description: 'Read memory', inputSchema: { id: z.string() } }, () => {
    throw new Error('Another project')
  })
  expect(registry.search('shell')).toEqual([])
  expect((await registry.invoke('memory_read', { id: 'foreign' }, {})).isError).toBe(true)
})

it('accepts larger discovery requests from a deferred catalog', async () => {
  const server = new McpServer({ name: 'ramu', version: 'test' })
  const registry = new ToolRegistry(server, true)
  for (let i = 0; i < 105; i++)
    registry.server.registerTool(`memory_${i}`, { description: 'Search memory', inputSchema: {} }, () => ({
      content: [],
    }))
  registry.expose()
  const client = new Client({ name: 'test', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(left), client.connect(right)])
  try {
    const tools = (await client.listTools()).tools
    expect(tools.find((tool) => tool.name === 'tool_search')!.inputSchema.properties).toMatchObject({
      query: { maxLength: 4000 },
      limit: { maximum: 100, default: 5 },
    })
    for (const limit of [undefined, 20, 100]) {
      const result = await client.callTool({
        name: 'tool_search',
        arguments: { query: 'memory '.repeat(100), ...(limit === undefined ? {} : { limit }) },
      })
      expect(result.isError).not.toBe(true)
      expect(JSON.parse((result.content as { text: string }[])[0]!.text)).toHaveLength(limit ?? 5)
    }
    for (const args of [{ limit: 101 }, { limit: 0 }, { limit: 1.5 }, { query: 'x'.repeat(4001) }]) {
      const result = await client.callTool({ name: 'tool_search', arguments: { query: '', ...args } })
      expect(result.isError).toBe(true)
    }
  } finally {
    await client.close()
    await server.close()
  }
})

it('keeps the advisor listed when other tools are deferred', async () => {
  const server = new McpServer({ name: 'ramu', version: 'test' })
  const registry = new ToolRegistry(server, true)
  for (const name of ['advisor', 'memory_read'])
    registry.server.registerTool(name, { description: name, inputSchema: {} }, () => ({ content: [] }))
  registry.expose()
  const client = new Client({ name: 'test', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(left), client.connect(right)])
  try {
    expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual([
      'advisor',
      'tool_invoke',
      'tool_search',
    ])
  } finally {
    await client.close()
    await server.close()
  }
})

it('lists every tool directly for a provider with its own tool search, marking the ones that must always load', async () => {
  const server = new McpServer({ name: 'ramu', version: 'test' })
  const registry = new ToolRegistry(server, false)
  registry.server.registerTool('routine_run_now', { description: 'Run a routine now', inputSchema: {} }, () => ({
    content: [],
  }))
  registry.server.registerTool('ask_user', { description: 'Ask the person', inputSchema: {} }, () => ({
    content: [],
  }))
  registry.expose()
  const client = new Client({ name: 'test', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(left), client.connect(right)])
  try {
    const tools = (await client.listTools()).tools
    expect(tools.map((tool) => tool.name)).toEqual(['routine_run_now', 'ask_user'])
    expect(tools.find((tool) => tool.name === 'ask_user')?._meta).toEqual({ 'anthropic/alwaysLoad': true })
    expect(tools.find((tool) => tool.name === 'routine_run_now')?._meta).toBeUndefined()
  } finally {
    await client.close()
  }
})

it.each(['always', 'deferred'] as const)('serves only the %s part of the catalog when asked', async (subset) => {
  const server = new McpServer({ name: 'ramu', version: 'test' })
  const registry = new ToolRegistry(server, false, subset)
  for (const name of ['ask_user', 'memory_save'])
    registry.server.registerTool(name, { description: name, inputSchema: {} }, () => ({ content: [] }))
  const client = new Client({ name: 'test', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(left), client.connect(right)])
  try {
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(
      subset === 'always' ? ['ask_user'] : ['memory_save'],
    )
  } finally {
    await client.close()
  }
})

it('refuses a second tool under a name already registered', () => {
  const registry = new ToolRegistry(new McpServer({ name: 'ramu', version: 'test' }), true)
  const tool = () => ({ content: [] })
  registry.server.registerTool('review_reply', { description: 'Pull request reply', inputSchema: {} }, tool)
  expect(() =>
    registry.server.registerTool('review_reply', { description: 'Change review reply', inputSchema: {} }, tool),
  ).toThrow(/already registered/)
})

it('tells a client that asked for progress that a long call is still waiting, and stops when it returns', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const server = new McpServer({ name: 'ramu', version: 'test' })
  const registry = new ToolRegistry(server, false)
  let answer: (() => void) | undefined
  registry.server.registerTool(
    'request_action',
    { description: 'Wait for the person', inputSchema: {} },
    () =>
      new Promise((resolve) => {
        answer = () => resolve({ content: [{ type: 'text', text: 'done' }] })
      }),
  )
  const client = new Client({ name: 'test', version: '1' })
  const [left, right] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(left), client.connect(right)])
  try {
    const beats: number[] = []
    const call = client.callTool({ name: 'request_action', arguments: {} }, undefined, {
      onprogress: ({ progress }) => beats.push(progress),
      resetTimeoutOnProgress: true,
    })
    await vi.waitFor(() => expect(answer).toBeDefined())
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2)
    await vi.waitFor(() => expect(beats).toEqual([1, 2]))
    answer!()
    expect((await call).content).toEqual([{ type: 'text', text: 'done' }])
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS * 2)
    expect(beats).toEqual([1, 2])
  } finally {
    vi.useRealTimers()
    await client.close()
    await server.close()
  }
})

it('answers a tool by its old name and inputs without listing them, through every gate the new name has', async () => {
  for (const deferred of [false, true]) {
    const server = new McpServer({ name: 'ramu', version: 'test' })
    const gates: unknown[] = []
    const registry = new ToolRegistry(server, deferred, undefined, {
      before: async (name, args) => void gates.push([name, args]),
    })
    const asked: unknown[] = []
    const answer = (args: unknown) => {
      asked.push(args)
      return { content: [{ type: 'text' as const, text: 'done' }] }
    }
    registry.server.registerTool(
      'repository_add',
      { description: 'Add a repository', inputSchema: { path: z.string() } },
      answer,
    )
    registry.server.registerTool('thread_list', { inputSchema: { repository: z.string().optional() } }, answer)
    registry.expose()
    const client = new Client({ name: 'test', version: '1' })
    const [left, right] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(left), client.connect(right)])
    const call = (name: string, args: Record<string, unknown>) =>
      client.callTool(
        deferred ? { name: 'tool_invoke', arguments: { name, arguments: args } } : { name, arguments: args },
      )
    try {
      expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(
        deferred ? ['tool_search', 'tool_invoke'] : ['repository_add', 'thread_list'],
      )
      expect(registry.search('project_add').map((tool) => tool.name)[0]).toBe('repository_add')
      expect((await call('project_add', { path: '/work/shop' })).isError).not.toBe(true)
      expect((await call('thread_list', { project: 'shop' })).isError).not.toBe(true)
      expect(asked).toEqual([{ path: '/work/shop' }, { repository: 'shop' }])
      expect(gates).toEqual([
        ['repository_add', { path: '/work/shop' }],
        ['thread_list', { repository: 'shop' }],
      ])
      const both = await call('thread_list', { project: 'shop', repository: 'api' })
      expect(both).toMatchObject({
        isError: true,
        content: [{ text: expect.stringContaining('different repositories') }],
      })
      expect(asked).toHaveLength(2)
    } finally {
      await client.close()
      await server.close()
    }
  }
})

it('says what to use instead of a tool that is gone, without listing it', async () => {
  for (const deferred of [false, true]) {
    const server = new McpServer({ name: 'ramu', version: 'test' })
    const registry = new ToolRegistry(server, deferred)
    registry.server.registerTool('thread_list', { inputSchema: {} }, () => ({ content: [] }))
    registry.expose()
    const client = new Client({ name: 'test', version: '1' })
    const [left, right] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(left), client.connect(right)])
    try {
      const listed = (await client.listTools()).tools.map((tool) => tool.name)
      for (const [name, instead] of [
        ['thread_board', 'Use thread_list'],
        ['run_script', 'Call the MCP connector tools directly'],
      ] as const) {
        expect(listed).not.toContain(name)
        const answer = await client.callTool(
          deferred ? { name: 'tool_invoke', arguments: { name, arguments: {} } } : { name, arguments: {} },
        )
        expect(answer).toMatchObject({ isError: true, content: [{ text: expect.stringContaining(instead) }] })
      }
    } finally {
      await client.close()
      await server.close()
    }
  }
})
