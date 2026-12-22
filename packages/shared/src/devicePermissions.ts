// What a paired full-access device may do beyond threads and files. Each permission is set per device on the host:
// allowed, ask first or blocked. Answering a device's request can also allow it for an hour or until that device's last
// connection closes. The host enforces them; clients only read them to offer a request instead of a dead end.

export const DEVICE_PERMISSIONS = ['computer', 'browser', 'terminal', 'settings', 'agents'] as const
export type DevicePermission = (typeof DEVICE_PERMISSIONS)[number]

/**
 * What a new device holds until the host saves its own defaults. Agents is left out because it lets another machine's
 * agents cause work here, so it takes a choice.
 */
export const AUTOMATIC_PERMISSIONS: readonly DevicePermission[] = DEVICE_PERMISSIONS.filter(
  (permission) => permission !== 'agents',
)

/**
 * The permissions a device can hold. Agents lets another computer's agents start threads here, and a phone or tablet
 * only connects to hosts: it runs no agents of its own, so the permission does not apply to it.
 */
export function permissionsFor(
  os: { form: 'phone' | 'tablet' | 'computer' | 'server' } | undefined,
): readonly DevicePermission[] {
  return os?.form === 'phone' || os?.form === 'tablet'
    ? DEVICE_PERMISSIONS.filter((permission) => permission !== 'agents')
    : DEVICE_PERMISSIONS
}

export const isDevicePermission = (value: unknown): value is DevicePermission =>
  typeof value === 'string' && (DEVICE_PERMISSIONS as readonly string[]).includes(value)

export const PERMISSION_LABEL: Record<DevicePermission, string> = {
  computer: 'Computer use',
  browser: 'Browser',
  terminal: 'Terminals',
  settings: 'Change settings',
  agents: 'Agents',
}

export const PERMISSION_HELP: Record<DevicePermission, string> = {
  computer: 'See and control this computer’s screen or apps.',
  browser: 'Use the browser on this host, with its signed-in sites.',
  terminal: 'Open and type into terminals on this host.',
  settings: 'Change this host’s settings, providers and connections.',
  agents: 'Let agents on that computer start threads here, up to the most access you allow.',
}

/** `until` is when it ends (null: until revoked); `session` ends it when the device's last connection closes. */
export interface PermissionGrant {
  until: number | null
  session?: true
}

/** How long the host allows a request it is answering. Only a request asks this; Settings sets a lasting state. */
type PermissionDuration = 'once' | 'always'
/**
 * The answers a request offers: Allow keeps it on until turned off, Allow once ends it when
 * the device's last connection closes, and Deny keeps the device from asking for it again for a while.
 */
export const REQUEST_ANSWERS = ['always', 'once', 'deny'] as const
export type PermissionAnswer = (typeof REQUEST_ANSWERS)[number]
export const REQUEST_ANSWER_LABEL: Record<(typeof REQUEST_ANSWERS)[number], string> = {
  always: 'Allow',
  once: 'Allow once',
  deny: 'Deny',
}

export function grantFor(duration: PermissionDuration): PermissionGrant {
  if (duration === 'once') return { until: null, session: true }
  return { until: null }
}

/** The states the host accepts from Settings; Settings itself switches a permission `allowed` or `ask` (off). */
export const PERMISSION_SETTINGS = ['allowed', 'ask', 'blocked'] as const
export type PermissionSetting = (typeof PERMISSION_SETTINGS)[number]

export const grantActive = (grant: PermissionGrant | undefined, now: number): boolean =>
  !!grant && (grant.until === null || grant.until > now)

/**
 * Whether a device should be offered a control that needs `permission`. An unknown view (not read
 * yet) offers it, so the host's own refusal still explains; a known missing grant hides it behind a request instead.
 */
export function mayUse(view: DevicePermissionsView | null | undefined, permission: DevicePermission, now: number) {
  return !view || grantActive(view.permissions[permission] ?? undefined, now)
}

/**
 * The permissions a full-access device can hold here but does not, so its row says what it can't use rather than a
 * bare "Limited". Agents is left out: it is given to a computer for its agents, under Linked hosts.
 */
export function missingPermissions(
  device: {
    role?: 'owner' | 'viewer'
    kind?: 'host'
    permissions?: Partial<Record<DevicePermission, PermissionGrant>>
    os?: { form: 'phone' | 'tablet' | 'computer' | 'server' }
  },
  now: number,
): DevicePermission[] {
  if (device.role === 'viewer' || device.kind === 'host' || !device.permissions) return []
  return permissionsFor(device.os).filter(
    (permission) => permission !== 'agents' && !grantActive(device.permissions?.[permission], now),
  )
}

/** What this device holds on a host, as the host reports it to the device. */
export interface DevicePermissionsView {
  permissions: Record<DevicePermission, PermissionGrant | null>
  /** Asked and not answered yet. */
  pending: DevicePermission[]
  /** The host said never: asking again is refused until the host allows it itself. */
  blocked: DevicePermission[]
}

