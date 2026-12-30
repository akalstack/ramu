import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AwayChange, AwayWant } from '@ramu/shared/awayChanges'
import { awayChange } from '@ramu/shared/customizeActions'
import { toolSame } from '@ramu/shared/customizeList'
import type { McpConnectorManagement } from '@ramu/shared/mcp'
import type { PortableMcpServer, ToolOffer } from '@ramu/shared/toolSync'
import { answerChange, askedChanges, holdChange, pendingChanges, receiveChanges, takeOffer } from '../src/awayChanges'
import { acceptOffer, dismissTool, receiveTools, waitingTools, type ToolSources } from '../src/toolSync'
import { startToolDelivery, type ToolDeliveryHosts } from '../src/toolDelivery'
import type { Workspace } from '../src/workspace/workspace'

type Entry = McpConnectorManagement['connections'][number]
const DOCS = 'https://docs.example/mcp'

const entry = (name: string, url: string, on = true): Entry => ({
  connection: {
    id: `${name}-id`,
    hostId: 'h',
    name,
    serviceAccountId: 'public',
    revision: '1',
    enabled: on,
    scope: { hostWide: true, projectIds: [] },
    providers: ['codex'],
    transport: { type: 'http', url, headerSecretRefs: {} },
  },
  status: on ? 'connected' : 'disabled',
  checkedAt: null,
  granted: on ? [{ provider: 'codex', accountId: 'a', tools: [] }] : [],
})

/** One host with these servers, which a test changes as a person there would. */
function host(...servers: Entry[]) {
  const state = new Map<string, unknown>()
  const workspace = {
    getAppState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setAppState: (key: string, value: unknown) => void state.set(key, structuredClone(value)),
    listProjects: () => [],
    listRepositories: () => [],
  } as unknown as Workspace
  const sources: ToolSources = {
    workspace,
    getMcpConnector: () => ({ list: () => ({ connections: servers }) as unknown as McpConnectorManagement }),
  }
  return { sources, workspace, servers, asked: () => askedChanges(sources, {}) }
}

const web = (url = DOCS, name = 'docs'): PortableMcpServer => ({
  kind: 'mcp',
  name,
  transport: { type: 'http', url, headers: [] },
  providers: ['codex'],
  tools: {},
})
let made = 0
const change = (want: AwayWant, to = 'book', tool = web()): AwayChange => ({
  ...awayChange(
    { kind: 'mcp', name: tool.name, source: (tool.transport as { url: string }).url, same: toolSame(tool) },
    { hostId: to, name: to },
    want,
  ),
  id: `c${++made}`,
  at: Date.now(),
})
const off: AwayWant = { do: 'change', on: false }

describe('a change for a host that is away', () => {
  it('waits there for a person, and is over once the item is as asked', () => {
    const book = host(entry('docs', DOCS))
    const ask = change(off)
    expect(receiveChanges(book.sources, [ask])).toEqual([ask.id])
    expect(book.asked()).toMatchObject([{ id: ask.id, itemId: 'docs-id', changed: false, here: DOCS }])
    // Nothing was changed by itself.
    expect(book.servers[0]!.connection.enabled).toBe(true)
    book.servers[0] = entry('docs', DOCS, false)
    expect(book.asked()).toEqual([])
    // Turned on again later, it is not asked once more.
    book.servers[0] = entry('docs', DOCS)
    expect(book.asked()).toEqual([])
  })

  it('says so when the item changed there meanwhile, and when it is gone asks nothing', () => {
    const book = host(entry('docs', 'https://docs.example/v2'), entry('wiki', 'https://wiki.example/mcp'))
    const gone = change({ do: 'remove' }, 'book', web('https://old.example/mcp', 'old'))
    receiveChanges(book.sources, [change({ do: 'remove' }), gone])
    expect(book.asked()).toMatchObject([
      { name: 'docs', changed: true, shown: DOCS, here: 'https://docs.example/v2', itemId: 'docs-id' },
    ])
  })

  it('asks once, also when it is sent again after the answer', () => {
    const book = host(entry('docs', DOCS))
    const ask = change(off)
    receiveChanges(book.sources, [ask])
    answerChange(book.workspace, ask.id)
    expect(receiveChanges(book.sources, [ask])).toEqual([ask.id])
    expect(book.asked()).toEqual([])
  })

  it('has a new server reviewed there, plain web address or not, also one dismissed before', () => {
    const book = host()
    receiveTools(book.sources, [web()], 'Mac mini')
    dismissTool(book.workspace, 'mcp:docs')
    receiveChanges(book.sources, [change({ do: 'add', tool: web() })])
    expect(waitingTools(book.sources)).toMatchObject([{ key: 'mcp:docs', state: 'new' }])
    expect(book.servers).toEqual([])
  })

  it('keeps one per item and host, named by the host that keeps it', () => {
    const mini = host()
    holdChange(mini.workspace, { ...change(off), from: 'Somebody else', at: Date.now() + 1e12 })
    holdChange(mini.workspace, change(off, 'studio'))
    holdChange(mini.workspace, change({ do: 'remove' }))
    const kept = pendingChanges(mini.workspace)
    expect(kept.map(({ to, want }) => [to.hostId, want.do])).toEqual([
      ['book', 'remove'],
      ['studio', 'change'],
    ])
    expect(kept.every(({ from, at }) => from !== 'Somebody else' && at <= Date.now())).toBe(true)
  })

  it('leaves a change it cannot read with the host that keeps it', () => {
    const offer = { from: 'Mac mini', tools: [], removed: [], changes: [{ ...change(off), want: { do: 'later' } }] }
    expect(takeOffer(host().sources, offer as ToolOffer).changes).toEqual([])
  })
})

