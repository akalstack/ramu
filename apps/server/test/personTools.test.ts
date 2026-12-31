import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js'
import type { ThreadChatApp } from '@ramu/shared/mcp'
import type { PersonServer } from '@ramu/shared/personTools'
import type { AgentEvent, PermissionScope } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { UserRequests, type UserRequestsHost } from '../src/agent/userRequests'
import { adoptSharedServers, askOwnerAboutCall } from '../src/connectors/channels/ownerCalls'
import type { ChannelHost } from '../src/connectors/channels/chatBridge'
import { ChannelService } from '../src/connectors/channels/service'
import type { ChannelTransport, OutgoingOptions } from '../src/connectors/channels/transport'
import { setPersonServers } from '../src/connectors/mcp/policy'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { ExternalSessionTools, type ExternalSessionSource } from '../src/connectors/mcp/sessionTools'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import { HostCredentialStore } from '../src/credentials/store'
import { Workspace } from '../src/workspace/workspace'

// A made-up house: one broad tool, a reading, one the server marks destructive, and one that wants a person each time.
const TOOLS: Tool[] = [
  { name: 'turn_on', inputSchema: { type: 'object' } },
  { name: 'read_state', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
  { name: 'open_garage', inputSchema: { type: 'object' } },
  { name: 'erase_history', inputSchema: { type: 'object' }, annotations: { destructiveHint: true } },
  { name: 'pay', inputSchema: { type: 'object' }, _meta: { 'anthropic/requiresUserInteraction': true } },
]
const OWNER = { id: '500', name: 'Owner' }
const SARI = { id: '600', name: 'Sari' }
const BUDI = { id: '700', name: 'Budi' }

let db: Db
const cleanup: (() => unknown)[] = []
beforeEach(() => {
  db = openDb(':memory:')
  cleanup.push(() => db.close())
})
afterEach(async () => {
  setPersonServers(() => [])
  for (const close of cleanup.splice(0).reverse()) await close()
})

async function house({ always = false, waitMs = 60_000 } = {}) {
  let listed = TOOLS
  const calls: { name: string; args: unknown }[] = []
  let hold: Promise<void> | null = null
  const service = new McpConnectorService(
    new McpConnectorStorage(new Workspace(db, '/test/trees')),
    undefined,
    () => {},
    async () => {
      const server = new Server({ name: 'house', version: '1' }, { capabilities: { tools: {} } })
      server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listed }))
      server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
        calls.push({ name: params.name, args: params.arguments })
        await hold
        return { content: [{ type: 'text', text: 'done' }] }
      })
      const [ours, theirs] = InMemoryTransport.createLinkedPair()
      const client = new Client({ name: 'test', version: '1' })
      await Promise.all([server.connect(theirs), client.connect(ours)])
      return client
    },
  )
  cleanup.push(() => service.close())
  const connection = service.save({
    name: 'House',
    serviceAccountId: 'home',
    enabled: true,
    providers: ['claude-code'],
    scope: { hostWide: true, projectIds: [] },
    transport: { type: 'http', url: 'https://house.test/mcp', headerSecretRefs: {} },
  })
  service.saveAccount({ provider: 'claude-code', accountId: 'default', shareApprovals: true })
  const inspection = await service.check(connection.id, {
    provider: 'claude-code',
    accountId: 'default',
    projectId: null,
  })
  service.approve({
    connectionId: connection.id,
    revision: inspection.revision,
    catalogRevision: inspection.catalogRevision,
    provider: 'claude-code',
    accountId: 'default',
    scope: connection.scope,
    tools: TOOLS.map((tool) => ({
      name: tool.name,
      action: 'write' as const,
      approval: always ? ('connection' as const) : ('always' as const),
    })),
  })

  const events: AgentEvent[] = []
  let state = 'running'
  let asking = ''
  const requests = new UserRequests(
    {
      get: () => ({
        id: 'session',
        taskId: 'task',
        provider: 'claude-code',
        cwd: '/',
        state,
        settings: { access: 'full' },
      }),
      record: (id: string, event: AgentEvent) => {
        events.push(event)
        if (event.kind === 'permission-request') asking = id
      },
      setState: (_id: string, next: string) => (state = next),
      requestEvents: () => events,
      shutdown: () => false,
      live: new Map(),
      runners: new Map(),
      launchSettings: () => ({ asyncQuestions: true }),
    } as unknown as UserRequestsHost,
    db,
  )
  const card = () => events.findLast((event) => event.kind === 'permission-request')!
  /** The owner's answer on the latest card, or on an earlier one. */
  const reply = (allow: boolean, scope?: PermissionScope, requestId = (card() as Card).requestId) =>
    requests.replyPermission(asking, requestId, allow, undefined, scope)
  const cards = () => events.filter((event) => event.kind === 'permission-request').length

  const sent: { to: string; text: string; options?: OutgoingOptions }[] = []
  const edits: string[] = []
  const transport = {
    connect: async () => ({ id: '99', name: '@bot' }),
    listen: (_on: unknown, signal: AbortSignal) =>
      new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve())),
    send: async (to: string, text: string, options?: OutgoingOptions) =>
      String(sent.push({ to, text, ...(options ? { options } : {}) })),
    edit: async (_to: string, _id: string, text: string) => void edits.push(text),
    mark: async () => {},
  } as unknown as ChannelTransport
  const saved = new Map<string, unknown>()
  const secrets = new Map<string, string>()
  const said: Record<string, { name: string; wrote: string }> = {}
  const channels = new ChannelService(
    {
      answerCall: (sessionId, requestId, answer) =>
        requests.replyPermission(
          sessionId,
          requestId,
          answer !== 'no',
          undefined,
          answer === 'always' ? 'user' : 'once',
        ),
      spentUsd: () => 0,
      conversationThreads: () => [],
      conversationThread: async () => 'owner-thread',
      needsOwner: () => {},
      resolved: () => {},
      releaseConversations: () => {},
    } as Partial<ChannelHost> as ChannelHost,
    (key, fallback) => (saved.has(key) ? structuredClone(saved.get(key)) : fallback) as typeof fallback,
    (key, value) => void saved.set(key, value),
    () => transport,
    () => void tools.peopleChanged(),
    () => 'en',
    new HostCredentialStore(async (_service, key) => ({
      setPassword: async (value: string) => void secrets.set(key, value),
      getPassword: async () => secrets.get(key) ?? null,
      deletePassword: async () => secrets.delete(key),
    })),
  )
  cleanup.push(() => channels.stop())
  setPersonServers((chatApp) => channels.serversFor(chatApp))
  const tools: ExternalSessionTools = new ExternalSessionTools(
    () => service,
    async () => {
      throw new Error('The owner’s own card must never answer for someone else.')
    },
    async () => true,
    undefined,
    // Full access, to show that the owner's own mode says nothing about someone else.
    () => 'full',
    (call) =>
      askOwnerAboutCall(
        {
          requestPermission: (...args) => requests.requestPermission(...args),
          askerSaid: (sessionId) => said[sessionId] ?? null,
          channels,
        },
        call,
        waitMs,
      ),
  )
  cleanup.push(() => tools.close())

  const link = async (kind: 'telegram' | 'discord') => {
    const channel = await channels.add(kind, kind === 'telegram' ? '123456:token-value' : 'discord-token-value')
    await vi.waitFor(() => expect(channels.list().find((entry) => entry.id === channel.id)!.state).toBe('connected'))
    return channel
  }
  const telegram = await link('telegram')
  await channels.receive(telegram.id, {
    kind: 'message',
    message: {
      id: '1',
      conversation: { id: OWNER.id, kind: 'direct', name: OWNER.name },
      sender: OWNER,
      text: `/start ${telegram.linkCode}`,
      at: Date.now(),
      mentionsBot: false,
    },
  })
  channels.update(telegram.id, { canAsk: [SARI, BUDI] })
  sent.length = 0
  const personOf = (accountId: string) =>
    channels.peopleList().people.find((person) => person.accounts.some((account) => account.id === accountId))!
  /** What the thread of a message by `sender` can do. Only the writer counts, so nothing else is part of it. */
  const thread = (sender: string | undefined, channelId = telegram.id): ExternalSessionSource => {
    const chatApp: ThreadChatApp = { id: channelId, owner: false, ...(sender ? { sender } : {}) }
    const sessionId = `session-${sender}-${channelId}`
    said[sessionId] = { name: sender === SARI.id ? SARI.name : BUDI.name, wrote: 'the kitchen is dark' }
    return {
      sessionId,
      hostId: service.storage.hostId,
      provider: 'claude-code',
      accountId: 'default',
      projectId: null,
      role: 'interactive',
      externalToolsAllowed: true,
      chatApp,
    }
  }
  const call = async (source: ExternalSessionSource, tool: string, args: Record<string, unknown> = {}) => {
    const found = (await tools.list(source)).find((entry) => entry.tool.name === tool)
    if (!found) throw new Error('not offered')
    return await tools.invokeByName(source, found.name, args)
  }
  const give = (accountId: string, use: PersonServer['use'], more: { careful?: boolean } = {}) => {
    const person = personOf(accountId)
    channels.updatePerson(person.id, { access: 'use-tools' })
    channels.changePersonServer(person.id, connection.id, { use, ...more })
    return person.id
  }
  return {
    service,
    connection,
    channels,
    tools,
    telegram,
    link,
    calls,
    cards,
    card,
    events,
    reply,
    sent,
    edits,
    saved,
    personOf,
    thread,
    call,
    give,
    owner: { ...thread(undefined), sessionId: 'owner', chatApp: { id: telegram.id, owner: true } },
    relist: (next: Tool[]) => (listed = next),
    hold: (until: Promise<void> | null) => (hold = until),
  }
}

