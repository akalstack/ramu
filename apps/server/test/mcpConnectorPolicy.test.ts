import { afterEach, describe, expect, it } from 'vitest'
import type { McpConnectorConnection, McpConnectorPolicyState } from '@ramu/shared/mcp'
import type { McpLoginChoice } from '@ramu/shared/mcpUse'
import {
  McpConnectorPolicy,
  mcpConnectorCatalogRevision,
  setPersonServers,
  type ExternalMcpSession,
} from '../src/connectors/mcp/policy'

const input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'> = {
  name: 'Issue tracker',
  serviceAccountId: 'service-alice',
  enabled: true,
  scope: { projectIds: ['project-a'], hostWide: false },
  providers: ['claude-code', 'codex'],
  transport: { type: 'http', url: 'https://mcp.example.test/mcp', headerSecretRefs: {} },
}
const session: ExternalMcpSession = {
  hostId: 'host-a',
  provider: 'claude-code',
  accountId: 'account-a',
  projectId: 'project-a',
  role: 'interactive',
  externalToolsAllowed: true,
}
const catalog = mcpConnectorCatalogRevision([{ name: 'read_issue', inputSchema: { type: 'object' } }])

const tool = (name: string) => ({ name, inputSchema: { type: 'object' as const } })

function setup() {
  let saved: McpConnectorPolicyState | undefined
  let fail = false
  const storage = {
    load: () => saved,
    save: (value: McpConnectorPolicyState) => {
      if (fail) throw new Error('Storage locked')
      saved = structuredClone(value)
    },
  }
  const policy = new McpConnectorPolicy('host-a', storage)
  const connection = policy.saveConnection(input)
  const approve = (accountId = 'account-a', provider = session.provider) =>
    policy.approve({
      connectionId: connection.id,
      revision: policy.snapshot().connections.find((entry) => entry.id === connection.id)!.revision,
      catalogRevision: catalog,
      provider,
      accountId,
      scope: input.scope,
      tools: [
        { name: 'read_issue', action: 'read', approval: 'connection' },
        { name: 'update_issue', action: 'write', approval: 'always' },
      ],
    })
  const addAccount = (accountId: string, shareApprovals = true, provider = session.provider) =>
    policy.saveAccount({ provider, accountId, shareApprovals })
  const access = (accountId = 'account-a', changes: Partial<ExternalMcpSession> = {}) =>
    policy.access({ ...session, accountId, ...changes }, connection.id, catalog).status
  return {
    policy,
    connection,
    approve,
    addAccount,
    access,
    storage,
    fail: () => {
      fail = true
    },
  }
}

describe('MCP connector account consent', () => {
  it('shares existing and new approvals in both directions and survives restart', () => {
    const { policy, connection, addAccount, approve, access, storage } = setup()
    addAccount('account-a')
    approve()
    addAccount('account-b')
    expect(access('account-b')).toBe('approved')
    const original = policy.snapshot().grants[0]!
    policy.revoke(original.id)
    approve('account-b')
    expect(access('account-a')).toBe('approved')
    expect(access('account-b')).toBe('approved')
    // Saving setup again and reordering accounts must not discard or transfer approvals.
    addAccount('account-b')
    addAccount('account-a')
    const restarted = new McpConnectorPolicy('host-a', storage)
    for (const accountId of ['account-a', 'account-b'])
      expect(restarted.authorize({ ...session, accountId }, connection.id, catalog, tool('read_issue'))).toMatchObject({
        alwaysAllowed: true,
        action: 'read',
      })
  })

  it('does not infer consent from an account login, similar name or account on another provider', () => {
    const { addAccount, approve, access } = setup()
    addAccount('account-a')
    approve()
    expect(access('account-a-copy')).toBe('approval-needed')
    addAccount('account-b', false)
    expect(access('account-b')).toBe('approval-needed')
    addAccount('account-a', true, 'codex')
    expect(access('account-a', { provider: 'codex' })).toBe('approval-needed')
  })

  it('sharing opt-in covers existing private approvals but opt-out revokes future shared access', () => {
    const { addAccount, approve, access } = setup()
    addAccount('account-a', false)
    addAccount('account-b')
    approve()
    expect(access()).toBe('approved')
    expect(access('account-b')).toBe('approval-needed')
    addAccount('account-a')
    expect(access('account-b')).toBe('approved')
    addAccount('account-a', false)
    expect(access()).toBe('approval-needed')
    expect(access('account-b')).toBe('approved')
    approve('account-b')
    expect(access()).toBe('approval-needed')
  })

  it('removes accounts immediately without changing the other participating identity', () => {
    const { policy, addAccount, approve, access } = setup()
    addAccount('account-a')
    addAccount('account-b')
    approve()
    policy.removeAccount('claude-code', 'account-b')
    expect(access('account-b')).toBe('approval-needed')
    expect(access()).toBe('approved')
    // A removed login cannot recover trust merely by being recreated without consent.
    addAccount('account-b', false)
    expect(access('account-b')).toBe('approval-needed')
  })
})

