import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { CLAUDE_PLUGIN_INDEX, DEFAULT_PLUGIN_INDEX } from '@ramu/shared/plugins'
import { PluginService, type PluginHost } from '../src/plugins/service'

const temp = () => mkdtempSync(join(tmpdir(), 'ramu-companions-'))
function index(name: string, plugins: unknown[]) {
  const dir = temp()
  mkdirSync(join(dir, '.claude-plugin'))
  writeFileSync(join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name, plugins }))
  return dir
}
const MESHY = 'https://github.com/meshy-dev/meshy-3d-agent'
/** Meshy's own marketplace, which lists its plugin under another name than its manifest's. */
function meshyIndex() {
  const dir = index('meshy-3d-agent', [{ name: 'meshy-3d-generation', source: './' }])
  writeFileSync(
    join(dir, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'meshy-3d-agent', version: '1.0.0' }),
  )
  mkdirSync(join(dir, 'skills', 'meshy-3d'), { recursive: true })
  writeFileSync(
    join(dir, 'skills', 'meshy-3d', 'SKILL.md'),
    '---\nname: meshy-3d\ndescription: Make 3D models with Meshy.\n---\n\nUse Meshy.\n',
  )
  return dir
}
const folders: Record<string, string> = {
  [DEFAULT_PLUGIN_INDEX]: index('ramu-plugins', [
    {
      name: 'grafana-data',
      source: './plugins/grafana-data',
      extensions: { 'dev.getramu': { byRamu: true, companion: 'grafana-mcp', adds: { dataSources: ['dashboards'] } } },
    },
    {
      name: 'meshy',
      source: './plugins/meshy',
      extensions: { 'dev.getramu': { byRamu: true, companionFrom: { name: 'meshy-3d-generation', index: MESHY } } },
    },
  ]),
  [MESHY]: meshyIndex(),
  [CLAUDE_PLUGIN_INDEX]: index('claude-plugins-official', [
    { name: 'grafana-mcp', source: { source: 'url', url: 'https://github.com/grafana/mcp-grafana.git' } },
    { name: 'linear', source: './external_plugins/linear', category: 'productivity' },
    { name: 'sentry', source: './external_plugins/sentry' },
  ]),
}
let fetched = 0
vi.mock('../src/plugins/source', async (original) => ({
  ...(await original<typeof import('../src/plugins/source')>()),
  fetchGitSource: async (_parent: string, url: string) => ({
    dir: (fetched++, folders[url]!),
    commit: 'a'.repeat(40),
    cleanup: async () => {},
  }),
}))

it('pairs a Ramu plugin with the service’s own plugin in Claude’s directory, both ways', async () => {
  const state = new Map<string, unknown>()
  const service = new PluginService({
    getState: (key: string, fallback: unknown) => (state.has(key) ? state.get(key) : fallback),
    setState: (key: string, value: unknown) => void state.set(key, value),
    dir: temp(),
    ramuVersion: '0.2.0',
    mcp: { connections: () => [] },
  } as unknown as PluginHost)
  const listings = await service.browse()
  const named = (name: string) => listings.find((listing) => listing.name === name)
  expect(named('grafana-data')?.companion).toEqual({ index: CLAUDE_PLUGIN_INDEX, name: 'grafana-mcp' })
  expect(named('grafana-mcp')?.companion).toEqual({ index: DEFAULT_PLUGIN_INDEX, name: 'grafana-data' })
  expect(named('linear')).toMatchObject({ companion: null, category: 'productivity' })
})

