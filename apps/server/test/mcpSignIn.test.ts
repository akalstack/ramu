import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { McpConnectorConnection, McpConnectorManagement } from '@ramu/shared/mcp'
import type { HandlerContext } from '../src/ipc/types'

// A server that answers anyone with one tool and an account with two, and the sign-in its metadata names.
const upstream = vi.hoisted(() => ({
  challenge: false,
  authorized: [] as string[],
  fetch: null as unknown,
  schemes: {} as Record<string, { inMeta?: boolean; scopes: string[] }>,
  refuse: false,
}))
vi.mock('../src/connectors/mcp/http', () => ({
  connectMcpConnectorHttp: vi.fn(),
  mcpConnectorHttpFetch: () => ({ fetch: upstream.fetch, close: async () => {} }),
}))
const { HostCredentialStore } = await import('../src/credentials/store')
const { McpConnectorService } = await import('../src/connectors/mcp/service')
const { McpConnectorStorage } = await import('../src/connectors/mcp/storage')
const { openDb } = await import('../src/db')
const { registerMcpConnectorHandlers } = await import('../src/ipc/handlers/mcpConnectors')
const { Workspace } = await import('../src/workspace/workspace')

const LOGIN = { provider: 'codex' as const, accountId: 'a' }
const json = (value: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } })
const cleanup: (() => unknown)[] = []
beforeEach(() => {
  upstream.challenge = false
  upstream.schemes = {}
  upstream.refuse = false
  upstream.fetch = async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input)
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource'))
      return json({
        resource: 'https://docs.example.test/mcp',
        authorization_servers: ['https://auth.example.test'],
        scopes_supported: ['read', 'write', 'admin'],
      })
    if (url.pathname.startsWith('/.well-known/'))
      return json({
        issuer: 'https://auth.example.test',
        authorization_endpoint: 'https://auth.example.test/authorize',
        token_endpoint: 'https://auth.example.test/token',
        registration_endpoint: 'https://auth.example.test/register',
        response_types_supported: ['code'],
        code_challenge_methods_supported: ['S256'],
      })
    if (url.pathname === '/register') return json({ ...JSON.parse(String(init?.body)), client_id: 'client' }, 201)
    if (url.pathname === '/token') return json({ access_token: 'fake', token_type: 'Bearer', expires_in: 3600 })
    return upstream.challenge
      ? json({}, 401, { 'www-authenticate': 'Bearer scope="read"' })
      : json({ jsonrpc: '2.0', id: 1, result: {} })
  }
})
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

async function fixture() {
  const db = openDb(':memory:')
  cleanup.push(() => db.close())
  const workspace = new Workspace(db, '/test/worktrees')
  const values = new Map<string, string>()
  const credentials = new HostCredentialStore(async (_service, key) => ({
    setPassword: async (value) => void values.set(key, value),
    getPassword: async () => values.get(key) ?? null,
    deletePassword: async () => values.delete(key),
  }))
  const service = new McpConnectorService(
    new McpConnectorStorage(workspace),
    credentials,
    undefined,
    async (connection) => {
      const signedIn = Object.keys((connection.transport as { headerSecretRefs: object }).headerSecretRefs).length > 0
      const server = new Server({ name: 'fake', version: '1' }, { capabilities: { tools: {} } })
      server.setRequestHandler(ListToolsRequestSchema, () => ({
        tools: ['search', ...Object.keys(upstream.schemes), ...(signedIn ? ['mine'] : [])].map((name) => {
          const { scopes, inMeta } = upstream.schemes[name] ?? {}
          const said = { securitySchemes: scopes ? [{ type: 'oauth2', scopes }] : [{ type: 'noauth' }] }
          return { name, inputSchema: { type: 'object' }, ...(inMeta ? { _meta: said } : said) }
        }),
      }))
      server.setRequestHandler(CallToolRequestSchema, ({ params }) =>
        upstream.refuse && params.name !== 'search'
          ? {
              content: [{ type: 'text', text: 'secret-words' }],
              isError: true,
              _meta: { 'mcp/www_authenticate': ['Bearer error="insufficient_scope", scope="posts:write"'] },
            }
          : { content: [{ type: 'text', text: `${params.name} done` }] },
      )
      const client = new Client({ name: 'test', version: '1' })
      const [left, right] = InMemoryTransport.createLinkedPair()
      await Promise.all([server.connect(left), client.connect(right)])
      return client
    },
  )
  cleanup.push(() => service.close())
  const handlers = registerMcpConnectorHandlers({
    getMcpConnector: () => service,
    workspace,
    host: { canAdministerIntegrations: () => true },
  } as unknown as HandlerContext)
  const invoke = async <T = unknown>(method: string, ...args: unknown[]) => {
    const entry = handlers[`mcpConnectors.${method}`]!
    return (await entry.run(...entry.args.parse(args))) as T
  }
  const { id } = await invoke<McpConnectorConnection>('save', {
    name: 'Docs',
    serviceAccountId: 'owner',
    enabled: true,
    providers: ['codex'],
    scope: { hostWide: true, projectIds: [] },
    transport: { type: 'http', url: 'https://docs.example.test/mcp', headerSecretRefs: {} },
  })
  const entry = async () => (await invoke<McpConnectorManagement>('status')).connections[0]!
  const signIn = async () => {
    const { url } = await invoke<{ url: string }>('signIn', id)
    const page = new URL(url)
    const back = `${page.searchParams.get('redirect_uri')}?code=c&state=${page.searchParams.get('state')}`
    return { page, finish: () => invoke<boolean>('completeSignIn', id, back) }
  }
  return { id, invoke, entry, signIn, service }
}

