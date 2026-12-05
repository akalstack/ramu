import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { DEFAULT_APP_PREFERENCES, type AppPreferences, type ManagedSkill } from '@ramu/shared/types'
import type { Rule, RuleInput } from '@ramu/shared/types/rules'
import { DEFAULT_THEME } from '@ramu/shared/theme'
import { HostCredentialStore } from '../src/credentials/store'
import { pluginChanges, readPluginFolder, PluginReadError, READ_ONLY_SKILL_NOTE } from '../src/plugins/folder'
import { PluginService } from '../src/plugins/service'
import { safeGitUrl, signingKey, verifyCommit } from '../src/plugins/source'

const temp = () => mkdtempSync(join(tmpdir(), 'ramu-plugin-'))

function write(root: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const SKILL = '---\nname: render-deploy\ndescription: Deploy to Render.\n---\nRun render deploys.\n'

function renderPlugin(extra: Record<string, string> = {}, ramu: unknown = undefined) {
  return write(temp(), {
    '.claude-plugin/plugin.json': JSON.stringify({
      name: 'render',
      version: '1.0.0',
      description: 'Deploy to Render.',
      author: { name: 'Acme' },
      license: 'MIT',
      ...(ramu === undefined ? {} : { extensions: { 'dev.getramu': ramu } }),
    }),
    'skills/render-deploy/SKILL.md': SKILL,
    'skills/render-deploy/scripts/setup.sh': 'echo hi\n',
    '.mcp.json': JSON.stringify({
      mcpServers: {
        render: {
          command: '/usr/bin/env',
          args: ['node', '${CLAUDE_PLUGIN_ROOT}/server.js'],
          env: { RENDER_REGION: 'oregon', RENDER_KEY: '${RENDER_API_KEY}' },
        },
      },
    }),
    'agents/reviewer.md':
      '---\nname: render-reviewer\ndescription: Reviews render.yaml.\ntools: Read, Grep\n---\nCheck render.yaml.\n',
    'AGENTS.md': 'Prefer render.yaml blueprints.\n',
    'hooks/hooks.json': '{}',
    ...extra,
  })
}

const RAMU = {
  credentials: [
    {
      id: 'token',
      label: 'Render API key',
      env: 'RENDER_API_KEY',
      kind: 'token',
      page: 'https://dashboard.render.com/u/settings#api-keys',
      check: { request: { url: 'https://api.render.test/v1/owners' }, identity: '0.owner.email' },
    },
  ],
  cli: { binaries: ['render'], reads: [['services', 'list'], ['whoami']] },
  abilities: { web_search: { server: 'render', tool: 'search' } },
  dataSources: [
    {
      id: 'render',
      label: 'Render services',
      credential: 'token',
      request: { url: 'https://api.render.test/v1/services?limit={query.limit}' },
      query: [{ name: 'limit', type: 'number', min: 1, max: 100, default: 20 }],
      rows: { shape: 'objects', path: '' },
    },
  ],
}

function host(fetcher = vi.fn<typeof fetch>()) {
  const state = new Map<string, unknown>()
  const vault = new Map<string, string>()
  const skills: ManagedSkill[] = []
  const connections: McpConnectorConnection[] = []
  const secrets: { id: string; kind: string; name: string; value: string }[] = []
  const rules: Rule[] = []
  let preferences: AppPreferences = structuredClone(DEFAULT_APP_PREFERENCES)
  const service = new PluginService({
    getState: (key, fallback) => (state.has(key) ? (structuredClone(state.get(key)) as never) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    dir: temp(),
    ramuVersion: '0.2.0',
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
        const saved = {
          ...input,
          id: id ?? `c${connections.length + 1}`,
          hostId: 'h',
          revision: 'r',
        } as McpConnectorConnection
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
    rules: {
      save: (input: RuleInput) => {
        const rule = { ...input, id: `r${rules.length + 1}`, revision: 1, createdAt: 1, updatedAt: 1 } as Rule
        rules.push(rule)
        return rule
      },
      remove: (id) =>
        void rules.splice(
          rules.findIndex((rule) => rule.id === id),
          1,
        ),
    },
    projects: () => [{ id: 'p1' }],
    preferences: { load: () => preferences, save: (next) => void (preferences = next) },
    changed: () => {},
    credentials: new HostCredentialStore(async (_service, key) => ({
      setPassword: async (value) => void vault.set(key, value),
      getPassword: async () => vault.get(key) ?? null,
      deletePassword: async () => vault.delete(key),
    })),
    fetch: fetcher,
  })
  return {
    service,
    state,
    vault,
    skills,
    connections,
    secrets,
    rules,
    preferences: () => preferences,
  }
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })

let services: PluginService[] = []
afterEach(() => {
  for (const service of services) service.close()
  services = []
})

describe('reading a plugin folder', () => {
  it('reads every part of the Claude Code layout and lists what Ramu does not run', () => {
    const folder = readPluginFolder(renderPlugin({}, RAMU))
    expect(folder.contents).toMatchObject({
      name: 'render',
      manifest: '.claude-plugin/plugin.json',
      skills: [
        { name: 'render-deploy', scripts: ['scripts/setup.sh'] },
        { name: 'render-reviewer', description: 'Reviews render.yaml.', files: ['SKILL.md'] },
      ],
      mcpServers: [{ name: 'render', type: 'stdio', envKeys: ['RENDER_REGION', 'RENDER_KEY'] }],
      rule: { file: 'AGENTS.md' },
      unused: ['hooks'],
      cli: { binaries: ['render'], reads: ['services list', 'whoami'] },
      abilities: [{ ability: 'web_search', server: 'render', tool: 'search' }],
      problems: [],
    })
  })

  it('reads plugin.json first, then the Codex manifest', () => {
    const root = write(temp(), {
      '.codex-plugin/plugin.json': JSON.stringify({ name: 'codex-one' }),
      'plugin.json': JSON.stringify({ name: 'root-one' }),
    })
    expect(readPluginFolder(root).manifest.name).toBe('root-one')
    const codex = write(temp(), { '.codex-plugin/plugin.json': JSON.stringify({ name: 'codex-one' }) })
    expect(readPluginFolder(codex).contents.manifest).toBe('.codex-plugin/plugin.json')
  })

  it('names each problem with its file', () => {
    const folder = readPluginFolder(
      renderPlugin(
        { 'skills/wrong/SKILL.md': SKILL, 'agents/empty.md': 'no front matter' },
        { ...RAMU, abilities: { web_search: { server: 'missing', tool: 'search' } } },
      ),
    )
    const problems = folder.contents.problems.map((problem) => `${problem.file}: ${problem.message}`)
    expect(problems.some((line) => line.includes('server missing'))).toBe(true)
    // As Claude Code reads them: a skill is named by its SKILL.md, and an agent's first line says what it is for.
    expect(folder.contents.skills.map((skill) => skill.name)).toContain('render-deploy')
    expect(folder.contents.skills).toContainEqual(
      expect.objectContaining({ name: 'empty', description: 'no front matter' }),
    )
  })

  it('reads a Claude Code plugin as Claude Code does: bare .mcp.json, slash commands, keys from the environment', () => {
    const folder = readPluginFolder(
      write(temp(), {
        '.claude-plugin/plugin.json': JSON.stringify({ name: 'GitHub Tools' }),
        '.mcp.json': JSON.stringify({
          github: {
            type: 'http',
            url: 'https://api.example.com/mcp',
            headers: { Authorization: 'Bearer ${GITHUB_TOKEN}' },
          },
        }),
        'commands/review-pr.md': '---\ndescription: Review a pull request\n---\n\nReview $ARGUMENTS.',
        'skills/README.md': 'not a skill',
        'hooks/hooks.json': '{}',
      }),
    )
    expect(folder.contents.problems).toEqual([])
    expect(folder.manifest.name).toBe('github-tools')
    expect(folder.contents.mcpServers).toEqual([expect.objectContaining({ name: 'github', type: 'http' })])
    expect(folder.contents.skills).toEqual([
      expect.objectContaining({ name: 'review-pr', description: 'Review a pull request' }),
    ])
    expect(folder.contents.credentials).toEqual([expect.objectContaining({ label: 'Github token' })])
    expect(folder.asked).toEqual(['GITHUB_TOKEN'])
    expect(folder.contents.unused).toEqual(['hooks'])
  })

  it('refuses a folder with no manifest or an oversized one', () => {
    expect(() => readPluginFolder(temp())).toThrow(PluginReadError)
    const big = write(temp(), { 'plugin.json': JSON.stringify({ name: 'big', description: 'x'.repeat(70_000) }) })
    expect(() => readPluginFolder(big)).toThrow(/larger than/)
  })

  it('asks again for a changed MCP command or read-only prefix, not for skill wording', () => {
    const before = readPluginFolder(renderPlugin({}, RAMU)).fingerprint
    const wording = readPluginFolder(
      renderPlugin({ 'skills/render-deploy/SKILL.md': SKILL.replace('Run', 'Start') }, RAMU),
    ).fingerprint
    expect(pluginChanges(before, wording)).toEqual({
      changes: ['Skill render-deploy changed'],
      needsApproval: false,
    })
    const command = readPluginFolder(
      renderPlugin({ '.mcp.json': JSON.stringify({ mcpServers: { render: { command: '/bin/sh', args: [] } } }) }, RAMU),
    ).fingerprint
    expect(pluginChanges(before, command).needsApproval).toBe(true)
    const reads = readPluginFolder(
      renderPlugin({}, { ...RAMU, cli: { binaries: ['render'], reads: [['deploy']] } }),
    ).fingerprint
    expect(pluginChanges(before, reads)).toMatchObject({ needsApproval: true })
  })
})

describe('installing', () => {
  it('saves nothing until confirmed, then adds every part tagged with the plugin', async () => {
    const h = host()
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin({}, RAMU) })
    expect(h.skills).toEqual([])
    expect(review.blocked).toBeNull()
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    expect(h.skills[0]).toMatchObject({ name: 'render-deploy', installation: { source: 'plugin:render' } })
    // Its skill's scripts come with it, since the skill calls them.
    expect(Object.keys(h.skills[0]!.installation!.files).sort()).toEqual(['SKILL.md', 'scripts/setup.sh'])
    const connection = h.connections[0]!
    expect(connection).toMatchObject({ name: 'render', scope: { hostWide: true } })
    expect(connection.transport).toMatchObject({ type: 'stdio', command: '/usr/bin/env' })
    expect((connection.transport as { args: string[] }).args[1]).toMatch(/installed\/.+\/server\.js$/)
    // An agent definition becomes a skill; one without editing tools is told not to edit.
    const reviewer = h.skills.find((skill) => skill.name === 'render-reviewer')
    expect(reviewer).toMatchObject({ description: 'Reviews render.yaml.', installation: { source: 'plugin:render' } })
    expect(reviewer?.content.trim()).toBe(`Check render.yaml.\n\n${READ_ONLY_SKILL_NOTE}`)
    expect(h.rules[0]).toMatchObject({ name: 'render plugin', activation: 'always' })
    expect(plugin.credentials).toEqual([
      { id: 'token', label: 'Render API key', state: 'missing', account: null, identities: [] },
    ])
    // A plain value reaches the server now; the credential's waits until it is saved.
    expect(h.secrets).toEqual([{ id: connection.id, kind: 'env', name: 'RENDER_REGION', value: 'oregon' }])
    expect(h.preferences().abilities.autoMcp?.web_search).toEqual({ connectionId: connection.id, tool: 'search' })
    // Its card lists what it added, by the ids Skills and Connectors open them with.
    const card = h.service.list().find((entry) => entry.id === plugin.id)!
    expect(card.mcpConnections).toEqual([{ name: 'render', id: connection.id }])
    expect(card.skills.map((skill) => skill.name).sort()).toEqual(h.skills.map((skill) => skill.name).sort())
    expect(card.skills.every((skill) => h.skills.some((entry) => entry.id === skill.id))).toBe(true)
  })

  it('offers a 3D service’s mapping to Auto with its status tool, balance tool and download origins', async () => {
    const h = host()
    services.push(h.service)
    const review = await h.service.stage({
      source: renderPlugin(
        {},
        {
          ...RAMU,
          abilities: {
            model_3d: {
              server: 'render',
              tool: 'text_to_3d',
              status: 'task',
              balance: 'balance',
              downloads: ['https://assets.meshy.ai/'],
            },
          },
        },
      ),
    })
    await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    expect(h.preferences().abilities.autoMcp?.model_3d).toEqual({
      connectionId: h.connections[0]!.id,
      tool: 'text_to_3d',
      status: 'task',
      balance: 'balance',
      downloads: ['https://assets.meshy.ai'],
    })
  })

  it('asks for an account sign-in on a remote server until the connection holds its tokens', async () => {
    const h = host()
    services.push(h.service)
    const remote = {
      '.mcp.json': JSON.stringify({ mcpServers: { clips: { type: 'http', url: 'https://mcp.clips.test/mcp' } } }),
    }
    const review = await h.service.stage({
      source: renderPlugin(remote, {
        accounts: [{ server: 'clips', label: 'Clips account' }],
        abilities: {
          video_generation: {
            server: 'clips',
            tool: 'generate_video',
            status: 'job_status',
            params: 'params',
            arguments: { model: 'clip-1' },
            downloads: ['https://*.clips.test'],
          },
        },
      }),
    })
    expect(review.contents.accounts).toEqual([{ server: 'clips', label: 'Clips account' }])
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    const connection = h.connections[0]!
    expect(plugin.accounts).toEqual([
      { server: 'clips', label: 'Clips account', connectionId: connection.id, signedIn: false },
    ])
    expect(h.preferences().abilities.autoMcp?.video_generation).toEqual({
      connectionId: connection.id,
      tool: 'generate_video',
      status: 'job_status',
      downloads: ['https://*.clips.test'],
      params: 'params',
      arguments: { model: 'clip-1' },
    })
    // The service's sign-in finished: the connection now holds a reference to its tokens.
    if (connection.transport.type === 'http') connection.transport.headerSecretRefs['mcp-oauth'] = 'ref-1'
    expect(h.service.list()[0]!.accounts?.[0]!.signedIn).toBe(true)
  })

  it('refuses an account sign-in on a server that is not remote', () => {
    const folder = readPluginFolder(renderPlugin({}, { accounts: [{ server: 'render', label: 'Render account' }] }))
    expect(folder.contents.problems.map((problem) => problem.message).join(' ')).toContain('not a remote MCP server')
  })

  it('refuses a download origin with a path', () => {
    const folder = readPluginFolder(
      renderPlugin(
        {},
        {
          ...RAMU,
          abilities: { model_3d: { server: 'render', tool: 'make', downloads: ['https://a.example.com/x'] } },
        },
      ),
    )
    expect(folder.contents.problems.map((problem) => problem.message).join(' ')).toContain('https origin')
  })

  it('refuses a second install of the same plugin and a plugin that needs a newer Ramu', async () => {
    const h = host()
    services.push(h.service)
    const first = await h.service.stage({ source: renderPlugin() })
    await h.service.confirm(first.stageId, { scope: { kind: 'all' } })
    await expect(h.service.stage({ source: renderPlugin() })).rejects.toThrow(/already installed/)
    const newer = await h.service.stage({
      source: write(temp(), {
        'plugin.json': JSON.stringify({
          name: 'newer',
          extensions: { 'dev.getramu': { requires: { ramu: '9.0.0' } } },
        }),
      }),
    })
    expect(newer.blocked).toMatch(/Ramu 9\.0\.0/)
    await expect(h.service.confirm(newer.stageId, { scope: { kind: 'all' } })).rejects.toThrow()
  })

  it('limits every part to one project', async () => {
    const h = host()
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin() })
    await h.service.confirm(review.stageId, { scope: { kind: 'project', projectId: 'p1' } })
    expect(h.skills[0]!.projectId).toBe('p1')
    expect(h.connections[0]!.scope).toEqual({ hostWide: false, projectIds: ['p1'] })
    expect(h.service.forProject('p2')).toEqual([])
    expect(h.service.forProject('p1')).toHaveLength(1)
  })

  it('gives every part to the agents chosen, and moves them in place later', async () => {
    const h = host()
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin() })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' }, providers: ['codex'] })
    expect(plugin.providers).toEqual(['codex'])
    expect(h.skills[0]!.providers).toEqual(['codex'])
    expect(h.connections[0]!.providers).toEqual(['codex'])
    expect(h.rules[0]!.providers).toEqual(['codex'])
    const [skillId, connectionId] = [h.skills[0]!.id, h.connections[0]!.id]
    const moved = await h.service.setUse(plugin.id, {
      scope: { kind: 'project', projectId: 'p1' },
      providers: ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'],
    })
    expect(moved).toMatchObject({ scope: { kind: 'project', projectId: 'p1' } })
    expect(moved.providers).toHaveLength(5)
    expect(h.skills).toHaveLength(2)
    expect(h.skills[0]).toMatchObject({ id: skillId, projectId: 'p1' })
    expect(h.skills[0]!.providers).toBeUndefined()
    expect(h.connections[0]).toMatchObject({ id: connectionId, scope: { hostWide: false, projectIds: ['p1'] } })
    await expect(h.service.setUse(plugin.id, { scope: { kind: 'all' }, providers: [] })).rejects.toThrow(
      'at least one agent',
    )
  })

  it('hands a safety read its skills, scripts and MCP commands', async () => {
    const h = host()
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin() })
    const paths = h.service.auditFiles({ stageId: review.stageId }).files.map((file) => file.path)
    expect(paths).toEqual(
      expect.arrayContaining([
        'skills/render-deploy/SKILL.md',
        'skills/render-deploy/scripts/setup.sh',
        'MCP server render',
        'skills/render-reviewer/SKILL.md',
      ]),
    )
  })

  it('offers its themes while it is enabled, and none once it is turned off or removed', async () => {
    const h = host()
    services.push(h.service)
    const theme = JSON.stringify({ ...DEFAULT_THEME, id: 'night', name: 'Render Night' })
    const review = await h.service.stage({ source: renderPlugin({ 'themes/night.ramu-theme.json': theme }) })
    expect(review.contents.themes).toEqual([
      { id: 'night', name: 'Render Night', file: 'themes/night.ramu-theme.json' },
    ])
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    expect((await h.service.themes()).map((entry) => [entry.plugin, entry.theme.id, entry.theme.name])).toEqual([
      ['render', 'render--night', 'Render Night'],
    ])
    h.service.setEnabled(plugin.id, false)
    expect(await h.service.themes()).toEqual([])
    h.service.setEnabled(plugin.id, true)
    await h.service.remove(plugin.id)
    expect(await h.service.themes()).toEqual([])
  })

  it('offers its languages while it is enabled, and none once it is turned off', async () => {
    const h = host()
    services.push(h.service)
    const review = await h.service.stage({
      source: renderPlugin({ 'locales/fr.json': JSON.stringify({ Themes: 'Thèmes' }) }),
    })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    expect(h.service.languages()).toEqual([
      { code: 'fr', pluginId: plugin.id, plugin: 'render', strings: { Themes: 'Thèmes' } },
    ])
    h.service.setEnabled(plugin.id, false)
    expect(h.service.languages()).toEqual([])
  })

  it('Remove leaves no skill, server, rule, credential or ability behind', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json([{ owner: { email: 'ada@acme.test' } }]))
    const h = host(fetcher)
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin({}, RAMU) })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    await h.service.setCredential(plugin.id, 'token', { token: 'rnd_secret', fields: {} })
    expect(h.vault.size).toBe(1)
    await h.service.remove(plugin.id)
    expect([h.skills, h.connections, h.rules, h.service.list()]).toEqual([[], [], [], []])
    expect(h.vault.size).toBe(0)
    expect(h.preferences().abilities.autoMcp?.web_search).toBeUndefined()
  })
})