const SETTINGS_DOMAINS = new Set([
  'settings',
  'mcp',
  'providers',
  'rules',
  'connectors',
  'identities',
  'settingsTransfer',
  'toolSync',
  'account',
  'codex',
  'updates',
  'background',
  'learning',
])
const READ = /\.(status|get|list|snapshot|catalog)$/

/**
 * Managing this host's devices and linked hosts from another device: list them, rename or remove one, remove the
 * others, connect a new one, answer a nearby device's request, and manage which hosts' agents work with this host. A
 * full-access device needs the settings permission for each, even to list, since a device with a terminal there could
 * do the same with `ramu pair`, `ramu devices` and `ramu hosts`. Every other `network.*` call (how the host is reached,
 * device permissions and expiry, the most access a linked host's threads get) stays with the host.
 */
export const DEVICE_MANAGEMENT_METHODS: ReadonlySet<string> = new Set([
  'network.status',
  'network.renameDevice',
  'network.revoke',
  'network.revokeOthers',
  'network.pair',
  'network.offer',
  'network.cancelOffer',
  'network.approveRequest',
  'network.denyRequest',
  'network.agentHosts',
  'network.addAgentHost',
  'network.forgetAgentHost',
  'network.linkAccountHost',
  'network.revokeAgentHost',
])

/** The permission a call needs from a paired device, or null. Reading status and settings stays open. */
export function permissionFor(method: string): DevicePermission | null {
  if (method === 'device.agentPairing') return 'agents'
  if (method === 'network.useLink' || DEVICE_MANAGEMENT_METHODS.has(method)) return 'settings'
  const domain = method.split('.')[0]!
  if (domain === 'computer') return method === 'computer.status' || method === 'computer.session' ? null : 'computer'
  if (domain === 'hostBrowser') return method === 'hostBrowser.status' ? null : 'browser'
  if (domain === 'term') return method === 'term.list' ? null : 'terminal'
  if (SETTINGS_DOMAINS.has(domain)) return READ.test(method) ? null : 'settings'
  return null
}

/**
 * Why another device may not set up this host's providers, accounts, keys or connections: these carry sign-ins and keys,
 * so they need full access, the Change settings permission and an encrypted connection or a network the host trusts.
 */
export const ADMINISTER_REFUSAL =
  'Change this on the host, or from a device with full access and Change settings over an encrypted connection (HTTPS, Ramu Link or Tailscale) or from the host’s own network once it trusts it.'

/**
 * Why a device may not set those up, as the host reports it next to `canAdminister`, so a screen says which piece is
 * missing instead of a general rule. The first one that applies: a view-only device, a connection that is not
 * encrypted, or a missing Change settings permission.
 */
export type AdministerBlock = 'viewer' | 'unencrypted' | 'permission'

/** The words for each reason; `permission` is offered as a request instead, where a screen can send one. */
export const ADMINISTER_BLOCK_NOTE: Record<AdministerBlock, string> = {
  viewer:
    'This device can only view this host. Changing accounts, keys, connectors, MCP servers and plugins needs full access.',
  unencrypted:
    'This connection is not encrypted, so accounts, keys, connectors, MCP servers and plugins can’t be changed from here: they carry sign-ins and keys. Use the Ramu app, an HTTPS link, Ramu Link or Tailscale, or change them on the host.',
  permission:
    'This device needs the Change settings permission on this host to change accounts, keys, connectors, MCP servers and plugins.',
}

/** What to tell the person when the host refuses: the reason it gave, or the general rule from a host that gave none. */
export const administerRefusal = (block?: AdministerBlock | null): string =>
  block ? ADMINISTER_BLOCK_NOTE[block] : ADMINISTER_REFUSAL

const REFUSAL = /^This device needs the (computer|browser|terminal|settings|agents) permission/

export const permissionRefusal = (permission: DevicePermission) =>
  `This device needs the ${permission} permission on this host (${PERMISSION_LABEL[permission]}). Request it, then allow it on the host.`

/** The permission a refusal names, so the device can offer to request it. */
export const refusedPermission = (message: string): DevicePermission | null =>
  (REFUSAL.exec(message)?.[1] as DevicePermission | undefined) ?? null

/**
 * When a pairing ends, as a copy key for the device's row: soon ones as a count of days so they stand out, later ones
 * as a date the app formats (`date`).
 */
export function pairingExpiry(
  expiresAt: number,
  now: number,
): { text: string; values?: Record<string, number>; date?: number } {
  const days = Math.ceil((expiresAt - now) / 86_400_000)
  if (days <= 0) return { text: 'expired' }
  if (days === 1) return { text: 'expires tomorrow' }
  if (days <= 14) return { text: 'expires in {0} days', values: { 0: days } }
  return { text: 'expires {0}', date: expiresAt }
}
