// The MCP servers the person's own files declare, beside the ones Ramu manages: what can be imported, which managed
// server takes the place of a declared one, and what was shared with every agent before importing existed.
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import { namesPrivateHost, type McpConnectorConnection } from '@ramu/shared/mcp'
import type { FoundMcpServer, FoundMcpServers } from '@ramu/shared/mcpUse'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import { redactSecrets } from '@ramu/shared/secrets'
import {
  collect,
  MCP_IMPORTS_KEY,
  MCP_SHARING_KEY,
  projectSharingKey,
  replacementFor,
  sameServer,
  sameUrl,
  shareBlocker,
  type Collected,
  type Declared,
  type McpImports,
  type McpSharing,
  type Replacement,
} from '../../agent/projectSetup'
import { findExecutable } from '../../providers/providerBinaries'
import type { Workspace } from '../../workspace/workspace'
import type { McpConnectorService } from './service'
import { OAUTH_REFERENCE_NAME } from './oauth'
import { RESERVED_ENV } from './stdio'

type State = Pick<Workspace, 'getAppState' | 'setAppState'>
type Projects = Pick<Workspace, 'listProjects' | 'listRepositories'>
interface Machine {
  env?: NodeJS.ProcessEnv
  home?: string
}

/** The folders of a project that may hold agent settings: its repositories and a workspace folder beside them. */
export function projectRoots(workspace: Projects, project: { id: string; name: string; root?: string | null }) {
  const roots = workspace.listRepositories(project.id).map((repo) => ({ label: repo.name, path: repo.root }))
  if (project.root && !roots.some((root) => root.path === project.root))
    roots.unshift({ label: project.name, path: project.root })
  return roots
}

/**
 * What was shared when importing took the place of sharing. `pending` are the projects (null: the person's own files)
 * whose files could not be read then; `both` are the managed servers that existed then, which keep standing beside the
 * declared copy until someone chooses who uses them.
 */
interface SharedBefore {
  at: number
  pending: (string | null)[]
  both: string[]
}
const SHARED_BEFORE_KEY = 'agent-setup:mcp-shared-before:v1'
/** A file changed later than this after the update declares something new, which is never shared by itself. */
const SAME_UPDATE_MS = 60_000

const sharedBefore = (state: State) => state.getAppState<SharedBefore | null>(SHARED_BEFORE_KEY, null)

/** Managed servers from before importing existed, which stay beside a copy the agent loads itself. */
export const besideOwnCopy = (state: State): readonly string[] => sharedBefore(state)?.both ?? []

/** Someone chose who uses this server, so from now on it is the only copy Ramu gives. */
export function chosenUse(state: State, connectionId: string) {
  const before = sharedBefore(state)
  if (before?.both.includes(connectionId))
    state.setAppState(SHARED_BEFORE_KEY, { ...before, both: before.both.filter((id) => id !== connectionId) })
}

const isFolder = (path: string) => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Remote servers used to be shared with every agent and login unless turned off. Once, at the update, this writes each
 * one down as an explicit choice, so all of them keep working and nothing declared later is shared by itself. Files that
 * cannot be read yet, such as those on a drive that is not connected, are tried again until they can.
 */
