import type { McpConnectionProblem } from './mcpProblem'
import type { AgentProvider } from './types/agent'

/** A chat app a server is used in. */
export interface McpChatAppUse {
  /** The linked chat app's id on this host. */
  id: string
  /**
   * Once let everyone who may ask there use the server. Now who may is kept per person (`personTools.ts`): the host
   * reads a true one, from an earlier release or an older app, as Asks me first for the people allowed then, and saves
   * false.
   */
  others: boolean
}

/** Where a server is used: every thread, chosen projects, and chosen chat apps. */
export interface McpScope {
  projectIds: string[]
  hostWide: boolean
  /** Absent for a server used in no chat app of its own; a host-wide server is used in every chat app anyway. */
  channels?: McpChatAppUse[]
}

/**
 * The chat app a thread answers. `owner` says whether its messages are the app owner's; otherwise `sender` is the
 * account that writes to the thread, the only one whose access counts there.
 */
export interface ThreadChatApp {
  id: string
  owner: boolean
  sender?: string
}

/** Where a thread runs: its project, and the chat app it answers. */
export interface ToolPlace {
  projectId: string | null
  chatApp?: ThreadChatApp
}

/**
 * Whether a scope reaches a thread. It never reaches one answering someone other than a chat app's owner: what they may
 * use is chosen for each person, apart from where a server is used.
 */
export function scopeReaches(scope: McpScope, place: ToolPlace): boolean {
  if (place.chatApp && !place.chatApp.owner) return false
  const entry = place.chatApp ? scope.channels?.find((use) => use.id === place.chatApp!.id) : undefined
  return scope.hostWide || (place.projectId !== null && scope.projectIds.includes(place.projectId)) || !!entry
}

/** IDs refer to one execution host. These records never contain credential values. */
export interface McpConnectorConnection {
  id: string
  hostId: string
  name: string
  serviceAccountId: string
  revision: string
  enabled: boolean
  scope: McpScope
  providers: AgentProvider[]
  /** The logins it is for, by provider; a provider without an entry has every login, including ones added later. */
  logins?: import('./mcpUse').McpLoginChoice
  /**
   * One identity's own account on another connection's server: the same server and tools, signed in separately. A
   * project of that identity uses it in place of the base connection, so its agent still sees one server.
   */
  split?: { base: string; identityId: string }
  transport:
    | {
        type: 'http'
        url: string
        headerSecretRefs: Record<string, string>
        allowPrivateNetwork?: boolean
        oauthClientId?: string
      }
    | { type: 'stdio'; command: string; args: string[]; cwd: string; envSecretRefs: Record<string, string> }
}

export interface McpConnectorProviderAccount {
  provider: AgentProvider
  /** The native/default login also needs a stable ID; absence is never a wildcard. */
  accountId: string
  shareApprovals: boolean
}

export interface McpConnectorGrant {
  id: string
  connectionId: string
  revision: string
  catalogRevision: string
  provider: AgentProvider
  accountIds: string[]
  shared: boolean
  /** A grant can narrow, but never broaden, the connection's scope. */
  scope: McpScope
  /** `always` follows the thread's access mode; `connection` is always allowed, in every mode. */
  tools: { name: string; action: 'read' | 'write'; approval: 'always' | 'connection' }[]
  /** Tools the person turned off, by name, so one the server adds later is told apart. Absent on older approvals. */
  off?: string[]
}

export interface McpConnectorPolicyState {
  connections: McpConnectorConnection[]
  accounts: McpConnectorProviderAccount[]
  grants: McpConnectorGrant[]
}

export interface McpConnectorSelection {
  provider: AgentProvider
  accountId: string
  projectId: string | null
}

export interface McpConnectorInspection {
  connectionId: string
  revision: string
  catalogRevision: string
  checkedAt: number
  tools: {
    name: string
    description?: string
    inputSchema: Record<string, unknown>
    /** What the server says about the tool; read-only is a default the person can change, never a grant by itself. */
    annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; title?: string }
  }[]
}

/**
 * How one tool of a server is used once it is turned on: `ask` follows the thread's access mode, `allow` never asks in
 * any mode, `off` hides it from agents. The names are kept from when `ask` asked in every mode.
 */
