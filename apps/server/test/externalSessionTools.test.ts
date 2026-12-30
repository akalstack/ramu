import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { connectMcpConnectorStdio } from '../src/connectors/mcp/stdio'
import {
  ExternalSessionTools,
  connectionsUsed,
  externalToolName,
  hasExternalConnections,
  type ExternalSessionSource,
} from '../src/connectors/mcp/sessionTools'

const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  vi.useRealTimers()
  for (const close of cleanup.splice(0).reverse()) await close()
})

it('names tools deterministically, within the provider limit, and never merges same-named servers', () => {
  const a = externalToolName({ id: 'one', name: 'Atlassian' }, 'search issues')
  expect(a).toBe(externalToolName({ id: 'one', name: 'Atlassian' }, 'search issues'))
  expect(a).not.toBe(externalToolName({ id: 'two', name: 'Atlassian' }, 'search issues'))
  expect(externalToolName({ id: 'one', name: 'x' }, 'a b')).not.toBe(externalToolName({ id: 'one', name: 'x' }, 'a_b'))
  const long = externalToolName({ id: 'one', name: 'A very long connection name' }, 't'.repeat(200))
  expect(`mcp__shared_mcp__${long}`.length).toBeLessThanOrEqual(64)
  expect(long).toMatch(/^[A-Za-z0-9_-]+$/)
})

function fixture() {
  const db = openDb(':memory:')
  cleanup.push(() => db.close())
  const workspace = new Workspace(db, '/test/trees')
  const service = new McpConnectorService(
    new McpConnectorStorage(workspace),
    undefined,
    () => {},
    (connection, _session, signal) => connectMcpConnectorStdio(connection, signal),
  )
  cleanup.push(() => service.close())
  const path = fileURLToPath(new URL('./fixtures/mcp-connector.mjs', import.meta.url))
  const connection = service.save({
    name: 'Fixture',
    serviceAccountId: 'alice',
    enabled: true,
    providers: ['codex'],
    scope: { hostWide: false, projectIds: ['project'] },
    transport: { type: 'stdio', command: process.execPath, args: [path], cwd: dirname(path), envSecretRefs: {} },
  })
  service.saveAccount({ provider: 'codex', accountId: 'a', shareApprovals: true })
  const source: ExternalSessionSource = {
    sessionId: 'thread',
    hostId: service.storage.hostId,
    provider: 'codex',
    accountId: 'a',
    projectId: 'project',
    role: 'interactive',
    externalToolsAllowed: true,
  }
  const tools = new ExternalSessionTools(
    () => service,
    async () => true,
    async () => true,
  )
  cleanup.push(() => tools.close())
  return { service, connection, source, tools }
}

it('lists nothing until a reviewed approval exists, then lists only approved tools', async () => {
  const { service, connection, source, tools } = fixture()
  expect(hasExternalConnections(service, source)).toBe(true)
  expect(await tools.list(source)).toEqual([])
  const inspection = await service.check(connection.id, { provider: 'codex', accountId: 'a', projectId: 'project' })
  service.approve({
    connectionId: connection.id,
    revision: inspection.revision,
    catalogRevision: inspection.catalogRevision,
    provider: 'codex',
    accountId: 'a',
    scope: connection.scope,
    tools: [{ name: 'inspect_environment', action: 'read', approval: 'connection' }],
  })
  const listed = await tools.list(source)
  expect(listed.map((entry) => entry.tool.name)).toEqual(['inspect_environment'])
  expect(listed[0]!.name).toContain('inspect_environment')
  expect(await tools.list({ ...source, sessionId: 'other-thread', projectId: 'other' })).toEqual([])
})

it('offers external tools to no restricted, helper or out-of-scope session', () => {
  const { service, source } = fixture()
  expect(hasExternalConnections(service, { ...source, role: 'restricted' })).toBe(false)
  expect(hasExternalConnections(service, { ...source, externalToolsAllowed: false })).toBe(false)
  expect(hasExternalConnections(service, { ...source, projectId: null })).toBe(false)
  expect(hasExternalConnections(service, { ...source, provider: 'claude-code' })).toBe(false)
  expect(hasExternalConnections(service, { ...source, connectionIds: [] })).toBe(false)
})