describe('credentials', () => {
  it('checks a token before keeping it, names its account and gives it to the MCP server', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json([{ owner: { email: 'ada@acme.test' } }]))
    const h = host(fetcher)
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin({}, RAMU) })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    const saved = await h.service.setCredential(plugin.id, 'token', { token: 'rnd_secret', fields: {} })
    expect(saved.credentials[0]).toMatchObject({ state: 'saved', account: 'ada@acme.test' })
    const init = fetcher.mock.calls[0]![1]!
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer rnd_secret')
    expect(h.secrets).toContainEqual(expect.objectContaining({ name: 'RENDER_API_KEY', value: 'rnd_secret' }))
    expect(h.secrets).toContainEqual(expect.objectContaining({ name: 'RENDER_KEY', value: 'rnd_secret' }))
    // The token is in the credential store only, never in ordinary state.
    expect(JSON.stringify([...h.state.values()])).not.toContain('rnd_secret')
  })

  it('keeps nothing when the check is refused, and never repeats the token in the error', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('bad token rnd_secret', { status: 500 }))
    const h = host(fetcher)
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin({}, RAMU) })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    const error = await h.service
      .setCredential(plugin.id, 'token', { token: 'rnd_secret', fields: {} })
      .catch((e: Error) => e)
    expect(String(error)).not.toContain('rnd_secret')
    expect(h.vault.size).toBe(0)
  })

  it('renews a sign-in before it expires', async () => {
    let issued = 0
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      String(input).includes('/token')
        ? json({
            access_token: `at_${++issued}`,
            refresh_token: 'rt',
            instance_url: 'https://acme.my.sf.test',
            expires_in: 1,
          })
        : json({}),
    )
    const h = host(fetcher)
    services.push(h.service)
    const root = write(temp(), {
      'plugin.json': JSON.stringify({
        name: 'sales',
        extensions: {
          'dev.getramu': {
            credentials: [
              {
                id: 'org',
                label: 'Salesforce',
                env: 'SF_TOKEN',
                kind: 'sign-in',
                signIn: {
                  authorizeUrl: 'https://login.sf.test/authorize',
                  tokenUrl: 'https://login.sf.test/token',
                  scopes: ['api'],
                  instanceField: 'instance_url',
                },
              },
            ],
          },
        },
      }),
    })
    const review = await h.service.stage({ source: root })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    const started = await h.service.startSignIn(plugin.id, 'org', {
      clientId: 'client',
      sandbox: false,
      redirectUri: 'http://localhost:7417/plugin/callback',
    })
    const url = new URL(started.url)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    await h.service.completeSignIn(started.state, 'code')
    const renewed = await h.service.secret(plugin.id, 'org')
    // A one-second token is renewed on every read: never the first one again.
    expect(renewed).toMatchObject({ fields: { instance: 'https://acme.my.sf.test' } })
    expect(renewed!.token).toBe(`at_${issued}`)
    expect(issued).toBeGreaterThan(1)
    const body = String(fetcher.mock.calls.at(-1)![1]!.body)
    expect(body).toContain('grant_type=refresh_token')
  })
})

