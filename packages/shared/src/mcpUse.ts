// Who uses a server Ramu manages: its agents, which of each agent's logins, and where; and the servers found in the
// person's own files that can be imported. The host enforces the choice; the desktop and the phone show it in the same words.
import type { McpConnectorConnection, McpConnectorManagement, McpScope, ProjectSetupSource } from './mcp'
import { AGENT_PROVIDERS, providerAccountRows, providerName, type ProviderConfiguration } from './providers/providers'
import { scopeForPlace } from './chatAppTools'
import type { AgentProvider } from './types/agent'

/**
 * The logins a server is for, by provider. A provider without an entry has every login, including ones added later; an
 * empty list is a provider whose chosen logins were all removed, which gives it to none of them.
 */
export type McpLoginChoice = Partial<Record<AgentProvider, string[]>>

type Uses = Pick<McpConnectorConnection, 'providers' | 'logins'>

/** Whether a server is for one login: offered to its provider, and chosen when only some logins were. */
export const forLogin = (connection: Uses, provider: AgentProvider, accountId: string) =>
  connection.providers.includes(provider) && (connection.logins?.[provider]?.includes(accountId) ?? true)

/** Whether removed logins left a server with nobody to use it, so it is off until someone chooses who uses it. */
export const leftWithoutLogin = (connection: Uses) =>
  connection.providers.every((provider) => connection.logins?.[provider]?.length === 0)

/** Why a server turned itself off, in English the caller translates. */
export const LOGINS_REMOVED = 'Off because the logins it was for were removed. Choose who uses it to turn it on again.'

/** Agents, logins and place as they are saved together. */
export interface McpUse {
  providers: AgentProvider[]
  logins?: McpLoginChoice
  scope: McpScope
}

/** The choice with only providers the server is for; undefined when no provider narrows its logins. */
export function tidyLogins(providers: readonly AgentProvider[], logins: McpLoginChoice | undefined) {
  const kept = AGENT_PROVIDERS.flatMap((provider) => {
    const chosen = providers.includes(provider) ? logins?.[provider] : undefined
    return chosen ? [[provider, [...new Set(chosen)]] as const] : []
  })
  return kept.length ? (Object.fromEntries(kept) as McpLoginChoice) : undefined
}

/**
 * One login ticked or unticked: from every login, ticking one narrows it to that one. The last chosen login stays, since
 * giving a server to no login of an agent is what leaving the agent out is for.
 */
export function toggleLogin(logins: McpLoginChoice | undefined, provider: AgentProvider, accountId: string) {
  const chosen = logins?.[provider]
  const next = !chosen
    ? [accountId]
    : chosen.includes(accountId)
      ? chosen.filter((id) => id !== accountId)
      : [...chosen, accountId]
  return next.length ? { ...logins, [provider]: next } : (logins ?? {})
}

/** Back to every login of an agent, including ones added later. */
export function everyLogin(logins: McpLoginChoice | undefined, provider: AgentProvider): McpLoginChoice {
  const { [provider]: _chosen, ...rest } = logins ?? {}
  return rest
}

type Translate = (text: string, values?: Record<string, string | number>) => string

/** Who uses a server in a few words: `Claude (2 of 4 logins), Codex`. */
export function mcpUsersText(connection: Uses, config: ProviderConfiguration | undefined, t: Translate): string {
  const providers = AGENT_PROVIDERS.filter((provider) => connection.providers.includes(provider))
  if (providers.length === AGENT_PROVIDERS.length && !tidyLogins(providers, connection.logins)) return t('Every agent')
  return providers
    .map((provider) => {
      const chosen = connection.logins?.[provider]
      if (!chosen) return providerName(provider)
      const all = providerAccountRows(config, provider)
      const count = chosen.filter((id) => all.includes(id)).length
      return t('{0} ({1} of {2} logins)', { 0: providerName(provider), 1: count, 2: Math.max(all.length, count) })
    })
    .join(', ')
}

type Granted = McpConnectorManagement['connections'][number]['granted']

/** The logins a server is for that have not been given its tools, such as one added after it was turned on. */
export const loginsWaiting = (granted: Granted, logins: readonly Login[]) =>
  granted?.length
    ? logins.filter(
        (login) => !granted.some((has) => has.provider === login.provider && has.accountId === login.accountId),
      )
    : []

type Login = { provider: AgentProvider; accountId: string }
/** The logins a change of who uses a server just added, which need its tools turned on. */
export const loginsAdded = (before: readonly Login[], after: readonly Login[]) =>
  after.filter((login) => !before.some((had) => had.provider === login.provider && had.accountId === login.accountId))

/**
 * The tool choices for a login a server is widened to: the tools others have on, each asking before every call. What
 * another login may run without asking never carries over.
 */
