import { describe, expect, it } from 'vitest'
import type { InstalledConnector } from '../src/builtInConnectors'
import { customizeNotes, customizeRows, type HostSetup } from '../src/customizeList'
import type { McpConnectorManagement } from '../src/mcp'
import type { InstalledPlugin } from '../src/plugins'
import type { PortableTool, WaitingTool } from '../src/toolSync'
import type { ManagedSkill } from '../src/types'

type McpEntry = McpConnectorManagement['connections'][number]
const t = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? key))
const nameOf = (id: string) => ({ mac: 'Mac mini', book: 'MacBook', studio: 'Studio' })[id] ?? id

const server = (name: string, url: string, extra: Partial<McpEntry> = {}, limitedTo?: string): McpEntry => ({
  connection: {
    id: `${name}-id`,
    hostId: 'any',
    name,
    serviceAccountId: 'default',
    revision: 'r1',
    enabled: true,
    providers: ['codex'],
    scope: limitedTo ? { hostWide: false, projectIds: [limitedTo] } : { hostWide: true, projectIds: [] },
    transport: { type: 'http', url, headerSecretRefs: { Authorization: 'secret-ref' } },
  },
  status: 'connected',
  checkedAt: 1,
  granted: [{ provider: 'codex', accountId: 'default', tools: [] }],
  ...extra,
})
/** The same server with no key of its own, so a refusal means signing in. */
const keyless = (entry: McpEntry): McpEntry => ({
  ...entry,
  connection: {
    ...entry.connection,
    transport: { type: 'http', url: 'https://docs.example/mcp/', headerSecretRefs: {} },
  },
})
const skill = (name: string, content: string, extra: Partial<ManagedSkill> = {}): ManagedSkill => ({
  id: `${name}-id`,
  projectId: null,
  name,
  description: `${name} skill`,
  content,
  status: 'active',
  pinned: false,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
  lastUsedAt: null,
  useCount: 0,
  sourceSessionId: '',
  sourceSeq: 0,
  changedBy: 'user',
  ...extra,
})
const portableServer = (name: string, url: string, remote?: string): PortableTool => ({
  kind: 'mcp',
  name,
  transport: { type: 'http', url, headers: [] },
  providers: [],
  tools: {},
  ...(remote ? { project: { remote, name: 'shop' } } : {}),
})
const sync = (portable: PortableTool[] = [], waiting: [PortableTool, WaitingTool['state']][] = []) => ({
  portable: Object.fromEntries(portable.map((tool) => [`${tool.kind}:${tool.name}`, tool])),
  waiting: waiting.map(([tool, state]) => ({
    key: `${tool.kind}:${tool.name}`,
    tool,
    from: 'Studio',
    receivedAt: 1,
    state,
  })),
})
const mcp = (hostId: string, connections: McpEntry[], rest: Partial<HostSetup> = {}): HostSetup => ({
  hostId,
  mcp: { connections },
  ...rest,
})
const where = (rows: ReturnType<typeof customizeRows>) =>
  rows.map((row) => [row.name, row.hosts.map((item) => item.hostId).join('+'), row.everywhere])