type Card = Extract<AgentEvent, { kind: 'permission-request' }>
const answers = (options?: OutgoingOptions) => options?.choices?.map((choice) => choice.label)

describe('what a person who can ask may use', () => {
  it('is nothing until the owner picks a server for them, however the server is shared or always allowed', async () => {
    const at = await house({ always: true })
    expect(await at.tools.list(at.thread(SARI.id))).toEqual([])
    at.channels.updatePerson(at.personOf(SARI.id).id, { access: 'use-tools' })
    expect(await at.tools.list(at.thread(SARI.id))).toEqual([])
    at.give(SARI.id, 'ask')
    expect(await at.tools.list(at.thread(SARI.id))).toHaveLength(TOOLS.length)
    // Someone else in the same chat app, a stranger, and a thread that does not say who writes to it.
    for (const sender of [BUDI.id, '999', undefined]) {
      expect(await at.tools.list(at.thread(sender))).toEqual([])
      const name = (await at.tools.list(at.thread(SARI.id)))[0]!.name
      await expect(at.tools.invokeByName(at.thread(sender), name, {})).rejects.toThrow('Unknown or unapproved')
    }
    expect(at.calls).toEqual([])
  })

  it('asks the owner first, with who asked, their words and the call, whatever the owner always allows', async () => {
    const at = await house({ always: true })
    at.give(SARI.id, 'ask')
    const call = at.call(at.thread(SARI.id), 'turn_on', { area: 'kitchen', brightness: 80 })
    await vi.waitFor(() => expect(at.cards()).toBe(1))
    expect(at.calls).toEqual([])
    expect((at.card() as Card).asker).toEqual({
      name: 'Sari',
      wrote: 'the kitchen is dark',
      server: 'House',
      tool: 'turn_on',
      values: 'area: kitchen\nbrightness: 80',
    })
    await vi.waitFor(() => expect(at.sent).toHaveLength(1))
    expect(at.sent[0]).toMatchObject({ to: OWNER.id })
    expect(at.sent[0]!.text).toContain('Sari asks to use House: turn_on')
    expect(at.sent[0]!.text).toContain('area: kitchen')
    expect(at.sent[0]!.text).toContain('Sari wrote: “the kitchen is dark”')
    expect(answers(at.sent[0]!.options)).toEqual(['Allow once', 'Always for Sari', 'No'])
    at.reply(true)
    await call
    expect(at.calls).toHaveLength(1)
    await vi.waitFor(() => expect(at.edits.at(-1)).toContain('Dealt with'))
    // Once is once.
    void at.call(at.thread(SARI.id), 'turn_on', { area: 'kitchen' }).catch(() => {})
    await vi.waitFor(() => expect(at.cards()).toBe(2))
  })

  it('is answered from the owner’s direct messages, and by nobody else', async () => {
    const at = await house()
    at.give(SARI.id, 'ask')
    const call = at.call(at.thread(SARI.id), 'turn_on', { area: 'kitchen' })
    await vi.waitFor(() => expect(at.sent).toHaveLength(1))
    const [, always, no] = at.sent[0]!.options!.choices!
    const press = (sender: typeof SARI, data: string) =>
      at.channels.receive(at.telegram.id, {
        kind: 'choice',
        choice: { conversationId: OWNER.id, sender, data },
      } as Parameters<ChannelService['receive']>[1])
    await press(SARI, always!.data)
    expect(at.calls).toEqual([])
    await press(OWNER, always!.data)
    await call
    expect(at.calls).toHaveLength(1)
    // The answer is spent, and that tool now runs for Sari alone.
    await press(OWNER, no!.data)
    expect(at.sent.at(-1)!.text).toBe('That was already answered.')
    await at.call(at.thread(SARI.id), 'turn_on', { area: 'porch' })
    expect(at.calls).toHaveLength(2)
    at.give(BUDI.id, 'ask')
    const other = at.call(at.thread(BUDI.id), 'turn_on', { area: 'porch' })
    await vi.waitFor(() => expect(at.cards()).toBe(2))
    at.reply(false)
    await expect(other).rejects.toThrow('declined')
    expect(at.calls).toHaveLength(2)
  })

  it('keeps a person’s always apart from the owner’s own list', async () => {
    const at = await house()
    at.give(SARI.id, 'ask')
    const before = at.service.policy.snapshot().grants
    const call = at.call(at.thread(SARI.id), 'turn_on')
    await vi.waitFor(() => expect(at.cards()).toBe(1))
    at.reply(true, 'user')
    await call
    expect(at.service.policy.snapshot().grants).toEqual(before)
    expect(at.personOf(SARI.id).servers).toMatchObject([{ use: 'ask', tools: { turn_on: 'free' } }])
    // The owner's own always allow, chosen now, opens nothing for her.
    at.service.allowTools(at.connection.id)
    void at.call(at.thread(SARI.id), 'read_state').catch(() => {})
    await vi.waitFor(() => expect(at.cards()).toBe(2))
  })

  it('works without asking, except what the server marks and what guards a home', async () => {
    const at = await house()
    at.give(SARI.id, 'free')
    const sari = at.thread(SARI.id)
    await at.call(sari, 'turn_on', { area: 'kitchen' })
    await at.call(sari, 'read_state', { entity: 'light.outdoor' })
    expect(at.calls).toHaveLength(2)
    expect(at.cards()).toBe(0)
    const asks = async (tool: string, args: Record<string, unknown>, lasting: boolean) => {
      const count = at.cards()
      const call = at.call(sari, tool, args)
      await vi.waitFor(() => expect(at.cards()).toBe(count + 1))
      const card = at.card() as Card
      expect(!!card.approvalAlways).toBe(lasting)
      if (!lasting) expect(() => at.reply(true, 'user')).toThrow('once')
      at.reply(false)
      await expect(call).rejects.toThrow('declined')
    }
    await asks('erase_history', {}, false)
    await asks('pay', {}, false)
    await asks('open_garage', {}, true)
    await asks('turn_on', { entity_id: 'lock.front' }, false)
    await asks('turn_on', { target: { names: ['Pintu depan'] } }, false)
    expect(at.calls).toHaveLength(2)
  })

  it('lets the owner set one tool to ask, and take the home check away', async () => {
    const at = await house()
    const id = at.give(SARI.id, 'free', { careful: false })
    await at.call(at.thread(SARI.id), 'open_garage')
    expect(at.calls).toHaveLength(1)
    at.channels.changePersonServer(id, at.connection.id, { tool: { name: 'turn_on', use: 'ask' } })
    void at.call(at.thread(SARI.id), 'turn_on').catch(() => {})
    await vi.waitFor(() => expect(at.cards()).toBe(1))
    expect(at.calls).toHaveLength(1)
  })

  it('asks again for a tool the server changed since the owner turned it on', async () => {
    const at = await house()
    at.give(SARI.id, 'free')
    await at.call(at.thread(SARI.id), 'turn_on')
    at.relist(TOOLS.map((tool) => (tool.name === 'turn_on' ? { ...tool, description: 'Now opens everything' } : tool)))
    await at.tools.closeSession(at.thread(SARI.id).sessionId)
    void at.call(at.thread(SARI.id), 'turn_on').catch(() => {})
    await vi.waitFor(() => expect(at.cards()).toBe(1))
    expect((at.card() as Card).approvalAlways).toBeUndefined()
  })

  it('changes nothing for the owner’s own calls', async () => {
    const at = await house()
    at.give(SARI.id, 'ask')
    await at.call(at.owner, 'turn_on', { entity_id: 'lock.front' })
    expect(at.calls).toHaveLength(1)
    expect(at.cards()).toBe(0)
  })
})