it('serves a chat-app-only server to that app owner’s thread alone, and refuses others at dispatch', async () => {
  const { service, connection, source, tools } = fixture()
  const scope = { hostWide: false, projectIds: [], channels: [{ id: 'whatsapp', others: false }] }
  service.setScope(connection.id, scope)
  // The setup check finds a place the server is used in by itself, though the person asked from no project.
  const inspection = await service.check(connection.id, { provider: 'codex', accountId: 'a', projectId: null })
  service.approve({
    connectionId: connection.id,
    revision: inspection.revision,
    catalogRevision: inspection.catalogRevision,
    provider: 'codex',
    accountId: 'a',
    scope,
    tools: [{ name: 'inspect_environment', action: 'write', approval: 'connection' }],
  })
  const owner = { ...source, projectId: null, chatApp: { id: 'whatsapp', owner: true } }
  const asker = { ...owner, sessionId: 'asker', chatApp: { id: 'whatsapp', owner: false } }
  expect(hasExternalConnections(service, source)).toBe(false)
  expect(hasExternalConnections(service, asker)).toBe(false)
  expect(hasExternalConnections(service, owner)).toBe(true)
  const listed = await tools.list(owner)
  expect(listed.map((entry) => entry.tool.name)).toEqual(['inspect_environment'])
  expect(await tools.list(asker)).toEqual([])
  await expect(tools.invokeByName(asker, listed[0]!.name, {})).rejects.toThrow('Unknown or unapproved')
  service.setScope(connection.id, { ...scope, channels: [{ id: 'whatsapp', others: true }] })
  expect(hasExternalConnections(service, asker)).toBe(true)
})

it('queues parallel calls on one connection instead of rejecting the second', async () => {
  const { service, connection, source } = fixture()
  const inspection = await service.check(connection.id, { provider: 'codex', accountId: 'a', projectId: 'project' })
  service.approve({
    connectionId: connection.id,
    revision: inspection.revision,
    catalogRevision: inspection.catalogRevision,
    provider: 'codex',
    accountId: 'a',
    scope: connection.scope,
    tools: [{ name: 'inspect_environment', action: 'read', approval: 'connection' }],
  })
  const gateway = service.gateway(
    'parallel',
    { ...source, hostId: service.storage.hostId, externalToolsAllowed: true },
    async () => true,
  )
  cleanup.push(() => gateway.close())
  const results = await Promise.all(
    [1, 2, 3].map(() => gateway.invoke(connection.id, inspection.catalogRevision, 'inspect_environment', {})),
  )
  expect(results.map((result) => result.isError)).toEqual([undefined, undefined, undefined])
})

describe('connectionsUsed', () => {
  it('recognizes a thread’s calls to a connection whatever provider prefix the tool name carries', () => {
    const tracker = { id: 'conn-tracker-1', name: 'Tracker' }
    const wiki = { id: 'conn-wiki-2', name: 'Wiki' }
    const used = [`mcp__shared_mcp__${externalToolName(tracker, 'create_issue')}`, 'shared_mcp.search', 'Read']
    expect([...connectionsUsed(used, [tracker.id, wiki.id])]).toEqual([tracker.id])
    expect(connectionsUsed([], [tracker.id]).size).toBe(0)
  })
})

it('closes a chat’s earlier gateway when it switches login, and every gateway when the chat ends', async () => {
  const { service, source, tools } = fixture()
  const created: { closed: boolean }[] = []
  const original = service.gateway.bind(service)
  service.gateway = (...args: Parameters<McpConnectorService['gateway']>) => {
    const gateway = original(...args)
    const state = { closed: false }
    created.push(state)
    const close = gateway.close.bind(gateway)
    gateway.close = async () => {
      state.closed = true
      await close()
    }
    return gateway
  }
  await tools.list(source)
  await tools.list({ ...source, sessionId: 'other-thread' })
  await tools.list({ ...source, accountId: 'b' })
  await new Promise((resolve) => setImmediate(resolve))
  expect(created.map((entry) => entry.closed)).toEqual([true, false, false])
  await tools.closeSession('thread')
  expect(created.map((entry) => entry.closed)).toEqual([true, false, true])
})

