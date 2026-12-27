import { startCursor } from '@ramu/shared/listPages'
import { describe, expect, it, vi } from 'vitest'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import type { ManagedSkill } from '@ramu/shared/types'
import { ConnectorService } from '../src/connectors/service'
import { HostCredentialStore } from '../src/credentials/store'

function host(fetcher = vi.fn<typeof fetch>()) {
  const state = new Map<string, unknown>()
  const vault = new Map<string, string>()
  const skills: ManagedSkill[] = []
  const connections: McpConnectorConnection[] = []
  const secrets: { id: string; kind: string; name: string; value: string }[] = []
  const service = new ConnectorService({
    getState: (key, fallback) => (state.has(key) ? (structuredClone(state.get(key)) as never) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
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
      connections: () => connections,
      save: (input, id) => {
        const saved = { ...input, id: id ?? `c${connections.length + 1}`, hostId: 'h', revision: 'r' }
        const at = connections.findIndex((entry) => entry.id === saved.id)
        if (at >= 0) connections[at] = saved
        else connections.push(saved)
        return saved
      },
      remove: (id) =>
        void connections.splice(
          connections.findIndex((entry) => entry.id === id),
          1,
        ),
      setSecret: async (id, kind, name, value) => void secrets.push({ id, kind, name, value }),
      splitFor: (id, identity) => {
        const found = connections.find((entry) => entry.split?.base === id && entry.split.identityId === identity)
        if (found) return found
        const base = connections.find((entry) => entry.id === id)!
        const split = { ...base, id: `${id}@${identity}`, split: { base: id, identityId: identity } }
        connections.push(split)
        return split
      },
    },
    identityOf: (projectId) => (projectId === 'work-api' ? 'work' : projectId ? 'personal' : null),
    changed: () => {},
    credentials: new HostCredentialStore(async (_service, key) => ({
      setPassword: async (value) => void vault.set(key, value),
      getPassword: async () => vault.get(key) ?? null,
      deletePassword: async () => vault.delete(key),
    })),
    fetch: fetcher,
  })
  return { service, state, vault, skills, connections, secrets }
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })

/** Linear's GraphQL API: who the key belongs to, and one issue assigned to them. */
const linearApi = () =>
  vi.fn<typeof fetch>(async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { query: string }
    return json(
      body.query.includes('RamuIssues')
        ? {
            data: {
              viewer: { id: 'me' },
              issues: {
                nodes: [
                  {
                    identifier: 'ENG-1',
                    title: 'Faster builds',
                    url: 'https://linear.app/acme/issue/ENG-1',
                    updatedAt: '2026-12-01T00:00:00Z',
                    state: { name: 'Todo', type: 'unstarted' },
                    assignee: { id: 'me' },
                    team: { key: 'ENG', name: 'Engineering' },
                  },
                ],
              },
            },
          }
        : { data: { viewer: { name: 'Ada', email: 'ada@acme.test' } } },
    )
  })