describe('MCP connector authorization boundary', () => {
  it.each([
    { hostId: 'host-b' },
    { projectId: 'project-b' },
    { projectId: null },
    { role: 'restricted' as const },
    { role: 'background' as const, externalToolsAllowed: false },
    { externalToolsAllowed: false },
    { connectionIds: [] },
    { connectionIds: ['forged'] },
  ])('rejects a scope escalation %j at discovery and dispatch', (changes) => {
    const { policy, connection, addAccount, approve, access } = setup()
    addAccount('account-a')
    approve()
    expect(access('account-a', changes)).toBe('disabled')
    expect(() => policy.authorize({ ...session, ...changes }, connection.id, catalog, tool('read_issue'))).toThrow()
  })

  it('keeps write and per-call review policy regardless of wrapper name or tool hints', () => {
    const { policy, connection, addAccount, approve } = setup()
    addAccount('account-a')
    approve()
    expect(policy.authorize(session, connection.id, catalog, tool('update_issue'))).toMatchObject({
      action: 'write',
      alwaysAllowed: false,
    })
    for (const name of ['mcp__ramu__read_issue', 'tool_invoke', 'unknown', 'read_issue;update_issue'])
      expect(() => policy.authorize(session, connection.id, catalog, tool(name))).toThrow('outside approved')
    expect(() => policy.authorize(session, 'forged', catalog, tool('read_issue'))).toThrow('Unknown')
    expect(policy.access(session, connection.id).status).toBe('not-checked')
  })

  it('cannot broaden an approval to other projects or host-wide access', () => {
    const { policy, connection, addAccount, approve } = setup()
    addAccount('account-a')
    const existing = approve()
    const { id: _id, accountIds: _accounts, shared: _shared, ...reviewed } = existing
    for (const scope of [
      { projectIds: ['project-b'], hostWide: false },
      { projectIds: [], hostWide: true },
    ])
      expect(() => policy.approve({ ...reviewed, accountId: 'account-a', scope })).toThrow('broaden')
    expect(() => policy.approve({ ...reviewed, accountId: 'unknown' })).toThrow('Unknown')
    expect(() => policy.approve({ ...reviewed, accountId: 'account-a', revision: 'stale' })).toThrow('changed')
    expect(policy.snapshot().grants).toHaveLength(1)
    expect(connection.scope).toEqual(input.scope)
  })

  it('host-wide availability still requires explicit host-wide approval for no-project threads', () => {
    const { policy, connection, addAccount, approve, access } = setup()
    policy.saveConnection({ ...input, scope: { projectIds: [], hostWide: true } }, connection.id)
    addAccount('account-a')
    const approved = approve()
    expect(access('account-a', { projectId: null })).toBe('approval-needed')
    const { id: _id, accountIds: _accounts, shared: _shared, ...reviewed } = approved
    policy.approve({ ...reviewed, accountId: 'account-a', scope: { projectIds: [], hostWide: true } })
    expect(access('account-a', { projectId: null })).toBe('approved')
  })

  it('never weakens required approval when grants overlap', () => {
    const { policy, connection, addAccount, approve } = setup()
    addAccount('account-a')
    const approved = approve()
    const { id: _id, accountIds: _accounts, shared: _shared, ...reviewed } = approved
    policy.approve({
      ...reviewed,
      accountId: 'account-a',
      tools: [{ name: 'update_issue', action: 'read', approval: 'connection' }],
    })
    expect(policy.authorize(session, connection.id, catalog, tool('update_issue'))).toMatchObject({
      action: 'write',
      alwaysAllowed: false,
    })
  })
})