it('reads what a listing is for from its folder in the index, else from what its entry says it adds', async () => {
  const sentry = join(folders[CLAUDE_PLUGIN_INDEX]!, 'external_plugins', 'sentry')
  mkdirSync(join(sentry, '.claude-plugin'), { recursive: true })
  writeFileSync(join(sentry, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'sentry' }))
  writeFileSync(
    join(sentry, '.mcp.json'),
    JSON.stringify({ sentry: { type: 'http', url: 'https://mcp.sentry.dev/mcp' } }),
  )
  const service = new PluginService({
    getState: (_key: string, fallback: unknown) => fallback,
    setState: () => {},
    dir: temp(),
    ramuVersion: '0.2.0',
    mcp: { connections: () => [] },
  } as unknown as PluginHost)
  const listings = await service.browse()
  const kinds = (name: string) => listings.find((listing) => listing.name === name)?.kinds
  // Its folder has an MCP server, whatever its entry would say.
  expect(kinds('sentry')).toEqual(['tools'])
  // An entry that says it adds only data sources, which Ramu no longer reads, adds nothing.
  expect(kinds('grafana-data')).toEqual([])
  // Kept in another repository and saying nothing about itself: known once reviewed.
  expect(kinds('grafana-mcp')).toBeNull()
  const trust = (name: string) => {
    const listing = listings.find((entry) => entry.name === name)
    return listing && [listing.byRamu, listing.runsCode]
  }
  expect(trust('sentry')).toEqual([false, true])
  expect(trust('grafana-mcp')).toEqual([false, null])
  // Marked as Ramu's own, but this host has no key to check the index with: the community's.
  expect(trust('grafana-data')).toEqual([false, false])
})

it('counts a companion as installed once it is installed from its listing under another name than its manifest’s', async () => {
  const state = new Map<string, unknown>()
  const service = new PluginService({
    getState: (key: string, fallback: unknown) => (state.has(key) ? structuredClone(state.get(key)) : fallback),
    setState: (key: string, value: unknown) => void state.set(key, structuredClone(value)),
    dir: temp(),
    ramuVersion: '0.2.0',
    skills: { list: () => [], write: () => {}, remove: () => {} },
    mcp: { connections: () => [], save: () => ({}), remove: () => {}, setSecret: async () => {} },
    agents: { list: () => [], save: () => ({}), remove: () => {} },
    rules: { save: () => ({ id: 'r' }), remove: () => {} },
    projects: () => [],
    changed: () => {},
  } as unknown as PluginHost)
  const review = await service.stage({ source: 'meshy-3d-generation', index: MESHY })
  expect(review.blocked).toBeNull()
  const installed = await service.confirm(review.stageId, { scope: { kind: 'all' } })
  expect(installed.name).toBe('meshy-3d-agent')
  // Ramu's Meshy plugin names the companion by its listing, and its card finds it installed under the manifest's name.
  const ramu = temp()
  mkdirSync(join(ramu, '.claude-plugin'))
  writeFileSync(
    join(ramu, '.claude-plugin', 'plugin.json'),
    JSON.stringify({
      name: 'meshy',
      version: '1.0.0',
      extensions: { 'dev.getramu': { companionFrom: { name: 'meshy-3d-generation', index: MESHY } } },
    }),
  )
  writeFileSync(join(ramu, 'AGENTS.md'), 'Make models with Meshy.\n')
  const meshy = await service.confirm((await service.stage({ source: ramu })).stageId, { scope: { kind: 'all' } })
  expect(meshy.companion).toEqual({ index: MESHY, name: 'meshy-3d-generation', installed: true })
})

it('lists the services built into Ramu without reading any index', async () => {
  fetched = 0
  const service = new PluginService({
    getState: (_key: string, fallback: unknown) => fallback,
    setState: () => {},
    dir: temp(),
    ramuVersion: '0.2.0',
    mcp: { connections: () => [] },
  } as unknown as PluginHost)
  const builtIn = await service.browse('', 'built-in')
  expect(builtIn.map((listing) => listing.name).sort()).toEqual(['google', 'jira', 'linear', 'microsoft'])
  expect(fetched).toBe(0)
  const found = (await service.browse('linear', 'built-in')).map((listing) => listing.name)
  expect(found).toContain('linear')
  expect(found).not.toContain('google')
})
