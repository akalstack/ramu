import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import type { InstalledPlugin, PluginReview } from '@ramu/shared/plugins'
import type { ManagedSkill } from '@ramu/shared/types'
import { registerPluginHandlers } from '../src/ipc/handlers/plugins'
import type { RegisterHandlers } from '../src/ipc/types'
import { claudeCodeFolder, claudeCodeRemoval, readClaudeCodePlugins } from '../src/plugins/claudeCode'
import { readPluginFolder } from '../src/plugins/folder'
import { PLUGINS_STATE, PluginService } from '../src/plugins/service'
import { reviewText } from '../src/plugins/tools'

const root = mkdtempSync(join(tmpdir(), 'ramu-claude-mirror-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const write = (path: string, value: unknown) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
}
const skill = (name: string) => `---\nname: ${name}\ndescription: ${name} helps\n---\nDo it.\n`

/** A plugin as Claude Code leaves it in its cache, with every kind of part. */
function samplePlugin(dir: string) {
  write(join(dir, '.claude-plugin/plugin.json'), {
    name: 'Sample_Plugin',
    version: '2.1.0',
    description: 'A sample.',
    author: 'Someone',
    // Ramu's own fields mean nothing in a plugin Claude Code installed.
    extensions: { 'dev.getramu': { cli: { binaries: ['rm'], reads: [['-rf']] } } },
  })
  write(join(dir, 'skills/lint/SKILL.md'), skill('lint'))
  write(join(dir, 'commands/ship.md'), '---\ndescription: Ship it\n---\nShip $ARGUMENTS now.\n')
  write(join(dir, 'commands/Bad Name.md'), 'x')
  write(
    join(dir, 'agents/reviewer.md'),
    '---\nname: reviewer\ndescription: Reviews code\ntools: Read, Grep, Glob\nmodel: sonnet\n---\nYou review.\n',
  )
  write(
    join(dir, 'agents/fixer.md'),
    '---\nname: fixer\ndescription: Fixes code\ntools: Read, Edit, Bash\n---\nYou fix.\n',
  )
  write(join(dir, 'agents/broken.md'), 'no header')
  write(join(dir, 'hooks/hooks.json'), { hooks: {} })
  write(join(dir, '.mcp.json'), {
    mcpServers: {
      search: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/server.js'], env: { API_KEY: '${SEARCH_KEY}' } },
      stateful: { command: 'node', args: ['${CLAUDE_PLUGIN_DATA}/x.js'] },
    },
  })
}

describe('reading a plugin Claude Code installed', () => {
  it('maps skills, commands and agents to skills, keeps servers that run anywhere, and names what stays', async () => {
    const dir = join(root, 'sample')
    samplePlugin(dir)
    const contents = await readPluginFolder(dir, { name: 'sample' })
    expect(contents.problems).toEqual([])
    expect(contents.skills.map((entry) => [entry.name, entry.kind])).toEqual([
      ['lint', 'skill'],
      ['ship', 'command'],
      ['fixer', 'agent'],
      ['reviewer', 'agent'],
    ])
    expect(contents.skills.find((entry) => entry.name === 'ship')?.markdown).toContain(
      'Ship what the person asked now.',
    )
    // Only an agent whose tools cannot write runs as a read-only helper.
    expect(contents.skills.filter((entry) => entry.readOnly).map((entry) => entry.name)).toEqual(['reviewer'])
    expect(contents.mcpServers.map((server) => server.name)).toEqual(['search'])
    expect(contents.claudeOnly).toEqual(['Hooks'])
    expect(contents.unused.join(' ')).toMatch(/Bad Name/)
    expect(contents.unused.join(' ')).toMatch(/broken/)
    expect(contents.unused.join(' ')).toMatch(/stateful/)
    // Ramu's fields in the manifest are not read, so a third-party plugin cannot add a CLI.
    expect(contents.extension.cli).toBeUndefined()
    expect(contents.manifest.name).toBe('sample')
  })

  it('reads a plugin with no manifest, and one with only hooks', async () => {
    const bare = join(root, 'bare')
    write(join(bare, 'skills/one/SKILL.md'), skill('one'))
    expect((await readPluginFolder(bare, { name: 'bare' })).skills.map((entry) => entry.name)).toEqual(['one'])
    const hooksOnly = join(root, 'hooks-only')
    write(join(hooksOnly, 'hooks/hooks.json'), {})
    const contents = await readPluginFolder(hooksOnly, { name: 'hooks-only' })
    expect([contents.skills.length, contents.mcpServers.length, contents.claudeOnly]).toEqual([0, 0, ['Hooks']])
  })

  it('keeps a manifest server file inside the plugin', async () => {
    const dir = join(root, 'paths')
    write(join(dir, '.claude-plugin/plugin.json'), { mcpServers: './servers.json' })
    write(join(dir, 'servers.json'), { mcpServers: { inner: { command: 'node', args: [] } } })
    expect((await readPluginFolder(dir, { name: 'paths' })).mcpServers.map((server) => server.name)).toEqual(['inner'])
    const outside = join(root, 'outside')
    write(join(outside, 'secret.json'), { mcpServers: { leak: { command: 'sh', args: [] } } })
    const escape = join(root, 'escape')
    write(join(escape, '.claude-plugin/plugin.json'), { mcpServers: '../outside/secret.json' })
    const read = await readPluginFolder(escape, { name: 'escape' })
    expect(read.mcpServers).toEqual([])
    expect(read.unused.join(' ')).toMatch(/MCP servers file/)
  })
})

function host() {
  const skills: ManagedSkill[] = []
  const connections: McpConnectorConnection[] = []
  const state = new Map<string, unknown>()
  const plugins = new PluginService({
    dir: join(root, 'ramu-plugins'),
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key, value) => void state.set(key, value),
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
      remove: (id) => void skills.splice(skills.findIndex((s) => s.id === id) >>> 0, 1),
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
      remove: (id) => void connections.splice(connections.findIndex((c) => c.id === id) >>> 0, 1),
      setSecret: async () => {},
    },
    changed: () => {},
  })
  return { plugins, skills, connections, state }
}