describe('one choice for every tool of a server', () => {
  const tools = (policy: McpConnectorPolicy) =>
    policy.snapshot().grants.map((grant) => grant.tools.map((tool) => [tool.name, tool.approval]))
  const mixed = [
    ['read_issue', 'connection'],
    ['update_issue', 'always'],
  ]

  it('replaces mixed choices in every login, leaves what is off off, and undoes to what each had', () => {
    const { policy, connection, addAccount, approve, storage } = setup()
    addAccount('account-a', false)
    addAccount('account-b', false)
    addAccount('account-c', false, 'codex')
    approve()
    approve('account-b')
    approve('account-c', 'codex')
    const before = policy.setApprovals([connection.id], 'allow')
    const allowed = mixed.map(([name]) => [name, 'connection'])
    expect(tools(policy)).toEqual([allowed, allowed, allowed])
    expect(tools(new McpConnectorPolicy('host-a', storage))).toEqual([allowed, allowed, allowed])
    // A tool with no approval is off, whatever the choice for all.
    expect(() => policy.authorize(session, connection.id, catalog, tool('delete_issue'))).toThrow('outside approved')
    policy.restoreApprovals(before)
    expect(tools(policy)).toEqual([mixed, mixed, mixed])
  })

  it('leaves other servers alone and restores nothing onto an approval made since', () => {
    const { policy, connection, addAccount, approve } = setup()
    addAccount('account-a')
    approve()
    expect(policy.setApprovals(['another'], 'allow')).toEqual([])
    expect(tools(policy)).toEqual([mixed])
    const before = policy.setApprovals([connection.id], 'ask')
    policy.revoke(policy.snapshot().grants[0]!.id)
    approve()
    policy.setApprovals([connection.id], 'allow')
    policy.restoreApprovals(before)
    expect(tools(policy)[0]!.every(([, approval]) => approval === 'connection')).toBe(true)
  })

  it('always allows one tool, or all that are on, from a card', () => {
    const { policy, connection, addAccount, approve } = setup()
    addAccount('account-a')
    approve()
    policy.allowTools(connection.id, 'update_issue')
    expect(policy.authorize(session, connection.id, catalog, tool('update_issue'))).toMatchObject({
      alwaysAllowed: true,
    })
    policy.setApprovals([connection.id], 'ask')
    policy.allowTools(connection.id)
    expect(policy.authorize(session, connection.id, catalog, tool('read_issue'))).toMatchObject({ alwaysAllowed: true })
  })
})

