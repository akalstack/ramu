import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { connect as openSocket, type AddressInfo } from 'node:net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, expect, it, vi } from 'vitest'
import { closeHostSockets } from '@ramu/client-runtime'
import {
  mcpServerIsOn,
  readyToTurnOn,
  toolChangesText,
  type McpConnectorConnection,
  type McpConnectorManagement,
} from '@ramu/shared/mcp'
import { mcpProblemView } from '@ramu/shared/mcpProblem'
import type { PermissionOptions } from '../src/agent/userRequests'
import type { HandlerContext } from '../src/ipc/types'
import { remoteHost } from './remoteHost'

// One server from being added to being removed, with only the service and its encryption made up: what the agent gets
// and what the pages are told after each step, for a page on this host and one on another.

const service = vi.hoisted(() => ({ port: 0, down: false }))
vi.mock('undici', async (original) => {
  const real = await original<typeof import('undici')>()
  /** Every https name leads to the service below. */
  class Agent extends real.Agent {
    constructor(options: import('undici').Agent.Options) {
      super({
        ...options,
        connect: (_options, done) => {
          if (service.down) return done(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }), null)
          const socket = openSocket(service.port, '127.0.0.1', () => done(null, socket))
          socket.once('error', (error) => done(error, null))
        },
      })
    }
  }
  return { ...real, Agent }
})
const { HostCredentialStore } = await import('../src/credentials/store')
const { McpConnectorService } = await import('../src/connectors/mcp/service')
const { ExternalSessionTools } = await import('../src/connectors/mcp/sessionTools')
const { McpConnectorStorage } = await import('../src/connectors/mcp/storage')
const { openDb } = await import('../src/db')
const { registerMcpConnectorHandlers } = await import('../src/ipc/handlers/mcpConnectors')
const { Workspace } = await import('../src/workspace/workspace')

const LOGIN = { provider: 'claude-code' as const, accountId: 'default' }
const MINUTE = 60_000
const say = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key] ?? ''))
const cleanup: (() => void | Promise<void>)[] = []
afterEach(async () => {
  vi.useRealTimers()
  closeHostSockets()
  for (const close of cleanup.splice(0).reverse()) await close()
  vi.restoreAllMocks()
})

const realTimeout = setTimeout
/** Lets what is on its way over a socket arrive, whatever clock the code runs by. */
const settled = (ms = 25) => new Promise((resolve) => realTimeout(resolve, ms))
async function until(done: () => boolean) {
  for (let tries = 0; !done(); tries++) {
    if (tries > 200) throw new Error('It never came to that')
    await settled(10)
  }
}
/** A clock that only moves on: `pass` runs what is due meanwhile. */
let later = 0
const realNow = Date.now.bind(Date)
function clock() {
  later = 0
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + later)
}
async function pass(ms: number) {
  later += ms
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(ms)
  await settled()
}
const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })

const json = (res: ServerResponse, value: unknown, status = 200, headers = {}) =>
  void res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(value))
const tool = (name: string, more: Partial<Tool> = {}): Tool => ({ name, inputSchema: { type: 'object' }, ...more })