it('offers the sign-in of a server that answers without one, until it is used', async () => {
  const { id, invoke, entry, signIn } = await fixture()
  expect((await entry()).offersSignIn).toBeUndefined()
  await invoke('turnOn', id, [LOGIN])
  await expect.poll(async () => (await entry()).offersSignIn).toBe(true)
  await (await signIn()).finish()
  expect((await entry()).offersSignIn).toBeUndefined()
})

it('says while a sign-in is open, and keeps the choices with the account’s own tools added', async () => {
  const { id, invoke, entry, signIn } = await fixture()
  await invoke('turnOn', id, [LOGIN], { search: 'allow' })
  const { finish } = await signIn()
  expect((await entry()).signingIn).toBe(true)
  expect(await finish()).toBe(true)
  expect(await entry()).toMatchObject({ signingIn: false, granted: [{ tools: [{ name: 'search' }] }] })
  await invoke('turnOn', id, [LOGIN])
  expect((await entry()).granted![0]!.tools).toEqual([
    { name: 'mine', approval: 'always' },
    { name: 'search', approval: 'connection' },
  ])
  expect((await entry()).changes).toBeUndefined()

  await invoke('signIn', id)
  await invoke('cancelSignIn', id)
  expect(await entry()).toMatchObject({ signingIn: false, problem: { signIn: 'cancelled' } })
})

it('asks for the scope the server names, not for every one it has', async () => {
  const { signIn } = await fixture()
  upstream.challenge = true
  expect((await signIn()).page.searchParams.get('scope')).toBe('read')
})

it('asks an open server only for the access of the tools that are on', async () => {
  upstream.schemes = {
    post: { scopes: ['posts:write'] },
    advertise: { scopes: ['ads:read', 'ads:write'], inMeta: true },
  }
  const { id, invoke, signIn } = await fixture()
  const asked = async () => (await signIn()).page.searchParams.get('scope')
  // Before any is on, what they all need; never what only the metadata lists.
  expect(await asked()).toBe('posts:write ads:read ads:write')
  await invoke('turnOn', id, [LOGIN], { advertise: 'off' })
  expect(await asked()).toBe('posts:write')
})

it('keeps a server on when one of its tools asks for a sign-in, and says so until there is one', async () => {
  upstream.schemes = { post: { scopes: ['posts:write'] } }
  upstream.refuse = true
  const { id, invoke, entry, signIn, service } = await fixture()
  await invoke('turnOn', id, [LOGIN])
  const gateway = service.gateway(
    'thread',
    { hostId: service.storage.hostId, ...LOGIN, projectId: null, role: 'interactive', externalToolsAllowed: true },
    async () => true,
  )
  cleanup.push(() => gateway.close())
  const refused = await gateway.invoke(id, 'post', {}).catch((error: Error) => error.message)
  expect(refused).toMatch(/sign-in.*Customize → MCP servers/)
  expect(refused).not.toContain('secret-words')
  const open = { status: 'insufficient-permission', problem: { moreAccess: true } }
  expect(await entry()).toMatchObject(open)
  expect(await gateway.invoke(id, 'search', {})).toMatchObject({ content: [{ text: 'search done' }] })
  // Reading the tools again, as opening its details does, leaves it said.
  await invoke('check', id, { ...LOGIN, projectId: null })
  expect(await entry()).toMatchObject({ ...open, toolCount: 2 })
  await (await signIn()).finish()
  expect((await entry()).problem).toBeUndefined()
})