export type McpConnectorToolChoice = 'ask' | 'allow' | 'off'
/** One choice for every tool that is on. */
export type McpServerChoice = Exclude<McpConnectorToolChoice, 'off'>

type GrantedTools = readonly { tools: readonly { name: string; approval: 'always' | 'connection' }[] }[] | undefined

/** What the tools that are on share, `mixed` where they differ, or null while none is on. */
export function sharedToolChoice(granted: GrantedTools): McpServerChoice | 'mixed' | null {
  const tools = (granted ?? []).flatMap((login) => login.tools)
  if (!tools.length) return null
  const allowed = tools.filter((tool) => tool.approval === 'connection').length
  return !allowed ? 'ask' : allowed === tools.length ? 'allow' : 'mixed'
}

/**
 * A tool's choice from what was saved: as it is, off where the person turned it off, and for one the server added since,
 * what all its other tools share, else the access mode. Before anything is saved, it follows the access mode.
 */
export function savedToolChoice(name: string, granted: GrantedTools, off?: readonly string[]): McpConnectorToolChoice {
  const kept = (granted ?? []).flatMap((login) => login.tools.filter((tool) => tool.name === name))
  if (kept.length) return kept.every((tool) => tool.approval === 'connection') ? 'allow' : 'ask'
  const shared = sharedToolChoice(granted)
  if (!shared) return 'ask'
  // An approval from before Ramu kept what was off: a missing tool may be one the person turned off.
  if (!off || off.includes(name)) return 'off'
  return shared === 'allow' ? 'allow' : 'ask'
}

/** How many tools of these servers the person turned off, as far as the host has kept it. */
export const toolsOff = (entries: readonly { off?: readonly string[] }[]) =>
  entries.reduce((count, entry) => count + (entry.off?.length ?? 0), 0)

/** What a change for all tools leaves alone, or null when nothing is off. */
export const toolsOffText = (count: number, say: (text: string, values?: Record<string, string | number>) => string) =>
  !count ? null : count === 1 ? say('1 tool stays off.') : say('{0} tools stay off.', { 0: count })

/** The approvals a change for all tools replaced, to undo it: the tools each one always allowed. */
export type McpApprovalsBefore = { grantId: string; allowed: string[] }[]

/**
 * Whether one provider login can use the shared connections that apply to its provider. A grant, a provider sign-in or a
 * quota reading alone never makes it ready: only a verified catalog with a matching approval does.
 */
export interface McpConnectorAccountReadiness {
  provider: AgentProvider
  accountId: string
  status: 'ready' | 'approval-needed' | 'sign-in-required' | 'unsupported' | 'not-checked'
  /** When the newest connection check behind this status ran; null when nothing was checked. */
  checkedAt: number | null
  reason: string
  /** The connections behind the status, so a row can say which one needs attention. */
  connections: { connectionId: string; name: string; status: McpConnectorAccountReadiness['status'] }[]
}

/** How a server's tools differ from what the person accepted; `catalogRevision` names the tools compared. */
export interface McpToolChanges {
  catalogRevision: string
  /** On, but now described or used differently: they follow the access mode until reviewed. */
  changed: string[]
  /** Offered since then: off until chosen. */
  added: string[]
  /** Were on and are no longer offered. */
  removed: string[]
}