/** A service with accounts: one session per connection, tokens that end, and tools that can take long or never answer. */
async function startService() {
  const state = {
    tools: [
      tool('search', { annotations: { readOnlyHint: true } }),
      tool('send'),
      tool('export'),
      tool('share'),
    ] as Tool[],
    ran: [] as string[],
    lists: 0,
    /** Whether a renewal is refused. */
    ended: false,
    tokens: new Set<string>(),
    /** The refresh token given last, which works once. */
    refresh: '',
    renewals: 0,
    sessions: new Set<string>(),
    /** Calls that wait for the test to answer them. */
    held: [] as { progress: () => void; answer: (text: string) => void }[],
    /** Tools whose next call loses its connection once it is running. */
    drop: new Set<string>(),
  }
  let count = 0
  const grant = (res: ServerResponse) => {
    state.tokens = new Set([`secret-access-${++count}`])
    state.refresh = `secret-refresh-${Math.random()}`
    json(res, {
      access_token: [...state.tokens][0],
      refresh_token: state.refresh,
      token_type: 'Bearer',
      expires_in: 3600,
    })
  }
  const answer = (req: IncomingMessage, res: ServerResponse, body: string) => {
    const url = req.url!
    if (url.startsWith('/.well-known/oauth-protected-resource'))
      return json(res, { resource: 'https://docs.example/mcp', authorization_servers: ['https://auth.example'] })
    if (url.startsWith('/.well-known/'))
      return json(res, {
        issuer: 'https://auth.example',
        authorization_endpoint: 'https://auth.example/authorize',
        token_endpoint: 'https://auth.example/token',
        registration_endpoint: 'https://auth.example/register',
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
      })
    if (url === '/register') return json(res, { ...JSON.parse(body), client_id: 'client' }, 201)
    if (url === '/token') {
      const asked = new URLSearchParams(body)
      if (asked.get('grant_type') === 'authorization_code') return grant(res)
      if (state.ended || asked.get('refresh_token') !== state.refresh) return json(res, { error: 'invalid_grant' }, 400)
      state.renewals++
      return grant(res)
    }
    if (url !== '/mcp') return void res.writeHead(404).end()
    if (!state.tokens.has((req.headers.authorization ?? '').replace('Bearer ', '')))
      return json(res, { error: 'secret-words' }, 401, {
        'www-authenticate': 'Bearer resource_metadata="https://docs.example/.well-known/oauth-protected-resource/mcp"',
      })
    if (req.method !== 'POST') return void res.writeHead(405).end()
    const message = JSON.parse(body) as {
      id?: number
      method: string
      params?: { name: string; _meta?: { progressToken?: string | number } }
    }
    const result = (value: unknown) => ({ jsonrpc: '2.0', id: message.id, result: value })
    if (message.method === 'initialize') {
      const session = `session-${++count}`
      state.sessions.add(session)
      return json(
        res,
        result({
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'fake', version: '1' },
        }),
        200,
        { 'mcp-session-id': session },
      )
    }
    if (!state.sessions.has(String(req.headers['mcp-session-id']))) return json(res, {}, 404)
    if (message.method === 'tools/list') {
      state.lists++
      return json(res, result({ tools: state.tools }))
    }
    if (message.method !== 'tools/call') return void res.writeHead(202).end()
    const { name, _meta } = message.params!
    state.ran.push(name)
    if (state.drop.delete(name)) return void req.socket.destroy()
    const done = (text: string) => result({ content: [{ type: 'text', text }] })
    if (name !== 'export') return json(res, done(`${name} done`))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const event = (value: unknown) => void res.write(`event: message\ndata: ${JSON.stringify(value)}\n\n`)
    let progress = 0
    state.held.push({
      progress: () =>
        event({
          jsonrpc: '2.0',
          method: 'notifications/progress',
          params: { progressToken: _meta!.progressToken, progress: ++progress },
        }),
      answer: (text) => {
        event(done(text))
        res.end()
      },
    })
  }
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => answer(req, res, body))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve()))))
  service.port = (server.address() as AddressInfo).port
  service.down = false
  return Object.assign(state, {
    /** It starts again and knows none of its sessions. */
    restart: async () => {
      state.sessions.clear()
      server.closeAllConnections()
      await settled()
    },
    goDown: async (down: boolean) => {
      service.down = down
      server.closeAllConnections()
      await settled()
    },
  })
}

type Card = { title: string; options: PermissionOptions; answer: (allow: boolean) => void }

