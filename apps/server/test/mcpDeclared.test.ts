import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import type { FoundMcpServers } from '@ramu/shared/mcpUse'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { McpConnectorStorage } from '../src/connectors/mcp/storage'
import { McpConnectorService } from '../src/connectors/mcp/service'
import { besideOwnCopy, mcpReplacements, recordSharedBefore } from '../src/connectors/mcp/declared'
import { registerProjectSetupHandlers } from '../src/ipc/handlers/projectSetup'
import { registerMcpConnectorHandlers } from '../src/ipc/handlers/mcpConnectors'
import {
  configureMcpReplacements,
  configureMcpSharing,
  MCP_SHARING_KEY,
  mcpServerKey,
  projectSharingKey,
  sharedSessionServers,
} from '../src/agent/projectSetup'
import { sessionMcpServers } from '../src/providers/discoveredMcp'
import type { HandlerContext } from '../src/ipc/types'

const FIXTURE = fileURLToPath(new URL('./fixtures/mcp-connector.mjs', import.meta.url))
const cleanup: (() => void | Promise<void>)[] = []
let root: string
let home: string
const put = (path: string, value: unknown) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
}
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-declared-')))
  home = join(root, 'home')
  mkdirSync(home)
  vi.stubEnv('HOME', home)
  for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME']) vi.stubEnv(name, undefined)
})
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close()
  configureMcpSharing(() => ({}))
  configureMcpReplacements(() => [])
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

const remote = (url: string) => mcpServerKey({ type: 'http', url })
const everywhere = { projectIds: [], hostWide: true }

function host() {
  const db = openDb(':memory:')
  cleanup.push(() => db.close())
  const workspace = new Workspace(db, join(root, 'trees'))
  const service = new McpConnectorService(new McpConnectorStorage(workspace))
  cleanup.push(() => service.close())
  const ctx = {
    workspace,
    getMcpConnector: () => service,
    host: { canAdministerIntegrations: () => true, send: () => {} },
  } as unknown as HandlerContext
  const handlers = { ...registerProjectSetupHandlers(ctx), ...registerMcpConnectorHandlers(ctx) }
  const call = <T>(method: string, ...args: unknown[]) => {
    const entry = handlers[method]!
    return entry.run(...entry.args.parse(args)) as T
  }
  const project = (name: string) => {
    const path = join(root, name)
    mkdirSync(path, { recursive: true })
    return workspace.createProject(name, path)
  }
  const sharing = () => workspace.getAppState<Record<string, boolean>>(MCP_SHARING_KEY, {})
  const update = (now?: number) =>
    recordSharedBefore(workspace, {
      connectionIds: () => service.policy.snapshot().connections.map((entry) => entry.id),
      threadFolders: () => [],
      ...(now ? { now } : {}),
    })
  configureMcpSharing(sharing)
  configureMcpReplacements(() => mcpReplacements(workspace, service))
  /** What Ramu gives one agent from the person's own files, beside what the agent loads itself. */
  const given = (provider: Parameters<typeof sharedSessionServers>[1], cwd: string, projectId?: string) =>
    sharedSessionServers([cwd], provider, process.env, { projectId }).map((server) => server.name)
  return {
    db,
    workspace,
    service,
    call,
    project,
    sharing,
    update,
    given,
    found: () => call<FoundMcpServers>('mcpConnectors.found'),
  }
}