export interface McpConnectorManagement {
  hostId: string
  credentialStore: 'not-checked' | 'available' | 'unavailable'
  accounts: McpConnectorProviderAccount[]
  connections: {
    connection: McpConnectorConnection
    status:
      | 'disabled'
      | 'not-connected'
      | 'connecting'
      | 'connected'
      | 'failed'
      | 'unsupported'
      | 'sign-in-required'
      | 'insufficient-permission'
    checkedAt: number | null
    /** The host's own words, for an app that predates `problem`. */
    reason?: string
    /** Why it cannot be used; absent when nothing failed, for a local command, and from an older host. */
    problem?: McpConnectionProblem
    toolCount?: number
    /** The logins it is turned on for, and each tool's choice: by the access mode, or always allowed. */
    granted?: {
      provider: AgentProvider
      accountId: string
      tools: { name: string; approval: 'always' | 'connection' }[]
    }[]
    /** The tools the person turned off; absent while none is on, and where the host has not kept them. */
    off?: string[]
    /** What the server changed about its tools since they were turned on, from its last answer. */
    changes?: McpToolChanges
    /** It answers without a sign-in and offers one all the same, which nobody has used here. */
    offersSignIn?: true
    /** Whether a sign-in someone started is still open; left out by a host that does not say. */
    signingIn?: boolean
    /** Its address or command changed, so it has to be turned on again. */
    turnOnAgain?: true
    /** The built-in connector that added it, by name: removing, editing or turning it off belongs to the connector. */
    connector?: { id: string; name: string }
    /** Headers or variables an imported server had a value for in its own file, still to be entered here. */
    needs?: string[]
  }[]
  /** This host keeps a login choice per server and imports declared ones; older hosts leave it out. */
  loginChoice?: true
  /** Tools follow the thread's access mode here and can be set all at once; on older hosts `ask` asks in every mode. */
  accessModes?: true
  /** One entry per provider login set up for shared approvals. */
  readiness: McpConnectorAccountReadiness[]
  uncertainCalls: number
  /** Servers a provider reported in an earlier thread that Ramu does not manage; only that provider has them. */
  providerManaged?: { provider: AgentProvider; name: string }[]
}

export type McpConnectorAccess =
  | { status: 'approved'; connectionId: string; revision: string; catalogRevision: string }
  | {
      status: 'disabled' | 'approval-needed' | 'unsupported' | 'not-checked'
      connectionId: string
      reason: string
    }

/** One place a server or skill is declared: a provider's user config, a repository file, or Claude's local scope. */
export interface ProjectSetupSource {
  /** `user` applies to every project on this host; `project` comes from this project's folders. */
  scope: 'user' | 'project'
  /** Repository or folder name for project sources; the provider name for user sources. */
  label: string
  /** Display path, with the home folder shown as `~`. */
  file: string
  /** The provider whose own configuration this is; absent for files every provider receives through Ramu. */
  provider?: AgentProvider
  /** False when the file declares it but turns it off. */
  enabled: boolean
}

/** `project`: chosen for this project only. `host`: chosen for every project. `default`: nobody has chosen. */
export type ProjectShareScope = 'project' | 'host' | 'default'

/** A declared server. Values of env vars and headers are never read into this record, only their names. */
export interface ProjectMcpServer {
  /** Stable per transport, so the same server declared for several providers or repositories is one entry. */
  key: string
  name: string
  transport: { type: 'http'; url: string } | { type: 'stdio'; command: string; args: string[] }
  envKeys: string[]
  headerKeys: string[]
  /** Providers that receive it in this project, natively or because Ramu shares it. */
  providers: AgentProvider[]
  /** Providers whose own configuration (or Ramu's repository forwarding) already gives it to them. */
  nativeProviders: AgentProvider[]
  /** Ramu gives it to every provider and account. Remote servers default to on, local commands to off. */
  shared: boolean
  /** Where the choice that applies in this project was made: for this project, for every project, or not at all. */
  shareScope: ProjectShareScope
  /** Why it cannot be shared, when it cannot. */
  shareBlocked?: string
  scope: 'user' | 'project'
  sources: ProjectSetupSource[]
  /** Another server uses this name with a different transport. */
  nameConflict: boolean
  /** MCP connector connection on this host with the same transport, when one exists. */
  managedConnectionId?: string
  /** In the all-projects view: how many projects chose differently for themselves. */
  exceptions?: number
}

export interface ProjectSkill {
  name: string
  description: string
  /** Providers that load it in this project, from their own folders or because Ramu shares it. */
  providers: AgentProvider[]
  /** Providers that load it from their own skill folders. */
  nativeProviders: AgentProvider[]
  /** Ramu copies it to every provider and account that does not have it. Off unless turned on. */
  shared: boolean
  shareScope: ProjectShareScope
  /** Why it cannot be shared, when it cannot. */
  shareBlocked?: string
  scope: 'user' | 'project'
  sources: ProjectSetupSource[]
  /** The same name has different content in different places. */
  nameConflict: boolean
  /** In the all-projects view: how many projects chose differently for themselves. */
  exceptions?: number
}

