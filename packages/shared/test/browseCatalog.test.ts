import { describe, expect, it } from 'vitest'
import type { PluginListing } from '@ramu/shared/plugins'
import { RECOMMENDED_MCP_SERVERS } from '@ramu/shared/mcpCatalog'
import { browseCounts, browseItems, displayName, filterBrowse, reviewKinds } from '../src/browseCatalog'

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

  it('filters by words, kind and category, and counts each kind under the search', () => {
    expect(filterBrowse(items, { query: 'atlassian', kind: 'all', category: 'all' }).map((item) => item.name)).toEqual([
      'jira',
    ])
    expect(filterBrowse(items, { query: '', kind: 'all', category: 'other' }).map((item) => item.name)).toEqual([
      'odd-tool',
    ])
    expect(browseCounts(items, { query: '', category: 'all' })).toEqual({
      all: 7,
      plugin: 3,
      connector: 2,
      mcp: 1,
      skill: 1,
    })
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