describe('what was shared before the update', () => {
  it('keeps every remote server and choice working and shares nothing declared later', () => {
    const { workspace, project, update, given, sharing, found } = host()
    const app = project('app'),
      site = project('site')
    put(
      join(home, '.codex/config.toml'),
      '[mcp_servers.docs]\nurl = "https://docs.example/mcp"\n[mcp_servers.repl]\ncommand = "/opt/repl"\n',
    )
    put(join(root, 'app/.cursor/mcp.json'), { mcpServers: { board: { url: 'https://board.example/mcp' } } })
    // One project had turned the shared server off, which stays so.
    workspace.setAppState(MCP_SHARING_KEY, { [projectSharingKey(site.id, remote('https://docs.example/mcp'))]: false })
    update()
    expect(given('claude-code', join(root, 'app'), app.id)).toEqual(['docs', 'board'])
    expect(given('claude-code', join(root, 'site'), site.id)).toEqual([])
    expect(found().servers.map((server) => [server.name, server.shared])).toEqual([
      ['board', { everywhere: false, projectIds: [app.id] }],
      ['docs', { everywhere: true, projectIds: [] }],
      ['repl', undefined],
    ])
    const before = sharing()
    put(join(home, '.cursor/mcp.json'), { mcpServers: { late: { url: 'https://late.example/mcp' } } })
    update()
    expect(sharing()).toEqual(before)
    expect(given('claude-code', join(root, 'app'), app.id)).not.toContain('late')
  })

  it('shares nothing on a new installation', () => {
    const { update, sharing } = host()
    put(join(home, '.codex/config.toml'), '[mcp_servers.docs]\nurl = "https://docs.example/mcp"\n')
    update()
    expect(sharing()).toEqual({})
  })

  it('tries a project whose folder was away again, and takes only what was there at the update', () => {
    const { project, update, sharing, given } = host()
    const app = project('app')
    rmSync(join(root, 'app'), { recursive: true })
    update()
    expect(sharing()).toEqual({})
    const file = join(root, 'app/.cursor/mcp.json')
    put(file, { mcpServers: { board: { url: 'https://board.example/mcp' } } })
    utimesSync(file, new Date(1_000_000), new Date(1_000_000))
    put(join(root, 'app/.codex/config.toml'), '[mcp_servers.late]\nurl = "https://late.example/mcp"\n')
    const later = new Date(Date.now() + 3_600_000)
    utimesSync(join(root, 'app/.codex/config.toml'), later, later)
    update()
    expect(given('claude-code', join(root, 'app'), app.id)).toEqual(['board'])
  })

  it('stops sharing everywhere at once, leaving the agent that has it alone', () => {
    const { project, update, given, call, found, sharing } = host()
    const app = project('app')
    put(join(home, '.codex/config.toml'), '[mcp_servers.docs]\nurl = "https://docs.example/mcp"\n')
    update()
    const [docs] = found().servers
    call('mcpConnectors.share', docs!.key, true, app.id)
    call('mcpConnectors.stopSharing', docs!.key)
    expect(given('claude-code', join(root, 'app'), app.id)).toEqual([])
    expect(sharing()).toEqual({ [docs!.key]: false })
    expect(found().servers[0]).toMatchObject({ agents: ['codex'], own: ['codex'] })
    expect(found().servers[0]!.shared).toBeUndefined()
  })
})

describe('servers found in the person’s own files', () => {
  it('lists one address once, tells the same name at two addresses apart, and shows no key', () => {
    const { project, found } = host()
    const app = project('app')
    put(join(home, '.claude.json'), {
      mcpServers: {
        docs: { type: 'http', url: 'https://docs.example/mcp', headers: { Authorization: 'Bearer hidden-one' } },
        db: { command: '/bin/db', args: ['--api-key', 'hidden-two', 'postgres://me:hidden-three@db.example/x'] },
        ask: { url: 'https://ask.example/mcp?key=hidden-four' },
      },
    })
    put(join(home, '.cursor/mcp.json'), { mcpServers: { docs: { url: 'https://docs.example/mcp/' } } })
    put(join(root, 'app/.mcp.json'), { mcpServers: { docs: { url: 'https://team.example/mcp' } } })
    const { servers } = found()
    expect(JSON.stringify(servers)).not.toContain('hidden-')
    const docs = servers.filter((server) => server.name === 'docs')
    expect(docs).toHaveLength(2)
    expect(docs.every((server) => server.sameName)).toBe(true)
    expect(docs.find((server) => server.user)).toMatchObject({
      address: 'https://docs.example/mcp',
      agents: ['claude-code', 'cursor'],
      keys: ['Authorization'],
      projects: [],
    })
    // A repository's own file reaches every agent through Ramu; only Claude reads it itself.
    expect(docs.find((server) => !server.user)).toMatchObject({
      own: ['claude-code'],
      agents: ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity'],
      projects: [{ id: app.id, name: 'app' }],
    })
    expect(servers.find((server) => server.name === 'db')!.blocked).toContain('may contain a key')
    expect(servers.find((server) => server.name === 'ask')!.blocked).toContain('may contain a key')
  })

  it('imports without its keys, says which are missing, and needs them no more once entered or dismissed', async () => {
    const { call, found, service } = host()
    put(join(home, '.claude.json'), {
      mcpServers: {
        local: { command: process.execPath, args: [FIXTURE], env: { SERVICE_KEY: 'hidden-one', REGION: 'eu' } },
      },
    })
    const [server] = found().servers
    const connection = call<McpConnectorConnection>('mcpConnectors.import', server!.key, {
      providers: ['codex', 'claude-code'],
      logins: { 'claude-code': ['work'] },
      scope: everywhere,
    })
    expect(connection).toMatchObject({ scope: everywhere, logins: { 'claude-code': ['work'] } })
    const needs = () =>
      call<{ connections: { needs?: string[] }[]; loginChoice?: true }>('mcpConnectors.status').connections[0]!.needs
    expect(needs()).toEqual(['REGION', 'SERVICE_KEY'])
    expect(JSON.stringify([call('mcpConnectors.status'), service.policy.snapshot()])).not.toContain('hidden-one')
    call('mcpConnectors.dismissNeed', connection.id, 'REGION')
    expect(needs()).toEqual(['SERVICE_KEY'])
    expect(found().servers[0]!.connectionId).toBe(connection.id)
    expect(() => call('mcpConnectors.import', server!.key, { providers: ['codex'], scope: everywhere })).toThrow(
      'already imported',
    )
  })

  it('refuses an unknown project and a server whose command may hold a key', () => {
    const { call, found } = host()
    put(join(home, '.cursor/mcp.json'), {
      mcpServers: { a: { url: 'https://a.example/mcp' }, b: { command: 'node', args: ['--token=hidden'] } },
    })
    const [a, b] = found().servers
    expect(() =>
      call('mcpConnectors.import', a!.key, { providers: ['codex'], scope: { projectIds: ['gone'], hostWide: false } }),
    ).toThrow('Unknown repository')
    expect(() => call('mcpConnectors.import', b!.key, { providers: ['codex'], scope: everywhere })).toThrow(
      'may contain a key',
    )
  })
})