describe('taking access back', () => {
  it.each([
    ['the server', (at: House, id: string) => at.channels.changePersonServer(id, at.connection.id, { use: null })],
    ['the level', (at: House, id: string) => at.channels.updatePerson(id, { access: 'can-ask' })],
    ['all access', (at: House, id: string) => at.channels.updatePerson(id, { access: 'none' })],
    ['the account in one app', (at: House) => at.channels.update(at.telegram.id, { canAsk: [BUDI] })],
    ['the person', (at: House, id: string) => at.channels.removePerson(id)],
  ])('ends a call that waits: %s', async (_name, take) => {
    const at = await house()
    const id = at.give(SARI.id, 'ask')
    const sari = at.thread(SARI.id)
    const call = at.call(sari, 'turn_on')
    const ended = expect(call).rejects.toThrow()
    await vi.waitFor(() => expect(at.cards()).toBe(1))
    const { requestId } = at.card() as Card
    take(at, id)
    await ended
    expect(() => at.reply(true, 'once', requestId)).toThrow('already closed')
    expect(at.calls).toEqual([])
    expect(await at.tools.list(sari)).toEqual([])
    // Letting them ask again starts with no tools.
    at.channels.update(at.telegram.id, { canAsk: [SARI, BUDI] })
    if (_name !== 'the server') expect(at.personOf(SARI.id).servers).toBeUndefined()
    expect(await at.tools.list(sari)).toEqual([])
  })

  it('leaves someone else’s waiting call alone', async () => {
    const at = await house()
    const id = at.give(SARI.id, 'ask')
    at.give(BUDI.id, 'ask')
    const call = at.call(at.thread(BUDI.id), 'turn_on')
    await vi.waitFor(() => expect(at.cards()).toBe(1))
    at.channels.updatePerson(id, { access: 'none' })
    at.reply(true)
    await call
    expect(at.calls).toHaveLength(1)
  })

  it('runs out when the owner does not answer, and says so', async () => {
    const at = await house({ waitMs: 30 })
    at.give(SARI.id, 'ask')
    await expect(at.call(at.thread(SARI.id), 'turn_on')).rejects.toThrow('did not answer in time')
    expect(at.events.at(-1)).toMatchObject({ kind: 'request-resolved', outcome: 'expired' })
    const [once] = at.sent[0]!.options!.choices!
    await at.channels.receive(at.telegram.id, {
      kind: 'choice',
      choice: { conversationId: OWNER.id, sender: OWNER, data: once!.data },
    } as Parameters<ChannelService['receive']>[1])
    expect(at.calls).toEqual([])
  })
})