describe('MCP connector revision and persistence safety', () => {
  it.each<Partial<Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>>>([
    { serviceAccountId: 'service-bob' },
    { transport: { type: 'http' as const, url: 'https://other.example.test/mcp', headerSecretRefs: {} } },
    {
      transport: { type: 'stdio' as const, command: '/bin/issues', args: [], cwd: '/tmp', envSecretRefs: {} },
    },
  ])('ends approvals when it becomes another server or account %j', (change) => {
    const { policy, connection, addAccount, approve, access } = setup()
    addAccount('account-a')
    approve()
    const changed = policy.saveConnection({ ...input, ...change }, connection.id)
    expect(changed.revision).not.toBe(connection.revision)
    expect(access()).toBe('approval-needed')
    expect(policy.snapshot().grants).toEqual([])
    expect(policy.mustTurnOnAgain(connection.id)).toBe(true)
  })

  it.each<Partial<Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>>>([
    { scope: { projectIds: ['project-a', 'project-b'], hostWide: false } },
    { providers: ['claude-code'] as McpConnectorConnection['providers'] },
    {
      transport: {
        type: 'http' as const,
        url: 'https://mcp.example.test/mcp',
        headerSecretRefs: { Authorization: 'new-secret-id' },
      },
    },
  ])('keeps the tool choices of the same server at the same address %j', (change) => {
    const { policy, connection, addAccount, approve, access } = setup()
    addAccount('account-a')
    approve()
    const changed = policy.saveConnection({ ...input, ...change }, connection.id)
    expect(changed.revision).not.toBe(connection.revision)
    expect(access()).toBe('approved')
    expect(policy.mustTurnOnAgain(connection.id)).toBe(false)
  })

  it('rename and disable preserve stable identity but disabled calls fail immediately', () => {
    const { policy, connection, addAccount, approve, access } = setup()
    addAccount('account-a')
    approve()
    expect(policy.saveConnection({ ...input, name: 'Renamed' }, connection.id).revision).toBe(connection.revision)
    expect(access()).toBe('approved')
    const impersonator = policy.saveConnection(input)
    expect(policy.access(session, impersonator.id, catalog).status).toBe('approval-needed')
    policy.saveConnection({ ...input, enabled: false }, connection.id)
    expect(access()).toBe('disabled')
    policy.saveConnection(input, connection.id)
    expect(access()).toBe('approved')
    policy.removeConnection(connection.id)
    expect(() => policy.authorize(session, connection.id, catalog, tool('read_issue'))).toThrow('Unknown')
    expect(policy.snapshot().grants).toEqual([])
  })

  it('fails closed on corrupt, cross-host and duplicate persisted state', () => {
    const { policy } = setup()
    const state = policy.snapshot()
    for (const value of [
      { unexpected: true },
      { ...state, connections: [{ ...state.connections[0], hostId: 'host-b' }] },
      { ...state, connections: [...state.connections, ...state.connections] },
    ])
      expect(() => new McpConnectorPolicy('host-a', { load: () => value, save: () => {} })).toThrow()
  })

  it('keeps live approvals unchanged when durable storage fails and returns detached snapshots', () => {
    const { policy, connection, addAccount, approve, access, fail } = setup()
    addAccount('account-a')
    approve()
    const before = policy.snapshot()
    before.connections[0]!.scope.projectIds.push('other')
    before.grants[0]!.accountIds.push('forged')
    expect(access('forged')).toBe('approval-needed')
    expect(access('account-a', { projectId: 'other' })).toBe('disabled')
    fail()
    expect(() => policy.removeConnection(connection.id)).toThrow('Storage locked')
    expect(access()).toBe('approved')
  })

  it('requires safe reference-only configuration and does not accept inline credentials', () => {
    const { policy } = setup()
    for (const url of [
      'http://mcp.example.test',
      'https://user:password@example.test',
      'https://example.test?token=x',
      'https://example.test#secret',
    ])
      expect(() =>
        policy.saveConnection({ ...input, transport: { type: 'http', url, headerSecretRefs: {} } }),
      ).toThrow()
    expect(() =>
      policy.saveConnection({
        ...input,
        transport: { ...input.transport, headers: { Authorization: 'secret' } },
      } as never),
    ).toThrow()
    expect(() =>
      policy.saveConnection({
        ...input,
        transport: { type: 'stdio', command: 'npx untrusted', args: [], cwd: '/workspace', envSecretRefs: {} },
      }),
    ).toThrow()
    expect(() => policy.saveConnection(input, 'unknown')).toThrow('Unknown')
  })

  it('catalog revisions change for schema changes but not object key order', () => {
    expect(mcpConnectorCatalogRevision({ name: 'read', schema: { type: 'object', required: ['id'] } })).toBe(
      mcpConnectorCatalogRevision({ schema: { required: ['id'], type: 'object' }, name: 'read' }),
    )
    expect(mcpConnectorCatalogRevision({ name: 'read', schema: { type: 'string' } })).not.toBe(
      mcpConnectorCatalogRevision({ name: 'read', schema: { type: 'number' } }),
    )
  })
})

