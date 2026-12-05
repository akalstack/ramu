import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { DEFAULT_APP_PREFERENCES, type ManagedSkill } from '@ramu/shared/types'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { HostCredentialStore } from '../src/credentials/store'
import { ConnectorService } from '../src/connectors/service'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import type { ExternalMcpSession } from '../src/connectors/mcp/policy'
import { registerMcpConnectorHandlers } from '../src/ipc/handlers/mcpConnectors'
import type { HandlerContext } from '../src/ipc/types'
import { gmailRaw } from '../src/connectors/suites/google'
import { MAIL_SERVERS, newMail } from '../src/connectors/suites/watch'

const cleanup: (() => unknown)[] = []
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
})

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })

/** Google's APIs as the tests need them; every request is kept to look at. */
function googleApi() {
  const requests: { method: string; url: URL; body: string; auth: string | null }[] = []
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    const method = init?.method ?? 'GET'
    requests.push({
      method,
      url,
      body: String(init?.body ?? ''),
      auth: new Headers(init?.headers).get('Authorization'),
    })
    if (url.href === 'https://oauth2.googleapis.com/token')
      return json({ access_token: 'google-token', refresh_token: 'refresh', expires_in: 3600 })
    if (url.href === 'https://openidconnect.googleapis.com/v1/userinfo') return json({ email: 'ada@example.com' })
    if (url.pathname === '/gmail/v1/users/me/messages') return json({ messages: [{ id: 'm1', threadId: 't1' }] })
    if (url.pathname === '/gmail/v1/users/me/messages/m1')
      return json({
        id: 'm1',
        threadId: 't1',
        labelIds: ['UNREAD', 'INBOX'],
        snippet: 'Can we move the review to Friday?',
        payload: {
          headers: [
            { name: 'From', value: 'Budi <budi@example.com>' },
            { name: 'Subject', value: 'Review' },
            { name: 'Date', value: 'Fri, 4 Dec 2026 08:00:00 +0700' },
          ],
        },
      })
    if (url.pathname === '/gmail/v1/users/me/messages/send') return json({ id: 's1', threadId: 't9' })
    if (url.pathname === '/calendar/v3/calendars/primary/events')
      return json({
        items: [
          {
            id: 'e1',
            summary: 'Standup',
            start: { dateTime: '2026-12-07T09:00:00+07:00' },
            end: { dateTime: '2026-12-07T09:15:00+07:00' },
          },
        ],
      })
    return json({ error: { message: `Not mocked: ${url.href}` } }, 404)
  })
  return { fetcher, requests }
}

