import { expect, it } from 'vitest'
import type { ClaudeCodeInstalledPlugin, ClaudeCodePlugins } from '../src/claudeCodePlugins'
import type { InstalledPlugin } from '../src/plugins'
import { claudeCodePluginRemoval, claudeCodeWithout, pluginRemoval } from '../src/pluginRemoval'

const installed = (parts: Partial<InstalledPlugin['parts']>, claudeCodeId: string | null = null) =>
  ({
    id: 'p1',
    name: 'acme',
    claudeCodeId,
    parts: { connectors: [], skills: [], mcp: [], routines: [], cli: null, ...parts },
  }) as unknown as InstalledPlugin

const claude = (removal: ClaudeCodeInstalledPlugin['removal']): ClaudeCodeInstalledPlugin => ({
  id: 'alpha@market',
  name: 'alpha',
  marketplace: 'market',
  version: '1',
  description: null,
  scope: 'user',
  enabled: true,
  parts: { skills: ['lint'], commands: ['ship'], agents: [], mcp: ['search'], claudeOnly: ['Hooks'] },
  mirror: null,
  unshareable: null,
  ...(removal ? { removal } : {}),
})

it('names every part a Ramu plugin added, also what its connectors did, and not the tool on the host', () => {
  const removal = pluginRemoval(
    installed({
      connectors: [{ id: 'c', name: 'acme', label: 'Acme', skills: ['acme-deploy'], servers: ['acme'] }],
      skills: [{ id: 's', name: 'acme-logs' }],
      cli: 'acme',
    }),
  )
  expect(removal.ramu).toEqual([
    { label: 'Connectors', names: ['Acme'] },
    { label: 'Skills', names: ['acme-deploy', 'acme-logs'] },
    { label: 'MCP servers', names: ['acme'] },
  ])
  expect([removal.method, removal.keys, removal.blocked]).toEqual(['plugins.uninstall', true, false])
  expect(pluginRemoval(installed({ skills: [{ id: 's', name: 'one' }] })).keys).toBe(false)
})

it('offers for a Claude Code plugin only what its install allows', () => {
  const command = 'claude plugin uninstall alpha@market'
  const project = { path: '/work/site', command: `${command} --scope project` }
  const copy = installed({ skills: [{ id: 's', name: 'lint' }] }, 'alpha@market')
  // A host from before it could remove one.
  expect(claudeCodePluginRemoval(claude(undefined), null)).toBeNull()
  const login = claudeCodePluginRemoval(claude({ command, projects: [], managed: false }), copy)!
  expect(login.claude.map((part) => part.label)).toEqual(['Skills', 'Commands', 'MCP servers', 'Claude Code only'])
  expect(login.ramu).toEqual([{ label: 'Skills', names: ['lint'] }])
  const managed = { command: null, projects: [], managed: true }
  expect(claudeCodePluginRemoval(claude(managed), null)!.blocked).toBe(true)
  // Its parts on the other providers can still go.
  expect(claudeCodePluginRemoval(claude(managed), copy)).toMatchObject({ blocked: false, claude: [] })
  expect(claudeCodePluginRemoval(claude({ command: null, projects: [project], managed: false }), null)).toMatchObject({
    blocked: true,
    claudeCode: { projects: [project] },
  })
})

it('offers a removed plugin again at once, and keeps one a project still has', () => {
  const command = 'claude plugin uninstall alpha@market'
  const state = (projects: { path: string; command: string }[]): ClaudeCodePlugins => ({
    available: true,
    accountId: 'default',
    installed: [claude({ command, projects, managed: false })],
    marketplaces: [
      {
        name: 'market',
        source: 'someone/market',
        plugins: [{ id: 'alpha@market', name: 'alpha', description: '', category: null, installed: true, command: '' }],
      },
    ],
  })
  const after = (projects: { path: string; command: string }[]) => {
    const before = state(projects)
    return claudeCodeWithout(before, claudeCodePluginRemoval(before.installed[0]!, null)!)
  }
  expect(after([]).installed).toEqual([])
  expect(after([]).marketplaces[0]!.plugins[0]!.installed).toBe(false)
  const kept = after([{ path: '/work/site', command: `${command} --scope project` }])
  expect(kept.installed[0]!.removal).toMatchObject({ command: null, projects: [{ path: '/work/site' }] })
  expect(kept.marketplaces[0]!.plugins[0]!.installed).toBe(true)
})
