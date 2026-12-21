import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { connect as netConnect, type AddressInfo } from 'node:net'
import { Agent } from 'undici'
import { afterEach, expect, it, vi } from 'vitest'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { connectMcpConnectorHttp, mcpConnectorLookup } from '../src/connectors/mcp/http'
import type { StoredOAuth } from '../src/connectors/mcp/oauth'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'

const cleanup: (() => unknown)[] = []
const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  logged.mockClear()
})

const SECRET = 'service-said-this-secret'
type Answer = (req: IncomingMessage, res: ServerResponse, body: string) => boolean | void
const json = (res: ServerResponse, value: unknown, status = 200, headers = {}) =>
  void res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(value))

/** An MCP server that wants `good` as its bearer token, with an authorization server on another origin. */
function answerMcp(req: IncomingMessage, res: ServerResponse, body: string, valid: (token: string) => boolean) {
  const url = req.url!
  if (url.startsWith('/.well-known/oauth-protected-resource'))
    return json(res, { resource: 'https://mcp.example/mcp', authorization_servers: ['https://auth.example'] })
  if (url.startsWith('/.well-known/'))
    return json(res, {
      issuer: 'https://auth.example',
      authorization_endpoint: 'https://auth.example/authorize',
      token_endpoint: 'https://auth.example/token',
      registration_endpoint: 'https://auth.example/register',
      response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'],
    })
  if (url !== '/mcp') return void res.writeHead(404).end()
  if (req.method !== 'POST') return void res.writeHead(405).end()
  if (!valid((req.headers.authorization ?? '').replace('Bearer ', '')))
    return json(res, { error: SECRET }, 401, {
      'www-authenticate': 'Bearer resource_metadata="https://mcp.example/.well-known/oauth-protected-resource/mcp"',
    })
  const message = JSON.parse(body) as { id?: number; method: string }
  if (message.method === 'initialize')
    return json(res, {
      jsonrpc: '2.0',
      id: message.id,
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'fake', version: '1' },
      },
    })
  if (message.method === 'tools/list')
    return json(res, {
      jsonrpc: '2.0',
      id: message.id,
      result: { tools: [{ name: 'search', inputSchema: { type: 'object' } }] },
    })
  return void res.writeHead(202).end()
}

/** Its refresh token is made each fixture's own, since one refresh is shared by every session for a while. */
let fixtures = 0
const expired: StoredOAuth = {
  tokens: { access_token: 'old', refresh_token: 'refresh-1', token_type: 'Bearer' },
  clientInformation: { client_id: 'ramu-client' },
}

/**
 * The service over a local server that every https name leads to, so requests, origins and answers are real and only
 * the encryption is left out. `socketError` fails the connection instead, as the system would.
 */
async function fixture({
  answer = () => {},
  record = expired,
  valid = (token) => token === 'new',
  socketError,
  timeout,
}: {
  answer?: Answer
  record?: StoredOAuth | null
  valid?: (token: string) => boolean
  socketError?: NodeJS.ErrnoException
  timeout?: number
} = {}) {
  const requests: string[] = []
  const sent: string[] = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      requests.push(`${req.method} ${req.headers.host}${req.url}`)
      sent.push(`${req.headers.host} ${req.headers.authorization ?? ''} ${body}`)
      if (answer(req, res, body)) return
      if (req.url === '/token')
        return json(res, { access_token: 'new', refresh_token: 'refresh-2', token_type: 'Bearer' })
      answerMcp(req, res, body, valid)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))))
  const { port } = server.address() as AddressInfo
  const dispatcher = () =>
    new Agent({
      connect: (_options, callback) => {
        if (socketError) return callback(socketError, null)
        const socket = netConnect(port, '127.0.0.1', () => callback(null, socket))
      },
    })
  const db = openDb(':memory:')
  cleanup.push(() => db.close())
  const refreshToken = `refresh-1-${++fixtures}`
  const store = { record: record ? JSON.stringify(record).replace('refresh-1', refreshToken) : '' }
  const manager = new McpConnectorService(
    new McpConnectorStorage(new Workspace(db, '/unused')),
    undefined,
    undefined,
    (connection, _session, signal) =>
      connectMcpConnectorHttp(
        connection,
        timeout ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : signal,
        {
          read: async () => {
            if (!store.record) throw new Error('Credential is absent')
            return store.record
          },
          write: async (_input, value) => {
            store.record = value
          },
        },
        dispatcher(),
      ),
  )
  cleanup.push(() => manager.close())
  const save = (headerSecretRefs: Record<string, string>): McpConnectorConnection =>
    manager.save({
      name: 'Atlassian',
      serviceAccountId: 'default',
      enabled: true,
      providers: ['codex'],
      scope: { projectIds: [], hostWide: true },
      transport: { type: 'http', url: 'https://mcp.example/mcp', headerSecretRefs },
    })
  const connection = save(record ? { 'mcp-oauth': 'reference' } : {})
  manager.saveAccount({ provider: 'codex', accountId: 'a', shareApprovals: false })
  const selection = { provider: 'codex' as const, accountId: 'a', projectId: null }
  const check = () => manager.check(connection.id, selection)
  return {
    manager,
    check,
    connection,
    requests,
    sent,
    refreshToken,
    tokens: () => (JSON.parse(store.record) as StoredOAuth).tokens,
    entry: () => manager.list().connections[0]!,
    session: () =>
      manager.gateway(
        'thread',
        { ...selection, hostId: manager.storage.hostId, role: 'interactive', externalToolsAllowed: true },
        async () => false,
      ),
  }
}

