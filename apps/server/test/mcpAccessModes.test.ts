import { afterEach, describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js'
import type { AgentSettings } from '@ramu/shared/types'
import type { PermissionOptions } from '../src/agent/userRequests'
import { callAsks } from '../src/connectors/mcp/asks'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { ExternalSessionTools, type ExternalSessionSource } from '../src/connectors/mcp/sessionTools'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

const reads = { annotations: { readOnlyHint: true } }
const writes = { annotations: { readOnlyHint: false, destructiveHint: false } }
const destroys = { annotations: { destructiveHint: true } }
const unmarked = {}
const asksPerson = { _meta: { 'anthropic/requiresUserInteraction': true } }

describe('whether a call waits for the person', () => {
  const rows: [string, AgentSettings['access'], boolean, boolean[]][] = [
    // mode, the agent has its own reviewer, then: read-only, write, destructive, unmarked, needs a person
    ['Allow edits', 'edits', false, [true, true, true, true, true]],
    ['Auto with a reviewer', 'auto', true, [false, false, false, false, true]],
    ['Auto without one', 'auto', false, [false, false, true, false, true]],
    ['Full access', 'full', false, [false, false, false, false, true]],
  ]
  it.each(rows)('%s', (_name, access, reviewed, expected) => {
    const tools = [reads, writes, destroys, unmarked, asksPerson]
    expect(tools.map((tool) => callAsks(tool, false, { access, reviewed }))).toEqual(expected)
    // Always allow never asks in any mode, except where the server says a person takes part in every call.
    expect(tools.map((tool) => callAsks(tool, true, { access, reviewed }))).toEqual([false, false, false, false, true])
  })
})

const TOOLS: Tool[] = [
  { name: 'read_item', inputSchema: { type: 'object' }, ...reads },
  { name: 'save_item', inputSchema: { type: 'object' }, ...writes },
  { name: 'drop_items', inputSchema: { type: 'object' }, ...destroys },
  { name: 'pick_item', inputSchema: { type: 'object' }, ...asksPerson },
]

async function fixture(options: { off?: string[]; names?: string[] } = {}) {
  const db = openDb(':memory:')
  cleanup.push(() => db.close())
  const ran: string[] = []
  const service = new McpConnectorService(
    new McpConnectorStorage(new Workspace(db, '/test/trees')),
    undefined,
    () => {},
    async () => {
      const server = new Server({ name: 'items', version: '1' }, { capabilities: { tools: {} } })
      server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS }))
      server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
        ran.push(params.name)
        return { content: [{ type: 'text', text: 'done' }] }
      })
      const client = new Client({ name: 'test', version: '1' })
      const [left, right] = InMemoryTransport.createLinkedPair()
      await Promise.all([server.connect(left), client.connect(right)])
      return client
    },
  )
  cleanup.push(() => service.close())
  const connection = service.save({
    name: 'Items',
    serviceAccountId: 'alice',
    enabled: true,
    providers: ['codex'],
    scope: { hostWide: true, projectIds: [] },
    transport: { type: 'http', url: 'https://items.example.test/mcp', headerSecretRefs: {} },
  })
  service.saveAccount({ provider: 'codex', accountId: 'a', shareApprovals: true })
  const inspection = await service.check(connection.id, { provider: 'codex', accountId: 'a', projectId: null })
  service.approve({
    connectionId: connection.id,
    revision: inspection.revision,
    catalogRevision: inspection.catalogRevision,
    provider: 'codex',
    accountId: 'a',
    scope: connection.scope,
    tools: (options.names ?? TOOLS.map((tool) => tool.name)).map((name) => ({
      name,
      action: 'write',
      approval: 'always',
    })),
  })
  const mode = { access: 'full' as AgentSettings['access'] }
  let answer: (options: PermissionOptions) => boolean = () => true
  const approve = vi.fn(async (_id: string, _title: string, _detail: string, _signal: AbortSignal, given) =>
    answer(given),
  )
  const tools = new ExternalSessionTools(
    () => service,
    approve,
    async () => true,
    undefined,
    () => mode.access,
  )
  cleanup.push(() => tools.close())
  const source: ExternalSessionSource = {
    sessionId: 'thread',
    hostId: service.storage.hostId,
    provider: 'codex',
    accountId: 'a',
    projectId: null,
    role: 'interactive',
    externalToolsAllowed: true,
  }
  const listed = async (from = source) => await tools.list(from)
  const call = async (name: string, args = {}) => {
    const entry = (await listed()).find((item) => item.tool.name === name)!
    return tools.invokeByName(source, entry.name, args)
  }
  const nameOf = async (name: string) => (await listed()).find((item) => item.tool.name === name)!.name
  return {
    service,
    connection,
    tools,
    source,
    mode,
    approve,
    ran,
    listed,
    call,
    nameOf,
    answerWith: (next: typeof answer) => (answer = next),
  }
}