/**
 * Read-only inventory of the setup agents get in one project, or with no project the person's own setup and the choices
 * that apply in every project. Nothing here is executed, imported or enabled.
 */
export interface ProjectSetup {
  projectId: string | null
  /** The folders inspected: each repository, plus the workspace folder when it is not itself a repository. */
  roots: { label: string; path: string }[]
  mcp: ProjectMcpServer[]
  skills: ProjectSkill[]
  diagnostics: { file: string; message: string }[]
  /** Servers a provider reported in an earlier thread that no readable file declares: only that provider can manage them. */
  providerManaged?: { provider: AgentProvider; name: string }[]
}

type Translate = (text: string, values?: Record<string, string | number>) => string

/** Where a skill or server comes from, two places at most: user files by path, project files under their folder. */
export function setupFromText(sources: readonly ProjectSetupSource[], t: Translate): string {
  const places = [
    ...new Set(sources.map((source) => (source.scope === 'user' ? source.file : `${source.label}/${source.file}`))),
  ]
  const shown = places.slice(0, 2).join(', ')
  return places.length > 2 ? t('{places} and {count} more', { places: shown, count: places.length - 2 }) : shown
}

/** One line on who has a skill or server now: shared, only some providers, or off everywhere. */
export function setupReachText(
  item: Pick<ProjectSkill, 'shared' | 'shareBlocked' | 'nativeProviders' | 'shareScope'>,
  t: Translate,
  providerName: (provider: AgentProvider) => string,
): string {
  if (item.shared)
    return item.shareScope === 'project'
      ? t('Shared with every provider and account in this repository')
      : t('Shared with every provider and account')
  if (item.shareBlocked) return t(item.shareBlocked)
  if (!item.nativeProviders.length) return t('Turned off in every provider')
  return t('Only in {providers}', { providers: item.nativeProviders.map(providerName).join(', ') })
}

/** How a thread's MCP connection reads in its status list, on the desktop and the phone alike. */
/**
 * Where a server's sign-in stands in a thread's MCP status: still signed out, connecting with what the sign-in saved, or
 * settled (connected, failed with its error, or no longer listed), when a screen stops showing it as signing in.
 */
export function mcpSignInOutcome(
  status: { servers: { name: string; status: string }[] } | null | undefined,
  name: string,
): 'needs-auth' | 'connecting' | 'done' {
  const server = status?.servers.find((entry) => entry.name === name)
  if (server?.status === 'needs-auth') return 'needs-auth'
  return server?.status === 'pending' || server?.status === 'connecting' ? 'connecting' : 'done'
}

export function mcpStatusLabel(status: string): string {
  return (
    {
      configured: 'Configured',
      unknown: 'Connection status unknown',
      unsupported: 'Not supported by this runtime',
      cancelled: 'Cancelled',
      connected: 'Connected',
      pending: 'Connecting',
      connecting: 'Connecting',
      failed: 'Failed',
      'needs-auth': 'Needs authentication',
      disabled: 'Disabled',
    }[status] ?? status
  )
}

/**
 * Whether a server address itself names a host on a private network: localhost, a private or link-local IP, or a
 * name only a local network resolves (.local, .internal, .lan, .home.arpa). Typing one is the person's own choice to
 * reach it, so it needs no separate opt-in; a public name that resolves privately still does.
 */
export function namesPrivateHost(url: string): boolean {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return false
  }
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (/\.(local|internal|lan|home\.arpa)$/.test(host)) return true
  const ip = host.split('.').map(Number)
  if (ip.length === 4 && ip.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
    const [a, b] = ip as [number, number, number, number]
    return (
      a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
    )
  }
  return host === '::1' || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host)
}

/**
 * Why Ramu does not connect to a server address as typed, in words for whoever typed it; null for one it takes. Keys in
 * an address would be shown and logged with it, and plain http would send them where anything on the way can read them.
 */