describe('one list over several hosts', () => {
  it('lists a server once when its name and address are the same, and says how the hosts differ', () => {
    const [row, ...others] = customizeRows(
      'mcp',
      [
        mcp('mac', [server('docs', 'https://docs.example/mcp', { status: 'disabled' })]),
        mcp('book', [keyless(server('docs', 'https://docs.example/mcp/', { status: 'sign-in-required' }))]),
        mcp('studio', [server('docs', 'https://docs.example/mcp')]),
      ],
      3,
      t,
    )
    expect(others).toEqual([])
    expect(row).toMatchObject({ everywhere: true, differs: [] })
    expect(row!.hosts.map(({ on, step }) => [on, step])).toEqual([
      [false, undefined],
      [false, 'sign-in'],
      [true, undefined],
    ])
    expect(customizeNotes(row!, nameOf, t)).toEqual(['Off on Mac mini', 'Sign in on MacBook'])
  })

  it('keeps two rows for one name at another address, each naming the host with the other', () => {
    const rows = customizeRows(
      'mcp',
      [
        mcp('mac', [server('docs', 'https://docs.example/mcp?team=a')]),
        mcp('book', [server('docs', 'https://docs.example/mcp?team=b')]),
      ],
      2,
      t,
    )
    expect(where(rows)).toEqual([
      ['docs', 'mac', false],
      ['docs', 'book', false],
    ])
    expect(rows.map((row) => row.differs)).toEqual([['book'], ['mac']])
  })

  it('asks for another key where a saved one stopped working', () => {
    const refused = server('docs', 'https://docs.example/mcp', { status: 'sign-in-required' })
    const [row] = customizeRows('mcp', [mcp('mac', [refused])], 1, t)
    expect(row!.hosts[0]).toMatchObject({ on: false, state: 'Needs a new key', step: 'add-key' })
  })

  it('says a state once when every host has the same one', () => {
    const off = server('docs', 'https://docs.example/mcp', { status: 'disabled' })
    const [row] = customizeRows('mcp', [mcp('mac', [off]), mcp('book', [off])], 2, t)
    expect(customizeNotes(row!, nameOf, t)).toEqual(['Off'])
  })

  it('never says all hosts while one is away or could not answer', () => {
    const docs = server('docs', 'https://docs.example/mcp')
    const both = [mcp('mac', [docs]), mcp('book', [docs])]
    expect(customizeRows('mcp', both, 3, t)[0]!.everywhere).toBe(false)
    expect(customizeRows('mcp', [...both, { hostId: 'studio' }], 3, t)[0]!.everywhere).toBe(false)
  })

  it('keeps the same server twice on one host as two rows', () => {
    const docs = server('docs', 'https://docs.example/mcp')
    const rows = customizeRows('mcp', [mcp('mac', [docs, docs]), mcp('book', [docs])], 2, t)
    expect(where(rows)).toEqual([
      ['docs', 'mac+book', true],
      ['docs', 'mac', false],
    ])
  })

  it('leaves out an identity’s own account on a server, which belongs to that server', () => {
    const docs = server('docs', 'https://docs.example/mcp')
    const own = { ...docs, connection: { ...docs.connection, split: { base: 'docs-id', identityId: 'work' } } }
    expect(customizeRows('mcp', [mcp('mac', [docs, own])], 1, t)).toHaveLength(1)
  })

  it('joins a repository’s server only with the same repository, never with one for every project', () => {
    const url = 'https://db.example/mcp'
    const limited = (project: string) => server('db', url, {}, project)
    const shop = sync([portableServer('db', url, 'git.example/shop')])
    const rows = customizeRows(
      'mcp',
      [
        mcp('mac', [limited('p1')], { sync: shop }),
        mcp('book', [limited('p9')], { sync: shop }),
        mcp('studio', [server('db', url)], { sync: sync([portableServer('db', url)]) }),
      ],
      3,
      t,
    )
    expect(rows.map((row) => [row.repository, row.hosts.map((item) => item.hostId).join('+')])).toEqual([
      ['shop', 'mac+book'],
      [undefined, 'studio'],
    ])
    // A host that cannot name the repository keeps its server to itself.
    expect(customizeRows('mcp', [mcp('mac', [limited('p1')]), mcp('book', [limited('p1')])], 2, t)).toHaveLength(2)
  })

  it('shows a tool another host sent as waiting for a review there', () => {
    const url = 'https://docs.example/mcp'
    const [row, ...others] = customizeRows(
      'mcp',
      [
        mcp('mac', [server('docs', url)], { sync: sync() }),
        mcp('book', [], { sync: sync([], [[portableServer('docs', url), 'new']]) }),
      ],
      2,
      t,
    )
    expect(others).toEqual([])
    expect(row!.hosts[1]).toEqual({ hostId: 'book', id: null, on: false, state: 'Review', step: 'review' })
    const removal = sync([], [[portableServer('docs', url), 'remove']])
    expect(customizeRows('mcp', [mcp('mac', [server('docs', url)], { sync: removal })], 1, t)[0]!.hosts).toEqual([
      { hostId: 'mac', id: 'docs-id', on: true, state: 'Review', step: 'review' },
    ])
  })

  it('compares skills by where they come from, or by what is written in them', () => {
    const installed = (source: string) =>
      skill('review', 'anything', {
        installation: { source, skill: 'review', cliVersion: '1', markdown: '', files: {} },
      })
    const script = { markdown: '', files: { 'scripts/run.sh': 'YQ==' } }
    const rows = customizeRows(
      'skill',
      [
        {
          hostId: 'mac',
          skills: [installed('team/skills'), skill('notes', 'Write short notes.'), skill('ship', 'Go')],
        },
        {
          hostId: 'book',
          skills: [
            installed('team/skills'),
            skill('notes', 'Write short notes.\n', { status: 'disabled' }),
            skill('ship', 'Go', { bundle: script }),
            skill('old', 'Gone', { status: 'archived' }),
          ],
        },
      ],
      2,
      t,
    )
    expect(where(rows)).toEqual([
      ['notes', 'mac+book', true],
      ['review', 'mac+book', true],
      ['ship', 'mac', false],
      ['ship', 'book', false],
    ])
    expect(customizeNotes(rows[0]!, nameOf, t)).toEqual(['Off on MacBook'])
  })

  it('lists connectors and plugins once, with what each host still needs', () => {
    const jira = (state: 'saved' | 'missing', enabled = true) =>
      ({
        id: `jira-${state}`,
        name: 'jira',
        label: 'Jira',
        description: 'Issues',
        enabled,
        credentials: [{ id: 'key', label: 'Key', state, account: null, identities: [] }],
        accounts: [],
      }) as unknown as InstalledConnector
    const plugin = (location: string, enabled: boolean) =>
      ({ id: 'p', name: 'lint', description: '', enabled, source: { location } }) as unknown as InstalledPlugin
    const hosts: HostSetup[] = [
      { hostId: 'mac', connectors: [jira('saved')], plugins: [plugin('team/lint', true)] },
      { hostId: 'book', connectors: [jira('missing')], plugins: [plugin('team/lint', false)] },
    ]
    const [connector] = customizeRows('connector', hosts, 2, t)
    expect(connector).toMatchObject({ title: 'Jira', everywhere: true })
    expect(customizeNotes(connector!, nameOf, t)).toEqual(['Add key on MacBook'])
    expect(customizeNotes(customizeRows('plugin', hosts, 2, t)[0]!, nameOf, t)).toEqual(['Off on MacBook'])
  })

  it('never carries a key’s name or reference into the list', () => {
    const rows = customizeRows('mcp', [mcp('mac', [server('docs', 'https://docs.example/mcp')])], 1, t)
    expect(JSON.stringify(rows)).not.toMatch(/secret-ref|Authorization/)
  })
})
