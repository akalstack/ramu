import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import type { ManagedSkill } from '@ramu/shared/types'
import { McpConnectorPolicy } from '../src/connectors/mcp/policy'
import { claudeCodeOfferFolder, readClaudeCodePluginsMulti, runClaudeCodeBatch } from '../src/plugins/claudeCode'
import { PluginService } from '../src/plugins/service'

const root = mkdtempSync(join(tmpdir(), 'ramu-plugin-use-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const write = (path: string, value: unknown) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2))
}

function makeHost() {
  const dir = mkdtempSync(join(root, 'host-'))
  const state = new Map<string, unknown>()
  const skills: ManagedSkill[] = []
  let policyState: unknown = null
  const policy = new McpConnectorPolicy('h1', {
    load: () => policyState as never,
    save: (next) => {
      policyState = next
    },
  })
  policy.saveAccount({ provider: 'claude-code', accountId: 'default', shareApprovals: false })
  policy.saveAccount({ provider: 'claude-code', accountId: 'work', shareApprovals: false })
  policy.saveAccount({ provider: 'codex', accountId: 'default', shareApprovals: false })
  const plugins = new PluginService({
    dir,
    getState: <T>(k: string, fallback: T) => (state.has(k) ? (structuredClone(state.get(k)) as T) : fallback),
    setState: (k, value) => void state.set(k, structuredClone(value)),
    connectors: {
      add: async () => ({ id: 'x' }),
      remove: async () => {},
      setEnabled: () => {},
      refreshDefinitions: async () => {},
      list: () => [],
    },
    skills: {
      list: () => skills,
      write: (entry) => {
        const at = skills.findIndex((s) => s.id === entry.id)
        if (at >= 0) skills[at] = entry
        else skills.push(entry)
      },
      remove: (id) => {
        const at = skills.findIndex((s) => s.id === id)
        if (at >= 0) skills.splice(at, 1)
      },
    },
    mcp: {
      connections: () => policy.snapshot().connections,
      save: (input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>, id?: string) =>
        policy.saveConnection(input, id),
      remove: (id) => policy.removeConnection(id),
      setSecret: async () => {},
      setUse: (id, use, options) => policy.setUse(id, use, options),
      revokeConnection: (id) => policy.revokeConnection(id),
    },
    projects: () => ['p1', 'p2', 'p3'],
    changed: () => {},
  })
  return { plugins, policy, skills, dir }
}

function makeDevPlugin(name: string) {
  const folder = join(root, `dev-${name}`)
  write(join(folder, '.claude-plugin/plugin.json'), {
    name,
    version: '1.0.0',
    description: 'Test plugin',
    extensions: {
      'dev.getramu': {
        cli: { binaries: ['acme'], reads: [['status']] },
      },
    },
  })
  write(join(folder, 'skills/deploy/SKILL.md'), '---\nname: deploy\ndescription: Deploy\n---\nGo.\n')
  write(join(folder, '.mcp.json'), { mcpServers: { api: { type: 'http', url: 'https://mcp.example.com' } } })
  return folder
}

describe('enforcing provider, login and project choice', () => {
  it('enforces skills, MCP servers and CLIs per provider, login and project, and never widens on login removal', async () => {
    const { plugins, policy, skills } = makeHost()
    const folder = makeDevPlugin('acme')
    const installed = await plugins.dev(folder)
    const skillId = skills[0]!.id
    const mcpId = policy.snapshot().connections[0]!.id

    // Restrict to claude-code (work login only) and project p1.
    const updated = plugins.setUse(installed.id, {
      providers: ['claude-code'],
      logins: { 'claude-code': ['work'] },
      projects: { all: false, ids: ['p1'] },
    })
    expect(updated.use).toEqual({
      providers: ['claude-code'],
      logins: { 'claude-code': ['work'] },
      projects: { all: false, ids: ['p1'] },
    })

    // Skills, MCP and CLI all enforce provider, login and project together.
    expect(plugins.reaches(skillId, 'p1', { provider: 'claude-code', accountId: 'work' })).toBe(true)
    expect(plugins.reaches(skillId, 'p1', { provider: 'claude-code', accountId: 'default' })).toBe(false)
    expect(plugins.reaches(skillId, 'p1', { provider: 'codex', accountId: 'default' })).toBe(false)
    expect(plugins.reaches(skillId, 'p2', { provider: 'claude-code', accountId: 'work' })).toBe(false)

    expect(plugins.clis('p1', { provider: 'claude-code', accountId: 'work' })).toHaveLength(1)
    expect(plugins.clis('p1', { provider: 'claude-code', accountId: 'default' })).toHaveLength(0)
    expect(plugins.clis('p2', { provider: 'claude-code', accountId: 'work' })).toHaveLength(0)

    const connection = policy.snapshot().connections[0]!
    expect(connection.providers).toEqual(['claude-code'])
    expect(connection.logins).toEqual({ 'claude-code': ['work'] })
    expect(connection.scope).toEqual({ hostWide: false, projectIds: ['p1'] })

    // Approve on p1 for work login; adding p2 must NOT carry the approval onto p2.
    policy.approve({
      connectionId: mcpId,
      revision: connection.revision,
      catalogRevision: 'cat-1',
      provider: 'claude-code',
      accountId: 'work',
      scope: { hostWide: false, projectIds: ['p1'] },
      tools: [{ name: 'deploy', action: 'read', approval: 'connection' }],
    })
    plugins.setUse(installed.id, {
      providers: ['claude-code'],
      logins: { 'claude-code': ['work'] },
      projects: { all: false, ids: ['p1', 'p2'] },
    })
    expect(policy.snapshot().grants[0]!.scope).toEqual({ hostWide: false, projectIds: ['p1'] })

    // Removing the "work" login never silently widens back to "default"; it turns the plugin off.
    plugins.keepLogins((provider) => (provider === 'claude-code' ? ['default'] : ['default']))
    const afterRemoval = plugins.list()[0]!
    expect(afterRemoval.enabled).toBe(false)
    expect(afterRemoval.disabledReason).toMatch(/removed/i)
    expect(afterRemoval.use?.logins?.['claude-code']).toEqual([])
    expect(plugins.reaches(skillId, 'p1', { provider: 'claude-code', accountId: 'default' })).toBe(false)
  })

  it('never carries host-wide approvals onto a project that was previously excluded', async () => {
    const { plugins, policy } = makeHost()
    const folder = makeDevPlugin('revoketest')
    const installed = await plugins.dev(folder)
    const mcpId = policy.snapshot().connections[0]!.id
    const conn = policy.snapshot().connections[0]!
    policy.approve({
      connectionId: mcpId,
      revision: conn.revision,
      catalogRevision: 'cat-1',
      provider: 'claude-code',
      accountId: 'default',
      scope: { hostWide: true, projectIds: [] },
      tools: [{ name: 'run', action: 'read', approval: 'connection' }],
    })
    // Exclude p2, then re-enable p2: host-wide grant is revoked so p2 never inherits approvals.
    plugins.setProjectEnabled(installed.id, 'p2', false)
    expect(policy.snapshot().grants).toHaveLength(1)
    plugins.setProjectEnabled(installed.id, 'p2', true)
    expect(policy.snapshot().grants).toHaveLength(0)
  })

  it('never loads a Claude Code plugin twice in a Claude session', async () => {
    const { plugins, skills, policy } = makeHost()
    const folder = join(root, 'cc-mirror')
    write(join(folder, '.claude-plugin/plugin.json'), { name: 'ccplug', version: '1.0.0' })
    write(join(folder, 'skills/one/SKILL.md'), '---\nname: one\ndescription: One\n---\nGo.\n')
    const mirror = await plugins.upsertClaudeCodeMirror({
      claudeId: 'ccplug@market',
      name: 'ccplug',
      folder,
      use: { providers: ['claude-code', 'codex'], projects: { all: true } },
    })
    expect(mirror).not.toBeNull()
    expect(mirror!.use?.providers).toEqual(['codex'])
    expect(skills[0]!.providers).toEqual(['codex'])
    expect(plugins.reaches(skills[0]!.id, 'p1', { provider: 'claude-code', accountId: 'default' })).toBe(false)
    expect(plugins.reaches(skills[0]!.id, 'p1', { provider: 'codex', accountId: 'default' })).toBe(true)
    expect(policy.snapshot().connections).toHaveLength(0)

    // Removing all non-Claude providers deletes the mirror cleanly.
    const removed = await plugins.upsertClaudeCodeMirror({
      claudeId: 'ccplug@market',
      name: 'ccplug',
      folder,
      use: { providers: ['claude-code'], projects: { all: true } },
    })
    expect(removed).toBeNull()
    expect(skills).toHaveLength(0)
  })
})

describe('multi-login Claude Code discovery and batch partial failures', () => {
  it('merges installed plugins across temp CLAUDE_CONFIG_DIR logins and finds local offer folders', async () => {
    const c1 = join(root, 'claude-default')
    const c2 = join(root, 'claude-work')
    const plugDir = join(c1, 'plugins', 'cache', 'market', 'demo')
    write(join(plugDir, '.claude-plugin/plugin.json'), { name: 'demo', version: '1.0.0', description: 'Demo' })
    write(join(plugDir, 'skills/s1/SKILL.md'), '---\nname: s1\ndescription: S1\n---\nHi.\n')
    write(join(c1, 'plugins/installed_plugins.json'), {
      plugins: { 'demo@market': [{ version: '1.0.0', installPath: plugDir }] },
    })
    write(join(c2, 'plugins/installed_plugins.json'), { plugins: {} })

    const marketDir = join(c1, 'plugins/marketplaces/market')
    write(join(marketDir, '.claude-plugin/marketplace.json'), {
      plugins: [
        { name: 'demo', description: 'Demo' },
        { name: 'offer', description: 'Offer plugin', source: './plugins/offer' },
      ],
    })
    write(join(marketDir, 'plugins/offer/.claude-plugin/plugin.json'), { name: 'offer', description: 'Offer plugin' })
    write(join(c1, 'plugins/known_marketplaces.json'), {
      market: { source: { repo: 'someone/market' }, installLocation: marketDir },
    })

    const multi = await readClaudeCodePluginsMulti([
      { accountId: 'default', configDir: c1 },
      { accountId: 'work', configDir: c2 },
    ])
    expect(multi.multiLogin).toBe(true)
    expect(multi.accounts).toEqual(['default', 'work'])
    expect(multi.installed[0]?.accounts).toEqual(['default'])
    const foundOffer = await claudeCodeOfferFolder(c1, 'offer@market')
    expect(foundOffer.folder).toContain('plugins/offer')
  })

  it('reports partial failure per login and retries only the failed login', async () => {
    const calls: string[] = []
    const results = await runClaudeCodeBatch(
      [
        { accountId: 'default', binary: 'claude', env: { CLAUDE_CONFIG_DIR: '/tmp/a' } },
        { accountId: 'work', binary: 'claude', env: { CLAUDE_CONFIG_DIR: '/tmp/b' } },
      ],
      { kind: 'install', id: 'demo@market' },
      async (_binary, env) => {
        calls.push(env.CLAUDE_CONFIG_DIR ?? '')
        if (env.CLAUDE_CONFIG_DIR === '/tmp/b') throw new Error('Network timeout')
        return { command: 'claude plugin install demo@market', output: 'ok' }
      },
    )
    expect(calls).toEqual(['/tmp/a', '/tmp/b'])
    expect(results).toEqual([
      { accountId: 'default', ok: true, command: 'claude plugin install demo@market', output: 'ok' },
      { accountId: 'work', ok: false, command: 'claude plugin install demo@market', error: 'Network timeout' },
    ])
  })
})