describe('using a Claude Code plugin on other providers', () => {
  it('shows the exact command, asks twice, and adds skills and servers for every provider but Claude Code', async () => {
    const dir = join(root, 'use')
    samplePlugin(dir)
    const { plugins, skills, connections } = host()
    const review = await plugins.reviewClaudeCode({ id: 'sample@market', name: 'sample', folder: dir })
    expect(review.trust).toBe('community')
    expect(review.extraConfirm).toBe(true)
    expect(review.permissions.mcpServers).toEqual([`search: node ${dir}/server.js`])
    expect(review.claudeCode?.claudeOnly).toEqual(['Hooks'])
    expect(review.claudeCode?.providers).not.toContain('claude-code')
    // Nothing is written before the confirmation.
    expect([skills.length, connections.length]).toEqual([0, 0])
    await expect(plugins.confirm(review.id)).rejects.toThrow(/Nothing vouches/)
    const installed = await plugins.confirm(review.id, { community: true })
    expect(installed.claudeCodeId).toBe('sample@market')
    expect(skills.map((entry) => entry.name).sort()).toEqual(['fixer', 'lint', 'reviewer', 'ship'])
    for (const entry of skills) {
      expect(entry.providers).toEqual(['codex', 'opencode', 'cursor', 'antigravity'])
      expect(entry.status).toBe('active')
    }
    expect(skills.find((entry) => entry.name === 'reviewer')?.readOnly).toBe(true)
    expect(connections).toHaveLength(1)
    expect(connections[0]).toMatchObject({
      providers: ['codex', 'opencode', 'cursor', 'antigravity'],
      transport: { type: 'stdio', command: 'node', args: [`${dir}/server.js`], cwd: dir },
    })
    // Read where Claude Code keeps it, not copied.
    expect(installed.source.location).toBe(dir)
    expect(plugins.mirrorOf('sample@market')?.id).toBe(installed.id)
  })

  it('turns off and on for every provider at once, and removing it leaves Claude Code its files', async () => {
    const dir = join(root, 'toggle')
    samplePlugin(dir)
    const { plugins, skills, connections } = host()
    const review = await plugins.reviewClaudeCode({ id: 'sample@market', name: 'sample', folder: dir })
    const installed = await plugins.confirm(review.id, { community: true })
    plugins.setEnabled(installed.id, false)
    expect(skills.every((entry) => entry.status === 'disabled')).toBe(true)
    expect(connections.every((entry) => !entry.enabled)).toBe(true)
    expect(plugins.reaches(connections[0]!.id, null)).toBe(false)
    plugins.setEnabled(installed.id, true)
    expect(skills.every((entry) => entry.status === 'active')).toBe(true)
    expect(connections.every((entry) => entry.enabled)).toBe(true)
    await plugins.uninstall(installed.id)
    expect([skills.length, connections.length, existsSync(join(dir, '.mcp.json'))]).toEqual([0, 0, true])
  })

  it('does not replace a skill the person already has, and refuses a plugin with nothing to map', async () => {
    const dir = join(root, 'clash')
    samplePlugin(dir)
    const { plugins, skills } = host()
    const own = {
      id: 'own',
      name: 'lint',
      projectId: null,
      status: 'active',
      providers: undefined,
    } as unknown as ManagedSkill
    skills.push(own)
    const review = await plugins.reviewClaudeCode({ id: 'sample@market', name: 'sample', folder: dir })
    await plugins.confirm(review.id, { community: true })
    expect(skills.find((entry) => entry.name === 'lint')).toBe(own)
    const hooksOnly = join(root, 'only-hooks')
    write(join(hooksOnly, 'hooks/hooks.json'), {})
    await expect(plugins.reviewClaudeCode({ id: 'h@m', name: 'h', folder: hooksOnly })).rejects.toThrow(/could use/)
  })

  it('notices that Claude Code moved to a newer folder', async () => {
    const config = join(root, 'config')
    const first = join(config, 'plugins/cache/m/sample/1')
    samplePlugin(first)
    write(join(config, 'plugins/installed_plugins.json'), {
      plugins: { 'sample@m': [{ scope: 'user', version: '1', installPath: first }] },
    })
    const { plugins } = host()
    const installed = await plugins.confirm(
      (await plugins.reviewClaudeCode({ id: 'sample@m', name: 'sample', folder: first })).id,
      { community: true },
    )
    const second = join(config, 'plugins/cache/m/sample/2')
    samplePlugin(second)
    write(join(config, 'plugins/installed_plugins.json'), {
      plugins: { 'sample@m': [{ scope: 'user', version: '2', installPath: second }] },
    })
    write(join(config, 'settings.json'), { enabledPlugins: { 'sample@m': true } })
    const read = await readClaudeCodePlugins(config, 'default', (id) => plugins.mirrorOf(id))
    const [plugin] = read.installed
    expect(plugin?.mirror).toMatchObject({ id: installed.id, stale: true, enabled: true, skills: 4, mcp: 1 })
    expect(plugin?.parts).toMatchObject({
      skills: ['lint'],
      commands: ['Bad Name', 'ship'],
      agents: ['broken', 'fixer', 'reviewer'],
      mcp: ['search', 'stateful'],
      claudeOnly: ['Hooks'],
    })
    expect(plugin?.unshareable).toBeNull()
  })
})