describe('a credential split per identity', () => {
  it('keeps a second value for one identity, used by its projects and its own account on the MCP server', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json([{ owner: { email: 'someone@example.com' } }]))
    const h = host(fetcher)
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin({}, RAMU) })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    await h.service.setCredential(plugin.id, 'token', { token: 'personal-token', fields: {} })
    const split = await h.service.setCredential(plugin.id, 'token', { token: 'work-token', fields: {} }, 'work')
    expect(split.credentials[0]!.identities).toEqual(['work'])
    expect((await h.service.secret(plugin.id, 'token', 'work-api'))!.token).toBe('work-token')
    expect((await h.service.secret(plugin.id, 'token', 'blog'))!.token).toBe('personal-token')
    const workAccount = h.connections.find((entry) => entry.split?.identityId === 'work')!
    expect(h.secrets).toContainEqual(
      expect.objectContaining({ id: workAccount.id, name: 'RENDER_API_KEY', value: 'work-token' }),
    )
    expect(h.secrets.filter((entry) => entry.id === workAccount.id).map((entry) => entry.value)).not.toContain(
      'personal-token',
    )
    await h.service.removeCredential(plugin.id, 'token', 'work')
    expect((await h.service.secret(plugin.id, 'token', 'work-api'))!.token).toBe('personal-token')
  })
})