export function askingChoices(granted: Granted): Record<string, 'ask'> {
  const lists = (granted ?? []).map((login) => login.tools.map((tool) => tool.name))
  // Off for any login that has the server stays off: widening never brings a tool back.
  return Object.fromEntries(
    (lists[0] ?? []).filter((name) => lists.every((names) => names.includes(name))).map((name) => [name, 'ask']),
  )
}

/** One server found in the person's own files or a project's, for the import list. Never holds a value of a key. */
export interface FoundMcpServer {
  key: string
  name: string
  type: 'http' | 'stdio'
  /** Its address or command, with anything that could be a key left out. */
  address: string
  /** The agents that have it now, from their own files or a project's file Ramu passes on. */
  agents: AgentProvider[]
  /** The agents that load it themselves, which no choice in Ramu can take it from. */
  own: AgentProvider[]
  /** In the person's own files, so it is theirs in every project. */
  user: boolean
  projects: { id: string; name: string }[]
  sources: ProjectSetupSource[]
  /** Names of the headers or variables it needs a value for. */
  keys: string[]
  /** The server Ramu manages with the same address or command, once it is imported. */
  connectionId?: string
  /** Why it cannot be imported, in English the caller translates. */
  blocked?: string
  /** Another server found has this name with a different address or command. */
  sameName: boolean
  /** Given to every agent and login from before importing existed, everywhere or in some projects. */
  shared?: { everywhere: boolean; projectIds: string[] }
}

export interface FoundMcpServers {
  servers: FoundMcpServer[]
  /** Files that could not be read. */
  diagnostics: { file: string; message: string }[]
}

/** The servers a person can still import. */
export const importable = (servers: readonly FoundMcpServer[]) =>
  servers.filter((server) => !server.connectionId && !server.blocked)

/** Where an import starts out: everywhere for the person's own server, else the projects that declare it. */
export const foundScope = (server: Pick<FoundMcpServer, 'user' | 'projects'>): McpScope =>
  server.user
    ? { hostWide: true, projectIds: [] }
    : { hostWide: false, projectIds: server.projects.map((project) => project.id) }

/** Servers were found in different places, so each starts out where it was found. */
export const FOUND_PLACE = 'found'

/** The place every one of these servers starts out in as a Where choice, or `FOUND_PLACE` when they differ. */
export function foundPlace(servers: readonly Pick<FoundMcpServer, 'user' | 'projects'>[]): string {
  const places = new Set(
    servers.map((server) => (server.user ? '' : server.projects.length === 1 ? server.projects[0]!.id : FOUND_PLACE)),
  )
  return places.size === 1 ? [...places][0]! : places.size ? FOUND_PLACE : ''
}

/** The scope one of several imported servers gets from a Where choice. */
export const importScope = (server: Pick<FoundMcpServer, 'user' | 'projects'>, place: string, chatAppIds: string[]) =>
  place === FOUND_PLACE ? foundScope(server) : scopeForPlace({ hostWide: false, projectIds: [] }, place, chatAppIds)

/** Where a server was found, in a few words. */
export function foundInText(server: Pick<FoundMcpServer, 'projects' | 'sources'>, t: Translate): string {
  const files = server.sources.filter((source) => source.scope === 'user').map((source) => source.file)
  const places = [...new Set([...files, ...server.projects.map((project) => project.name)])]
  const shown = places.slice(0, 2).join(', ')
  return places.length > 2 ? t('{places} and {count} more', { places: shown, count: places.length - 2 }) : shown
}

/** Where a server shared before importing existed still reaches, in a few words. */
export const sharedBeforeText = (shared: NonNullable<FoundMcpServer['shared']>, t: Translate) =>
  shared.everywhere
    ? t('Shared before with every agent and login')
    : t(
        shared.projectIds.length === 1
          ? 'Shared before with every agent in 1 project'
          : 'Shared before with every agent in {count} projects',
        { count: shared.projectIds.length },
      )

/** Why leaving an agent or login out does not take a server from it: that agent also has it in its own files. */
export function ownCopyText(server: Pick<FoundMcpServer, 'own'> | undefined, t: Translate): string | null {
  if (!server?.own.length) return null
  return t(
    'Also in the settings of {0} itself, which loads its own copy whatever you choose here. Ramu does not add a second one there.',
    { 0: server.own.map(providerName).join(', ') },
  )
}

/** Where a server works as a short word for its row, or null when it works everywhere. */
export function placeText(scope: McpScope, projects: readonly { id: string; name: string }[], t: Translate) {
  if (scope.hostWide) return null
  if (!scope.projectIds.length) return scope.channels?.length ? t('Only in chat apps') : t('Nowhere yet')
  if (scope.projectIds.length > 1) return t('{0} projects', { 0: scope.projectIds.length })
  return projects.find((project) => project.id === scope.projectIds[0])?.name ?? t('1 project')
}
