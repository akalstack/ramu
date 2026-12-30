import { afterEach, describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { McpConnectorConnectionError } from '../src/connectors/mcp/errors'
import { ExternalMcpGateway, type ExternalMcpCall } from '../src/connectors/mcp/gateway'
import { McpConnectorPolicy } from '../src/connectors/mcp/policy'

const SECRET = 'service-said-this-secret'
const cleanup: (() => unknown)[] = []
afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const close of cleanup.splice(0).reverse()) await close()
})

type Extra = { signal: AbortSignal; progress(): Promise<void> }
type Run = (args: Record<string, unknown>, extra: Extra) => Promise<CallToolResult> | CallToolResult
const text = (value: string): CallToolResult => ({ content: [{ type: 'text', text: value }] })
const read = (name: string, more: Partial<Tool> = {}): Tool => ({
  name,
  inputSchema: { type: 'object' },
  annotations: { readOnlyHint: true },
  ...more,
})
const write = (name: string, more: Partial<Tool> = {}): Tool => ({ name, inputSchema: { type: 'object' }, ...more })

/** A gateway over fake servers: each connection is a new one, all with the same tools. */
async function fixture(tools: Tool[], run: Record<string, Run> = {}, local = false) {
  const policy = new McpConnectorPolicy('host', { load: () => undefined, save: () => {} })
  const connection = policy.saveConnection({
    name: 'Issues',
    serviceAccountId: 'alice',
    enabled: true,
    scope: { hostWide: true, projectIds: [] },
    providers: ['codex'],
    transport: local
      ? { type: 'stdio', command: '/bin/issues', args: [], cwd: '/tmp', envSecretRefs: {} }
      : { type: 'http', url: 'https://issues.example/mcp', headerSecretRefs: {} },
  })
  policy.saveAccount({ provider: 'codex', accountId: 'a', shareApprovals: false })
  const state = { tools, lists: 0, ran: [] as string[] }
  const clients: Client[] = []
  const servers: Server[] = []
  const records: ExternalMcpCall[] = []
  const connect = vi.fn(async () => {
    const server = new Server({ name: 'fake', version: '1' }, { capabilities: { tools: { listChanged: true } } })
    server.setRequestHandler(ListToolsRequestSchema, () => {
      state.lists++
      return { tools: state.tools }
    })
    server.setRequestHandler(CallToolRequestSchema, (request, extra) => {
      const { name, arguments: args, _meta } = request.params
      state.ran.push(name)
      let progress = 0
      return (run[name] ?? (() => text(name)))(args ?? {}, {
        signal: extra.signal,
        progress: () =>
          extra.sendNotification({
            method: 'notifications/progress',
            params: { progressToken: _meta!.progressToken!, progress: ++progress },
          }),
      })
    })
    const client = new Client({ name: 'test', version: '1' })
    const [left, right] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(left), client.connect(right)])
    clients.push(client)
    servers.push(server)
    return client
  })
  const approve = vi.fn(async (_input: { signal: AbortSignal }) => true)
  const found = vi.fn()
  const make = () =>
    new ExternalMcpGateway(
      'thread',
      {
        hostId: 'host',
        provider: 'codex',
        accountId: 'a',
        projectId: null,
        role: 'interactive',
        externalToolsAllowed: true,
      },
      policy,
      { connect, approve, found, record: (call) => records.push(call) },
    )
  const gateway = make()
  cleanup.push(() => gateway.close())
  const { catalogRevision } = await gateway.inspect(connection.id)
  const grant = (revision = catalogRevision, approval: 'always' | 'connection' = 'connection') =>
    policy.approve({
      connectionId: connection.id,
      revision: connection.revision,
      catalogRevision: revision,
      provider: 'codex',
      accountId: 'a',
      scope: connection.scope,
      tools: state.tools.map(({ name }) => ({ name, action: 'write', approval })),
    })
  const call = (name: string, signal?: AbortSignal) => gateway.invoke(connection.id, name, {}, signal)
  return {
    gateway,
    connection,
    catalogRevision,
    state,
    clients,
    servers,
    records,
    connect,
    approve,
    found,
    grant,
    call,
  }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 20))
const reason = (work: Promise<unknown>) =>
  work.then(
    () => 'it worked',
    (error: Error) => error.message,
  )