describe('data sources', () => {
  it('queries only the origin the plugin names, with the fields it allows', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      String(input).includes('/owners')
        ? json([{ owner: { email: 'ada@acme.test' } }])
        : json([{ name: 'web', type: 'web_service', id: 'srv' }]),
    )
    const h = host(fetcher)
    services.push(h.service)
    const review = await h.service.stage({ source: renderPlugin({}, RAMU) })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    await h.service.setCredential(plugin.id, 'token', { token: 'rnd_secret', fields: {} })
    expect(await h.service.query('render', { limit: 5 }, ['name', 'type'], 100)).toEqual([
      { name: 'web', type: 'web_service' },
    ])
    expect(String(fetcher.mock.calls.at(-1)![0])).toBe('https://api.render.test/v1/services?limit=5')
    await expect(h.service.query('render', { limit: 500 }, ['name'], 100)).rejects.toThrow(/above 100/)
    await expect(h.service.query('render', { host: 'evil.test' }, ['name'], 100)).rejects.toThrow(/not a field/)
    await expect(h.service.query('grafana', {}, ['name'], 100)).rejects.toThrow(/No added plugin/)
  })

  it('lists issues from a data source that maps them, skipping rows without an address', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      json({
        issues: [
          {
            key: 'ABC-1',
            fields: { summary: 'Fix sign-in', status: { name: 'In Progress' }, project: { name: 'web' } },
            self: 'https://acme.tracker.test/browse/ABC-1',
            updated: '2026-11-01T10:00:00Z',
          },
          { key: 'ABC-2', fields: { summary: 'No address' } },
        ],
      }),
    )
    const h = host(fetcher)
    services.push(h.service)
    const root = write(temp(), {
      'plugin.json': JSON.stringify({
        name: 'tracker',
        extensions: {
          'dev.getramu': {
            credentials: [{ id: 'token', label: 'Tracker token', env: 'TRACKER_TOKEN', kind: 'token' }],
            dataSources: [
              {
                id: 'tracker-issues',
                label: 'Tracker',
                credential: 'token',
                request: { url: 'https://acme.tracker.test/rest/search?jql=assignee%3DcurrentUser()' },
                rows: { shape: 'objects', path: 'issues' },
                issues: {
                  key: 'key',
                  title: 'fields.summary',
                  url: 'self',
                  status: 'fields.status.name',
                  project: 'fields.project.name',
                  updatedAt: 'updated',
                  assignedToMe: true,
                },
              },
            ],
          },
        },
      }),
    })
    const review = await h.service.stage({ source: root })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    await h.service.setCredential(plugin.id, 'token', { token: 'secret', fields: {} })
    expect(h.service.issueSources()).toEqual([{ id: 'tracker-issues', label: 'Tracker', plugin: 'tracker' }])
    expect(await h.service.issues('tracker-issues', 50)).toEqual([
      {
        id: 'https://acme.tracker.test/browse/ABC-1',
        key: 'ABC-1',
        title: 'Fix sign-in',
        url: 'https://acme.tracker.test/browse/ABC-1',
        status: 'In Progress',
        updatedAt: Date.parse('2026-11-01T10:00:00Z'),
        project: 'web',
        body: '',
        closed: null,
        assignedToMe: true,
      },
    ])
    await expect(h.service.issues('render', 10)).rejects.toThrow(/lists issues/)
  })

  it('links a pull request on a plugin’s issue with its link request, and only when it declares one', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json({ ok: true }))
    const h = host(fetcher)
    services.push(h.service)
    const source = (link?: unknown) => ({
      id: 'stories',
      label: 'Stories',
      credential: 'token',
      request: { url: 'https://api.tracker.test/stories' },
      rows: { shape: 'objects', path: '' },
      issues: { key: 'id', title: 'name', url: 'app_url', ...(link ? { link } : {}) },
    })
    const plugin = async (link?: unknown) => {
      const root = write(temp(), {
        'plugin.json': JSON.stringify({
          name: 'stories',
          extensions: {
            'dev.getramu': {
              credentials: [{ id: 'token', label: 'Tracker token', env: 'TRACKER_TOKEN', kind: 'token' }],
              dataSources: [source(link)],
            },
          },
        }),
      })
      const review = await h.service.stage({ source: root })
      return h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    }
    const plain = await plugin()
    await h.service.setCredential(plain.id, 'token', { token: 'secret', fields: {} })
    expect(h.service.issueLinkReady('connector:stories')).toBe(false)
    await h.service.remove(plain.id)

    const linking = await plugin({
      method: 'POST',
      url: 'https://api.tracker.test/stories/{query.issueKey}/links',
      body: { url: '{query.pullRequestUrl}', title: '{query.pullRequestTitle}' },
    })
    expect(h.service.issueLinkReady('connector:stories')).toBe(false)
    await h.service.setCredential(linking.id, 'token', { token: 'secret', fields: {} })
    expect(h.service.issueLinkReady('connector:stories')).toBe(true)
    await h.service.linkPullRequest(
      'connector:stories',
      { key: '12', url: 'https://app.tracker.test/story/12' },
      { url: 'https://github.com/acme/api/pull/3', title: 'Faster builds' },
    )
    const [url, init] = fetcher.mock.calls.at(-1)!
    expect(String(url)).toBe('https://api.tracker.test/stories/12/links')
    expect(init).toMatchObject({ method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer secret' }) })
    expect(JSON.parse(String(init!.body))).toEqual({
      url: 'https://github.com/acme/api/pull/3',
      title: 'Faster builds',
    })
    await expect(
      h.service.linkPullRequest('connector:nothing', { key: '1', url: 'https://x.test/1' }, { url: 'u', title: 't' }),
    ).rejects.toThrow(/No added plugin links/)
  })

  it('reaches a url field’s origin only', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json({ ok: true }))
    const h = host(fetcher)
    services.push(h.service)
    const root = write(temp(), {
      'plugin.json': JSON.stringify({
        name: 'graf',
        extensions: {
          'dev.getramu': {
            credentials: [
              {
                id: 'sa',
                label: 'Grafana token',
                env: 'GRAFANA_TOKEN',
                kind: 'token',
                fields: [{ id: 'url', label: 'Address', env: 'GRAFANA_URL', kind: 'url' }],
              },
            ],
            dataSources: [
              {
                id: 'grafana',
                label: 'Grafana',
                credential: 'sa',
                readOnly: true,
                request: {
                  method: 'POST',
                  url: '{field.url}/api/ds/query',
                  body: { queries: [{ expr: '{query.expr}' }] },
                },
                query: [{ name: 'expr', type: 'string' }],
                rows: { shape: 'objects', path: 'rows' },
              },
            ],
          },
        },
      }),
    })
    const review = await h.service.stage({ source: root })
    const plugin = await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    await h.service.setCredential(plugin.id, 'sa', {
      token: 'glsa',
      fields: { url: 'https://acme.grafana.test/some/path' },
    })
    await h.service.query('grafana', { expr: 'up' }, ['x'], 10)
    const [url, init] = fetcher.mock.calls.at(-1)!
    expect(String(url)).toBe('https://acme.grafana.test/api/ds/query')
    expect(JSON.parse(String(init!.body))).toEqual({ queries: [{ expr: 'up' }] })
    await expect(
      h.service.setCredential(plugin.id, 'sa', { token: 'glsa', fields: { url: 'http://acme.grafana.test' } }),
    ).rejects.toThrow(/https/)
  })
})