describe('built-in Jira and Linear connectors', () => {
  it('are listed, and added once with their MCP server and waiting for their key', async () => {
    const h = host()
    expect(h.service.available().map((listing) => [listing.name, listing.added])).toEqual([
      ['jira', false],
      ['linear', false],
      ['google', false],
      ['microsoft', false],
    ])
    const linear = await h.service.add('linear')
    expect(linear.credentials).toEqual([
      expect.objectContaining({ id: 'token', label: 'Linear API key', state: 'missing' }),
    ])
    expect(h.connections).toEqual([
      expect.objectContaining({
        name: 'linear',
        serviceAccountId: `plugin-${linear.id}`,
        transport: expect.objectContaining({ url: 'https://mcp.linear.app/mcp' }),
      }),
    ])
    expect((await h.service.add('linear')).id).toBe(linear.id)
    expect(h.service.available().find((listing) => listing.name === 'linear')!.added).toBe(true)
    expect(h.service.ownerOf(h.connections[0]!.id)).toEqual({ id: linear.id, name: 'linear' })
    const jira = await h.service.add('jira')
    expect(jira.accounts).toEqual([expect.objectContaining({ server: 'atlassian', signedIn: false })])
    expect(jira.slots[0]!.fields.map((field) => [field.id, field.kind])).toEqual([
      ['site', 'url'],
      ['email', 'text'],
    ])
  })

  it('lists no issues until signed in, then reads them with the saved key', async () => {
    const h = host(linearApi())
    const linear = await h.service.add('linear')
    expect(h.service.issueSources()).toEqual([])
    await expect(h.service.trackerIssues('linear', startCursor('open'))).rejects.toThrow(/not signed in/)
    await expect(h.service.setCredential(linear.id, 'token', { token: 'not-a-key', fields: {} })).rejects.toThrow(
      /does not look like a Linear API key/,
    )
    const signed = await h.service.setCredential(linear.id, 'token', { token: 'lin_api_abc', fields: {} })
    expect(signed.credentials[0]).toEqual(expect.objectContaining({ state: 'saved', account: 'ada@acme.test' }))
    // The same key signs its MCP server in.
    expect(h.secrets).toContainEqual(
      expect.objectContaining({ kind: 'header', name: 'Authorization', value: 'Bearer lin_api_abc' }),
    )
    expect(h.service.issueSources()).toEqual([{ id: 'built-in:linear', label: 'Linear', tracker: 'linear' }])
    expect((await h.service.trackerIssues('linear', startCursor('open'))).issues).toEqual([
      expect.objectContaining({ id: 'https://linear.app/acme/issue/ENG-1', key: 'ENG-1', state: 'open' }),
    ])
    h.service.setEnabled(linear.id, false)
    expect(h.service.issueSources()).toEqual([])
  })

  it('takes a Jira site typed without https and checks the token before keeping it', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      String(input).startsWith('https://acme.atlassian.net/rest/api/3/myself')
        ? json({ accountId: 'acc-1', emailAddress: 'ada@acme.test' })
        : json({}, 404),
    )
    const h = host(fetcher)
    const jira = await h.service.add('jira')
    const signed = await h.service.setCredential(jira.id, 'token', {
      token: 'atl',
      fields: { site: 'acme.atlassian.net', email: 'ada@acme.test' },
    })
    expect(signed.credentials[0]).toEqual(expect.objectContaining({ state: 'saved', account: 'ada@acme.test' }))
    fetcher.mockImplementation(async () => json({}, 401))
    await expect(
      h.service.setCredential(jira.id, 'token', {
        token: 'wrong',
        fields: { site: 'acme.atlassian.net', email: 'a@b.c' },
      }),
    ).rejects.toThrow(/^Jira did not accept this key\. Check it/)
  })

  it('keeps a second key for one identity, given to its own account on the MCP server', async () => {
    const h = host(linearApi())
    const linear = await h.service.add('linear')
    await h.service.setCredential(linear.id, 'token', { token: 'lin_api_personal', fields: {} })
    const split = await h.service.setCredential(linear.id, 'token', { token: 'lin_api_work', fields: {} }, 'work')
    expect(split.credentials[0]!.identities).toEqual(['work'])
    const workAccount = h.connections.find((entry) => entry.split?.identityId === 'work')!
    expect(h.secrets.filter((entry) => entry.id === workAccount.id).map((entry) => entry.value)).toEqual([
      'Bearer lin_api_work',
    ])
    const back = await h.service.removeCredential(linear.id, 'token', 'work')
    expect(back.credentials[0]).toEqual(expect.objectContaining({ state: 'saved', identities: [] }))
  })

  it('Remove leaves no server, skill or key behind', async () => {
    const h = host(linearApi())
    const linear = await h.service.add('linear')
    await h.service.setCredential(linear.id, 'token', { token: 'lin_api_abc', fields: {} })
    expect(h.vault.size).toBe(1)
    await h.service.remove(linear.id)
    expect(h.service.list()).toEqual([])
    expect(h.connections).toEqual([])
    expect(h.vault.size).toBe(0)
  })
})

it('starts from a connector an older Ramu kept as a plugin, keeping its server, key and tool choices', async () => {
  const h = host(linearApi())
  h.connections.push({
    id: 'm1',
    hostId: 'h',
    revision: 'r',
    name: 'linear',
    serviceAccountId: 'plugin-c1',
    enabled: true,
    scope: { hostWide: true, projectIds: [] },
    providers: ['codex'],
    transport: { type: 'http', url: 'https://mcp.linear.app/mcp?old=1', headerSecretRefs: {} },
  })
  // As the 2.0 migration leaves it: the record, with the account its saved key belongs to.
  h.state.set('connectors:v1', {
    connectors: [
      {
        id: 'c1',
        name: 'linear',
        enabled: true,
        installedAt: 5,
        written: '',
        parts: { skills: [], mcp: { linear: 'm1' } },
        credentials: { token: { account: 'ada@acme.test', failed: null } },
      },
    ],
  })
  h.service.start()
  await vi.waitFor(() => expect(h.connections[0]!.transport).toMatchObject({ url: 'https://mcp.linear.app/mcp' }))
  expect(h.connections).toHaveLength(1)
  expect(h.connections[0]).toMatchObject({ id: 'm1', serviceAccountId: 'plugin-c1' })
  expect(h.service.list()[0]).toMatchObject({
    id: 'c1',
    credentials: [expect.objectContaining({ state: 'saved', account: 'ada@acme.test' })],
  })
  expect(h.service.trackerReady('linear')).toBe(true)
})
