import { describe, expect, it } from 'vitest'
import type { ClaudeCodePlugins } from '@ramu/shared/claudeCodePlugins'
import type { InstalledPlugin, PluginListing } from '@ramu/shared/plugins'
import { RECOMMENDED_MCP_SERVERS } from '@ramu/shared/mcpCatalog'
import {
  BROWSE_KINDS,
  browseItems,
  browseSections,
  displayName,
  filterBrowse,
  reviewKinds,
  type BrowseFilter,
} from '../src/browseCatalog'

const listing = (name: string, extra: Partial<PluginListing> = {}): PluginListing => ({
  name,
  description: `${name} plugin`,
  version: '1.0.0',
  author: 'Akalstack',
  homepage: null,
  category: 'deploy',
  keywords: [],
  trust: 'official',
  adds: {},
  refusal: null,
  installed: false,
  ...extra,
})

const items = browseItems({
  plugins: [
    listing('vercel', { installed: true }),
    listing('odd-tool', { trust: 'community', category: 'other' }),
    listing('fly-cli', { trust: 'verified' }),
  ],
  connectors: [
    { name: 'jira', label: 'Jira', description: 'Issues', keywords: ['atlassian'], added: true },
    {
      name: 'sentry-api',
      label: 'Sentry API',
      description: 'Errors',
      keywords: [],
      added: false,
      plugin: { name: 'fly-cli', trust: 'verified' },
    },
  ] as never,
  installedConnectors: [{ id: 'c1', name: 'jira' }] as never,
  servers: RECOMMENDED_MCP_SERVERS.filter((server) => server.name === 'linear'),
  serverAddresses: new Map([[RECOMMENDED_MCP_SERVERS.find((server) => server.name === 'linear')!.url, 'm1']]),
  skills: [{ id: 'a/b/pdf', source: 'a/b', skill: 'pdf', name: 'PDF', installs: 10 }],
  installedSkills: new Map(),
})

describe('Browse catalogue', () => {
  it('puts every kind in one list with its installed state and what opens it', () => {
    const byKey = new Map(items.map((item) => [item.key, item]))
    expect(byKey.get('plugin:vercel')?.installed).toBe(true)
    expect(byKey.get('connector:jira')).toMatchObject({ installed: true, openId: 'c1', category: 'issues' })
    expect(byKey.get('mcp:linear')).toMatchObject({ installed: true, openId: 'm1' })
    expect(byKey.get('skill:a/b/pdf')).toMatchObject({ installed: false, source: { repo: 'a/b', skill: 'pdf' } })
    // A connector a plugin added carries its plugin's trust and category.
    expect(byKey.get('connector:sentry-api')).toMatchObject({
      trust: 'verified',
      plugin: 'fly-cli',
      category: 'deploy',
    })
  })

  it('orders plugins first, Ramu official before verified before community', () => {
    const plugins = filterBrowse(items, { query: '', kind: 'plugin', category: 'all' })
    expect(plugins.map((item) => item.name)).toEqual(['vercel', 'fly-cli', 'odd-tool'])
    expect(filterBrowse(items, { query: '', kind: 'all', category: 'all' })[0]!.kind).toBe('plugin')
  })

  it('filters by words, kind and category', () => {
    expect(filterBrowse(items, { query: 'atlassian', kind: 'all', category: 'all' }).map((item) => item.name)).toEqual([
      'jira',
    ])
    expect(filterBrowse(items, { query: '', kind: 'all', category: 'other' }).map((item) => item.name)).toEqual([
      'odd-tool',
    ])
  })
})

describe('Browse lists and their counts', () => {
  const mine = (name: string, claudeCodeId: string | null = null) =>
    ({ id: name, name, description: `${name} here`, claudeCodeId }) as InstalledPlugin
  const offer = (name: string, category: string | null, has = false) => ({
    id: `${name}@market`,
    name,
    description: `${name} offer`,
    category,
    installed: has,
    command: '',
  })
  const claude = {
    available: true,
    accountId: 'default',
    installed: [{ id: 'gopls@market', name: 'gopls', description: 'Go', marketplace: 'market' }],
    marketplaces: [
      {
        name: 'market',
        source: 'someone/market',
        plugins: [offer('gopls', 'development', true), offer('neon', 'database'), offer('fly-deploy', 'deployment')],
      },
    ],
  } as unknown as ClaudeCodePlugins
  const all = { plugins: true, installed: true, claude: true, connectors: true, skills: true }
  const input = {
    items,
    // One the catalogue has too, one it lost, and a copy of Claude Code's own, listed there.
    installed: [mine('vercel'), mine('old-one'), mine('gopls-copy', 'gopls@market')],
    claude,
    ramu: ['vercel', 'odd-tool', 'fly-cli'],
    known: all,
  }
  const rows = (filter: BrowseFilter) => {
    const lists = browseSections(input, filter)
    return [
      ...lists.installed.map((plugin) => `mine:${plugin.name}`),
      ...lists.claudeInstalled.map((plugin) => `claude:${plugin.name}`),
      ...lists.claudeOffers.map((plugin) => `offer:${plugin.name}`),
      ...lists.catalogue.map((item) => item.key),
    ]
  }

  it('counts for each kind the rows its list has, under every search and category, and lists nothing twice', () => {
    for (const query of ['', 'fly', 'go', 'nothing like it'])
      for (const category of ['all', 'deploy', 'data', 'development', 'other'] as const) {
        const { counts } = browseSections(input, { query, kind: 'all', category })
        for (const kind of BROWSE_KINDS) {
          const listed = rows({ query, kind, category })
          expect(listed.length, `${kind} ${query} ${category}`).toBe(counts[kind])
          expect(new Set(listed).size).toBe(listed.length)
          // The counts say the same whichever kind is chosen.
          expect(browseSections(input, { query, kind, category }).counts).toEqual(counts)
        }
      }
    expect(rows({ query: '', kind: 'plugin', category: 'all' })).toEqual([
      'mine:vercel',
      'mine:old-one',
      'claude:gopls',
      'offer:neon',
      'offer:fly-deploy',
      'plugin:fly-cli',
      'plugin:odd-tool',
    ])
    expect(rows({ query: 'fly', kind: 'all', category: 'deploy' })).toEqual(['offer:fly-deploy', 'plugin:fly-cli'])
    expect(rows({ query: '', kind: 'all', category: 'data' })).toEqual(['offer:neon'])
  })

  it('gives no count for a kind that is not all read, nor for All', () => {
    const counts = (known: Partial<typeof all>) =>
      browseSections({ ...input, known: { ...all, ...known } }, { query: '', kind: 'all', category: 'all' }).counts
    expect(counts({ claude: false })).toEqual({ connector: 2, mcp: 1, skill: 1 })
    expect(counts({ connectors: false })).toEqual({ plugin: 7, mcp: 1, skill: 1 })
    expect(counts({})).toEqual({ all: 11, plugin: 7, connector: 2, mcp: 1, skill: 1 })
  })
})

describe('plugin screens', () => {
  const none = {
    connectors: [],
    mcpServers: [],
    network: [],
    commands: [],
    cli: [],
    secrets: [],
    skills: [],
    routines: [],
  }

  it('lists what lets a plugin act before what it only adds', () => {
    const permissions = { ...none, skills: ['deploy'], connectors: ['Fly'], network: ['fly.io'], cli: ['fly'] }
    expect(reviewKinds({ permissions, update: null })).toEqual(['network', 'cli', 'connectors', 'skills'])
  })

  it('names a plugin as words', () => {
    expect(displayName('fly-cli')).toBe('Fly CLI')
  })
})