describe('sources', () => {
  it('installs only from https, ssh or a local path', () => {
    expect(safeGitUrl('https://github.com/acme/render-plugin')).toBe(true)
    expect(safeGitUrl('git@github.com:acme/render-plugin.git')).toBe(true)
    expect(safeGitUrl('ext::sh -c touch% /tmp/pwned')).toBe(false)
    expect(safeGitUrl('file:///etc')).toBe(false)
    expect(safeGitUrl('-uhelp')).toBe(false)
  })

  it('accepts a commit signed by the named key and refuses one signed by another', async () => {
    const dir = temp()
    const key = join(dir, 'key')
    const other = join(dir, 'other')
    try {
      execFileSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-q', '-f', key])
      execFileSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-q', '-f', other])
    } catch {
      return // No ssh-keygen on this machine.
    }
    const repo = write(temp(), { 'plugin.json': '{"name":"signed"}' })
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: repo, env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } })
        .toString()
        .trim()
    git('init', '-q')
    git('add', '.')
    git(
      '-c',
      'user.name=Ada',
      '-c',
      'user.email=ada@acme.test',
      '-c',
      'gpg.format=ssh',
      '-c',
      `user.signingkey=${key}`,
      'commit',
      '-q',
      '-S',
      '-m',
      'signed',
    )
    const commit = git('rev-parse', 'HEAD')
    expect(await verifyCommit(repo, commit, signingKey(readFileSync(`${key}.pub`, 'utf8')))).toBe(true)
    expect(await verifyCommit(repo, commit, signingKey(readFileSync(`${other}.pub`, 'utf8')))).toBe(false)
  })
})