describe('MCP connector chat app scope', () => {
  afterEach(() => setPersonServers(() => []))
  const WHATSAPP = 'whatsapp-1'
  const chatThread = (owner: boolean, id = WHATSAPP): Partial<ExternalMcpSession> => ({
    projectId: null,
    chatApp: { id, owner },
  })
  function chatOnly(others = false) {
    const context = setup()
    context.addAccount('account-a')
    const scope = { projectIds: [], hostWide: false, channels: [{ id: WHATSAPP, others }] }
    context.policy.setScope(context.connection.id, scope)
    // Turning on gives each login the server's scope at that moment, as the desktop's Turn on does.
    context.policy.approve({
      connectionId: context.connection.id,
      revision: context.connection.revision,
      catalogRevision: catalog,
      provider: session.provider,
      accountId: 'account-a',
      scope,
      tools: [{ name: 'turn_on_light', action: 'write', approval: 'connection' }],
    })
    return context
  }

  it('gives a chat-app-only server to that app owner’s thread and to no coding thread', () => {
    const { access } = chatOnly()
    expect(access('account-a', chatThread(true))).toBe('approved')
    expect(access('account-a')).toBe('disabled')
    expect(access('account-a', { projectId: null })).toBe('disabled')
    expect(access('account-a', chatThread(true, 'telegram-1'))).toBe('disabled')
  })

  it('refuses a Can ask sender’s thread unless the owner picked the server for them, and enforces it at dispatch', () => {
    const { policy, connection, access } = chatOnly()
    expect(access('account-a', chatThread(false))).toBe('disabled')
    expect(() =>
      policy.authorize({ ...session, ...chatThread(false) }, connection.id, catalog, tool('turn_on_light')),
    ).toThrow('outside this session scope')
    setPersonServers(() => [{ id: connection.id, use: 'ask', careful: true, tools: {} }])
    expect(access('account-a', chatThread(false))).toBe('approved')
    expect(
      policy.authorize({ ...session, ...chatThread(false) }, connection.id, catalog, tool('turn_on_light')),
    ).toMatchObject({ action: 'write' })
  })

  it('keeps a host-wide server from someone other than the owner, whatever the chat app was set to', () => {
    const { policy, connection, addAccount, access } = setup()
    addAccount('account-a')
    policy.setScope(connection.id, { projectIds: [], hostWide: true })
    policy.approve({
      connectionId: connection.id,
      revision: connection.revision,
      catalogRevision: catalog,
      provider: session.provider,
      accountId: 'account-a',
      scope: { projectIds: [], hostWide: true },
      tools: [{ name: 'read_issue', action: 'read', approval: 'connection' }],
    })
    expect(access('account-a', chatThread(true))).toBe('approved')
    expect(access('account-a', chatThread(false))).toBe('disabled')
    policy.setScope(connection.id, { projectIds: [], hostWide: true, channels: [{ id: WHATSAPP, others: true }] })
    expect(access('account-a', chatThread(false))).toBe('disabled')
  })

  it('changes where a server is used without a new revision, carrying the approvals for its whole scope', () => {
    const { policy, connection, addAccount, approve, access } = setup()
    addAccount('account-a')
    approve()
    const moved = policy.setScope(connection.id, {
      projectIds: ['project-a'],
      hostWide: false,
      channels: [{ id: WHATSAPP, others: false }],
    })
    expect(moved.revision).toBe(connection.revision)
    expect(access('account-a')).toBe('approved')
    expect(access('account-a', chatThread(true))).toBe('approved')
    policy.setScope(connection.id, { projectIds: [], hostWide: false, channels: [{ id: WHATSAPP, others: false }] })
    expect(access('account-a')).toBe('disabled')
    expect(access('account-a', chatThread(true))).toBe('approved')
    expect(() =>
      policy.setScope(connection.id, {
        projectIds: [],
        hostWide: false,
        channels: [
          { id: WHATSAPP, others: false },
          { id: WHATSAPP, others: true },
        ],
      }),
    ).toThrow()
  })

  it('loads policy saved before chat apps had servers and reads it as before', () => {
    const { connection, storage, addAccount, approve } = setup()
    addAccount('account-a')
    approve()
    const saved = storage.load()!
    expect(saved.connections[0]!.scope).toEqual({ projectIds: ['project-a'], hostWide: false })
    const restarted = new McpConnectorPolicy('host-a', storage)
    expect(restarted.access({ ...session }, connection.id, catalog).status).toBe('approved')
    expect(restarted.access({ ...session, ...chatThread(true) }, connection.id, catalog).status).toBe('disabled')
  })
})

