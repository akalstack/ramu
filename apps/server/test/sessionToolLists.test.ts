import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { McpConnectorConnectionError } from '../src/connectors/mcp/errors'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { ExternalSessionTools, externalToolName, type ExternalSessionSource } from '../src/connectors/mcp/sessionTools'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'

const cleanup: (() => unknown)[] = []
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.restoreAllMocks()
})

const login = { provider: 'codex' as const, accountId: 'a' }

/** Several servers, each with one tool named after it; `reach` decides what connecting to one does. */
async function fixture(names: string[]) {
  const db = openDb(':memory:')
  cleanup.push(() => db.close())
  const state = { reach: async (_name: string): Promise<void> => {}, connected: [] as string[] }
  const service = new McpConnectorService(
    new McpConnectorStorage(new Workspace(db, '/unused')),
    undefined,
    undefined,
    async (connection) => {
      state.connected.push(connection.name)
      await state.reach(connection.name)
      const server = new Server({ name: 'fake', version: '1' }, { capabilities: { tools: {} } })
      server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: [{ name: `${connection.name}_tool`, inputSchema: { type: 'object' } }],
      }))
      server.setRequestHandler(CallToolRequestSchema, () => ({ content: [{ type: 'text', text: connection.name }] }))
      const client = new Client({ name: 'test', version: '1' })
      const [left, right] = InMemoryTransport.createLinkedPair()
      await Promise.all([server.connect(left), client.connect(right)])
      return client
    },
  )
  cleanup.push(() => service.close())
  service.saveAccount({ ...login, shareApprovals: false })
  const add = (name: string) =>
    service.save({
      name,
      serviceAccountId: 'alice',
      enabled: true,
      providers: ['codex'],
      scope: { hostWide: true, projectIds: [] },
      transport: { type: 'http', url: `https://${name}.example/mcp`, headerSecretRefs: {} },
    })
  const approve = async (connection: McpConnectorConnection) => {
    const { revision, catalogRevision, tools } = await service.check(connection.id, { ...login, projectId: null })
    service.approve({
      ...login,
      connectionId: connection.id,
      revision,
      catalogRevision,
      scope: connection.scope,
      tools: tools.map(({ name }) => ({ name, action: 'read', approval: 'connection' })),
    })
    return connection
  }
  const connections: McpConnectorConnection[] = []
  for (const name of names) connections.push(await approve(add(name)))
  state.connected.length = 0
  const tools = new ExternalSessionTools(
    () => service,
    async () => true,
    async () => true,
  )
  cleanup.push(() => tools.close())
  const source: ExternalSessionSource = {
    ...login,
    sessionId: 'thread',
    hostId: service.storage.hostId,
    projectId: null,
    role: 'interactive',
    externalToolsAllowed: true,
  }
  const listed = async () => (await tools.list(source)).map((entry) => entry.tool.name)
  const setup = () =>
    Object.fromEntries(service.sessionConnections('codex', 'a', null).map((entry) => [entry.name, entry]))
  return { service, state, tools, source, connections, add, approve, listed, setup }
}

it('reads its servers side by side, in the order they are set up', async () => {
  const { state, listed } = await fixture(['one', 'two', 'three'])
  let waiting = 0
  let open!: () => void
  const all = new Promise<void>((resolve) => (open = resolve))
  // None answers before every one was asked, so reading them in turn would never end.
  state.reach = async () => {
    if (++waiting === 3) open()
    await all
  }
  expect(await listed()).toEqual(['one_tool', 'two_tool', 'three_tool'])
})

it('goes without a server that fails or takes too long, and the setup list says which and why', async () => {
  const { state, listed, setup } = await fixture(['down', 'slow', 'fine'])
  const late = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockImplementationOnce(() => late.signal)
  let answer!: () => void
  const slow = new Promise<void>((resolve) => (answer = resolve))
  state.reach = async (name) => {
    if (name === 'down') throw new McpConnectorConnectionError('certificate')
    if (name === 'slow') await slow
  }
  const list = listed()
  setTimeout(() => late.abort(new Error('late')), 30)
  expect(await list).toEqual(['fine_tool'])
  expect(setup()).toMatchObject({
    down: { unreachable: true, problem: { kind: 'certificate' } },
    fine: { unreachable: false, status: 'ready' },
  })
  answer()
  // It went on connecting, so the next list has it at once.
  expect(await listed()).toEqual(['slow_tool', 'fine_tool'])
  expect(state.connected.filter((name) => name === 'slow')).toHaveLength(1)
})

it('starts no server this login was given nothing of', async () => {
  const { state, add, listed } = await fixture(['one'])
  add('unapproved')
  expect(await listed()).toEqual(['one_tool'])
  expect(state.connected).toEqual(['one'])
})

it('calls a tool without waiting for a server that is down', async () => {
  const { state, tools, source, connections } = await fixture(['hangs', 'fine'])
  state.reach = async (name) => {
    if (name === 'hangs') await new Promise(() => {})
  }
  const result = await tools.invokeByName(source, externalToolName(connections[1]!, 'fine_tool'), {})
  expect(result.content).toEqual([{ type: 'text', text: 'fine' }])
  expect(state.connected).toEqual(['fine'])
  await expect(tools.invokeByName(source, externalToolName(connections[1]!, 'other'), {})).rejects.toThrow('Unknown')
})

it('knows when an agent has other tools than it should, and only then', async () => {
  const { service, state, tools, source, add, approve, listed } = await fixture([])
  expect(tools.outdated(source)).toBe(false)
  tools.launched(source)
  expect(tools.outdated(source)).toBe(false)
  // The first server a host ever gets reaches a thread that is already open.
  const first = add('first')
  expect(tools.outdated(source)).toBe(false)
  await approve(first)
  expect(tools.outdated(source)).toBe(true)
  tools.launched(source)
  await listed()
  expect(tools.outdated(source)).toBe(false)
  // How a tool is approved changes nothing the agent reads.
  service.allowTools(first.id)
  await service.check(first.id, { ...login, projectId: null })
  expect(tools.outdated(source)).toBe(false)
  // One that was down when the agent started, and answers someone by now.
  state.reach = async () => {
    throw new McpConnectorConnectionError('no-network')
  }
  await tools.closeSession(source.sessionId)
  tools.launched(source)
  expect(await listed()).toEqual([])
  expect(tools.outdated(source)).toBe(false)
  state.reach = async () => {}
  await service.check(first.id, { ...login, projectId: null })
  expect(tools.outdated(source)).toBe(true)
  // Turned off, it is taken from the agent too.
  tools.launched(source)
  await listed()
  service.save({ ...definition(first), enabled: false }, first.id)
  expect(tools.outdated(source)).toBe(true)
})

function definition({ id: _id, hostId: _host, revision: _revision, ...rest }: McpConnectorConnection) {
  return rest
}