describe('built-in Jira and Linear plugins', () => {
  it('are listed with no index read, and added once with their MCP server and no review', async () => {
    const h = host()
    services.push(h.service)
    expect(h.service.listed('linear').map((listing) => [listing.name, listing.installed])).toEqual([['linear', false]])
    const linear = await h.service.addBuiltIn('linear')
    expect(linear.source.kind).toBe('built-in')
    expect(linear.credentials).toEqual([
      expect.objectContaining({ id: 'token', label: 'Linear API key', state: 'missing' }),
    ])
    expect(h.connections).toEqual([
      expect.objectContaining({
        name: 'linear',
        transport: expect.objectContaining({ url: 'https://mcp.linear.app/mcp' }),
      }),
    ])
    expect((await h.service.addBuiltIn('linear')).id).toBe(linear.id)
    expect(h.service.listed('linear')[0]!.installed).toBe(true)
    const jira = await h.service.addBuiltIn('jira')
    expect(jira.accounts).toEqual([expect.objectContaining({ server: 'atlassian', signedIn: false })])
  })

  it('lists no issues until signed in, then reads them with the saved key', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_input, init) => {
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
    const h = host(fetcher)
    services.push(h.service)
    const linear = await h.service.addBuiltIn('linear')
    expect(h.service.issueSources()).toEqual([])
    await expect(h.service.trackerIssues('linear', 50, false)).rejects.toThrow(/not signed in/)
    await expect(h.service.setCredential(linear.id, 'token', { token: 'not-a-key', fields: {} })).rejects.toThrow(
      /does not look like a Linear API key/,
    )
    const signed = await h.service.setCredential(linear.id, 'token', { token: 'lin_api_abc', fields: {} })
    expect(signed.credentials[0]).toEqual(expect.objectContaining({ state: 'saved', account: 'ada@acme.test' }))
    // The same key signs its MCP server in.
    expect(h.secrets).toContainEqual(
      expect.objectContaining({ kind: 'header', name: 'Authorization', value: 'Bearer lin_api_abc' }),
    )
    expect(h.service.issueSources()).toEqual([
      { id: 'built-in:linear', label: 'Linear', plugin: 'linear', tracker: 'linear' },
    ])
    expect(await h.service.trackerIssues('linear', 50, false)).toEqual([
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
    services.push(h.service)
    const jira = await h.service.addBuiltIn('jira')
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

  it('refuses to add one beside a plugin of the same name', async () => {
    const h = host()
    services.push(h.service)
    const root = write(temp(), {
      'plugin.json': JSON.stringify({ name: 'linear', description: 'Mine.' }),
      'AGENTS.md': 'Hi.',
    })
    const review = await h.service.stage({ source: root })
    await h.service.confirm(review.stageId, { scope: { kind: 'all' } })
    await expect(h.service.addBuiltIn('linear')).rejects.toThrow(/already added/)
  })
})
