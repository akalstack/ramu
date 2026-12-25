import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import type { AgentSessionInfo, ManagedSkill } from '@ramu/shared/types'
import { ConnectorService } from '../src/connectors/service'
import { HostCredentialStore } from '../src/credentials/store'
import { registerPluginCliTools } from '../src/plugins/cli'
import { PluginService } from '../src/plugins/service'
import { BUILT_IN_INDEX_KEYS } from '../src/plugins/indexKeys'
import { readPluginFolder } from '../src/plugins/folder'
import { keyList } from './fixtures/indexKeys'

const root = mkdtempSync(join(tmpdir(), 'ramu-plugins-'))
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env }).toString().trim()

let haveKeys = true
const key = (name: string) => {
  const path = join(root, name)
  execFileSync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-q', '-C', name, '-f', path])
  return { path, pub: readFileSync(`${path}.pub`, 'utf8').trim() }
}

/** A repository whose commits are signed with `signer`. */
function repo(name: string, signer: { path: string }) {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  run(dir, 'init', '--quiet', '-b', 'main')
  run(dir, 'config', 'user.name', 'Test')
  run(dir, 'config', 'user.email', 'test@example.com')
  run(dir, 'config', 'gpg.format', 'ssh')
  run(dir, 'config', 'user.signingkey', signer.path)
  return dir
}
const commit = (dir: string, message: string, sign = true) => {
  run(dir, 'add', '-A')
  run(dir, 'commit', '--quiet', ...(sign ? ['-S'] : []), '-m', message)
  return run(dir, 'rev-parse', 'HEAD')
}
const write = (path: string, value: unknown) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2))
}

const vercelManifest = (network: string[]) => ({
  name: 'vercel',
  version: '1.0.0',
  description: 'Deploy to Vercel.',
  author: { name: 'Akalstack' },
  extensions: {
    'dev.getramu': {
      category: 'deploy',
      connectors: [
        {
          name: 'vercel',
          label: 'Vercel',
          description: 'Your Vercel projects.',
          key: { id: 'token', label: 'Vercel token', env: 'VERCEL_TOKEN', kind: 'token', scope: 'Full account' },
          servers: { vercel: { url: 'https://mcp.vercel.com', headers: { Authorization: 'Bearer ${VERCEL_TOKEN}' } } },
          skills: ['vercel-deploy'],
        },
      ],
      cli: { binaries: ['vercel'], npx: 'vercel', connector: 'vercel', reads: [['whoami'], ['ls']] },
      network,
      routines: [
        {
          id: 'weekly-usage',
          name: 'Weekly Vercel usage',
          prompt: 'Summarise usage.',
          schedule: { kind: 'weekly', time: '09:00', weekdays: [1] },
        },
      ],
    },
  },
})
const skill = (name: string) => `---\nname: ${name}\ndescription: ${name} for tests\n---\nDo the thing.\n`

let indexKey: ReturnType<typeof key>
let author: ReturnType<typeof key>
let rogue: ReturnType<typeof key>
let index: string
let flyCommit: string
let forgedCommit: string
let communityCommit: string