it('renews an expired sign-in by itself, on the authorization server’s own origin, and connects', async () => {
  const { check, entry, tokens, requests, sent } = await fixture()
  expect((await check()).tools.map((tool) => tool.name)).toEqual(['search'])
  expect(entry()).toMatchObject({ status: 'connected' })
  expect(entry().problem).toBeUndefined()
  expect(tokens()).toMatchObject({ access_token: 'new', refresh_token: 'refresh-2' })
  expect(requests).toContain('POST auth.example/token')
  // Neither access token ever goes to the authorization server, and nothing is registered in the background.
  expect(sent.filter((line) => line.startsWith('auth.example') && line.includes('Bearer'))).toEqual([])
  expect(requests).not.toContain('POST auth.example/register')
})

it('keeps the refresh token a service does not replace', async () => {
  const { check, tokens, refreshToken } = await fixture({
    answer: (req, res) => {
      if (req.url !== '/token') return
      json(res, { access_token: 'new', token_type: 'Bearer' })
      return true
    },
  })
  await check()
  expect(tokens()).toMatchObject({ access_token: 'new', refresh_token: refreshToken })
})

it('refreshes once for every session whose token ran out together, since a used refresh token is refused', async () => {
  const used = new Set<string>()
  let refreshes = 0
  const { connection, session, tokens } = await fixture({
    answer: (req, res, body) => {
      if (req.url !== '/token') return
      refreshes++
      const token = new URLSearchParams(body).get('refresh_token')!
      if (used.has(token)) json(res, { error: 'invalid_grant' }, 400)
      else {
        used.add(token)
        setTimeout(() => json(res, { access_token: 'new', refresh_token: 'refresh-2', token_type: 'Bearer' }), 20)
      }
      return true
    },
  })
  const sessions = [session(), session(), session()]
  cleanup.push(() => Promise.all(sessions.map((gateway) => gateway.close())))
  const found = await Promise.all(sessions.map((gateway) => gateway.inspect(connection.id)))
  expect(found.map(({ tools }) => tools.length)).toEqual([1, 1, 1])
  expect(refreshes).toBe(1)
  expect(tokens()?.refresh_token).toBe('refresh-2')
})

it('never sends a refresh token to an authorization server that did not issue it', async () => {
  const { check, entry, requests } = await fixture({
    record: {
      tokens: { ...expired.tokens!, issuer: 'https://elsewhere.example' } as StoredOAuth['tokens'],
      clientInformation: { client_id: 'ramu-client', issuer: 'https://auth.example' } as never,
    },
  })
  await expect(check()).rejects.toThrow('Sign in again')
  expect(entry().problem?.kind).toBe('sign-in-required')
  expect(requests).not.toContain('POST auth.example/token')
})

const systemError = (code: string) => Object.assign(new Error(SECRET), { code })
const at =
  (path: string, status: number, body: unknown = { message: SECRET }, headers = {}): Answer =>
  (req, res) => {
    if (req.url !== path) return
    json(res, body, status, headers)
    return true
  }