export function mcpAddressProblem(value: string): string | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return 'Enter a full address that starts with https://.'
  }
  if (url.protocol !== 'https:')
    return 'Ramu connects only to https:// addresses, also on this network. A server on the host itself can run as a local command.'
  if (url.username || url.password)
    return 'Take the name and password out of the address, and add them as a header instead.'
  if (url.search) return 'Remove everything from the ? on. If that is a key, add it as a header instead.'
  if (url.hash) return 'Remove everything from the # on.'
  return null
}

/** Whether two addresses are one server's: what is saved for a server goes only where its address already led. */
export const sameMcpOrigin = (a: string, b: string): boolean =>
  URL.canParse(a) && URL.canParse(b) && new URL(a).origin === new URL(b).origin

/** A name for a server from its address, so most people never type one: `https://mcp.deepwiki.com/mcp` → `deepwiki`. */
export function serverNameFromUrl(url: string): string {
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
  const parts = host.split('.').filter((part) => part && !['www', 'mcp', 'api'].includes(part))
  // The registrable name: the label before the top-level domain, or the whole host when it has no dots.
  return (parts.length > 1 ? parts[parts.length - 2] : parts[0]) ?? ''
}

/**
 * Whether agents really have a server, which is what its switch shows: turned on and given to at least one of them.
 * One saved but never given to an agent reads "Not on yet".
 */
export const mcpServerIsOn = (entry: {
  connection: { enabled: boolean }
  granted?: McpConnectorManagement['connections'][number]['granted']
}) => entry.connection.enabled && !!entry.granted?.length

/**
 * What flipping that switch takes: saving the server on or off, or, for one no agent has yet, giving it to them, after
 * the sign-in it waits for.
 */
export const mcpSwitchStep = (
  entry: Parameters<typeof mcpServerIsOn>[0] & Pick<McpConnectorManagement['connections'][number], 'status'>,
  on: boolean,
): 'save' | 'sign-in' | 'turn-on' => {
  if (!on || entry.granted?.length) return 'save'
  return entry.status === 'sign-in-required' || entry.status === 'insufficient-permission' ? 'sign-in' : 'turn-on'
}

/** What a server changed about its tools, in one line. */
export function toolChangesText(
  changes: McpToolChanges,
  say: (text: string, values?: Record<string, string | number>) => string,
): string {
  const names = (tools: readonly string[]) =>
    tools.length > 3
      ? say('{0} and {1} more', { 0: tools.slice(0, 3).join(', '), 1: tools.length - 3 })
      : tools.join(', ')
  return [
    changes.changed.length ? say('Changed: {0}', { 0: names(changes.changed) }) : '',
    changes.added.length ? say('New, off for now: {0}', { 0: names(changes.added) }) : '',
    changes.removed.length ? say('No longer there: {0}', { 0: names(changes.removed) }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

type Management = McpConnectorManagement['connections']
/** The sign-ins a page waits for, by connection, each with the server's state as it began. */
export type McpSignInsOpen = Record<string, string>
export const mcpSignInMark = (entry: Management[number] | undefined): string =>
  JSON.stringify([entry?.status, entry?.checkedAt, entry?.reason, entry?.connection.revision])

/**
 * Splits the sign-ins a page waits for into those still open and those that finished, failed or timed out. A host that
 * does not say whether one is open is read by the server's own state: it changes only when the sign-in or a check ends.
 */
export function mcpSignInsEnded(open: McpSignInsOpen, connections: Management) {
  const ended: Management = []
  const still: McpSignInsOpen = {}
  for (const [id, mark] of Object.entries(open)) {
    const entry = connections.find((item) => item.connection.id === id)
    if (!entry) continue
    const waits = entry.signingIn ?? (entry.status === 'connecting' || mcpSignInMark(entry) === mark)
    if (waits) still[id] = mark
    else ended.push(entry)
  }
  return { ended, still }
}

/** Whether a server whose sign-in just ended can be turned on, which also reads the tools it has for that account. */
export const readyToTurnOn = (entry: Management[number]) =>
  entry.connection.enabled && entry.status !== 'sign-in-required' && entry.status !== 'insufficient-permission'