async function journey(where: 'this host' | 'another host') {
  const upstream = await startService()
  const db = openDb(':memory:')
  cleanup.push(() => db.close())
  const workspace = new Workspace(db, '/test/worktrees')
  const stored = new Map<string, string>()
  const manager = new McpConnectorService(
    new McpConnectorStorage(workspace),
    new HostCredentialStore(async (_service, key) => ({
      setPassword: async (value) => void stored.set(key, value),
      getPassword: async () => stored.get(key) ?? null,
      deletePassword: async () => stored.delete(key),
    })),
  )
  cleanup.push(() => manager.close())
  const handlers = registerMcpConnectorHandlers({
    getMcpConnector: () => manager,
    workspace,
    host: { canAdministerIntegrations: () => true },
  } as unknown as HandlerContext)
  const invoke =
    where === 'another host'
      ? (await remoteHost('relay', handlers, cleanup)).call
      : async <T>(method: string, ...args: unknown[]) => {
          const entry = handlers[method]!
          return (await entry.run(...entry.args.parse(args))) as T
        }
  const page = <T = unknown>(method: string, ...args: unknown[]) => invoke<T>(`mcpConnectors.${method}`, ...args)
  const shown = async () => {
    const entry = (await page<McpConnectorManagement>('status')).connections[0]
    if (!entry) return null
    const problem = mcpProblemView(entry, say)
    return {
      entry,
      on: mcpServerIsOn(entry),
      problem: problem && { state: problem.state, action: problem.action },
      changes: entry.changes ? toolChangesText(entry.changes, say) : null,
      choices: Object.fromEntries(entry.granted?.[0]?.tools.map(({ name, approval }) => [name, approval]) ?? []),
    }
  }

  // The thread's agent, over the endpoint and with the client a real one uses.
  const cards: Card[] = []
  const tools = new ExternalSessionTools(
    () => manager,
    (_session, title, _detail, signal, options) =>
      new Promise((answer, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Permission request was cancelled.')))
        cards.push({ title, options, answer })
      }),
    async () => false,
  )
  cleanup.push(() => tools.close())
  const source = {
    ...LOGIN,
    sessionId: 'thread',
    hostId: manager.storage.hostId,
    projectId: null,
    role: 'interactive' as const,
    externalToolsAllowed: true,
  }
  const endpoint = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () =>
      req.method === 'POST' ? void tools.serve(source, req, res, JSON.parse(body)) : void res.writeHead(405).end(),
    )
  })
  await new Promise<void>((resolve) => endpoint.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => new Promise<void>((resolve) => (endpoint.closeAllConnections(), endpoint.close(() => resolve()))))
  const client = new Client({ name: 'agent', version: '1' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${(endpoint.address() as AddressInfo).port}/`)),
  )
  cleanup.push(() => client.close())
  const names = new Map<string, string>()
  const agent = {
    /** Starts, and reads its tools as it does. */
    start: async () => {
      tools.launched(source)
      return agent.list()
    },
    list: async () => {
      const { tools: listed } = await client.listTools()
      const short = listed.map(({ name }) => name.split('__').at(-1)!)
      listed.forEach(({ name }, index) => names.set(short[index]!, name))
      return short
    },
    /** What a thread does before its next message. */
    startsAgain: () => tools.outdated(source),
    call: async (name: string) => {
      const answer = await client.callTool({ name: names.get(name)!, arguments: {} }, undefined, {
        timeout: 24 * 60 * MINUTE,
      })
      const text = (answer.content as { text: string }[])[0]!.text
      return answer.isError ? { failed: text } : { text }
    },
  }
  return { upstream, page, shown, agent, cards, stored, workspace }
}

it.each(['this host', 'another host'] as const)(
  'goes from adding a server to removing it (page on %s)',
  async (where) => {
    clock()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { upstream, page, shown, agent, cards, stored, workspace } = await journey(where)

    // Added: nobody has it yet.
    const { id } = await page<McpConnectorConnection>('save', {
      name: 'Docs',
      serviceAccountId: 'default',
      enabled: true,
      providers: ['claude-code'],
      scope: { hostWide: true, projectIds: [] },
      transport: { type: 'http', url: 'https://docs.example/mcp', headerSecretRefs: {} },
    })
    expect(await shown()).toMatchObject({ on: false, problem: null })
    expect(await agent.start()).toEqual([])
    await expect(page('turnOn', id, [LOGIN])).rejects.toThrow(/sign in/i)
    expect(await shown()).toMatchObject({ on: false, problem: { action: 'sign-in' } })

    // Signed in, and turned on.
    const signIn = async () => {
      const { url } = await page<{ url: string }>('signIn', id)
      expect((await shown())!.entry.signingIn).toBe(true)
      const asked = new URL(url).searchParams
      const back = `${asked.get('redirect_uri')}?code=c&state=${asked.get('state')}`
      expect(await page('completeSignIn', id, back)).toBe(true)
      expect((await shown())!.entry.signingIn).toBe(false)
    }
    await signIn()
    expect(readyToTurnOn((await shown())!.entry)).toBe(true)
    await page('turnOn', id, [LOGIN], { search: 'allow', send: 'allow', export: 'allow' })
    const choices = { search: 'connection', send: 'connection', export: 'connection', share: 'always' }
    expect(await shown()).toMatchObject({ on: true, problem: null, choices, entry: { status: 'connected' } })
    expect(agent.startsAgain()).toBe(true)
    expect(await agent.start()).toEqual(['export', 'search', 'send', 'share'])
    expect(agent.startsAgain()).toBe(false)

    // Called.
    expect(await agent.call('search')).toEqual({ text: 'search done' })
    expect(cards).toEqual([])

    // A call that works for six minutes and says so.
    fakeTimers()
    const long = agent.call('export')
    await until(() => upstream.held.length === 1)
    for (let step = 0; step < 8; step++) {
      await pass(45_000)
      upstream.held[0]!.progress()
      await settled()
    }
    upstream.held[0]!.answer('six minutes later')
    expect(await long).toEqual({ text: 'six minutes later' })

    // A card the person answers after more than a minute, by which time the tools are read again.
    const { lists } = upstream
    const asked = agent.call('share')
    await until(() => cards.length === 1)
    expect(cards[0]!.title).toBe('Docs: share')
    await pass(5 * MINUTE)
    expect(upstream.ran).not.toContain('share')
    cards[0]!.answer(true)
    expect(await asked).toEqual({ text: 'share done' })
    expect(upstream.lists).toBeGreaterThan(lists)
    vi.useRealTimers()

    // The service started again before a call: it is reached once more, and the call runs once.
    await upstream.restart()
    await pass(2 * MINUTE)
    upstream.ran = []
    expect(await agent.call('send')).toEqual({ text: 'send done' })
    expect(upstream.ran).toEqual(['send'])

    // It is down: the agent and the page both say so, until it is back.
    await upstream.goDown(true)
    expect((await agent.call('send')).failed).toMatch(/did not run/)
    expect(await shown()).toMatchObject({ on: true, choices, problem: { action: 'try-again' } })
    expect((await agent.call('search')).failed).toBeTruthy()
    await upstream.goDown(false)
    expect(await agent.call('search')).toEqual({ text: 'search done' })
    expect(await shown()).toMatchObject({ on: true, choices, problem: null })

    // The connection ends while a tool works: never sent twice, and a write says that nobody knows.
    upstream.ran = []
    upstream.drop = new Set(['send', 'search'])
    expect((await agent.call('send')).failed).toMatch(/lost during the call\. The write outcome is unknown/)
    expect((await agent.call('search')).failed).toMatch(/only reads, so it can be called again/)
    expect(upstream.ran).toEqual(['send', 'search'])
    expect((await page<McpConnectorManagement>('status')).uncertainCalls).toBe(2)
    expect(await agent.call('search')).toEqual({ text: 'search done' })
    expect(await shown()).toMatchObject({ on: true, choices, problem: null })

    // A sign-in that only has to be renewed is no one's concern.
    upstream.tokens.clear()
    expect(await agent.call('search')).toEqual({ text: 'search done' })
    expect(upstream.renewals).toBe(1)
    expect(await shown()).toMatchObject({ on: true, problem: null })
    // One the service ended is the person's, and signing in again brings back everything as it was.
    upstream.ended = true
    upstream.tokens.clear()
    expect((await agent.call('search')).failed).toMatch(/sign in/i)
    expect(await shown()).toMatchObject({ choices, problem: { action: 'sign-in' } })
    upstream.ended = false
    await signIn()
    expect(await shown()).toMatchObject({ on: true, choices, problem: null })
    expect(await agent.call('search')).toEqual({ text: 'search done' })
    expect(cards).toHaveLength(1)
    // A page that is open turns it on again, which changes no choice.
    await page('turnOn', id, [LOGIN])
    expect(await shown()).toMatchObject({ on: true, choices, changes: null })

    // The service changes one tool without a word: only that one asks, until the person keeps their choice.
    upstream.tools = upstream.tools.map((entry) =>
      entry.name === 'send' ? { ...entry, description: 'Also publishes' } : entry,
    )
    await pass(2 * MINUTE)
    expect(await agent.call('search')).toEqual({ text: 'search done' })
    expect(cards).toHaveLength(1)
    const changed = agent.call('send')
    await until(() => cards.length === 2)
    cards[1]!.answer(false)
    expect((await changed).failed).toMatch(/declined/)
    const review = (await shown())!
    expect(review).toMatchObject({ on: true, changes: 'Changed: send', choices: { ...choices, send: 'always' } })
    await page('acceptChanges', id, review.entry.changes!.catalogRevision)
    expect(await shown()).toMatchObject({ changes: null, choices })
    expect(await agent.call('send')).toEqual({ text: 'send done' })
    expect(cards).toHaveLength(2)

    // Turned off and on again.
    const { id: _id, hostId: _host, revision: _revision, ...definition } = (await shown())!.entry.connection
    await page('save', { ...definition, enabled: false }, id)
    expect(await shown()).toMatchObject({ on: false, problem: null })
    expect(agent.startsAgain()).toBe(true)
    expect((await agent.call('search')).failed).toMatch(/Unknown or unapproved/)
    expect(await agent.start()).toEqual([])
    await page('save', { ...definition, enabled: true }, id)
    expect(await shown()).toMatchObject({ on: true, choices })
    expect(agent.startsAgain()).toBe(true)
    expect(await agent.start()).toEqual(['export', 'search', 'send', 'share'])
    expect(await agent.call('send')).toEqual({ text: 'send done' })
    expect(cards).toHaveLength(2)

    // Removed: nothing of it is left, and no log line carried anything of the service's.
    expect(stored.size).toBeGreaterThan(0)
    await page('remove', id)
    expect(await shown()).toBeNull()
    expect(agent.startsAgain()).toBe(true)
    expect((await agent.call('search')).failed).toMatch(/Unknown or unapproved/)
    expect(await agent.start()).toEqual([])
    expect(stored.size).toBe(0)
    expect(JSON.stringify(workspace.getAppState('mcp-connector-reviews:v1', null))).not.toContain(id)
    expect(JSON.stringify(logged.mock.calls)).not.toContain('secret-')
  },
)