const failures: [string, Parameters<typeof fixture>[0], { kind: string; statusCode?: number }, string][] = [
  [
    'the refresh is refused',
    { answer: at('/token', 400, { error: 'invalid_grant', error_description: SECRET }) },
    { kind: 'sign-in-required', statusCode: 400 },
    'sign-in-required',
  ],
  [
    'the client registration is gone',
    { answer: at('/token', 401, { error: 'invalid_client' }) },
    { kind: 'sign-in-required', statusCode: 401 },
    'sign-in-required',
  ],
  [
    'the refresh is refused without an OAuth error',
    { answer: at('/token', 403) },
    { kind: 'sign-in-required', statusCode: 403 },
    'sign-in-required',
  ],
  [
    'the renewed token is refused too',
    { valid: () => false },
    { kind: 'sign-in-required', statusCode: 401 },
    'sign-in-required',
  ],
  [
    'there is no refresh token',
    { record: { ...expired, tokens: { access_token: 'old', token_type: 'Bearer' } } },
    { kind: 'sign-in-required' },
    'sign-in-required',
  ],
  ['nothing was ever signed in', { record: null }, { kind: 'sign-in-required', statusCode: 401 }, 'sign-in-required'],
  [
    'the service that renews sign-ins is down',
    { answer: at('/token', 503) },
    { kind: 'service-unavailable', statusCode: 503 },
    'failed',
  ],
  [
    'the account may not use it',
    { answer: at('/mcp', 403) },
    { kind: 'insufficient-permission', statusCode: 403 },
    'insufficient-permission',
  ],
  ['the address is not found', { answer: at('/mcp', 404) }, { kind: 'wrong-address', statusCode: 404 }, 'failed'],
  ['the address is gone', { answer: at('/mcp', 410) }, { kind: 'wrong-address', statusCode: 410 }, 'failed'],
  [
    'the address redirects',
    { answer: at('/mcp', 308, {}, { location: 'https://other.example/' }) },
    { kind: 'wrong-address', statusCode: 308 },
    'failed',
  ],
  ['the service fails', { answer: at('/mcp', 502) }, { kind: 'service-unavailable', statusCode: 502 }, 'failed'],
  ['the service is busy', { answer: at('/mcp', 429) }, { kind: 'service-unavailable', statusCode: 429 }, 'failed'],
  [
    'the service never answers',
    { answer: (req) => req.url === '/mcp', timeout: 150 },
    { kind: 'service-unavailable' },
    'failed',
  ],
  ['the name does not resolve', { socketError: systemError('ENOTFOUND') }, { kind: 'no-network' }, 'failed'],
  ['the network is unreachable', { socketError: systemError('ENETUNREACH') }, { kind: 'no-network' }, 'failed'],
  [
    'the connection is refused',
    { socketError: systemError('ECONNREFUSED') },
    { kind: 'service-unavailable' },
    'failed',
  ],
  [
    'the certificate is not trusted',
    { socketError: systemError('SELF_SIGNED_CERT_IN_CHAIN') },
    { kind: 'certificate' },
    'failed',
  ],
  [
    'a web page answers',
    {
      answer: (req, res) =>
        req.url === '/mcp' ? (res.writeHead(200, { 'content-type': 'text/html' }).end(SECRET), true) : false,
    },
    { kind: 'not-mcp', statusCode: 200 },
    'failed',
  ],
  ['other JSON answers', { answer: at('/mcp', 200) }, { kind: 'not-mcp', statusCode: 200 }, 'failed'],
]
it.each(failures)('says why when %s, with nothing the service said', async (_name, setup, problem, status) => {
  const { check, entry } = await fixture(setup)
  const error = await check().then(
    () => null,
    (reason: Error) => reason,
  )
  const found = entry()
  expect({ status: found.status, problem: found.problem }).toEqual({ status, problem })
  // An app that predates problem kinds still gets a sentence, from the error and the list alike.
  expect(error?.message).toBe(found.reason)
  const log = logged.mock.calls.flat().join('\n')
  expect(log).toContain(`failed during check: ${problem.kind}`)
  if (problem.statusCode) expect(log).toContain(`HTTP ${problem.statusCode}`)
  for (const text of [error?.message, JSON.stringify(found), log]) {
    expect(text).not.toContain(SECRET)
    expect(text).not.toContain('refresh-1')
  }
})

it('tells a private answer to a public name from a name that does not resolve', async () => {
  const failure = (resolve: () => Promise<unknown>) =>
    new Promise((settle) => mcpConnectorLookup(false, resolve as never)('mcp.example', { all: true }, settle))
  expect(await failure(async () => [{ address: '10.0.0.1', family: 4 }])).toMatchObject({ kind: 'private-address' })
  expect(await failure(() => Promise.reject(systemError('ENOTFOUND')))).toMatchObject({ code: 'ENOTFOUND' })
})

it('shows what an agent’s own session found, and clears it once the server answers again', async () => {
  let down = true
  const { connection, session, entry } = await fixture({
    answer: (req, res) => {
      if (!down || req.url !== '/mcp') return
      json(res, {}, 503)
      return true
    },
  })
  const gateway = session()
  cleanup.push(() => gateway.close())
  await expect(gateway.inspect(connection.id)).rejects.toThrow('down')
  expect(entry()).toMatchObject({ status: 'failed', problem: { kind: 'service-unavailable', statusCode: 503 } })
  down = false
  await gateway.inspect(connection.id)
  expect(entry()).toMatchObject({ status: 'not-connected' })
  expect(entry().problem).toBeUndefined()
})

it('starts a new session after the service ended the old one, instead of failing until the chat ends', async () => {
  let ended = false
  const { connection, session } = await fixture({
    answer: (req, res, body) => {
      if (!ended || !body.includes('tools/list')) return
      ended = false
      json(res, {}, 404)
      return true
    },
  })
  const gateway = session()
  cleanup.push(() => gateway.close())
  await gateway.inspect(connection.id)
  ended = true
  await expect(gateway.inspect(connection.id)).rejects.toThrow('did not answer in time')
  expect((await gateway.inspect(connection.id)).tools).toHaveLength(1)
})

it('says nothing about a server when the session was closed while connecting', async () => {
  const { connection, session, entry } = await fixture({ answer: (req) => req.url === '/mcp' })
  const gateway = session()
  const pending = gateway.inspect(connection.id).catch(() => {})
  await new Promise((resolve) => setTimeout(resolve, 30))
  await gateway.close()
  await pending
  expect(entry()).toMatchObject({ status: 'not-connected' })
})