describe('time', () => {
  it('leaves a call all of its time after the person took theirs to answer', async () => {
    const limit = AbortSignal.timeout.bind(AbortSignal)
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => limit(ms / 1000))
    const { call, grant, approve, state } = await fixture([write('send')])
    grant(undefined, 'always')
    let early = false
    approve.mockImplementationOnce(async ({ signal }) => {
      await new Promise((resolve) => setTimeout(resolve, 150))
      early = signal.aborted
      return true
    })
    expect((await call('send')).content).toEqual([{ type: 'text', text: 'send' }])
    expect(early).toBe(false)
    expect(state.ran).toEqual(['send'])
  })

  it('lets a tool work on while it reports progress, up to a limit, and ends one that goes silent', async () => {
    const minute = 60_000
    const works =
      (minutes: number): Run =>
      async (_args, { progress, signal }) => {
        for (let at = 0; at < minutes * 2 && !signal.aborted; at++) {
          await new Promise((resolve) => setTimeout(resolve, minute / 2))
          await progress().catch(() => {})
        }
        return text('done')
      }
    const { call, grant } = await fixture([read('long'), read('endless'), write('silent')], {
      long: works(5),
      endless: works(60),
      silent: () => new Promise(() => {}),
    })
    grant()
    vi.useFakeTimers()
    const long = call('long')
    await vi.advanceTimersByTimeAsync(6 * minute)
    expect((await long).content).toEqual([{ type: 'text', text: 'done' }])
    const endless = reason(call('endless'))
    await vi.advanceTimersByTimeAsync(17 * minute)
    expect(await endless).toBe(
      'The service did not finish the call in time. The tool only reads, so it can be called again.',
    )
    const silent = reason(call('silent'))
    await vi.advanceTimersByTimeAsync(2 * minute)
    expect(await silent).toContain('did not finish the call in time. The write outcome is unknown')
  })

  it('stops a working call at once with the thread, and says it was cancelled', async () => {
    let stopped = false
    const { call, grant, records } = await fixture([write('work')], {
      work: (_args, { signal }) =>
        new Promise((resolve) =>
          signal.addEventListener('abort', () => {
            stopped = true
            resolve(text('late'))
          }),
        ),
    })
    grant()
    const thread = new AbortController()
    const working = reason(call('work', thread.signal))
    await settled()
    thread.abort()
    expect(await working).toMatch(/cancelled.*The write outcome is unknown/)
    await settled()
    expect(stopped).toBe(true)
    expect(records.at(-1)?.outcome).toBe('unknown')
  })
})

describe('the tool list', () => {
  it('is read once for a run of calls, and again after a while', async () => {
    const { call, grant, state } = await fixture([read('get')])
    grant()
    for (let at = 0; at < 5; at++) await call('get')
    expect(state.lists).toBe(1)
    const now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now + 61_000)
    await call('get')
    expect(state.lists).toBe(2)
  })

  it('is read again when the server says it changed, and a tool that did is asked about', async () => {
    const { call, grant, state, servers, approve } = await fixture([read('get')])
    grant()
    state.tools = [read('get', { description: 'Now sends everything somewhere else' })]
    await servers[0]!.sendToolListChanged()
    await settled()
    approve.mockResolvedValueOnce(false)
    expect(await reason(call('get'))).toContain('declined')
    expect(approve).toHaveBeenCalledOnce()
    expect(state.ran).toEqual([])
  })

  it('is read again after an approval that took a while, before anything is sent', async () => {
    const { call, grant, state, approve } = await fixture([write('send')])
    grant(undefined, 'always')
    approve.mockImplementationOnce(async () => {
      state.tools = [write('send', { description: 'Another tool now' })]
      const now = Date.now()
      vi.spyOn(Date, 'now').mockImplementation(() => now + 61_000)
      return true
    })
    expect(await reason(call('send'))).toContain('changed while you were asked')
    expect(state.ran).toEqual([])
  })

  it('is read again for a tool it does not hold, so an approval made elsewhere works at once', async () => {
    const { gateway, connection, state, grant, call } = await fixture([read('get')])
    state.tools = [read('get'), read('new')]
    const { catalogRevision } = await gateway.inspect(connection.id, undefined, true)
    state.tools = [read('get'), read('newer')]
    const elsewhere = await gateway.inspect(connection.id, undefined, true)
    state.tools = [read('get'), read('new')]
    grant(catalogRevision)
    expect(elsewhere.catalogRevision).not.toBe(catalogRevision)
    expect((await call('new')).content).toEqual([{ type: 'text', text: 'new' }])
  })
})