export function recordSharedBefore(
  workspace: State & Projects,
  options: Machine & {
    connectionIds: () => string[]
    /** Folders threads already work in, such as worktrees, with their project (null: outside every project). */
    threadFolders: () => { projectId: string | null; path: string }[]
    now?: number
  },
) {
  const before = sharedBefore(workspace)
  if (before && !before.pending.length) return
  const env = options.env ?? process.env,
    home = options.home ?? homedir()
  const projects = workspace.listProjects()
  const threads = before ? [] : options.threadFolders()
  if (!before && !projects.length && !threads.length) {
    // A new installation has shared nothing yet.
    workspace.setAppState(SHARED_BEFORE_KEY, { at: options.now ?? Date.now(), pending: [], both: [] })
    return
  }
  const at = before?.at ?? options.now ?? Date.now()
  const stillThere = new Set(projects.map((project) => project.id))
  const waiting = before
    ? before.pending.filter((projectId) => projectId === null || stillThere.has(projectId))
    : [null, ...projects.map((project) => project.id)]
  const old = workspace.getAppState<McpSharing>(MCP_SHARING_KEY, {})
  const next = { ...old }
  const pending: (string | null)[] = []
  const record = (found: Collected, projectId: string | null, fromUser: boolean) => {
    for (const [key, entry] of found.servers) {
      const usable = entry.declared.filter(
        (declared, index) =>
          declared.enabled &&
          (entry.sources[index]!.scope === 'user') === fromUser &&
          (!before || (declared.changedAt ?? 0) <= at + SAME_UPDATE_MS),
      )
      if (!usable.some((declared) => declared.transport.type === 'http' && !shareBlocker(declared))) continue
      // The choice someone made, everywhere or here, already says what happens to it.
      if (old[key] !== undefined || next[key] !== undefined) continue
      const place = projectId ? projectSharingKey(projectId, key) : key
      next[place] ??= true
    }
  }
  if (waiting.includes(null)) {
    const own = collect([], env, home)
    record(own, null, true)
    if (own.unread.size) pending.push(null)
  }
  for (const project of projects) {
    if (!waiting.includes(project.id)) continue
    const roots = projectRoots(workspace, project)
    const found = collect(
      [
        ...roots,
        ...threads
          .filter((folder) => folder.projectId === project.id && !roots.some((root) => root.path === folder.path))
          .map((folder) => ({ label: folder.path, path: folder.path })),
      ],
      env,
      home,
    )
    record(found, project.id, false)
    if (roots.some((root) => !isFolder(root.path) || found.unread.has(root.path))) pending.push(project.id)
  }
  const loose = threads.filter((folder) => folder.projectId === null)
  if (loose.length)
    record(
      collect(
        loose.map((folder) => ({ label: folder.path, path: folder.path })),
        env,
        home,
      ),
      null,
      false,
    )
  if (Object.keys(next).length !== Object.keys(old).length) workspace.setAppState(MCP_SHARING_KEY, next)
  if (!before || pending.length !== before.pending.length)
    workspace.setAppState(SHARED_BEFORE_KEY, { at, pending, both: before?.both ?? options.connectionIds() })
}

/** The managed servers that take the place of a declared copy: they were turned on for someone at least once. */
export function mcpReplacements(state: State, service: McpConnectorService): (Replacement & { id: string })[] {
  const imports = state.getAppState<McpImports>(MCP_IMPORTS_KEY, {})
  const beside = new Set(besideOwnCopy(state))
  const { connections, grants } = service.policy.snapshot()
  return connections.flatMap((connection) => {
    const from = imports[connection.id]
    const replacing = from?.applied
      ? true
      : !connection.split && !beside.has(connection.id) && grants.some((grant) => grant.connectionId === connection.id)
    return replacing
      ? [
          {
            id: connection.id,
            transport: connection.transport,
            scope: connection.scope,
            imported: from?.applied === true,
            ...(from ? { key: from.key } : {}),
          },
        ]
      : []
  })
}

/** Words of a flag or variable that carry a key, so its value is neither shown nor copied. */
const KEY_WORDS =
  /(?:^|[-_])(?:key|apikey|token|secret|password|passwd|pwd|pass|auth|authorization|credentials?|pat|headers?)$/i
const HIDDEN = '[hidden]'

/** Arguments as they may be shown, and whether one of them is, or refers to, a key. */
function shownArgs(args: readonly string[]): { args: string[]; keys: boolean } {
  let keys = false
  let valueNext = false
  const shown = args.map((arg) => {
    if (valueNext && !arg.startsWith('-')) {
      valueNext = false
      keys = true
      return HIDDEN
    }
    valueNext = false
    const flag = /^(--?[A-Za-z][\w-]*|[A-Za-z_]\w*)(=.*)?$/s.exec(arg)
    if (flag && (KEY_WORDS.test(flag[1]!.replace(/^-+/, '')) || flag[1] === '-H')) {
      if (flag[2] !== undefined) {
        keys = true
        return `${flag[1]}=${HIDDEN}`
      }
      valueNext = flag[1]!.startsWith('-')
      return arg
    }
    const safe = safeText(arg)
    if (safe !== arg || arg.includes('${')) keys = true
    return safe
  })
  return { args: shown, keys }
}

/** Text without credentials: known key formats, and the user, query and fragment of any address in it. */
const safeText = (text: string) =>
  redactSecrets(text).replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"']+/gi, (address) => {
    const cut = address.replace(/[?#].*$/s, '')
    return cut.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, `$1${HIDDEN}@`)
  })

const addressOf = (transport: Declared['transport']) =>
  transport.type === 'http'
    ? safeText(transport.url)
    : [transport.command, ...shownArgs(transport.args).args].join(' ').slice(0, 1000)