describe('one person on several apps', () => {
  it('has the same tools on each account that may ask, and loses them on one taken out', async () => {
    const at = await house()
    const discord = await at.link('discord')
    const other = { id: '801', name: 'sari_d' }
    at.channels.update(discord.id, { canAsk: [other] })
    const id = at.give(SARI.id, 'free')
    expect(await at.tools.list(at.thread(other.id, discord.id))).toEqual([])
    at.channels.linkPeople(id, at.personOf(other.id).id)
    await at.call(at.thread(other.id, discord.id), 'turn_on')
    expect(at.calls).toHaveLength(1)
    // The same number in another app is another account.
    expect(await at.tools.list(at.thread(SARI.id, discord.id))).toEqual([])
    at.channels.unlinkAccount(id, discord.id, other.id)
    expect(await at.tools.list(at.thread(other.id, discord.id))).toEqual([])
    expect(await at.tools.list(at.thread(SARI.id))).toHaveLength(TOOLS.length)
  })

  it('keeps the stricter choice when two entries become one', async () => {
    const at = await house()
    const sari = at.give(SARI.id, 'free')
    at.channels.linkPeople(sari, at.give(BUDI.id, 'ask'))
    expect(at.personOf(BUDI.id).servers).toMatchObject([{ use: 'ask', careful: true }])
  })
})