describe('an imported server in place of the shared copy', () => {
  it('takes over once it is turned on, and removing it gives the shared copy back', async () => {
    const { call, found, given, project, workspace } = host()
    const app = project('app')
    put(join(home, '.claude.json'), { mcpServers: { local: { command: process.execPath, args: [FIXTURE] } } })
    const [server] = found().servers
    workspace.setAppState(MCP_SHARING_KEY, { [server!.key]: true })
    const cwd = join(root, 'app')
    const connection = call<McpConnectorConnection>('mcpConnectors.import', server!.key, {
      providers: ['codex'],
      logins: { codex: ['work'] },
      scope: everywhere,
    })
    // Nobody loses it before the imported one works.
    expect(given('cursor', cwd, app.id)).toEqual(['local'])
    // An older phone names every login; only the chosen one is given the server.
    await call('mcpConnectors.turnOn', connection.id, [
      { provider: 'codex', accountId: 'work' },
      { provider: 'codex', accountId: 'home' },
      { provider: 'cursor', accountId: 'default' },
    ])
    const { connections } = call<{ connections: { granted: { accountId: string }[] }[] }>('mcpConnectors.status')
    expect(connections[0]!.granted.map((login) => login.accountId)).toEqual(['work'])
    for (const provider of ['cursor', 'codex', 'opencode'] as const) expect(given(provider, cwd, app.id)).toEqual([])
    expect(found().servers[0]!.shared).toBeUndefined()
    await expect(
      call('mcpConnectors.turnOn', connection.id, [{ provider: 'codex', accountId: 'home' }]),
    ).rejects.toThrow('not for that login')
    await call('mcpConnectors.remove', connection.id)
    expect(given('cursor', cwd, app.id)).toEqual(['local'])
  })

  it('leaves a repository’s own copy out for other agents, so the choice of logins holds there too', async () => {
    const { call, found, project } = host()
    const app = project('app')
    const cwd = join(root, 'app')
    put(join(cwd, '.mcp.json'), { mcpServers: { local: { command: process.execPath, args: [FIXTURE] } } })
    const scope = { cwd, additionalDirs: [], covers: [] }
    const names = (provider: 'codex' | 'claude-code') =>
      sessionMcpServers(scope, undefined, provider, 'default', app.id).map((server) => server.name)
    expect(names('codex')).toEqual(['local'])
    const connection = call<McpConnectorConnection>('mcpConnectors.import', found().servers[0]!.key, {
      providers: ['codex'],
      scope: { projectIds: [app.id], hostWide: false },
    })
    expect(names('codex')).toEqual(['local'])
    await call('mcpConnectors.turnOn', connection.id, [{ provider: 'codex', accountId: 'default' }])
    expect(names('codex')).toEqual([])
    // Claude reads that file itself, whatever Ramu leaves out.
    expect(names('claude-code')).toEqual(['local'])
  })

  it('keeps a server from before the update beside its copy until someone chooses who uses it', () => {
    const { service, workspace, project, update, call } = host()
    project('app')
    const connection = service.save({
      name: 'Docs',
      serviceAccountId: 'default',
      enabled: true,
      scope: everywhere,
      providers: ['codex'],
      transport: { type: 'http', url: 'https://docs.example/mcp', headerSecretRefs: {} },
    })
    update()
    expect(besideOwnCopy(workspace)).toEqual([connection.id])
    call('mcpConnectors.setUse', connection.id, { providers: ['codex'], scope: everywhere })
    expect(besideOwnCopy(workspace)).toEqual([])
  })
})