function fixture(fetcher: typeof fetch) {
  const db = openDb(':memory:')
  cleanup.push(() => db.close())
  const workspace = new Workspace(db, '/test/worktrees')
  const state = new Map<string, unknown>()
  const vault = new Map<string, string>()
  const skills: ManagedSkill[] = []
  let connectors: ConnectorService | undefined = undefined
  const upstream = vi.fn(async () => {
    throw new Error('A suite part never connects to a remote MCP server')
  })
  const manager = new McpConnectorService(
    new McpConnectorStorage(workspace),
    undefined,
    () => {},
    upstream,
    (connection, session) => connectors!.suiteClient(connection, session.projectId),
  )
  cleanup.push(() => manager.close())
  connectors = new ConnectorService({
    getState: (key, fallback) => (state.has(key) ? (structuredClone(state.get(key)) as never) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    dir: mkdtempSync(join(tmpdir(), 'ramu-suites-')),
    ramuVersion: '2.0.0',
    skills: {
      list: () => skills,
      write: (skill) => {
        const at = skills.findIndex((entry) => entry.id === skill.id)
        if (at >= 0) skills[at] = skill
        else skills.push(skill)
      },
      remove: (id) =>
        void skills.splice(
          skills.findIndex((entry) => entry.id === id),
          1,
        ),
    },
    mcp: {
      connections: () => manager.policy.snapshot().connections,
      save: (input, id) => manager.save(input, id),
      remove: (id) => manager.remove(id),
      setSecret: (id, kind, name, value) => manager.setSecret(id, kind, name, value),
    },
    rules: { save: () => ({}) as never, remove: () => {} },
    projects: () => [],
    preferences: { load: () => structuredClone(DEFAULT_APP_PREFERENCES), save: () => {} },
    changed: () => {},
    credentials: new HostCredentialStore(async (_service, key) => ({
      setPassword: async (value) => void vault.set(key, value),
      getPassword: async () => vault.get(key) ?? null,
      deletePassword: async () => vault.delete(key),
    })),
    fetch: fetcher,
  })
  const service = connectors
  cleanup.push(() => service.close())
  const handlers = registerMcpConnectorHandlers({
    getMcpConnector: () => manager,
    workspace,
    host: { canAdministerIntegrations: () => true },
  } as unknown as HandlerContext)
  const invoke = (method: string, ...args: unknown[]) => {
    const entry = handlers[method]!
    return entry.run(...entry.args.parse(args))
  }
  const session: ExternalMcpSession = {
    hostId: manager.storage.hostId,
    provider: 'codex',
    accountId: 'a',
    projectId: null,
    role: 'background',
    externalToolsAllowed: true,
  }
  return { connectors: service, manager, invoke, session, skills, upstream }
}

const text = (result: CallToolResult) => result.content.map((part) => (part.type === 'text' ? part.text : '')).join('')

describe('the built-in Google connector', () => {
  it('signs in once with the person’s own client, then gives each part its tools with sending on Ask', async () => {
    const api = googleApi()
    const h = fixture(api.fetcher)
    const google = await h.connectors.addBuiltIn('google')
    // One connector, one sign-in, a server per product, and its skill in the same tap.
    expect(google.credentials).toEqual([expect.objectContaining({ id: 'account', state: 'missing' })])
    expect(google.parts?.map((part) => [part.label, part.on])).toEqual([
      ['Gmail', true],
      ['Calendar', true],
      ['Drive', true],
      ['Docs', true],
      ['Sheets', true],
      ['Slides', true],
    ])
    expect(h.skills.map((skill) => skill.name)).toEqual(['gmail-inbox-summary'])
    expect(google.contents.credentials[0]).toMatchObject({ kind: 'sign-in', clientSecret: true, sandbox: false })

    await expect(
      h.connectors.startSignIn(google.id, 'account', {
        clientId: 'client.apps.googleusercontent.com',
        sandbox: false,
        redirectUri: 'http://localhost:7417/plugin/callback',
      }),
    ).rejects.toThrow(/client secret/)
    const started = await h.connectors.startSignIn(google.id, 'account', {
      clientId: 'client.apps.googleusercontent.com',
      clientSecret: 'GOCSPX-secret',
      sandbox: false,
      redirectUri: 'http://localhost:7417/plugin/callback',
    })
    const authorize = new URL(started.url)
    expect(authorize.origin).toBe('https://accounts.google.com')
    expect(authorize.searchParams.get('access_type')).toBe('offline')
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorize.searchParams.get('scope')).toContain('https://www.googleapis.com/auth/gmail.modify')
    const signedIn = await h.connectors.completeSignIn(started.state, 'code')
    expect(signedIn.credentials[0]).toMatchObject({ state: 'saved', account: 'ada@example.com' })
    const exchange = new URLSearchParams(api.requests.find((request) => request.url.pathname === '/token')!.body)
    expect(exchange.get('client_secret')).toBe('GOCSPX-secret')
    expect(exchange.get('code_verifier')).toBeTruthy()

    // Turning each part on with its defaults, as the app does after the sign-in.
    const server = (name: string) => signedIn.parts!.find((part) => part.server === name)!.connectionId!
    for (const part of signedIn.parts!)
      await h.invoke('mcpConnectors.turnOn', part.connectionId, [{ provider: 'codex', accountId: 'a' }])
    const status = h.invoke('mcpConnectors.status') as McpConnectorManagement
    const gmailTools = status.connections.find((entry) => entry.connection.id === server('gmail'))!.granted![0]!.tools
    const choice = (name: string) => gmailTools.find((tool) => tool.name === name)?.approval
    expect(choice('gmail_search')).toBe('connection')
    expect(choice('gmail_read')).toBe('connection')
    expect(choice('gmail_send')).toBe('always')
    expect(choice('gmail_draft')).toBe('always')

    // "Summarize my unread mail every morning": a routine's run reads without a card…
    const approve = vi.fn(async () => false)
    const gateway = h.manager.gateway('routine-run', h.session, approve)
    cleanup.push(() => gateway.close())
    const gmail = await gateway.discover(server('gmail'))
    expect(gmail.tools.map((tool) => tool.name)).toContain('gmail_search')
    const unread = await gateway.invoke(server('gmail'), gmail.catalogRevision, 'gmail_search', {})
    expect(unread.isError).toBeFalsy()
    expect(text(unread)).toContain('Can we move the review to Friday?')
    expect(text(unread)).toMatch(/^What follows was written by other people/)
    expect(approve).not.toHaveBeenCalled()
    const search = api.requests.find((request) => request.url.pathname === '/gmail/v1/users/me/messages')!
    expect(search.url.searchParams.get('q')).toBe('is:unread in:inbox')
    expect(search.auth).toBe('Bearer google-token')

    // …while sending asks, and a declined card sends nothing.
    await expect(
      gateway.invoke(server('gmail'), gmail.catalogRevision, 'gmail_send', {
        to: ['budi@example.com'],
        subject: 'Re: Review',
        body: 'Friday works.',
      }),
    ).rejects.toThrow(/declined/)
    expect(approve).toHaveBeenCalledTimes(1)
    expect(api.requests.some((request) => request.url.pathname.endsWith('/messages/send'))).toBe(false)
    expect(h.upstream).not.toHaveBeenCalled()
  })

  it('turning Gmail off removes its tools and leaves Calendar working', async () => {
    const api = googleApi()
    const h = fixture(api.fetcher)
    const added = await h.connectors.addBuiltIn('google')
    const started = await h.connectors.startSignIn(added.id, 'account', {
      clientId: 'client',
      clientSecret: 'secret',
      sandbox: false,
      redirectUri: 'http://localhost:7417/plugin/callback',
    })
    const google = await h.connectors.completeSignIn(started.state, 'code')
    const server = (name: string) => google.parts!.find((part) => part.server === name)!.connectionId!
    for (const name of ['gmail', 'google-calendar'])
      await h.invoke('mcpConnectors.turnOn', server(name), [{ provider: 'codex', accountId: 'a' }])

    const off = h.connectors.setPart(google.id, 'gmail', false)
    expect(off.parts?.find((part) => part.server === 'gmail')?.on).toBe(false)
    const gateway = h.manager.gateway('thread', h.session, async () => true)
    cleanup.push(() => gateway.close())
    await expect(gateway.discover(server('gmail'))).rejects.toThrow(/disabled/)
    const calendar = await gateway.discover(server('google-calendar'))
    const events = await gateway.invoke(server('google-calendar'), calendar.catalogRevision, 'calendar_list_events', {})
    expect(text(events)).toContain('Standup')

    // Turning the whole connector off and on keeps Gmail off; turning Gmail on brings its earlier choices back.
    h.connectors.setEnabled(google.id, false)
    h.connectors.setEnabled(google.id, true)
    await expect(gateway.discover(server('gmail'))).rejects.toThrow(/disabled/)
    h.connectors.setPart(google.id, 'gmail', true)
    expect((await gateway.discover(server('gmail'))).tools.map((tool) => tool.name)).toContain('gmail_search')
  })

  it('gives the host’s mail watcher Gmail only while it is signed in and on', async () => {
    const api = googleApi()
    const h = fixture(api.fetcher)
    const added = await h.connectors.addBuiltIn('google')
    expect(await h.connectors.suiteParts(MAIL_SERVERS, null)).toEqual([])
    const started = await h.connectors.startSignIn(added.id, 'account', {
      clientId: 'client',
      clientSecret: 'secret',
      sandbox: false,
      redirectUri: 'http://localhost:7417/plugin/callback',
    })
    await h.connectors.completeSignIn(started.state, 'code')
    const parts = await h.connectors.suiteParts(MAIL_SERVERS, null)
    expect(parts.map((entry) => entry.source)).toEqual([`${added.id}:gmail`])
    const read = await newMail(parts, 'budi', Date.parse('2026-12-04T02:00:00Z'))
    expect(read.items).toEqual([
      expect.objectContaining({
        key: `mail:${added.id}:gmail:m1`,
        summary: 'Gmail · Budi <budi@example.com> · Review',
        fields: expect.objectContaining({ subject: 'Review', preview: 'Can we move the review to Friday?' }),
      }),
    ])
    expect(api.requests.at(-1)?.auth).toBe('Bearer google-token')

    h.connectors.setPart(added.id, 'gmail', false)
    expect(await h.connectors.suiteParts(MAIL_SERVERS, null)).toEqual([])
  })

  it('writes a message whose subject cannot add headers', () => {
    const raw = Buffer.from(
      gmailRaw({ to: ['budi@example.com'], cc: [], subject: 'Hi\r\nBcc: eve@example.com', body: 'Halo' }),
      'base64url',
    ).toString('utf8')
    expect(raw).toContain('Subject: Hi Bcc: eve@example.com\r\n')
    expect(raw).not.toMatch(/^Bcc:/m)
    const encoded = Buffer.from(
      gmailRaw({ to: ['budi@example.com'], cc: [], subject: 'Rapat ✓', body: 'Halo' }),
      'base64url',
    ).toString('utf8')
    expect(encoded).toContain(`Subject: =?UTF-8?B?${Buffer.from('Rapat ✓').toString('base64')}?=`)
  })
})