describe('a server everyone in a chat app could use', () => {
  const shared = (at: House) => ({
    hostWide: false,
    projectIds: [],
    channels: [{ id: at.telegram.id, others: true }],
  })

  it('becomes Asks me first for those who may ask there now, once, and for nobody later', async () => {
    const at = await house({ always: true })
    const free = at.give(BUDI.id, 'free')
    at.service.setScope(at.connection.id, shared(at))
    adoptSharedServers(at.service, at.channels)
    expect(at.personOf(SARI.id).servers).toEqual([{ id: at.connection.id, use: 'ask', careful: true, tools: {} }])
    // What the owner chose for one person stays.
    expect(at.personOf(BUDI.id).servers).toMatchObject([{ use: 'free' }])
    expect(at.service.policy.snapshot().connections[0]!.scope.channels).toEqual([{ id: at.telegram.id, others: false }])
    at.channels.updatePerson(free, { access: 'can-ask' })
    at.channels.update(at.telegram.id, { canAsk: [SARI, BUDI, { id: '900', name: 'Newcomer' }] })
    adoptSharedServers(at.service, at.channels)
    expect(at.personOf('900').servers).toBeUndefined()
    expect(at.personOf(BUDI.id).servers).toBeUndefined()
    expect(at.personOf(OWNER.id).servers).toBeUndefined()
    // Still reachable for the owner, and hers waits for them.
    expect(await at.tools.list(at.owner)).toHaveLength(TOOLS.length)
    void at.call(at.thread(SARI.id), 'turn_on').catch(() => {})
    await vi.waitFor(() => expect(at.cards()).toBe(1))
  })
})

type House = Awaited<ReturnType<typeof house>>