it('follows the mode the thread has at each call, with no new approval in between', async () => {
  const { call, approve, mode, ran } = await fixture()
  await call('drop_items')
  expect(approve).not.toHaveBeenCalled()
  mode.access = 'auto'
  await call('save_item')
  expect(approve).not.toHaveBeenCalled()
  await call('drop_items')
  expect(approve).toHaveBeenCalledTimes(1)
  mode.access = 'edits'
  await call('read_item')
  expect(approve).toHaveBeenCalledTimes(2)
  expect(ran).toEqual(['drop_items', 'save_item', 'drop_items', 'read_item'])
})

it('asks about a tool that needs a person in Full access too, without an Always allow', async () => {
  const { call, approve } = await fixture()
  await call('pick_item')
  expect(approve).toHaveBeenCalledTimes(1)
  expect(approve.mock.calls[0]![4]).not.toHaveProperty('always')
  expect(approve.mock.calls[0]![4]).not.toHaveProperty('alwaysServer')
})

it('leaves every call to the agent’s reviewer in Auto, and asks about the one it would not decide', async () => {
  const { call, approve, mode, tools, nameOf } = await fixture()
  mode.access = 'auto'
  tools.setReviewed('thread', true)
  await call('drop_items')
  expect(approve).not.toHaveBeenCalled()
  tools.escalate('thread', await nameOf('drop_items'), { id: 'one' })
  // A changed argument does not slip past while the call it left to the person is still to come.
  await call('drop_items', { id: 'two' })
  await call('drop_items', { id: 'one' })
  expect(approve).toHaveBeenCalledTimes(2)
  await call('drop_items', { id: 'three' })
  expect(approve).toHaveBeenCalledTimes(2)
})

it('always allows the tool, or the whole server, from the card, and the waiting call runs', async () => {
  const { call, approve, mode, ran, answerWith } = await fixture()
  mode.access = 'edits'
  answerWith((options) => {
    options.always!()
    return true
  })
  await call('save_item')
  await call('save_item')
  expect(approve).toHaveBeenCalledTimes(1)
  answerWith((options) => {
    expect(options.alwaysServer!.name).toBe('Items')
    options.alwaysServer!.allow()
    return true
  })
  await call('read_item')
  await call('drop_items')
  expect(approve).toHaveBeenCalledTimes(2)
  expect(ran).toEqual(['save_item', 'save_item', 'read_item', 'drop_items'])
})

it('changes neither what a session may use nor what is off when it stops asking', async () => {
  const { listed, tools, source, service, connection } = await fixture({ names: ['read_item'] })
  const [entry] = await listed()
  expect((await listed()).map((item) => item.tool.name)).toEqual(['read_item'])
  service.setApprovals(null, 'allow')
  expect((await listed()).map((item) => item.tool.name)).toEqual(['read_item'])
  const restricted = { ...source, sessionId: 'restricted', role: 'restricted' as const }
  expect(await listed(restricted)).toEqual([])
  await expect(tools.invokeByName(restricted, entry!.name, {})).rejects.toThrow()
  service.setScope(connection.id, { hostWide: false, projectIds: ['other'] })
  await expect(tools.invokeByName(source, entry!.name, {})).rejects.toThrow()
})