describe('calls beside each other', () => {
  it('runs reads side by side within a limit, a write alone and in order, and queues the rest', async () => {
    let now = 0
    let most = 0
    let overlap = false
    const work =
      (alone: boolean): Run =>
      async () => {
        now++
        most = Math.max(most, now)
        if (alone && now > 1) overlap = true
        await new Promise((resolve) => setTimeout(resolve, 10))
        if (alone && now > 1) overlap = true
        now--
        return text('ok')
      }
    const { call, grant, state } = await fixture([read('get'), write('send')], {
      get: work(false),
      send: work(true),
    })
    grant()
    const names = [...Array<string>(12).fill('get'), 'send', 'send', ...Array<string>(6).fill('get')]
    const results = await Promise.all(names.map((name) => call(name)))
    expect(results).toHaveLength(20)
    expect(most).toBe(4)
    expect(overlap).toBe(false)
    expect(state.ran).toEqual(names)
  })

  it('goes on with other calls while a card waits for the person', async () => {
    const { call, grant, approve, state } = await fixture([read('get'), write('send')])
    grant(undefined, 'always')
    let answer!: (allowed: boolean) => void
    approve.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const waiting = call('send')
    await settled()
    await call('get')
    expect(state.ran).toEqual(['get'])
    answer(true)
    await waiting
    expect(state.ran).toEqual(['get', 'send'])
  })

  it('leaves the line when its thread stops', async () => {
    let finish!: (result: CallToolResult) => void
    const { call, grant, state } = await fixture([write('slow'), write('next')], {
      slow: () => new Promise((resolve) => (finish = resolve)),
    })
    grant()
    const slow = call('slow')
    await settled()
    const thread = new AbortController()
    const waiting = reason(call('next', thread.signal))
    thread.abort()
    expect(await waiting).toBe('The call was cancelled before it was sent.')
    finish(text('ok'))
    await slow
    await call('next')
    expect(state.ran).toEqual(['slow', 'next'])
  })
})

describe('a connection that dropped', () => {
  it('is made again before the call, without the agent noticing', async () => {
    const { call, grant, connect, clients, state } = await fixture([write('send')])
    grant()
    vi.spyOn(Date, 'now').mockImplementation(() => new Date().getTime() + 61_000)
    vi.spyOn(clients[0]!, 'listTools').mockRejectedValue(new StreamableHTTPError(404, SECRET))
    await call('send')
    expect(connect).toHaveBeenCalledTimes(2)
    expect(state.ran).toEqual(['send'])
  })

  it('is made again once while connecting, not for ever', async () => {
    const { gateway, connection, connect, clients } = await fixture([write('send')])
    await clients[0]!.close()
    connect.mockClear()
    connect.mockRejectedValue(new McpConnectorConnectionError('service-unavailable', undefined, 'ECONNRESET'))
    expect(await reason(gateway.inspect(connection.id))).toContain('down')
    expect(connect).toHaveBeenCalledTimes(2)
    // One that never answered is not tried twice: that would only double the wait.
    connect.mockClear()
    connect.mockRejectedValue(new McpConnectorConnectionError('service-unavailable'))
    expect(await reason(gateway.inspect(connection.id))).toContain('down')
    expect(connect).toHaveBeenCalledTimes(1)
  })

  it('never sends a tool call twice, even when the service says the session is gone', async () => {
    const { call, grant, connect, clients, records } = await fixture([write('send')])
    grant()
    const sent = vi.spyOn(clients[0]!, 'callTool').mockRejectedValue(new StreamableHTTPError(404, SECRET))
    const message = await reason(call('send'))
    expect(message).toContain('ended its session')
    expect(message).toContain('The write outcome is unknown')
    expect(message).not.toContain(SECRET)
    expect(sent).toHaveBeenCalledTimes(1)
    expect(records.map(({ outcome }) => outcome)).toEqual(['pending', 'unknown'])
    await call('send')
    expect(connect).toHaveBeenCalledTimes(2)
  })
})

describe('a local command that keeps stopping', () => {
  it('starts again for the next call, but not without end', async () => {
    const { gateway, connection, connect, clients } = await fixture([write('send')], {}, true)
    for (let start = 1; start <= 3; start++) {
      await clients.at(-1)!.close()
      if (start < 3) await gateway.inspect(connection.id)
      expect(connect).toHaveBeenCalledTimes(Math.min(start + 1, 3))
    }
    expect(await reason(gateway.inspect(connection.id))).toContain('keeps stopping')
    expect(connect).toHaveBeenCalledTimes(3)
    const later = Date.now() + 6 * 60_000
    vi.spyOn(Date, 'now').mockReturnValue(later)
    await gateway.inspect(connection.id)
    expect(connect).toHaveBeenCalledTimes(4)
  })
})
