import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, expect, it, vi } from 'vitest'
import type { McpConnectorConnection, McpConnectorManagement } from '@ramu/shared/mcp'
import { callAsks } from '../src/connectors/mcp/asks'
import type { ExternalMcpGateway } from '../src/connectors/mcp/gateway'
import type { ExternalMcpSession } from '../src/connectors/mcp/policy'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import { openDb } from '../src/db'
import { registerMcpConnectorHandlers } from '../src/ipc/handlers/mcpConnectors'
import type { HandlerContext } from '../src/ipc/types'
import { Workspace } from '../src/workspace/workspace'

const cleanup: (() => unknown)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

const tool = (name: string, more: Partial<Tool> = {}): Tool => ({
  name,
  description: `Runs ${name}`,
  inputSchema: { type: 'object' },
  ...more,
})
const LOGIN = { provider: 'codex' as const, accountId: 'a' }
const OTHER = { provider: 'codex' as const, accountId: 'b' }
const input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'> = {
  name: 'Issues',
  serviceAccountId: 'owner',
  enabled: true,
  providers: ['codex'],
  scope: { hostWide: true, projectIds: [] },
  transport: { type: 'http', url: 'https://issues.example.test/mcp', headerSecretRefs: {} },
}

/** A server whose tools a test can change while it runs, behind the host's own handlers. */
function fixture(first: Tool[]) {
  const db = openDb(':memory:')
  const workspace = new Workspace(db, '/test/worktrees')
  const upstream = { tools: first, calls: [] as string[], lists: 0, wait: undefined as Promise<void> | undefined }
  const changed = vi.fn()
  const connect = async () => {
    const server = new Server({ name: 'fake', version: '1' }, { capabilities: { tools: {} } })
    server.setRequestHandler(ListToolsRequestSchema, async () => {
      upstream.lists++
      await upstream.wait
      return { tools: upstream.tools }
    })
    server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
      upstream.calls.push(params.name)
      return { content: [] }
    })
    const client = new Client({ name: 'test', version: '1' })
    const [left, right] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(left), client.connect(right)])
    return client
  }
  const start = () => {
    const service = new McpConnectorService(new McpConnectorStorage(workspace), undefined, changed, connect)
    cleanup.push(() => service.close())
    return service
  }
  cleanup.push(() => db.close())
  let service = start()
  const handlers = registerMcpConnectorHandlers({
    getMcpConnector: () => service,
    workspace,
    host: { canAdministerIntegrations: () => true },
  } as unknown as HandlerContext)
  const invoke = async <T = unknown>(method: string, ...args: unknown[]) => {
    const entry = handlers[method]!
    return (await entry.run(...entry.args.parse(args))) as T
  }
  const approve = vi.fn(async () => true)
  const session = (access: 'ask' | 'auto' | 'full' = 'ask', login = LOGIN): ExternalMcpGateway => {
    const of: ExternalMcpSession = {
      ...login,
      hostId: service.storage.hostId,
      projectId: null,
      role: 'interactive',
      externalToolsAllowed: true,
    }
    const gateway = service.gateway('thread', of, approve, undefined, (entry, always) =>
      callAsks(entry, always, { access: access as never, reviewed: false }),
    )
    cleanup.push(() => gateway.close())
    return gateway
  }
  const entry = async () => (await invoke<McpConnectorManagement>('mcpConnectors.status')).connections[0]!
  return {
    upstream,
    workspace,
    changed,
    approve,
    invoke,
    session,
    entry,
    service: () => service,
    restart: () => {
      service = start()
    },
  }
}
const names = async (gateway: ExternalMcpGateway, id: string) =>
  (await gateway.discover(id)).tools.map((entry) => entry.name)

async function turnedOn(first: Tool[], choices: Record<string, string> = {}) {
  const host = fixture(first)
  const connection = await host.invoke<McpConnectorConnection>('mcpConnectors.save', input)
  await host.invoke('mcpConnectors.turnOn', connection.id, [LOGIN], choices)
  return { ...host, connection }
}