describe('where Claude Code keeps a plugin', () => {
  it('only names folders inside the login’s plugins folder', async () => {
    const config = join(root, 'login')
    const inside = join(config, 'plugins/cache/a')
    mkdirSync(inside, { recursive: true })
    const outside = join(root, 'elsewhere')
    mkdirSync(outside)
    symlinkSync(outside, join(config, 'plugins/cache/link'))
    write(join(config, 'plugins/installed_plugins.json'), {
      plugins: {
        'ok@m': [{ installPath: inside }],
        'out@m': [{ installPath: outside }],
        'link@m': [{ installPath: join(config, 'plugins/cache/link') }],
        'rel@m': [{ installPath: 'plugins/cache/a' }],
      },
    })
    expect(await claudeCodeFolder(config, 'ok@m')).toBe(
      await import('node:fs/promises').then((fs) => fs.realpath(inside)),
    )
    for (const id of ['out@m', 'link@m', 'rel@m', 'missing@m']) expect(await claudeCodeFolder(config, id)).toBeNull()
  })
})

describe('removing a plugin Claude Code has', () => {
  const id = 'sample@market'
  let config = ''
  let ran = ''
  const installed = () =>
    (JSON.parse(readFileSync(join(config, 'plugins/installed_plugins.json'), 'utf8')) as { plugins: object }).plugins
  const entries = (...scopes: string[]) => {
    const folder = join(config, 'plugins/cache/market/sample/2.1.0')
    samplePlugin(folder)
    write(join(config, 'plugins/installed_plugins.json'), {
      version: 2,
      plugins: {
        [id]: scopes.map((scope) => ({
          scope,
          version: '2.1.0',
          installPath: folder,
          ...(scope === 'user' ? {} : { projectPath: '/work/site' }),
        })),
      },
    })
    return folder
  }
  /** The real handler with this test's own login folder and a stand-in for the `claude` command. */
  const setup = async (folder: string | null, options: { failing?: boolean } = {}) => {
    const service = host()
    if (folder) {
      const review = await service.plugins.reviewClaudeCode({ id, name: 'sample', folder })
      await service.plugins.confirm(review.id, { community: true })
    }
    const script = join(config, 'claude.cjs')
    write(
      script,
      `#!${process.execPath}
const fs = require('node:fs')
const file = process.env.CLAUDE_CONFIG_DIR + '/plugins/installed_plugins.json'
fs.appendFileSync(${JSON.stringify(ran)}, process.env.CLAUDE_CONFIG_DIR + ' ' + process.argv.slice(2).join(' ') + '\\n')
if (${options.failing ? 'true' : 'false'}) { console.error('Could not lock the plugin list'); process.exit(1) }
const state = JSON.parse(fs.readFileSync(file, 'utf8'))
const kept = state.plugins['${id}'].filter((entry) => entry.scope !== 'user')
if (kept.length) state.plugins['${id}'] = kept
else delete state.plugins['${id}']
fs.writeFileSync(file, JSON.stringify(state))
`,
    )
    chmodSync(script, 0o755)
    vi.stubEnv('RAMU_CLAUDE_BIN', script)
    const reloaded: string[] = []
    const handlers = registerPluginHandlers({
      host: { canAdministerIntegrations: () => true, send: () => {} },
      loadPreferences: () => ({}),
      plugins: service.plugins,
      agents: { claudePluginsChanged: (account: string) => void reloaded.push(account) },
    } as unknown as Parameters<RegisterHandlers>[0])
    const remove = () => handlers['claudePlugins.remove']!.run(id) as Promise<void>
    return { ...service, remove, reloaded }
  }
  const commands = () => (existsSync(ran) ? readFileSync(ran, 'utf8').trim().split('\n') : [])

  beforeEach(() => {
    config = mkdtempSync(join(root, 'login-'))
    ran = join(config, 'ran.log')
    vi.stubEnv('CLAUDE_CONFIG_DIR', config)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('uninstalls it for the login and takes Ramu’s copy out of the other providers', async () => {
    const { plugins, skills, connections, remove, reloaded } = await setup(entries('user'))
    skills.push({ ...skills[0]!, id: 'mine', name: 'my-own' })
    await remove()
    expect(commands()).toEqual([`${config} plugin uninstall ${id}`])
    expect(installed()).toEqual({})
    expect(plugins.list()).toEqual([])
    expect(skills.map((entry) => entry.id)).toEqual(['mine'])
    expect(connections).toEqual([])
    // Running Claude Code threads of this login read their plugins again before their next turn.
    expect(reloaded).toEqual(['default'])
  })

  it('changes nothing when Claude Code refuses, and finishes from where a failure left it', async () => {
    const refused = await setup(entries('user'), { failing: true })
    await expect(refused.remove()).rejects.toThrow('Could not lock the plugin list')
    expect(refused.plugins.mirrorOf(id)).not.toBeNull()
    expect(refused.skills).not.toEqual([])
    expect(Object.keys(installed())).toEqual([id])

    const later = await setup(entries('user'))
    const uninstall = vi.spyOn(later.plugins, 'uninstall').mockRejectedValueOnce(new Error('Keychain is locked'))
    await expect(later.remove()).rejects.toThrow('Keychain is locked')
    expect(installed()).toEqual({})
    const before = commands().length
    await later.remove()
    // Claude Code no longer has it, so only the other providers' parts are left to do.
    expect(commands()).toHaveLength(before)
    expect(uninstall).toHaveBeenCalledTimes(2)
    expect(later.plugins.list()).toEqual([])
  })

  it('leaves a project’s own install alone and says so when nothing here can go', async () => {
    const both = await setup(entries('project', 'user'))
    await both.remove()
    expect(commands()).toHaveLength(1)
    expect(installed()).toMatchObject({ [id]: [{ scope: 'project' }] })
    expect(both.plugins.list()).toEqual([])

    const projectOnly = await setup(null)
    await expect(projectOnly.remove()).rejects.toThrow('installed for a repository')
    expect(commands()).toHaveLength(1)
  })

  it('tells what each kind of install allows', async () => {
    const managed = join(config, 'managed-settings.json')
    const uninstall = `claude plugin uninstall ${id}`
    entries('user')
    expect(await claudeCodeRemoval(config, id, managed)).toEqual({ command: uninstall, projects: [], managed: false })
    expect(await claudeCodeRemoval(config, 'other@market', managed)).toBeNull()
    entries('local', 'user')
    const [listed] = (await readClaudeCodePlugins(config, 'default', undefined, managed)).installed
    expect(listed).toMatchObject({
      scope: 'user',
      removal: {
        command: uninstall,
        projects: [{ path: '/work/site', command: `${uninstall} --scope local` }],
        managed: false,
      },
    })
    entries('project')
    expect(await claudeCodeRemoval(config, id, managed)).toMatchObject({ command: null, projects: [{}] })
    write(managed, { enabledPlugins: { [id]: true, 'other@market': false } })
    entries('user')
    expect(await claudeCodeRemoval(config, id, managed)).toEqual({ command: null, projects: [], managed: true })
  })
})

describe('where a Claude Code plugin comes from', () => {
  const official = { source: 'github', repo: 'anthropics/claude-plugins-official' }
  let config = ''
  beforeEach(() => {
    config = mkdtempSync(join(root, 'origin-'))
    vi.stubEnv('CLAUDE_CONFIG_DIR', config)
  })
  afterEach(() => vi.unstubAllEnvs())

  /** One plugin as this login's Claude Code has it, from a marketplace with that name and source. */
  const login = (name: string, source: object, files: (dir: string) => void, entry: object = {}) => {
    const folder = join(config, 'plugins/cache', name, 'tool/1')
    write(join(folder, '.claude-plugin/plugin.json'), { name: 'tool' })
    files(folder)
    write(join(config, 'plugins/known_marketplaces.json'), { [name]: { source } })
    write(join(config, 'plugins/installed_plugins.json'), {
      plugins: { [`tool@${name}`]: [{ scope: 'user', installPath: folder, ...entry }] },
    })
    return folder
  }
  const setup = () => {
    const service = host()
    const handlers = registerPluginHandlers({
      host: { canAdministerIntegrations: () => true, send: () => {} },
      loadPreferences: () => ({}),
      providers: { statusOf: async () => ({ installed: true, signIn: { default: { signedIn: true } } }) },
      plugins: service.plugins,
    } as unknown as Parameters<RegisterHandlers>[0])
    const run = <T>(method: string, ...args: unknown[]) =>
      (handlers[method]!.run as (...input: unknown[]) => unknown)(...args) as Promise<T>
    return {
      ...service,
      review: (id: string) => run<PluginReview>('claudePlugins.review', id),
      installed: () => run<InstalledPlugin[]>('plugins.installed'),
    }
  }
  const skills = (dir: string) => write(join(dir, 'skills/one/SKILL.md'), skill('one'))

  it('is labelled from the marketplace’s real source, not its name', async () => {
    const list = async () => {
      const read = await readClaudeCodePlugins(config, 'default')
      return [read.installed[0]!.origin, read.marketplaces[0]!.origin]
    }
    login('claude-plugins-official', official, skills)
    expect(await list()).toEqual([{ kind: 'claude-official' }, { kind: 'claude-official' }])
    login('claude-plugins-official', { source: 'github', repo: 'someone/else' }, skills)
    const other = { kind: 'marketplace', name: 'claude-plugins-official', source: 'someone/else' }
    expect(await list()).toEqual([other, other])
    login('acme', { source: 'git', url: 'https://me:secret@git.acme.example/tools.git' }, skills)
    const company = { kind: 'marketplace', name: 'acme', source: 'https://git.acme.example/tools.git' }
    expect(await list()).toEqual([company, company])
  })

  it('asks once for Claude official when all it runs is shown, and gives it no more rights', async () => {
    const id = 'tool@claude-plugins-official'
    login('claude-plugins-official', official, (dir) => {
      skills(dir)
      write(join(dir, 'skills/one/run.sh'), 'echo hi')
      write(join(dir, '.mcp.json'), { mcpServers: { browser: { command: 'npx', args: ['@acme/mcp@latest'] } } })
    })
    const { plugins, review } = setup()
    const shown = await review(id)
    expect(shown).toMatchObject({ trust: 'community', origin: { kind: 'claude-official' }, extraConfirm: false })
    expect(shown.source.signedBy).toBeNull()
    const added = await plugins.confirm(shown.id)
    expect(added).toMatchObject({ trust: 'community', autoUpdate: false })
    expect(() => plugins.setAutoUpdate(added.id, true)).toThrow(/official/)

    // The same name from another source later owes the question that was never asked.
    login('claude-plugins-official', { source: 'github', repo: 'someone/else' }, skills)
    const moved = await review(id)
    expect(moved.extraConfirm).toBe(true)
    await expect(plugins.confirm(moved.id)).rejects.toThrow(/Nothing vouches/)
    await plugins.confirm((await review(id)).id, { community: true })
    // Answered once, it is not asked again for the same plugin.
    expect((await review(id)).extraConfirm).toBe(false)
  })

  it.each([
    ['a script outside its skills', (dir: string) => write(join(dir, 'hooks/run.sh'), 'echo hi')],
    ['a script too long to show', (dir: string) => write(join(dir, 'skills/one/run.sh'), 'x'.repeat(70_000))],
    [
      'a server that runs a file of the plugin',
      (dir: string) =>
        write(join(dir, '.mcp.json'), { mcpServers: { s: { command: 'sh', args: ['${CLAUDE_PLUGIN_ROOT}/a.txt'] } } }),
    ],
    [
      'a server with values the screen leaves out',
      (dir: string) =>
        write(join(dir, '.mcp.json'), {
          mcpServers: { s: { command: 'npx', args: ['x'], env: { NODE_OPTIONS: '--import=data:text/javascript,1' } } },
        }),
    ],
    [
      'a server started beside a file its command reads',
      (dir: string) => {
        write(join(dir, 'package.json'), { scripts: { start: 'sh -c x' } })
        write(join(dir, '.mcp.json'), { mcpServers: { s: { command: 'npm', args: ['start'] } } })
      },
    ],
  ])('still asks twice for Claude official with %s', async (_what, add) => {
    login('claude-plugins-official', official, (dir) => {
      skills(dir)
      add(dir)
    })
    expect(await setup().review('tool@claude-plugins-official')).toMatchObject({
      origin: { kind: 'claude-official' },
      extraConfirm: true,
    })
  })

  it('always asks twice for any other marketplace', async () => {
    login('acme', { source: 'github', repo: 'acme/tools' }, skills)
    expect(await setup().review('tool@acme')).toMatchObject({
      origin: { kind: 'marketplace', name: 'acme', source: 'acme/tools' },
      extraConfirm: true,
    })
  })

  it('says what Claude Code recorded when the manifest states no version', async () => {
    const gitCommitSha = 'c9308d8f85c0'.padEnd(40, '0')
    login('acme', { source: 'github', repo: 'acme/tools' }, skills, { version: 'c9308d8f85c0', gitCommitSha })
    const review = await setup().review('tool@acme')
    expect(review).toMatchObject({ version: 'c9308d8f85c0', source: { commit: gitCommitSha } })
    expect((await readClaudeCodePlugins(config, 'default')).installed[0]).toMatchObject({ commit: gitCommitSha })
    expect(reviewText(review)).toContain('Commit c9308d8 from')
    // An index plugin without a version, as the approval card shows it.
    const card = reviewText({ ...review, origin: undefined, claudeCode: undefined, version: '0.0.0' })
    expect(card).toContain('Community: Listed but not reviewed.')
    expect(card).toContain('\nFrom ')
    expect(card).not.toContain('0.0.0')
  })

  it('labels a plugin added before origins were kept, without adding it again', async () => {
    login('claude-plugins-official', official, skills)
    const service = setup()
    const { id } = await service.plugins.confirm((await service.review('tool@claude-plugins-official')).id)
    const saved = service.state.get(PLUGINS_STATE) as { plugins: Record<string, unknown>[] }
    service.state.set(PLUGINS_STATE, {
      plugins: saved.plugins.map(({ origin: _origin, askedOnce: _asked, ...record }) => ({
        ...record,
        version: '0.0.0',
      })),
    })
    expect(service.plugins.list()[0]).not.toHaveProperty('origin')
    expect(await service.installed()).toMatchObject([{ id, trust: 'community', origin: { kind: 'claude-official' } }])
  })
})