/** What an import would run or reach, or why it cannot be imported, in English the caller translates. */
function importTransport(
  declared: Declared,
  folder: string | null,
  home: string,
  find: (command: string) => string | null = findExecutable,
): { transport: McpConnectorConnection['transport'] } | { blocked: string } {
  const { transport } = declared
  if (transport.type === 'http') {
    let url: URL
    try {
      url = new URL(transport.url)
    } catch {
      return { blocked: 'Its address is filled in by the agent that has it, so Ramu cannot reach it.' }
    }
    if (transport.url.includes('${'))
      return { blocked: 'Its address is filled in by the agent that has it, so Ramu cannot reach it.' }
    if (url.protocol !== 'https:') return { blocked: 'Its address does not use HTTPS.' }
    if (safeText(transport.url) !== transport.url)
      return { blocked: 'Its address may contain a key. Add it by hand with the key saved separately.' }
    return {
      transport: {
        type: 'http',
        url: transport.url,
        headerSecretRefs: {},
        ...(namesPrivateHost(transport.url) ? { allowPrivateNetwork: true } : {}),
      },
    }
  }
  if (shownArgs(transport.args).keys)
    return { blocked: 'Its command may contain a key. Add it by hand with the key saved separately.' }
  const base = declared.cwd && isAbsolute(declared.cwd) ? declared.cwd : folder
  const relative = !isAbsolute(transport.command) && /[\\/]/.test(transport.command)
  if (relative && !base)
    return { blocked: 'This command is relative to a provider’s folder. Add it as a local command with its full path.' }
  const command = relative
    ? resolve(base!, transport.command)
    : isAbsolute(transport.command)
      ? transport.command
      : find(transport.command)
  if (!command) return { blocked: 'Its command is not installed on this host.' }
  return { transport: { type: 'stdio', command, args: transport.args, cwd: base ?? home, envSecretRefs: {} } }
}

/** The headers or variables a declaration has a value for, by name. The values stay in the file. */
const keysOf = (declared: Declared) =>
  declared.transport.type === 'http'
    ? Object.keys(declared.headers)
    : Object.keys(declared.env).filter((name) => !RESERVED_ENV.test(name))

type Entry = Collected['servers'] extends Map<string, infer E> ? E : never
interface Found {
  server: FoundMcpServer
  /** Every declaration's key: an address with and without a trailing slash is one server. */
  keys: string[]
  result: ReturnType<typeof importTransport>
}