it('compares a changed server tool by tool, and one review settles it', async () => {
  const host = await turnedOn([tool('read'), tool('write'), tool('old'), tool('hidden')], {
    read: 'allow',
    write: 'allow',
    hidden: 'off',
  })
  const { connection, upstream, approve } = host
  upstream.tools = [tool('read'), tool('write', { description: 'Deletes it all' }), tool('hidden'), tool('new')]
  const gateway = host.session()
  host.changed.mockClear()
  expect(await names(gateway, connection.id)).toEqual(['read', 'write'])
  expect(host.changed).toHaveBeenCalledTimes(1)
  await names(gateway, connection.id)
  expect(host.changed).toHaveBeenCalledTimes(1)

  await gateway.invoke(connection.id, 'read', {})
  expect(approve).not.toHaveBeenCalled()
  await gateway.invoke(connection.id, 'write', {})
  expect(approve).toHaveBeenCalledTimes(1)

  const entry = await host.entry()
  expect(entry.changes).toMatchObject({ changed: ['write'], added: ['new'], removed: ['old'] })
  expect(entry.off).toEqual(['hidden', 'new'])
  expect(entry.granted![0]!.tools).toContainEqual({ name: 'write', approval: 'always' })

  await expect(host.invoke('mcpConnectors.acceptChanges', connection.id, 'another')).rejects.toThrow('changed again')
  await host.invoke('mcpConnectors.acceptChanges', connection.id, entry.changes!.catalogRevision)
  expect((await host.entry()).changes).toBeUndefined()
  expect(await names(gateway, connection.id)).toEqual(['read', 'write'])
  await gateway.invoke(connection.id, 'write', {})
  expect(approve).toHaveBeenCalledTimes(1)
})

it('remembers what was accepted over a restart, and turning on again accepts only what was chosen', async () => {
  const host = await turnedOn([tool('read'), tool('write')], { read: 'allow', write: 'allow' })
  const { connection, upstream } = host
  upstream.tools = [
    tool('read', { inputSchema: { type: 'object', properties: { to: {} } } }),
    tool('write', { description: 'New' }),
    tool('new'),
  ]
  host.restart()
  await host.invoke('mcpConnectors.turnOn', connection.id, [LOGIN, OTHER], { read: 'allow' })
  expect((await host.entry()).changes).toMatchObject({ changed: ['write'], added: ['new'], removed: [] })
  const gateway = host.session('ask', OTHER)
  await gateway.invoke(connection.id, 'read', {})
  await host.session().invoke(connection.id, 'read', {})
  expect(host.approve).not.toHaveBeenCalled()
  await host.session().invoke(connection.id, 'write', {})
  expect(host.approve).toHaveBeenCalledTimes(1)
  await expect(gateway.invoke(connection.id, 'new', {})).rejects.toThrow('outside approved')
})

it('keeps asking about a tool that dropped the mark a card was shown for', async () => {
  const host = await turnedOn([tool('delete', { annotations: { destructiveHint: true } })])
  host.upstream.tools = [tool('delete')]
  await host.session('auto').invoke(host.connection.id, 'delete', {})
  expect(host.approve).toHaveBeenCalledTimes(1)
  await host.session('full').invoke(host.connection.id, 'delete', {})
  expect(host.approve).toHaveBeenCalledTimes(1)
})

it('always allows a changed tool again once that is chosen on its card, and no other', async () => {
  const host = await turnedOn([tool('read'), tool('write')], { read: 'allow', write: 'allow' })
  const { connection, upstream, approve } = host
  upstream.tools = [tool('read', { description: 'x' }), tool('write', { description: 'x' })]
  approve.mockImplementationOnce((async ({ call }: { call: { toolName: string; catalogRevision: string } }) => {
    host.service().allowTools(connection.id, undefined, call)
    return true
  }) as never)
  const gateway = host.session()
  await gateway.invoke(connection.id, 'read', {})
  await gateway.invoke(connection.id, 'read', {})
  expect(approve).toHaveBeenCalledTimes(1)
  await gateway.invoke(connection.id, 'write', {})
  expect(approve).toHaveBeenCalledTimes(2)
})

it('reads what an earlier version saved, and treats a server that changed since as changed', async () => {
  const host = await turnedOn([tool('read'), tool('write')], { read: 'allow' })
  const { connection, upstream, workspace } = host
  // An earlier version kept no accepted tools.
  workspace.setAppState('mcp-connector-reviews:v1', null)
  host.restart()
  await host.session().invoke(connection.id, 'read', {})
  expect(host.approve).not.toHaveBeenCalled()
  // Learned from the catalog that was approved, so the next change is compared tool by tool.
  upstream.tools = [tool('read'), tool('write', { description: 'x' })]
  await host.session().invoke(connection.id, 'read', {})
  expect(host.approve).not.toHaveBeenCalled()
  expect((await host.entry()).changes).toMatchObject({ changed: ['write'] })

  workspace.setAppState('mcp-connector-reviews:v1', { broken: true })
  host.restart()
  await host.session().invoke(connection.id, 'read', {})
  expect(host.approve).toHaveBeenCalledTimes(1)
})