describe('which logins use a server', () => {
  const place = input.scope
  const use = (logins?: McpLoginChoice, providers = input.providers) => ({
    providers,
    scope: place,
    ...(logins ? { logins } : {}),
  })

  it.each(['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'] as const)(
    'gives a %s session the server only on a chosen login',
    (provider) => {
      const { policy, connection, addAccount, approve, access } = setup()
      policy.setUse(connection.id, use(undefined, ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity']))
      for (const accountId of ['account-a', 'account-b']) {
        addAccount(accountId, false, provider)
        approve(accountId, provider)
      }
      expect(access('account-b', { provider })).toBe('approved')
      policy.setUse(connection.id, use({ [provider]: ['account-a'] }, [provider]))
      expect(access('account-a', { provider })).toBe('approved')
      // The thread that changes to a login left out loses it, and so does one started there.
      expect(access('account-b', { provider })).not.toBe('approved')
    },
  )

  it('never carries an approval to a login chosen later, one shared between logins included', () => {
    const { policy, connection, addAccount, approve, access } = setup()
    policy.setUse(connection.id, use({ 'claude-code': ['account-a'] }))
    addAccount('account-a')
    addAccount('account-b')
    approve()
    expect(policy.snapshot().grants[0]!.accountIds).toEqual(['account-a'])
    policy.setUse(connection.id, use())
    expect(access('account-a')).toBe('approved')
    expect(access('account-b')).toBe('approval-needed')
  })

  it('reaches a login added later under all logins, which still has to be turned on', () => {
    const { connection, policy, addAccount, access } = setup()
    policy.setUse(connection.id, use())
    addAccount('new', false)
    expect(access('new')).toBe('approval-needed')
    policy.setUse(connection.id, use({ 'claude-code': ['account-a'] }))
    expect(access('new')).toBe('disabled')
  })

  it('drops a removed login and turns the server off rather than widening it', () => {
    const { policy, connection } = setup()
    const current = () => policy.snapshot().connections[0]!
    policy.setUse(connection.id, use({ 'claude-code': ['account-a', 'account-b'] }, ['claude-code']))
    expect(policy.keepLogins(() => ['account-b'])).toBe(true)
    expect(current()).toMatchObject({ enabled: true, logins: { 'claude-code': ['account-b'] } })
    expect(policy.keepLogins(() => ['other'])).toBe(true)
    expect(current()).toMatchObject({ enabled: false, logins: { 'claude-code': [] } })
    expect(() => policy.saveConnection({ ...input, providers: ['claude-code'] }, connection.id)).toThrow(
      'Choose who uses this server',
    )
  })

  it('keeps the choice when an older app saves the server without it', () => {
    const { policy, connection } = setup()
    policy.setUse(connection.id, use({ codex: ['account-a'] }))
    const saved = policy.saveConnection({ ...input, name: 'Renamed' }, connection.id)
    expect(saved).toMatchObject({ name: 'Renamed', logins: { codex: ['account-a'] }, revision: connection.revision })
  })
})
