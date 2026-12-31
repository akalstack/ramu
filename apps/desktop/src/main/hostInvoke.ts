import { OLDER_HOST_METHODS, KEY_MISSING_MESSAGE, UPDATE_APP_MESSAGE, UPDATE_HOST_MESSAGE } from '@ramu/contracts'
import type { ComputerStatus } from '@ramu/shared/types'
import { isHostTaskCommand } from '@ramu/shared/hostOverview'

/**
 * Routing for calls that name their host (`invokeOn`, `computers.invoke`, `computers.tasks.invoke`).
 * A call that names no host, or this window's own host, keeps the old path through the main handler. Any other host
 * is reached directly, and only for methods that run purely on that host's server. Everything that touches this
 * machine (dialogs, menus, clipboard, the background service, app updates, pairing) stays out.
 */
const DOMAINS = new Set([
  'device',
  'hostBrowser',
  'interactive',
  'artifacts',
  'tasks',
  'projects',
  'agent',
  'aside',
  'routines',
  'files',
  'git',
  'forge',
  'issues',
  'computer',
  'reviews',
  'skills',
  'connectors',
  // That host's MCP servers. It refuses every change from a device that may not administer its integrations.
  'mcpConnectors',
  'identities',
  'settingsTransfer',
  'toolSync',
  'account',
  'memory',
  'learning',
  'notices',
  'notifications',
  'usage',
  'folders',
  'repos',
  'workspaces',
  'ui',
  'liveActivity',
  'activity',
  'term',
  'attachments',
  'advisor',
  'threads',
  'deploy',
  'toolSuggestions',
  'testDevices',
  'recordings',
  'recaps',
  'models',
  'rules',
  'onboarding',
  // What a thread's work is listening on and what its host's machine holds: read and stopped on that host, so a
  // thread there shows its Servers and the Resources panel covers it.
  'servers',
  'resources',
  // That host's disk and what Ramu holds on it; Free up space removes only what the person confirmed there.
  'storage',
  // What Ramu put in that host's Trash, and bringing a folder back from it.
  'trash',
  // The chat-app channels linked to that host, whose conversation threads work there.
  'channels',
  // That host's problem log: a report about one of its threads is kept, with its diagnostics, where the thread runs.
  'problems',
  // The host's in-app chats, and starting a thread there from a window showing that host.
  'chats',
  'thread',
  // Safety checks of that host's tools and skills, and what Ramu did there on its own.
  'tools',
  'autonomy',
  // Each thread's scratchpad lives on the host running that thread.
  'scratchpad',
  'work',
])
/** Methods inside an allowed domain that still open a native dialog or menu on this machine. */
const NATIVE = new Set([
  'repos.pick',
  'files.open',
  'files.reveal',
  'term.menu',
  'attachments.pick',
  'attachments.saveFrom',
  'attachments.saveImage',
  'attachments.reveal',
])

export const isHostInvokeAllowed = (method: unknown): method is string =>
  typeof method === 'string' &&
  !NATIVE.has(method) &&
  ([
    // Read-only; tells this device its own role on that host.
    'background.status',
    'providers.status',
    'providers.accountLogins',
    'providers.accountEmails',
    // What that host calls itself, for Hosts and phones.
    'host.name',
    // Reading and managing linked hosts on a connected host (the remote host enforces full access + settings).
    'network.status',
    'network.pair',
    'network.cancelOffer',
    'network.agentHosts',
    'network.addAgentHost',
    'network.forgetAgentHost',
    'network.linkAccountHost',
    'network.revokeAgentHost',
    'network.revoke',
    // Answering a device that asks to connect to that host, from Needs you.
    'network.approveRequest',
    'network.denyRequest',
    // Keeping that host current: its own Ramu release and its provider CLIs.
    'updates.status',
    'updates.check',
    'updates.skipWait',
    'updates.apply',
    'providers.updates',
    'providers.update',
    'providers.dismissUpdate',
    // That host's plugins. Reading is open; it refuses installing, removing and switching them unless this device may
    // administer its integrations. `plugins.dev` links a folder by its path and stays with the host's own CLI.
    'plugins.installed',
    'claudePlugins.list',
    'claudePlugins.run',
    'claudePlugins.review',
    'claudePlugins.reviewOffer',
    'claudePlugins.install',
    'claudePlugins.setUse',
    'claudePlugins.uninstall',
    'claudePlugins.setEnabled',
    'claudePlugins.remove',
    'plugins.listings',
    'plugins.suggestions',
    'plugins.dismissSuggestion',
    'plugins.checkUpdates',
    'plugins.review',
    'plugins.reviewUpdate',
    'plugins.cancel',
    'plugins.confirm',
    'plugins.setUse',
    'plugins.uninstall',
    'plugins.turnOn',
    'plugins.setProjectEnabled',
    'plugins.setAutoUpdate',
    'settings.app.get',
    'settings.app.set',
    'settings.app.snapshot',
    'settings.app.patch',
    'settings.changeCard.get',
    'settings.changeCard.apply',
    'settings.changeCard.undo',
    'settings.changeCard.dismiss',
    'settings.models.get',
    'settings.models.set',
  ].includes(method) ||
    (DOMAINS.has(method.split('.')[0]!) && method.includes('.')))