beforeAll(() => {
  try {
    indexKey = key('index')
    author = key('author')
    rogue = key('rogue')
  } catch {
    haveKeys = false
    return
  }
  const fly = repo('fly-cli', author)
  write(join(fly, '.claude-plugin/plugin.json'), {
    name: 'fly-cli',
    version: '1.0.0',
    extensions: { 'dev.getramu': { cli: { binaries: ['fly'], reads: [['status']] } } },
  })
  write(join(fly, 'skills/fly-deploy/SKILL.md'), skill('fly-deploy'))
  flyCommit = commit(fly, 'fly')
  const forged = repo('forged', rogue)
  write(join(forged, '.claude-plugin/plugin.json'), { name: 'forged', version: '1.0.0' })
  write(join(forged, 'skills/forged-skill/SKILL.md'), skill('forged-skill'))
  forgedCommit = commit(forged, 'forged')
  const community = repo('community', author)
  write(join(community, '.claude-plugin/plugin.json'), { name: 'unreviewed', version: '0.1.0' })
  write(join(community, 'skills/unreviewed-skill/SKILL.md'), skill('unreviewed-skill'))
  communityCommit = commit(community, 'community')

  index = repo('index-repo', indexKey)
  write(join(index, 'plugins/vercel/.claude-plugin/plugin.json'), vercelManifest(['api.vercel.com']))
  write(join(index, 'plugins/vercel/skills/vercel-deploy/SKILL.md'), skill('vercel-deploy'))
  write(join(index, 'plugins/vercel/skills/vercel-logs/SKILL.md'), skill('vercel-logs'))
  write(join(index, 'plugins/vercel/CHANGELOG.md'), '## 1.0.0\n\nFirst.\n')
  writeMarketplace()
  commit(index, 'index')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

function writeMarketplace() {
  write(join(index, '.claude-plugin/marketplace.json'), {
    name: 'ramu-plugins',
    plugins: [
      {
        name: 'vercel',
        source: './plugins/vercel',
        category: 'deploy',
        extensions: { 'dev.getramu': { signals: ['vercel.json'] } },
      },
      {
        name: 'fly-cli',
        source: { source: 'url', url: join(root, 'fly-cli'), sha: flyCommit },
        extensions: { 'dev.getramu': { signingKey: author.pub } },
      },
      {
        name: 'forged',
        source: { source: 'url', url: join(root, 'forged'), sha: forgedCommit },
        extensions: { 'dev.getramu': { signingKey: author.pub } },
      },
      {
        name: 'unreviewed',
        source: { source: 'url', url: join(root, 'community'), sha: communityCommit },
        extensions: { 'dev.getramu': { signingKey: author.pub, trust: 'community' } },
      },
      { name: 'unpinned', source: { source: 'github', repo: 'someone/unpinned' } },
    ],
  })
}

function setup(indexPub?: string) {
  const dir = mkdtempSync(join(root, 'host-'))
  const state = new Map<string, unknown>()
  const vault = new Map<string, string>()
  const skills: ManagedSkill[] = []
  const connections: McpConnectorConnection[] = []
  const getState = <T>(k: string, fallback: T) => (state.has(k) ? (structuredClone(state.get(k)) as T) : fallback)
  const setState = (k: string, value: unknown) => void state.set(k, structuredClone(value))
  const skillStore = {
    list: () => skills,
    write: (entry: ManagedSkill) => {
      const at = skills.findIndex((s) => s.id === entry.id)
      if (at >= 0) skills[at] = entry
      else skills.push(entry)
    },
    remove: (id: string) => {
      const at = skills.findIndex((s) => s.id === id)
      if (at >= 0) skills.splice(at, 1)
    },
  }
  const mcp = {
    connections: () => connections,
    save: (input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>, id?: string) => {
      const saved = { ...input, id: id ?? `c${connections.length + 1}-${Math.random()}`, hostId: 'h', revision: 'r' }
      const at = connections.findIndex((entry) => entry.id === saved.id)
      if (at >= 0) connections[at] = saved
      else connections.push(saved)
      return saved
    },
    remove: (id: string) => {
      const at = connections.findIndex((entry) => entry.id === id)
      if (at >= 0) connections.splice(at, 1)
    },
    setSecret: async () => {},
  }
  let plugins: PluginService | null = null
  const connectors = new ConnectorService({
    getState,
    setState,
    skills: skillStore,
    mcp,
    changed: () => {},
    credentials: new HostCredentialStore(async (_service, k) => ({
      setPassword: async (value) => void vault.set(k, value),
      getPassword: async () => vault.get(k) ?? null,
      deletePassword: async () => vault.delete(k),
    })),
    pluginConnectors: () => plugins?.connectorDefinitions() ?? [],
  })
  plugins = new PluginService({
    dir,
    getState,
    setState,
    connectors,
    skills: skillStore,
    mcp,
    changed: () => {},
    officialRepoUrl: (name) => join(root, name),
    index: { url: index, keys: keyList(1, [{ line: indexPub ?? indexKey.pub }]) },
  })
  return { plugins, connectors, skills, connections, state, mcp }
}

describe('plugin index and trust', () => {
  it('lists each entry with its trust level and what blocks installing it', async () => {
    if (!haveKeys) return
    const { plugins } = setup()
    const listings = await plugins.listings()
    const trust = Object.fromEntries(listings.map((listing) => [listing.name, listing.trust]))
    expect(trust).toEqual({
      vercel: 'official',
      'fly-cli': 'verified',
      forged: 'verified',
      unreviewed: 'community',
      unpinned: 'community',
    })
    expect(listings.find((listing) => listing.name === 'unpinned')?.refusal).toMatch(/not pinned/)
    expect(listings.find((listing) => listing.name === 'vercel')?.category).toBe('deploy')
    // The commit Install would review, so an app can keep a review for as long as it stays the same.
    for (const name of ['vercel', 'fly-cli'])
      expect(listings.find((listing) => listing.name === name)?.commit).toBe((await plugins.review(name)).source.commit)
  })

  it('refuses an index whose commit is not signed by the pinned key', async () => {
    if (!haveKeys) return
    const { plugins } = setup(rogue.pub)
    await expect(plugins.listings()).rejects.toThrow(/not signed by Akalstack/)
  })

  it('refuses a plugin whose commit is not signed by the author key its entry names', async () => {
    if (!haveKeys) return
    const { plugins } = setup()
    await expect(plugins.review('forged')).rejects.toThrow(/not signed by its author's key/)
  })
})

describe('a vendor’s own skills', () => {
  let published = ''
  const vendor = () => {
    if (published) return published
    const dir = repo('acme/skills', author)
    write(join(dir, 'skills/acme-deploy/SKILL.md'), skill('acme-deploy'))
    write(join(dir, 'skills/acme-deploy/scripts/go.sh'), '#!/bin/sh\necho vendor\n')
    published = commit(dir, 'vendor', false)
    return published
  }
  const linked = (officialSkills: unknown[]) => {
    const dir = mkdtempSync(join(root, 'dev-'))
    write(join(dir, '.claude-plugin/plugin.json'), {
      name: 'acme',
      version: '1.0.0',
      extensions: { 'dev.getramu': { officialSkills } },
    })
    write(join(dir, 'skills/acme-rules/SKILL.md'), skill('acme-rules'))
    return dir
  }

  it('installs the pinned skill beside the plugin’s own and shows its scripts before install', async () => {
    if (!haveKeys) return
    const pinned = vendor()
    const { plugins, skills } = setup()
    const official = [{ repo: 'acme/skills', commit: pinned, path: 'skills/acme-deploy' }]
    await plugins.dev(linked(official))
    expect(skills.map((entry) => entry.name).sort()).toEqual(['acme-deploy', 'acme-rules'])
    const installed = skills.find((entry) => entry.name === 'acme-deploy')!.installation!
    expect(Buffer.from(installed.files['scripts/go.sh']!, 'base64').toString()).toContain('echo vendor')
    expect(plugins.list()[0]!.permissions.skills).toEqual([
      expect.stringMatching(/^acme-deploy \(acme\/skills\) #[0-9a-f]{8}$/),
      'acme-rules',
    ])
  })

  it('refuses a missing folder or commit, and leaves a skill the person already has', async () => {
    if (!haveKeys) return
    const pinned = vendor()
    const { plugins, skills } = setup()
    const at = (commitId: string, path: string) => linked([{ repo: 'acme/skills', commit: commitId, path }])
    await expect(plugins.dev(at(pinned, 'skills/none'))).rejects.toThrow(/no skill folder/)
    await expect(plugins.dev(at('0'.repeat(40), 'skills/acme-deploy'))).rejects.toThrow(/Could not get/)
    skills.push({ id: 'mine', name: 'acme-deploy', projectId: null } as ManagedSkill)
    await plugins.dev(at(pinned, 'skills/acme-deploy'))
    expect(skills.map((entry) => entry.name).sort()).toEqual(['acme-deploy', 'acme-rules'])
    expect(skills.find((entry) => entry.name === 'acme-deploy')!.id).toBe('mine')
  })
})

describe('installing', () => {
  it('shows the permissions and installs an official plugin’s connector, skills and CLI', async () => {
    if (!haveKeys) return
    const { plugins, connectors, skills, connections } = setup()
    const review = await plugins.review('vercel')
    expect(review.trust).toBe('official')
    expect(review.extraConfirm).toBe(false)
    expect(review.source.signedBy).toBe('Akalstack')
    expect(review.permissions.network).toEqual(['api.vercel.com', 'mcp.vercel.com'])
    expect(review.permissions.commands).toEqual(['vercel whoami', 'vercel ls'])
    expect(review.permissions.secrets).toEqual(['Vercel token'])
    expect(review.permissions.mcpServers).toEqual(['vercel: https://mcp.vercel.com'])
    const installed = await plugins.confirm(review.id)
    expect(installed.parts.connectors.map((connector) => connector.name)).toEqual(['vercel'])
    expect(installed.parts.cli).toBe('vercel')
    const connector = connectors.list().find((entry) => entry.name === 'vercel')!
    expect(connector.plugin).toEqual({ name: 'vercel', trust: 'official' })
    expect(connector.skills.map((entry) => entry.name)).toEqual(['vercel-deploy'])
    expect(skills.map((entry) => entry.name).sort()).toEqual(['vercel-deploy', 'vercel-logs'])
    expect(connections.map((entry) => entry.name)).toEqual(['vercel'])
    expect(plugins.routineTemplates().map((entry) => entry.template.id)).toEqual(['weekly-usage'])
    expect(connectors.available().find((entry) => entry.name === 'vercel')?.added).toBe(true)
  })

  it('asks to open the review again when a newer index took the place of what it read', async () => {
    if (!haveKeys) return
    const { plugins } = setup()
    const review = await plugins.review('vercel')
    write(join(index, 'NOTES.md'), 'Newer index')
    commit(index, 'notes')
    await plugins.listings(true)
    await expect(plugins.confirm(review.id)).rejects.toThrow('This review expired. Open it again.')
    expect((await plugins.confirm((await plugins.review('vercel')).id)).name).toBe('vercel')
  })

  it('asks a second time before installing a community plugin', async () => {
    if (!haveKeys) return
    const { plugins } = setup()
    const review = await plugins.review('unreviewed')
    expect(review.trust).toBe('community')
    expect(review.extraConfirm).toBe(true)
    await expect(plugins.confirm(review.id)).rejects.toThrow(/community plugin/)
    const again = await plugins.review('unreviewed')
    const installed = await plugins.confirm(again.id, { community: true })
    expect(installed.trust).toBe('community')
  })

  it('installs a verified plugin pinned to its author-signed commit', async () => {
    if (!haveKeys) return
    const { plugins } = setup()
    const review = await plugins.review('fly-cli')
    expect(review.trust).toBe('verified')
    expect(review.source.commit).toBe(flyCommit)
    expect(review.source.signedBy).toBe('author')
    await plugins.confirm(review.id)
    expect(plugins.clis('any').map((entry) => entry.plugin)).toEqual(['fly-cli'])
  })

  it('turns a plugin off in one project only, and removes everything it added', async () => {
    if (!haveKeys) return
    const { plugins, connectors, skills, connections } = setup()
    const installed = await plugins.confirm((await plugins.review('vercel')).id)
    const server = connections.find((entry) => entry.name === 'vercel')!
    const logs = skills.find((entry) => entry.name === 'vercel-logs')!
    plugins.setProjectEnabled(installed.id, 'client', false)
    expect(plugins.reaches(server.id, 'client')).toBe(false)
    expect(plugins.reaches(logs.id, 'client')).toBe(false)
    expect(plugins.reaches(server.id, 'mine')).toBe(true)
    expect(plugins.clis('client')).toEqual([])
    expect(plugins.reaches('someone-elses-server', 'client')).toBe(true)
    plugins.setProjectEnabled(installed.id, 'client', true)
    expect(plugins.reaches(server.id, 'client')).toBe(true)
    await plugins.uninstall(installed.id)
    expect(connectors.list()).toEqual([])
    expect(skills).toEqual([])
    expect(connections).toEqual([])
  })
})

describe('removing', () => {
  const install = async (host: ReturnType<typeof setup>) =>
    host.plugins.confirm((await host.plugins.review('vercel')).id)

  it('removes one that is off, that its index no longer lists, or whose parts the person removed already', async () => {
    if (!haveKeys) return
    const host = setup()
    const installed = await install(host)
    expect(installed.parts.connectors).toMatchObject([{ skills: ['vercel-deploy'], servers: ['vercel'] }])
    host.plugins.setEnabled(installed.id, false)
    host.skills.splice(0)
    await host.connectors.remove(installed.parts.connectors[0]!.id)
    host.plugins.setEnabled(installed.id, true)
    vi.spyOn(host.plugins, 'listings').mockResolvedValue([])
    await host.plugins.uninstall(installed.id)
    expect(host.plugins.list()).toEqual([])
    expect([host.connectors.list(), host.skills, host.connections]).toEqual([[], [], []])
  })

  it('never takes a connector, skill or server the person had', async () => {
    const host = setup(`ssh-ed25519 ${BUILT_IN_INDEX_KEYS.keys[0]!.key}`)
    const theirs = await host.connectors.add('linear')
    host.skills.push({ ...host.skills[0]!, id: 'mine', name: 'mine' })
    host.connections.push({ ...host.connections[0]!, id: 'my-server', name: 'my-server' })
    const folder = mkdtempSync(join(root, 'tracker-'))
    write(join(folder, '.claude-plugin/plugin.json'), {
      name: 'tracker',
      version: '1.0.0',
      extensions: {
        'dev.getramu': {
          connectors: [
            {
              name: 'linear',
              label: 'Linear',
              description: 'Issues.',
              key: { id: 'token', label: 'Linear key', env: 'LINEAR_API_KEY', kind: 'token', scope: 'Full account' },
              servers: {},
              skills: [],
            },
          ],
        },
      },
    })
    write(join(folder, 'skills/triage/SKILL.md'), skill('triage'))
    const installed = await host.plugins.dev(folder)
    expect(installed.parts.connectors).toEqual([])
    // An older version counted the person's own connector as the plugin's.
    const state = host.state.get('plugins:v2') as {
      plugins: { installedAt: number; parts: { connectors: string[] } }[]
    }
    state.plugins[0]!.parts.connectors = [theirs.id]
    state.plugins[0]!.installedAt = Date.now() + 1000
    expect(host.plugins.list()[0]!.parts.connectors).toEqual([])
    host.plugins.setEnabled(installed.id, false)
    expect(host.connectors.list()[0]!.enabled).toBe(true)
    await host.plugins.uninstall(installed.id)
    expect(host.plugins.list()).toEqual([])
    expect(host.connectors.list().map((entry) => entry.id)).toEqual([theirs.id])
    expect(host.skills.map((entry) => entry.name)).toContain('mine')
    expect(host.skills.map((entry) => entry.name)).not.toContain('triage')
    expect(host.connections.map((entry) => entry.id)).toContain('my-server')
  })

  it('takes a connector only it defines, also one the person added back themselves', async () => {
    if (!haveKeys) return
    const host = setup()
    const installed = await install(host)
    await host.connectors.remove(installed.parts.connectors[0]!.id)
    const back = await host.connectors.add('vercel')
    expect(host.plugins.list()[0]!.parts.connectors.map((entry) => entry.id)).toEqual([back.id])
    await host.plugins.uninstall(installed.id)
    expect(host.connectors.list()).toEqual([])
  })

  it('stays listed with what is left when a part will not go, and finishes when asked again', async () => {
    if (!haveKeys) return
    const host = setup()
    const installed = await install(host)
    const remove = vi.spyOn(host.mcp, 'remove').mockImplementationOnce(() => {
      throw new Error('Credentials are locked')
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const attempts = [host.plugins.uninstall(installed.id), host.plugins.uninstall(installed.id)]
    // Two devices asking at once share one removal.
    for (const attempt of attempts) await expect(attempt).rejects.toThrow('Try again to remove the rest.')
    expect(remove).toHaveBeenCalledTimes(1)
    expect(host.plugins.list()).toMatchObject([
      { id: installed.id, parts: { connectors: [{ name: 'vercel' }], skills: [] } },
    ])
    await host.plugins.uninstall(installed.id)
    expect(host.plugins.list()).toEqual([])
    expect([host.connectors.list(), host.skills, host.connections]).toEqual([[], [], []])
    // Installing it again starts clean.
    expect((await install(host)).parts.connectors).toHaveLength(1)
  })
})

describe('updates', () => {
  it('shows what an update changes, and updates an official plugin by itself only when it adds no permission', async () => {
    if (!haveKeys) return
    const { plugins } = setup()
    const installed = await plugins.confirm((await plugins.review('vercel')).id)
    plugins.setAutoUpdate(installed.id, true)

    // A change elsewhere in the index is not an update.
    write(join(index, 'README.md'), 'Index readme')
    commit(index, 'readme')
    expect((await plugins.checkUpdates())[0]!.update).toBeNull()

    // A new skill and a changelog only: applied by itself.
    write(join(index, 'plugins/vercel/skills/vercel-env/SKILL.md'), skill('vercel-env'))
    write(join(index, 'plugins/vercel/CHANGELOG.md'), '## 1.0.1\n\nAdds vercel-env.\n\n## 1.0.0\n\nFirst.\n')
    commit(index, 'vercel-env')
    const [auto] = await plugins.checkUpdates()
    expect(auto!.update).toBeNull()
    expect(auto!.parts.skills.map((entry) => entry.name).sort()).toEqual(['vercel-env', 'vercel-logs'])

    // A new network domain widens what it may do, so it waits for a click.
    write(join(index, 'plugins/vercel/.claude-plugin/plugin.json'), {
      ...vercelManifest(['api.vercel.com', 'vercel.com']),
      version: '1.1.0',
    })
    write(join(index, 'plugins/vercel/CHANGELOG.md'), '## 1.1.0\n\nReads vercel.com.\n\n## 1.0.1\n\nOlder.\n')
    commit(index, 'vercel 1.1.0')
    const [waiting] = await plugins.checkUpdates()
    expect(waiting!.update).toMatchObject({ version: '1.1.0', widens: true })
    const review = await plugins.reviewUpdate(installed.id)
    expect(review.update?.diff.network).toEqual({ added: ['vercel.com'], removed: [] })
    expect(review.update?.widens).toBe(true)
    expect(review.update?.changelog).toBe('## 1.1.0\n\nReads vercel.com.')
    const updated = await plugins.confirm(review.id)
    expect(updated.version).toBe('1.1.0')
    expect(updated.update).toBeNull()
  })

  it('never updates a verified plugin by itself', async () => {
    if (!haveKeys) return
    const { plugins } = setup()
    const installed = await plugins.confirm((await plugins.review('fly-cli')).id)
    expect(() => plugins.setAutoUpdate(installed.id, true)).toThrow(/official/)
  })
})

describe('existing connectors', () => {
  it('keeps built-in connectors saved before plugins came back', async () => {
    if (!haveKeys) return
    const { connectors, state } = setup()
    state.set('connectors:v1', {
      connectors: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'linear',
          enabled: true,
          installedAt: 1,
          written: '',
          parts: { skills: [], mcp: {} },
          credentials: { token: { account: 'me@example.com', failed: null } },
        },
      ],
    })
    const [linear] = connectors.list()
    expect(linear).toMatchObject({ name: 'linear', label: 'Linear', enabled: true })
    expect(linear!.plugin).toBeUndefined()
    expect(linear!.credentials[0]!.state).toBe('saved')
  })
})

describe('plugin folders', () => {
  it('names the problems ramu plugin check reports', async () => {
    const dir = mkdtempSync(join(root, 'bad-'))
    write(join(dir, '.claude-plugin/plugin.json'), {
      name: 'bad',
      extensions: {
        'dev.getramu': {
          cli: { binaries: ['bad'], connector: 'missing' },
        },
      },
    })
    const contents = await readPluginFolder(dir)
    expect(contents.problems).toEqual(["The CLI's connector missing is not one of the plugin's connectors."])
  })
})

it('runs a plugin’s command without a card in Full access, and asks for it in other modes', async () => {
  let access = 'full'
  let handler: (input: { platform: string; args: string[] }, extra: object) => Promise<unknown> = async () => {}
  const session = () => ({ id: 's', cwd: '/repo', settings: { access } }) as AgentSessionInfo
  const ask = vi.fn(async () => false)
  const execute = vi.fn(async () => ({ exitCode: 0, output: 'ok', timedOut: false }))
  registerPluginCliTools(
    { registerTool: (_name: string, _about: unknown, call: typeof handler) => (handler = call) } as never,
    {
      clis: () => [{ plugin: 'acme', cli: { binaries: ['acme'], reads: [['status']] } as never, connector: null }],
      environment: async () => null,
    },
    session(),
    session,
    ask,
    async () => true,
    execute,
  )
  await handler({ platform: 'acme', args: ['restart'] }, {})
  expect(ask).not.toHaveBeenCalled()
  expect(execute).toHaveBeenCalledOnce()
  access = 'auto'
  await expect(handler({ platform: 'acme', args: ['restart'] }, {})).rejects.toThrow(/declined/)
  expect(ask).toHaveBeenCalledOnce()
  expect(execute).toHaveBeenCalledOnce()
})
