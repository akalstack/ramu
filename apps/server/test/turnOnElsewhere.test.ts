import { randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { connect, createServer as createTcp, type AddressInfo, type Socket } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server as McpServer } from '@modelcontextprotocol/sdk/server/index.js'
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, expect, it } from 'vitest'
import { closeHostSockets, runtimeInvoke, type RuntimeEndpoint } from '@ramu/client-runtime'
import { sealPublicKey } from '@ramu/shared/sealed'
import type { McpConnectorInspection, McpConnectorManagement } from '@ramu/shared/mcp'
import { McpConnectorConnectionError } from '../src/connectors/mcp/errors'
import { openDb } from '../src/db'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import { registerMcpConnectorHandlers } from '../src/ipc/handlers/mcpConnectors'
import type { HandlerContext } from '../src/ipc/types'
import { serveSockets } from '../src/remote/socket'
import { Workspace } from '../src/workspace/workspace'

// Turning on another host's server from this computer: the check, its large tool list and the answer all end.

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  closeHostSockets()
  for (const close of cleanup.splice(0).reverse()) await close()
})
const listen = (server: Server | ReturnType<typeof createTcp>) =>
  new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)))

const TOKEN = 'a'.repeat(64)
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

/** Another host, reached directly or sealed through a carrier that only passes bytes on, as Ramu Link does. */
async function host(route: 'direct' | 'relay', server: ReturnType<typeof mcpServer>) {
  const db = openDb(':memory:')
  const workspace = new Workspace(db, '/test/worktrees')
  const manager = new McpConnectorService(new McpConnectorStorage(workspace), undefined, undefined, server.open)
  const handlers = registerMcpConnectorHandlers({
    getMcpConnector: () => manager,
    workspace,
    host: { canAdministerIntegrations: () => true },
  } as unknown as HandlerContext)
  const secret = new Uint8Array(randomBytes(32))
  const web = createServer((_request, response) => response.writeHead(404).end())
  const sockets = serveSockets(web, {
    accept: async () => ({ id: 'device-1', name: 'Mac', role: 'owner' }) as never,
    invoke: async (_device, { method, args = [] }) => {
      try {
        const entry = handlers[method]!
        return { ok: true, value: await entry.run(...entry.args.parse(args)) }
      } catch (error) {
        return { ok: false, status: 400, error: (error as Error).message }
      }
    },
    epoch: 'epoch-1',
    attach: () => {},
    detach: () => {},
    sealed: { secret: async () => secret, browserOrigins: [], request: async () => {} },
  })
  const port = await listen(web)
  const links = new Set<Socket>()
  const carrier = createTcp((from) => {
    const to = connect(port, '127.0.0.1')
    links.add(from)
    from.pipe(to).pipe(from)
    from.on('error', () => to.destroy())
    from.on('close', () => to.destroy())
    to.on('error', () => from.destroy())
  })
  const through = await listen(carrier)
  cleanup.push(async () => {
    carrier.close()
    sockets.close()
    web.closeAllConnections()
    web.close()
    await manager.close()
    db.close()
  })
  const endpoint: RuntimeEndpoint = {
    kind: 'http',
    url: `http://127.0.0.1:${through}`,
    token: TOKEN,
    ...(route === 'relay' ? { sealKey: sealPublicKey(secret) } : {}),
  }
  const connection = manager.save({
    name: 'Big',
    serviceAccountId: 'default',
    enabled: true,
    providers: ['codex'],
    scope: { hostWide: true, projectIds: [] },
    transport: { type: 'http', url: 'https://big.example/mcp', headerSecretRefs: {} },
  })
  const call = <T>(method: string, ...args: unknown[]) => runtimeInvoke(endpoint, method, args) as Promise<T>
  const entry = async () => (await call<McpConnectorManagement>('mcpConnectors.status')).connections[0]!
  return { connection, call, entry, cut: () => links.forEach((link) => link.destroy()) }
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