/**
 * Whether this app's own updater answers an update call, preparing what it downloads for this computer's restart.
 * Settings showing another host (`elsewhere`) asks that host instead.
 */
export const usesThisAppsUpdater = (method: string, elsewhere: boolean) =>
  !elsewhere && ['updates.status', 'updates.check', 'updates.skipWait', 'updates.download'].includes(method)

/** Operations the Settings window may run on a chosen host through `computers.settings.invoke`. */
export const isSettingsActionAllowed = (operation: unknown): operation is string =>
  typeof operation === 'string' &&
  /^(mcpConnectors\.|providers\.|updates\.|background\.|network\.|memory\.|learning\.|skills\.|connectors\.|channels\.|identities\.|settingsTransfer\.|account\.|rules\.|settings\.permissions\.(clear|list|remove)$|codex\.hook\.|advisor\.claude$|projects\.(list|setup)$|forge\.(connections|livePullRequests|setLivePullRequests|gitlab|saveGitlab|removeGitlab|bitbucket|saveBitbucket|removeBitbucket|azure|saveAzure|removeAzure|saveServiceAccount|removeServiceAccount|selectServiceAccount|saveConnection|checkConnection|setConnectionEnabled|removeConnection|selectAccount)$|computer\.(status|setEnabled|setGlobalPointer|installApps|lockedUse|lockedUseEnable|lockedUseDisable)$|diagnostics\.(export|clear)$|problems\.(list|read|screenshot|setStatus)$|telemetry\.(status|preview)$|testDevices\.status$|resources\.host$)/.test(
    operation,
  )

export interface HostRouting {
  /** The window that sent the call. */
  self: string
  exists(id: string): boolean
  status(id: string): ComputerStatus
  /** Localisation for user-facing failures. */
  text?: (message: string) => string
}

export interface HostRoute {
  host: string
  /** True when the call must run on another host's server instead of through the window's own handler. */
  direct: boolean
}

/** Decides where a call runs. Throws for an invalid, unknown, offline or paused host, or a method that may not leave its window. */
export function routeInvoke(requested: unknown, method: string, routing: HostRouting): HostRoute {
  const say = routing.text ?? ((message: string) => message)
  if (requested === undefined || requested === null) return { host: routing.self, direct: false }
  if (typeof requested !== 'string' || !requested) throw new Error('Invalid host')
  if (requested === routing.self) return { host: requested, direct: false }
  if (!routing.exists(requested)) throw new Error(say('That host is no longer saved'))
  const status = routing.status(requested)
  if (status === 'rejected')
    throw new Error(say('That host no longer accepts this device. Forget it, then pair again.'))
  if (status === 'paused') throw new Error(say('This connection is paused. Resume it in Devices & access.'))
  if (status === 'appOutdated') throw new Error(say(UPDATE_APP_MESSAGE))
  if (status === 'keyMissing') throw new Error(say(KEY_MISSING_MESSAGE))
  // A host on an older protocol is reached only to read and install its update.
  if (status === 'hostOutdated') {
    if (!OLDER_HOST_METHODS.has(method)) throw new Error(say(UPDATE_HOST_MESSAGE))
    return { host: requested, direct: true }
  }
  if (status !== 'connected') throw new Error(say('That host is not reachable right now.'))
  if (!isHostInvokeAllowed(method)) throw new Error(say('That action is not available on another host'))
  return { host: requested, direct: true }
}

/** `computers.tasks.invoke` keeps its narrow shape and checks, then runs through the same route. */
export function routeTaskCommand(
  host: unknown,
  method: unknown,
  args: unknown,
  routing: HostRouting,
): { host: string; method: string; args: unknown[] } {
  if (typeof host !== 'string') throw new Error('That host is not connected')
  if (!isHostTaskCommand(method, args)) throw new Error('Invalid host thread action')
  const route = routeInvoke(host, method, { ...routing, self: '' })
  return { host: route.host, method, args: args as unknown[] }
}

/** Which push channel a finished call on a host should signal, so overviews refresh. */
export function activityChannel(method: string): 'workspace:changed' | 'background:changed' | null {
  const domain = method.split('.')[0]
  if (domain === 'tasks' || domain === 'projects') return 'workspace:changed'
  if (domain === 'routines') return 'background:changed'
  return null
}