/** Every server the person's own files and their projects declare and have on, once per address or command. */
function collectFound(
  workspace: State & Projects,
  service: McpConnectorService,
  machine: Machine,
): { found: Found[]; diagnostics: FoundMcpServers['diagnostics'] } {
  const home = machine.home ?? homedir()
  const projects = workspace.listProjects()
  const byRoot = new Map<string, { id: string; name: string }[]>()
  const roots = new Map<string, { label: string; path: string }>()
  for (const project of projects)
    for (const root of projectRoots(workspace, project)) {
      roots.set(root.path, root)
      byRoot.set(root.path, [...(byRoot.get(root.path) ?? []), { id: project.id, name: project.name }])
    }
  const collected = collect([...roots.values()], machine.env ?? process.env, home)
  const groups = new Map<string, [string, Entry][]>()
  for (const [key, entry] of collected.servers) {
    if (!entry.declared.some((declared) => declared.enabled)) continue
    const { transport } = entry.declared[0]!
    const group = transport.type === 'http' ? sameUrl(transport.url) : key
    groups.set(group, [...(groups.get(group) ?? []), [key, entry]])
  }
  const sharing = workspace.getAppState<McpSharing>(MCP_SHARING_KEY, {})
  const imports = workspace.getAppState<McpImports>(MCP_IMPORTS_KEY, {})
  const connections = service.policy.snapshot().connections.filter((connection) => !connection.split)
  const replacements = mcpReplacements(workspace, service)
  const names = new Map<string, number>()
  const executables = new Map<string, string | null>()
  const find = (command: string) => {
    if (!executables.has(command)) executables.set(command, findExecutable(command))
    return executables.get(command)!
  }
  const found = [...groups.values()].map((members): Found => {
    const keys = members.map(([key]) => key)
    const on = members.flatMap(([, entry]) =>
      entry.declared.flatMap((declared, index) =>
        declared.enabled ? [{ declared, source: entry.sources[index]!, root: entry.roots[index] ?? null }] : [],
      ),
    )
    const user = on.some((item) => item.source.scope === 'user')
    // The person's own declaration names it when there is one; a project's may differ.
    const first = on.find((item) => item.source.scope === 'user') ?? on[0]!
    const { transport } = first.declared
    const name = first.declared.name.slice(0, 200)
    names.set(name, (names.get(name) ?? 0) + 1)
    const within = new Map(on.flatMap((item) => byRoot.get(item.root ?? '') ?? []).map((p) => [p.id, p]))
    const own = AGENT_PROVIDERS.filter((provider) =>
      on.some(
        ({ source }) =>
          source.provider === provider ||
          (provider === 'claude-code' && !source.provider && source.scope === 'project'),
      ),
    )
    // Ramu passes a repository's own `.mcp.json` on to every agent.
    const everyone = on.some(({ source }) => !source.provider && source.scope === 'project')
    const connection =
      connections.find((item) => keys.includes(imports[item.id]?.key ?? '')) ??
      connections.find((item) => sameServer(item.transport, transport))
    const result = importTransport(first.declared, first.root, home, find)
    const delivered = (projectId: string | null) =>
      keys.some(
        (key) =>
          sharing[projectId ? projectSharingKey(projectId, key) : key] === true &&
          !replacementFor(replacements, key, transport, projectId),
      )
    const givable = on.some((item) => !shareBlocker(item.declared))
    const everywhere = givable && delivered(null)
    const projectIds = givable && !everywhere ? projects.map((p) => p.id).filter((id) => delivered(id)) : []
    return {
      keys,
      result,
      server: {
        key: keys[0]!,
        name,
        type: transport.type,
        address: addressOf(transport),
        agents: everyone ? [...AGENT_PROVIDERS] : own,
        own,
        user,
        projects: [...within.values()],
        sources: on.map((item) => item.source),
        keys: [...new Set(on.flatMap((item) => keysOf(item.declared)))].sort(),
        sameName: false,
        ...(connection ? { connectionId: connection.id } : {}),
        ...('blocked' in result ? { blocked: result.blocked } : {}),
        ...(everywhere || projectIds.length ? { shared: { everywhere, projectIds } } : {}),
      },
    }
  })
  for (const { server } of found) server.sameName = names.get(server.name)! > 1
  found.sort((a, b) => a.server.name.localeCompare(b.server.name) || a.server.address.localeCompare(b.server.address))
  return { found, diagnostics: collected.diagnostics }
}

export function foundMcpServers(
  workspace: State & Projects,
  service: McpConnectorService,
  machine: Machine = {},
): FoundMcpServers {
  const { found, diagnostics } = collectFound(workspace, service, machine)
  return { servers: found.map((entry) => entry.server), diagnostics }
}

/** One server to import by its key, with everything saving it needs. Its keys are names only. */
export function importableServer(
  workspace: State & Projects,
  service: McpConnectorService,
  key: string,
  machine: Machine = {},
) {
  const entry = collectFound(workspace, service, machine).found.find((item) => item.keys.includes(key))
  if (!entry) throw new Error('This server is no longer in your agents’ settings.')
  if (entry.server.connectionId) throw new Error('This server is already imported.')
  if ('blocked' in entry.result) throw new Error(entry.result.blocked)
  return { name: entry.server.name, needs: entry.server.keys, transport: entry.result.transport }
}

/**
 * Stops giving a server from before importing existed to every agent, everywhere and in every project, under each way
 * its address is written. The agents that have it in their own settings keep it.
 */
export function stopSharing(
  sharing: McpSharing,
  workspace: State & Projects,
  service: McpConnectorService,
  key: string,
) {
  const keys = collectFound(workspace, service, {}).found.find((item) => item.keys.includes(key))?.keys ?? [key]
  return Object.fromEntries([
    ...Object.entries(sharing).filter(([entry]) => !keys.some((k) => entry === k || entry.endsWith(`/${k}`))),
    ...keys.map((k) => [k, false] as const),
  ])
}

/** The names an imported server still waits for: not entered here, and not covered by signing in. */
export function missingNeeds(connection: McpConnectorConnection, needs: readonly string[] = []) {
  const { transport } = connection
  const refs = transport.type === 'http' ? transport.headerSecretRefs : transport.envSecretRefs
  const given = new Set(Object.keys(refs).map((name) => name.toLowerCase()))
  // Signing in sends the authorization header itself.
  if (transport.type === 'http' && refs[OAUTH_REFERENCE_NAME]) given.add('authorization')
  return needs.filter((name) => !given.has(name.toLowerCase()))
}