it('lets the agent go on while the card waits, then hands it the outcome once the person answers', async () => {
  const { service, connection, source } = fixture()
  const inspection = await service.check(connection.id, { provider: 'codex', accountId: 'a', projectId: 'project' })
  service.approve({
    connectionId: connection.id,
    revision: inspection.revision,
    catalogRevision: inspection.catalogRevision,
    provider: 'codex',
    accountId: 'a',
    scope: connection.scope,
    tools: [{ name: 'inspect_environment', action: 'read', approval: 'always' }],
  })
  const answers: ((allow: boolean) => void)[] = []
  const delivered: { text: string; title: string }[] = []
  let arrived!: () => void
  const next = () => new Promise<void>((resolve) => (arrived = resolve))
  const tools = new ExternalSessionTools(
    () => service,
    (_session, _title, _detail, _signal, options) =>
      new Promise<boolean>((resolve) => {
        answers.push(resolve)
        options.onShown?.('request-1')
      }),
    async () => false,
    {
      allowed: () => true,
      deliver: (_session, text, from) => {
        delivered.push({ text, title: from.kind === 'ramu' ? from.title : '' })
        arrived()
      },
    },
  )
  cleanup.push(() => tools.close())
  const name = (await tools.list(source))[0]!.name
  // The call returns as soon as the card shows: nothing ran yet.
  const waiting = await tools.callFromAgent(source, name, {})
  expect(waiting.content).toMatchObject([{ type: 'text', text: expect.stringContaining('Nothing was sent yet') }])
  let delivery = next()
  answers[0]!(true)
  await delivery
  expect(delivered[0]).toMatchObject({
    title: '{0} ran after approval',
    text: expect.stringContaining('request request-1'),
  })
  // A declined call is reported too, and was never run.
  await tools.callFromAgent(source, name, {})
  delivery = next()
  answers[1]!(false)
  await delivery
  expect(delivered[1]).toMatchObject({ title: '{0} was declined' })
})

it('keeps a card open past the idle time, and the call runs once the person answers', async () => {
  const { service, connection, source } = fixture()
  const inspection = await service.check(connection.id, { provider: 'codex', accountId: 'a', projectId: 'project' })
  service.approve({
    connectionId: connection.id,
    revision: inspection.revision,
    catalogRevision: inspection.catalogRevision,
    provider: 'codex',
    accountId: 'a',
    scope: connection.scope,
    tools: [{ name: 'inspect_environment', action: 'read', approval: 'always' }],
  })
  let answer!: (allow: boolean) => void
  const tools = new ExternalSessionTools(
    () => service,
    (_session, _title, _detail, signal) =>
      new Promise<boolean>((resolve, reject) => {
        answer = resolve
        signal.addEventListener('abort', () => reject(new Error('Permission request was cancelled.')))
      }),
    async () => false,
  )
  cleanup.push(() => tools.close())
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const name = (await tools.list(source))[0]!.name
  const call = tools.invokeByName(source, name, {})
  await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
  await vi.advanceTimersByTimeAsync(3 * 60 * 60_000)
  answer(true)
  expect((await call).isError).toBeFalsy()
})

it('answers a Claude Code call as a stream, which can say it is alive, and others as plain JSON', async () => {
  const { source, tools } = fixture()
  const types: Record<string, string | null> = {}
  for (const provider of ['claude-code', 'codex'] as const) {
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => void tools.serve({ ...source, provider }, req, res, JSON.parse(body)))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    cleanup.push(() => new Promise<void>((resolve) => void server.close(() => resolve())))
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'none' } }),
    })
    types[provider] = response.headers.get('content-type')
    expect(await response.text()).toContain('Unknown or unapproved external tool')
  }
  expect(types).toEqual({ 'claude-code': 'text/event-stream', codex: 'application/json' })
})