it('keeps the policy itself readable for a version that knows nothing of reviews', async () => {
  const { workspace } = await turnedOn([tool('read')])
  const saved = workspace.getAppState<{ policy: { grants: object[] } }>('mcp-connectors:v1', null as never)
  expect(Object.keys(saved).sort()).toEqual(['calls', 'hostId', 'policy', 'version'])
  expect(Object.keys(saved.policy).sort()).toEqual(['accounts', 'connections', 'grants'])
  expect(Object.keys(saved.policy.grants[0]!).sort()).toEqual(
    [
      'accountIds',
      'catalogRevision',
      'connectionId',
      'id',
      'off',
      'provider',
      'revision',
      'scope',
      'shared',
      'tools',
    ].sort(),
  )
})

it('keeps tool choices over another key, and needs a new turn on for another address', async () => {
  const host = await turnedOn([tool('read'), tool('write')], { read: 'allow', write: 'off' })
  const { connection } = host
  const keyed = { ...input.transport, headerSecretRefs: { Authorization: 'reference' } }
  await host.invoke('mcpConnectors.save', { ...input, transport: keyed }, connection.id)
  expect(await names(host.session(), connection.id)).toEqual(['read'])
  expect((await host.entry()).turnOnAgain).toBeUndefined()

  const moved = { ...input.transport, url: 'https://elsewhere.example.test/mcp' }
  await host.invoke('mcpConnectors.save', { ...input, transport: moved }, connection.id)
  await expect(names(host.session(), connection.id)).resolves.toEqual([])
  expect(await host.entry()).toMatchObject({ turnOnAgain: true, granted: [] })
  host.restart()
  expect((await host.entry()).turnOnAgain).toBe(true)
  await host.invoke('mcpConnectors.turnOn', connection.id, [LOGIN])
  expect((await host.entry()).turnOnAgain).toBeUndefined()
})

it('lets a turn on join the check that opening the details started', async () => {
  const host = fixture([tool('read')])
  const connection = await host.invoke<McpConnectorConnection>('mcpConnectors.save', input)
  let go = () => {}
  host.upstream.wait = new Promise<void>((resolve) => (go = resolve))
  await host.invoke('mcpConnectors.account', { ...LOGIN, shareApprovals: false })
  const checking = host.invoke('mcpConnectors.check', connection.id, { ...LOGIN, projectId: null })
  await expect.poll(() => host.upstream.lists).toBe(1)
  const turning = host.invoke('mcpConnectors.turnOn', connection.id, [LOGIN])
  go()
  await Promise.all([checking, turning])
  expect(host.upstream.lists).toBe(1)
  expect((await host.entry()).granted).toHaveLength(1)
})

it('checks a server anew when it was changed during a check', async () => {
  const host = fixture([tool('read')])
  const connection = await host.invoke<McpConnectorConnection>('mcpConnectors.save', input)
  let go = () => {}
  host.upstream.wait = new Promise<void>((resolve) => (go = resolve))
  await host.invoke('mcpConnectors.account', { ...LOGIN, shareApprovals: false })
  const checking = host.invoke('mcpConnectors.check', connection.id, { ...LOGIN, projectId: null })
  const cancelled = expect(checking).rejects.toThrow('cancelled or changed')
  await expect.poll(() => host.upstream.lists).toBe(1)
  await host.invoke('mcpConnectors.save', { ...input, serviceAccountId: 'other' }, connection.id)
  host.upstream.wait = undefined
  await host.invoke('mcpConnectors.turnOn', connection.id, [LOGIN])
  go()
  await cancelled
  expect((await host.entry()).granted).toHaveLength(1)
})

it('turns many logins on in one step', async () => {
  const host = fixture([tool('read')])
  const connection = await host.invoke<McpConnectorConnection>('mcpConnectors.save', input)
  const logins = Array.from({ length: 12 }, (_, index) => ({ provider: 'codex', accountId: `login-${index}` }))
  host.changed.mockClear()
  await host.invoke('mcpConnectors.turnOn', connection.id, logins)
  expect((await host.entry()).granted).toHaveLength(12)
  // Connecting, connected, turned on.
  expect(host.changed).toHaveBeenCalledTimes(3)
})