describe('three linked hosts: a new one, one on 1.2.2 and one that is away', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('hands each its own changes, and keeps the rest until that host is back or updated', async () => {
    const mini = host(entry('docs', DOCS))
    const book = host(entry('docs', DOCS))
    const older = host(entry('docs', DOCS))
    const studio = host(entry('docs', DOCS))
    const away = new Set(['studio'])
    const heard: Record<string, ToolOffer[]> = { book: [], older: [], studio: [] }
    const hosts: ToolDeliveryHosts = {
      list: () =>
        Object.keys(heard).map((id) => ({
          id,
          hostId: id,
          name: id,
          address: '',
          deviceId: id,
          expiresAt: null,
          addedAt: 1,
        })),
      invoke: async (id, _method, args) => {
        if (away.has(id)) throw new Error('offline')
        const offer = args[0] as ToolOffer
        heard[id]!.push(offer)
        // 1.2.2 reads what it knows of an offer and says nothing of changes.
        if (id === 'older') return acceptOffer(older.sources, offer)
        return takeOffer(id === 'book' ? book.sources : studio.sources, offer)
      },
    }
    const wiki = web('https://wiki.example/mcp', 'wiki')
    for (const to of ['book', 'older', 'studio']) {
      holdChange(mini.workspace, change(off, to))
      holdChange(mini.workspace, change({ do: 'add', tool: wiki }, to, wiki))
    }
    const delivery = startToolDelivery(mini.sources, hosts, () => {})
    await vi.advanceTimersByTimeAsync(5_000)

    expect(book.asked()).toMatchObject([{ name: 'docs', want: off }])
    expect(waitingTools(book.sources).map((entry) => entry.key)).toEqual(['mcp:wiki'])
    // No host hears what is asked of another.
    expect(heard.book!.flatMap((offer) => offer.changes as AwayChange[]).every(({ to }) => to.hostId === 'book')).toBe(
      true,
    )
    // The older one gets the new server to review; turning one off waits for its update.
    expect(waitingTools(older.sources).map((entry) => entry.key)).toEqual(['mcp:wiki'])
    expect(pendingChanges(mini.workspace).map(({ to, want }) => `${to.hostId} ${want.do}`)).toEqual([
      'studio add',
      'studio change',
      'older change',
    ])

    away.clear()
    await vi.advanceTimersByTimeAsync(30 * 60_000)
    expect(studio.asked()).toMatchObject([{ name: 'docs', want: off }])
    expect(waitingTools(studio.sources).map((entry) => entry.key)).toEqual(['mcp:wiki'])
    expect(pendingChanges(mini.workspace).map(({ to }) => to.hostId)).toEqual(['older'])
    // Nothing was turned off or added by itself anywhere.
    for (const { servers } of [book, older, studio]) expect(servers).toEqual([entry('docs', DOCS)])
    delivery.stop()
  })
})
