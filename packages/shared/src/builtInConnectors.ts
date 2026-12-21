// Ramu's built-in connectors: services that ship in Ramu (Jira, Linear, Google, Microsoft), each with one key or
// sign-in, the MCP servers it gives threads and the skills it brings. The host keeps them; both clients show and change
// them through the `connectors.*` methods.

/** Ramu's built-in trackers, by name: their issues list in Work → Issues once signed in. */
export const BUILT_IN_TRACKERS = ['jira', 'linear'] as const
export type BuiltInTracker = (typeof BUILT_IN_TRACKERS)[number]
export const isBuiltInTracker = (name: string): name is BuiltInTracker =>
  (BUILT_IN_TRACKERS as readonly string[]).includes(name)
/**
 * Ramu's built-in suites: one sign-in for a vendor's products, each product a part with its own tools that can be
 * turned off on its own.
 */
export const BUILT_IN_SUITES = ['google', 'microsoft'] as const
export type BuiltInSuite = (typeof BUILT_IN_SUITES)[number]
export const isBuiltInSuite = (name: string): name is BuiltInSuite =>
  (BUILT_IN_SUITES as readonly string[]).includes(name)
/** Every built-in connector, by name. */
export const BUILT_IN_CONNECTORS = [...BUILT_IN_TRACKERS, ...BUILT_IN_SUITES] as const
export type BuiltInConnector = (typeof BUILT_IN_CONNECTORS)[number]
export const isBuiltInConnector = (name: string): name is BuiltInConnector =>
  (BUILT_IN_CONNECTORS as readonly string[]).includes(name)

/**
 * The loopback callback a connector's sign-in client registers; the host listens there only during a sign-in. People
 * registered this exact address with Google and Microsoft, so it stays as it is.
 */
export const CONNECTOR_CALLBACK_PORT = 7417
export const CONNECTOR_CALLBACK = `http://localhost:${CONNECTOR_CALLBACK_PORT}/plugin/callback`

/** One key or sign-in a connector asks for, as its card shows it. */
export interface ConnectorSlot {
  id: string
  label: string
  kind: 'token' | 'sign-in'
  /** Where the token or the sign-in client is made. */
  page: string | null
  /** What to choose there. */
  scope: string | null
  fields: { id: string; label: string; kind: 'text' | 'url' }[]
  /** A sign-in that asks for the client's secret beside its id. */
  clientSecret?: boolean
}

export type ConnectorCredentialState = 'missing' | 'saved' | 'failed'

/** A connector added on a host: built into Ramu, or added by an installed plugin. */
export interface InstalledConnector {
  id: string
  /** A built-in connector's name, or a plugin connector's. */
  name: BuiltInConnector | (string & {})
  /** The plugin that added it; absent for Ramu's own. */
  plugin?: import('./plugins').PluginOwner
  /** The service's name, such as Google. */
  label: string
  description: string
  enabled: boolean
  /** When it was added; absent on older hosts. */
  installedAt?: number
  slots: ConnectorSlot[]
  credentials: {
    id: string
    label: string
    state: ConnectorCredentialState
    account: string | null
    /** Identities with a value of their own, beside the one every other identity uses. */
    identities: string[]
  }[]
  /** The MCP connections it added, by the server's name, whose tools are chosen in MCP servers. */
  mcpConnections: { name: string; id: string }[]
  /** The skills it added, whose details open in Skills. */
  skills: { name: string; id: string }[]
  /** Remote MCP servers that sign in with the service's own account, and whether that sign-in is done. */
  accounts: { server: string; label: string; connectionId: string | null; signedIn: boolean }[]
  /**
   * A suite's products, each with the MCP server that gives its tools and whether it is on: one sign-in covers them
   * all, and a product turned off loses its tools while the others keep working.
   */
  parts?: { server: string; label: string; connectionId: string | null; on: boolean }[]
}

/** On with a key still to save does nothing yet: its state says what it waits for, not that agents have it. */
export const connectorWaitsForKey = (connector: Pick<InstalledConnector, 'enabled' | 'credentials'>) =>
  connector.enabled && connector.credentials.some((slot) => slot.state !== 'saved')

/** A key still to save, or a service's own account still to sign in to. */
export const connectorNeedsSetup = (connector: Pick<InstalledConnector, 'credentials' | 'accounts'>) =>
  connector.credentials.some((slot) => slot.state !== 'saved') ||
  connector.accounts.some((account) => !account.signedIn)

/**
 * Whether agents really have it, which is what its switch shows: turned on with every key saved. A remote account
 * still to sign in to adds tools, so it doesn't turn a connector off.
 */
export const connectorIsOn = (connector: Pick<InstalledConnector, 'enabled' | 'credentials'>) =>
  connector.enabled && !connectorWaitsForKey(connector)

/** A connector this version of Ramu offers or an installed plugin adds, and whether it is added on the host. */
export interface ConnectorListing {
  name: BuiltInConnector | (string & {})
  plugin?: import('./plugins').PluginOwner
  label: string
  description: string
  keywords: string[]
  added: boolean
}
