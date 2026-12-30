import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server as McpServer } from '@modelcontextprotocol/sdk/server/index.js'
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, expect, it } from 'vitest'
import { closeHostSockets } from '@ramu/client-runtime'
import type { McpConnectorInspection, McpConnectorManagement } from '@ramu/shared/mcp'
import { McpConnectorConnectionError } from '../src/connectors/mcp/errors'
import { openDb } from '../src/db'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import { registerMcpConnectorHandlers } from '../src/ipc/handlers/mcpConnectors'
import type { HandlerContext } from '../src/ipc/types'
import { Workspace } from '../src/workspace/workspace'
import { remoteHost } from './remoteHost'

// Turning on another host's server from this computer: the check, its large tool list and the answer all end.

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  closeHostSockets()
  for (const close of cleanup.splice(0).reverse()) await close()
})

const LOGIN = { provider: 'codex' as const, accountId: 'default' }
/** About 300 kB, as a large public server lists. */
const TOOLS = Array.from({ length: 35 }, (_, index) => ({
  name: `tool_${index}`,
  description: 'What this tool does. '.repeat(400),
  inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
}))

/** A hosted MCP server. `signedOut` refuses to connect; `hold` keeps its tool list back until it settles. */
function mcpServer({ signedOut = false, hold }: { signedOut?: boolean; hold?: Promise<void> } = {}) {
  let lists = 0
  const open = async () => {
    if (signedOut) throw new McpConnectorConnectionError('sign-in-required')
    const server = new McpServer({ name: 'big', version: '1' }, { capabilities: { tools: {} } })
    server.setRequestHandler(ListToolsRequestSchema, async () => {
      lists++
      await hold
      return { tools: TOOLS }
    })
    const [here, there] = InMemoryTransport.createLinkedPair()
    await server.connect(there)
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(here)
    return client
  }
  return { open, lists: () => lists }
}

async function host(route: 'direct' | 'relay', server: ReturnType<typeof mcpServer>) {
  const db = openDb(':memory:')
  const workspace = new Workspace(db, '/test/worktrees')
  const manager = new McpConnectorService(new McpConnectorStorage(workspace), undefined, undefined, server.open)
  const handlers = registerMcpConnectorHandlers({
    getMcpConnector: () => manager,
    workspace,
    host: { canAdministerIntegrations: () => true },
  } as unknown as HandlerContext)
  const { call, cut } = await remoteHost(route, handlers, cleanup)
  cleanup.push(async () => {
    await manager.close()
    db.close()
  })
  const connection = manager.save({
    name: 'Big',
    serviceAccountId: 'default',
    enabled: true,
    providers: ['codex'],
    scope: { hostWide: true, projectIds: [] },
    transport: { type: 'http', url: 'https://big.example/mcp', headerSecretRefs: {} },
  })
  const entry = async () => (await call<McpConnectorManagement>('mcpConnectors.status')).connections[0]!
  return { connection, call, entry, cut }
}

it.each(['direct', 'relay'] as const)('turns on a server with a large tool list (%s)', async (route) => {
  const { connection, call, entry } = await host(route, mcpServer())
  const answer = await call<McpConnectorInspection>('mcpConnectors.turnOn', connection.id, [LOGIN])
  expect(answer.tools).toHaveLength(TOOLS.length)
  // Nobody reads the descriptions of a server just turned on, so they stay on the host.
  expect(JSON.stringify(answer).length).toBeLessThan(5_000)
  expect((await entry()).granted?.[0]?.tools).toHaveLength(TOOLS.length)
  // Reading the tools to choose from them still brings each description.
  const read = await call<McpConnectorInspection>('mcpConnectors.check', connection.id, { ...LOGIN, projectId: null })
  expect(JSON.stringify(read).length).toBeGreaterThan(290_000)
})

it.each(['direct', 'relay'] as const)('says so when the server asks for a sign-in (%s)', async (route) => {
  const { connection, call, entry } = await host(route, mcpServer({ signedOut: true }))
  await expect(call('mcpConnectors.turnOn', connection.id, [LOGIN])).rejects.toThrow(/sign in/i)
  expect((await entry()).granted ?? []).toEqual([])
})

it.each(['direct', 'relay'] as const)('ends when the connection is lost in the middle (%s)', async (route) => {
  let go = () => {}
  const server = mcpServer({ hold: new Promise<void>((resolve) => (go = resolve)) })
  const { connection, call, entry, cut } = await host(route, server)
  const turning = call('mcpConnectors.turnOn', connection.id, [LOGIN])
  turning.catch(() => {})
  await expect.poll(server.lists).toBe(1)
  // A second press while the first still runs waits for the same check, and the server is read once.
  const again = call('mcpConnectors.turnOn', connection.id, [LOGIN])
  again.catch(() => {})
  cut()
  await expect(turning).rejects.toThrow('Connection lost before the host answered')
  await expect(again).rejects.toThrow('Connection lost before the host answered')
  expect(server.lists()).toBe(1)
  // The host finishes what it was asked, and the reconnected window reads that.
  go()
  await expect.poll(async () => (await entry()).granted?.length, { timeout: 5000 }).toBe(1)
})