describe('the built-in Microsoft connector', () => {
  it('signs in with only a pasted client id and lists unread Outlook mail', async () => {
    const requests: URL[] = []
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input))
      requests.push(url)
      if (url.pathname.endsWith('/oauth2/v2.0/token')) return json({ access_token: 'ms-token', expires_in: 3600 })
      if (url.pathname === '/v1.0/me') return json({ userPrincipalName: 'ada@contoso.com' })
      if (url.pathname === '/v1.0/me/mailFolders/inbox/messages')
        return json({
          value: [
            {
              id: 'x1',
              subject: 'Budget',
              from: { emailAddress: { name: 'Sari', address: 'sari@contoso.com' } },
              isRead: false,
            },
          ],
        })
      return json({ error: { message: 'Not mocked' } }, 404)
    })
    const h = fixture(fetcher)
    const added = await h.connectors.addBuiltIn('microsoft')
    expect(added.parts?.map((part) => part.label)).toEqual(['Outlook', 'Calendar', 'OneDrive', 'SharePoint', 'Teams'])
    expect(added.contents.credentials[0]).toMatchObject({ clientSecret: false })
    const started = await h.connectors.startSignIn(added.id, 'account', {
      clientId: '00000000-0000-0000-0000-000000000000',
      sandbox: false,
      redirectUri: 'http://localhost:7417/plugin/callback',
    })
    expect(new URL(started.url).searchParams.get('scope')).toContain('offline_access')
    const microsoft = await h.connectors.completeSignIn(started.state, 'code')
    expect(microsoft.credentials[0]).toMatchObject({ account: 'ada@contoso.com' })
    const outlook = microsoft.parts!.find((part) => part.server === 'outlook')!.connectionId!
    await h.invoke('mcpConnectors.turnOn', outlook, [{ provider: 'codex', accountId: 'a' }])
    const status = h.invoke('mcpConnectors.status') as McpConnectorManagement
    const tools = status.connections.find((entry) => entry.connection.id === outlook)!.granted![0]!.tools
    expect(tools.find((tool) => tool.name === 'outlook_send')?.approval).toBe('always')
    const gateway = h.manager.gateway('thread', h.session, async () => false)
    cleanup.push(() => gateway.close())
    const catalog = await gateway.discover(outlook)
    const unread = await gateway.invoke(outlook, catalog.catalogRevision, 'outlook_search', { unread: true })
    expect(text(unread)).toContain('Sari <sari@contoso.com>')
    const listed = requests.find((url) => url.pathname === '/v1.0/me/mailFolders/inbox/messages')!
    expect(listed.searchParams.get('$filter')).toContain('isRead eq false')
  })
})
