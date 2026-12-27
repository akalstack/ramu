// Ramu's built-in connectors on this host: Jira, Linear, Google and Microsoft. Adding one writes its parts where each
// kind already lives (its MCP servers in MCP connectors, its skills in Installed skills), each tagged with the connector
// so Remove takes them out together. Its key or sign-in stays in the host's credential store and reaches only its own
// servers and Ramu's own calls to the service.
import { randomUUID } from 'node:crypto'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import {
  BUILT_IN_CONNECTORS,
  BUILT_IN_TRACKERS,
  isBuiltInConnector,
  isBuiltInSuite,
  isBuiltInTracker,
  type BuiltInConnector,
  type BuiltInTracker,
  type ConnectorListing,
  type ConnectorSlot,
  type InstalledConnector,
} from '@ramu/shared/builtInConnectors'
import type { IssueDetail, IssueState } from '@ramu/shared/issues'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { ManagedSkill } from '@ramu/shared/types'
import { HostCredentialStore } from '../credentials/store'
import { skillMetadata } from '../memory/skillFiles'
import { SavedCredential } from '../workspace/forge/savedCredential'
import { readBounded } from './bounded'
import type { PluginOwner } from '@ramu/shared/plugins'
import type { ConnectorDefinition, ConnectorKey } from './definition'
import { OAUTH_REFERENCE_NAME } from './mcp/oauth'
import { SUITES } from './suites/catalog'
import { suiteApi, suitePartClient, type Suite, type SuiteApi, type SuitePart } from './suites/suite'
import { KeyRefused, TRACKERS, type TrackerIssue, type TrackerSearch } from './trackers'
import type { ListCursor } from '@ramu/shared/listPages'

export const CONNECTORS_STATE = 'connectors:v1'

/**
 * The MCP account a connector's servers are saved under, by the connector's id. Identities and saved connections
 * already name connectors this way, so the prefix stays.
 */
export const CONNECTOR_ACCOUNT_PREFIX = 'plugin-'

/** Where a connector's skills say they came from, by its name; saved skills already carry it. */
const skillSource = (name: string) => `plugin:${name}`

/** The value saved for a key. `fields` holds the key's extra values (a site, an email). */
interface ConnectorSecret {
  token: string
  fields: Record<string, string>
  account: string
  refreshToken?: string
  expiresAt?: number
  clientId?: string
  /** The person's own client's secret, for a service whose token endpoint wants it (Google's). */
  clientSecret?: string
}

interface ConnectorRecord {
  id: string
  /** A built-in connector's name, or a plugin connector's. */
  name: string
  enabled: boolean
  installedAt: number
  /** The definition its parts were last written from, so a changed definition is written again at start. */
  written: string
  parts: { skills: string[]; mcp: Record<string, string> }
  /** A suite's products the person turned off, by server name: their servers stay off while it is on. */
  partsOff?: string[]
  credentials: Record<
    string,
    {
      account: string | null
      failed: string | null
      /** Values kept for single identities, by identity id, beside the one for every identity. */
      identities?: Record<string, string>
    }
  >
}

export interface ConnectorHost {
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  skills: { list(): ManagedSkill[]; write(skill: ManagedSkill): void; remove(id: string): void }
  mcp: {
    connections(): McpConnectorConnection[]
    save(input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>, id?: string): McpConnectorConnection
    remove(id: string): Promise<void> | void
    setSecret(id: string, kind: 'header' | 'env', name: string, value: string): Promise<void>
    /** Whether the sign-in saved for a connection is known to have ended. */
    needsSignIn?(id: string): boolean
    /** The connection's account for one identity, made on first use. */
    splitFor?(id: string, identityId: string): McpConnectorConnection
  }
  /** The identity a project acts as once there are two or more, for keys split per identity. */
  identityOf?(projectId: string | null): string | null
  changed(): void
  credentials?: HostCredentialStore
  fetch?: typeof fetch
  /** Connectors installed plugins add, with the same definition shape as the built-in ones. */
  pluginConnectors?(): PluginConnectorDefinition[]
}

/** A connector a plugin adds, by its name, and the plugin it came from. */
export interface PluginConnectorDefinition {
  name: string
  plugin: PluginOwner
  definition: ConnectorDefinition
}

/** One issue a built-in tracker listed. */
const connectorRow = (issue: TrackerIssue): ConnectorIssueRow => ({ ...issue, id: issue.url, closed: null })

export interface ConnectorIssueRow {
  id: string
  key: string
  title: string
  url: string
  status: string
  updatedAt: number
  project: string
  body: string
  /** The source's own words for a finished issue, or null for the usual ones. */
  closed: string[] | null
  /** Whether it is finished, when the tracker says so itself instead of in words. */
  state?: IssueState
  /** Other names its project goes by, such as a Linear team's key. */
  projectAliases?: string[]
  assignedToMe: boolean
}

/** A built-in connector's definition with its servers, a suite's coming from its parts. */
function builtInDefinition(name: BuiltInConnector): ConnectorDefinition {
  if (isBuiltInTracker(name)) return TRACKERS[name]
  const suite = SUITES[name]
  return { ...suite, servers: Object.fromEntries(suite.parts.map((part) => [part.server, { url: part.address }])) }
}

/** What the parts are written from, so a definition this version of Ramu changed is written again. */
const fingerprint = (definition: ConnectorDefinition) =>
  JSON.stringify({ servers: definition.servers, skills: definition.skills })

/** An MCP address without its query, so a copy with tracking parameters still matches the same server. */
function serverAddress(url: string) {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}`
  } catch {
    return url
  }
}

function slotOf(key: ConnectorKey): ConnectorSlot {
  return {
    id: key.id,
    label: key.label,
    kind: key.kind,
    page: key.signIn?.clientPage ?? key.page ?? null,
    scope: key.scope,
    fields: (key.fields ?? []).map((field) => ({ id: field.id, label: field.label, kind: field.kind ?? 'text' })),
    ...(key.signIn?.clientSecret ? { clientSecret: true } : {}),
  }
}

export class ConnectorService {
  private readonly credentials: HostCredentialStore
  private readonly fetcher: typeof fetch
  private signIns = new Map<
    string,
    {
      connectorId: string
      verifier: string
      clientId: string
      clientSecret: string
      redirectUri: string
      expires: number
    }
  >()

  constructor(private readonly host: ConnectorHost) {
    this.credentials = host.credentials ?? new HostCredentialStore()
    this.fetcher = host.fetch ?? fetch
  }

  private fromPlugins(): PluginConnectorDefinition[] {
    return this.host.pluginConnectors?.() ?? []
  }

  /** A connector's definition, built in or from an installed plugin; null once its plugin is gone. */
  private definitionOrNull(name: string): ConnectorDefinition | null {
    if (isBuiltInConnector(name)) return builtInDefinition(name)
    return this.fromPlugins().find((entry) => entry.name === name)?.definition ?? null
  }

  private definitionOf(name: string): ConnectorDefinition {
    const definition = this.definitionOrNull(name)
    if (!definition) throw new Error(`The plugin that added ${name} is not installed.`)
    return definition
  }

  private ownerOfName(name: string): PluginOwner | null {
    return this.fromPlugins().find((entry) => entry.name === name)?.plugin ?? null
  }

  private records(): ConnectorRecord[] {
    return this.host.getState<{ connectors?: ConnectorRecord[] } | null>(CONNECTORS_STATE, null)?.connectors ?? []
  }

  private save(records: ConnectorRecord[]) {
    this.host.setState(CONNECTORS_STATE, { connectors: records })
    this.host.changed()
  }

  private update(id: string, change: (record: ConnectorRecord) => ConnectorRecord) {
    this.save(this.records().map((record) => (record.id === id ? change(record) : record)))
  }

  private record(id: string): ConnectorRecord {
    const found = this.records().find((record) => record.id === id)
    if (!found) throw new Error('That connector is not added on this host.')
    return found
  }

  private byName(name: string): ConnectorRecord | undefined {
    return this.records().find((record) => record.name === name)
  }

  list(): InstalledConnector[] {
    const skills = this.host.skills.list()
    return this.records().map((record) => this.view(record, skills))
  }

  /** Every connector this version of Ramu offers and the installed plugins add, and whether each is added here. */
  available(): ConnectorListing[] {
    const builtIn = BUILT_IN_CONNECTORS.map((name) => {
      const definition = builtInDefinition(name)
      return {
        name,
        label: definition.label,
        description: definition.description,
        keywords: definition.keywords,
        added: !!this.byName(name),
      }
    })
    return [
      ...builtIn,
      ...this.fromPlugins().map(({ name, plugin, definition }) => ({
        name,
        label: definition.label,
        description: definition.description,
        keywords: definition.keywords,
        added: !!this.byName(name),
        plugin,
      })),
    ]
  }

  /** The connector added by name, if it is. */
  idOf(name: string): string | null {
    return this.byName(name)?.id ?? null
  }

  /** The connector that added a connection, by its base connection's id. */
  ownerOf(connectionId: string): { id: string; name: string } | null {
    const record = this.records().find((entry) => Object.values(entry.parts.mcp).includes(connectionId))
    return record ? { id: record.id, name: record.name } : null
  }

  private view(record: ConnectorRecord, skills = this.host.skills.list()): InstalledConnector {
    const definition = this.definitionOrNull(record.name) ?? {
      label: record.name,
      description: '',
      keywords: [],
      key: { id: 'token', label: record.name, env: 'TOKEN', kind: 'token' as const, scope: '' },
      servers: {},
      skills: {},
    }
    const plugin = this.ownerOfName(record.name)
    const saved = record.credentials[definition.key.id]
    return {
      id: record.id,
      name: record.name,
      label: definition.label,
      description: definition.description,
      enabled: record.enabled,
      installedAt: record.installedAt,
      slots: [slotOf(definition.key)],
      credentials: [
        {
          id: definition.key.id,
          label: definition.key.label,
          state: saved?.failed ? 'failed' : saved?.account ? 'saved' : 'missing',
          account: saved?.account ?? null,
          identities: Object.keys(saved?.identities ?? {}),
        },
      ],
      mcpConnections: Object.entries(record.parts.mcp).map(([name, id]) => ({ name, id })),
      skills: skills
        .filter((skill) => record.parts.skills.includes(skill.id))
        .map((skill) => ({ name: skill.name, id: skill.id })),
      accounts: (definition.accounts ?? []).map((account) => {
        const connectionId = record.parts.mcp[account.server] ?? null
        const connection = connectionId
          ? this.host.mcp.connections().find((entry) => entry.id === connectionId)
          : undefined
        return {
          ...account,
          connectionId,
          signedIn:
            connection?.transport.type === 'http' &&
            !!connection.transport.headerSecretRefs[OAUTH_REFERENCE_NAME] &&
            !this.host.mcp.needsSignIn?.(connection.id),
        }
      }),
      ...(plugin ? { plugin } : {}),
      ...(isBuiltInSuite(record.name)
        ? {
            parts: SUITES[record.name].parts.map((part) => ({
              server: part.server,
              label: part.label,
              connectionId: record.parts.mcp[part.server] ?? null,
              on: !record.partsOff?.includes(part.server),
            })),
          }
        : {}),
    }
  }

  // ---- Adding, writing and removing ----

  /**
   * Adds a connector for every project and agent, waiting for its key or sign-in. Adding it again returns the same
   * one. A server the person added by hand at the same address becomes the connector's, instead of a second copy.
   */
  async add(name: string): Promise<InstalledConnector> {
    const existing = this.byName(name)
    if (existing) return this.view(existing)
    const definition = this.definitionOf(name)
    const owned = new Set(this.records().flatMap((record) => Object.values(record.parts.mcp)))
    const addresses = new Set(Object.values(definition.servers).map((server) => serverAddress(server.url)))
    for (const connection of this.host.mcp.connections())
      if (
        !owned.has(connection.id) &&
        !connection.split &&
        connection.transport.type === 'http' &&
        addresses.has(serverAddress(connection.transport.url))
      )
        await this.host.mcp.remove(connection.id)
    const record: ConnectorRecord = {
      id: randomUUID(),
      name,
      enabled: true,
      installedAt: Date.now(),
      written: '',
      parts: { skills: [], mcp: {} },
      credentials: {},
    }
    try {
      await this.write(record, definition)
    } catch (error) {
      await this.removeParts(record)
      throw error
    }
    this.save([...this.records(), record])
    return this.view(record)
  }

  /** Writes the connector's parts from its definition, in place, so their ids (and tool choices) carry over. */
  private async write(record: ConnectorRecord, definition: ConnectorDefinition) {
    const previous = new Map(
      this.host.skills
        .list()
        .filter((skill) => record.parts.skills.includes(skill.id))
        .map((skill) => [skill.name, skill]),
    )
    const skills: string[] = []
    for (const [name, markdown] of Object.entries(definition.skills)) {
      const old = previous.get(name)
      if (!old && this.host.skills.list().some((entry) => entry.name === name && entry.projectId === null))
        throw new Error(`A skill named ${name} already exists. Remove or rename it first.`)
      const metadata = skillMetadata(markdown)
      const now = Date.now()
      const skill: ManagedSkill = {
        id: old?.id ?? randomUUID(),
        projectId: null,
        name,
        description: metadata.description,
        content: metadata.content,
        pinned: true,
        status: old?.status ?? (record.enabled ? 'active' : 'disabled'),
        revision: (old?.revision ?? 0) + 1,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        lastUsedAt: old?.lastUsedAt ?? null,
        useCount: old?.useCount ?? 0,
        sourceSessionId: '',
        sourceSeq: 0,
        changedBy: 'user',
        installation: {
          source: skillSource(record.name),
          skill: name,
          cliVersion: 'built-in',
          markdown,
          ...(definition.skillFiles?.[name] ?? { files: { 'SKILL.md': Buffer.from(markdown).toString('base64') } }),
        },
      }
      this.host.skills.write(skill)
      skills.push(skill.id)
    }
    for (const stale of previous.values()) if (!skills.includes(stale.id)) this.host.skills.remove(stale.id)

    const own = new Set(Object.values(record.parts.mcp))
    const taken = new Set(
      this.host.mcp
        .connections()
        .filter((connection) => !own.has(connection.id))
        .map((connection) => connection.name),
    )
    const mcp: Record<string, string> = {}
    for (const [name, server] of Object.entries(definition.servers)) {
      const shown = taken.has(name) ? `${record.name}-${name}` : name
      if (taken.has(shown)) throw new Error(`An MCP server named ${shown} already exists.`)
      const connection = this.host.mcp.save(
        {
          name: shown,
          serviceAccountId: `${CONNECTOR_ACCOUNT_PREFIX}${record.id}`,
          enabled: record.enabled && !record.partsOff?.includes(name),
          scope: { hostWide: true, projectIds: [] },
          providers: [...AGENT_PROVIDERS],
          transport: { type: 'http', url: server.url, headerSecretRefs: {} },
        },
        record.parts.mcp[name],
      )
      mcp[name] = connection.id
    }
    for (const [name, connectionId] of Object.entries(record.parts.mcp))
      if (!definition.servers[name]) await this.host.mcp.remove(connectionId)
    record.parts = { skills, mcp }
    record.written = fingerprint(definition)
  }

  /**
   * Writes each connector again whose definition this version of Ramu changed, in place, so a changed server address
   * reaches it while its key, sign-in and tool choices stay.
   */
  async refreshDefinitions() {
    for (const old of this.records()) {
      const definition = this.definitionOrNull(old.name)
      if (!definition || old.written === fingerprint(definition)) continue
      const record: ConnectorRecord = structuredClone(old)
      await this.write(record, definition)
      this.update(old.id, () => record)
      await this.refillSecrets(record)
    }
  }

  private async removeParts(record: ConnectorRecord) {
    for (const id of record.parts.skills) this.host.skills.remove(id)
    for (const id of Object.values(record.parts.mcp)) await Promise.resolve(this.host.mcp.remove(id)).catch(() => {})
  }

  /**
   * Takes out every server, skill and saved key the connector added. A part the person already removed counts as gone;
   * a server that will not go keeps the connector, so removing it again finishes.
   */
  async remove(id: string) {
    const record = this.record(id)
    const skills = new Set(this.host.skills.list().map((skill) => skill.id))
    for (const skill of record.parts.skills) if (skills.has(skill)) this.host.skills.remove(skill)
    const servers = new Set(this.host.mcp.connections().map((connection) => connection.id))
    for (const server of Object.values(record.parts.mcp)) if (servers.has(server)) await this.host.mcp.remove(server)
    for (const [slotId, saved] of Object.entries(record.credentials))
      for (const identity of [null, ...Object.keys(saved.identities ?? {})])
        await this.saved(id, slotId, identity)
          .remove()
          .catch(() => {})
    this.save(this.records().filter((entry) => entry.id !== id))
  }

  /** Turns one server on or off, keeping its definition, so its tool choices carry over. */
  private enableServer(connectionId: string, enabled: boolean) {
    const connection = this.host.mcp.connections().find((entry) => entry.id === connectionId)
    if (!connection) return
    const { id: _id, hostId: _hostId, revision: _revision, ...definition } = connection
    this.host.mcp.save({ ...definition, enabled }, connectionId)
  }

  setEnabled(id: string, enabled: boolean): InstalledConnector {
    const record = this.record(id)
    for (const [name, connectionId] of Object.entries(record.parts.mcp))
      this.enableServer(connectionId, enabled && !record.partsOff?.includes(name))
    for (const skill of this.host.skills.list().filter((entry) => record.parts.skills.includes(entry.id)))
      this.host.skills.write({ ...skill, status: enabled ? 'active' : 'disabled', updatedAt: Date.now() })
    this.update(id, (entry) => ({ ...entry, enabled }))
    return this.view(this.record(id))
  }

  /**
   * Turns one product of a suite on or off. Off disables its server, so threads lose its tools at their next step while
   * the suite's other products keep working on the same sign-in.
   */
  setPart(id: string, server: string, on: boolean): InstalledConnector {
    const record = this.record(id)
    if (!isBuiltInSuite(record.name)) throw new Error('Only Google and Microsoft have parts to turn on and off.')
    if (!SUITES[record.name].parts.some((part) => part.server === server))
      throw new Error(`${SUITES[record.name].label} has no part named ${server}.`)
    const partsOff = on
      ? (record.partsOff ?? []).filter((name) => name !== server)
      : [...new Set([...(record.partsOff ?? []), server])]
    const connectionId = record.parts.mcp[server]
    if (connectionId) this.enableServer(connectionId, record.enabled && on)
    this.update(id, (entry) => ({ ...entry, partsOff }))
    return this.view(this.record(id))
  }

  /** Writes again any connector whose definition changed since it was added. */
  start() {
    void this.refreshDefinitions().catch(() => {})
  }

  // ---- Keys ----

  private saved(connectorId: string, slotId: string, identity: string | null = null) {
    const suffix = identity ? `@${identity}` : ''
    return new SavedCredential<ConnectorSecret>(
      {
        // Saved keys already live under these names, so they stay.
        key: `plugin-credential:${connectorId}:${slotId}${suffix}`,
        connectionId: `plugin-${connectorId}-${slotId}${suffix}`,
        shown: 'account',
      },
      (key, fallback) => this.host.getState(key, fallback),
      (key, value) => this.host.setState(key, value),
      this.credentials,
    )
  }

  private key(record: ConnectorRecord, slotId: string): ConnectorKey {
    const key = this.definitionOf(record.name).key
    if (key.id !== slotId) throw new Error('That connector has no such key.')
    return key
  }

  /**
   * The value a project uses: its identity's own when the key was split for it, otherwise the one for every identity.
   * An identity is never given another identity's value.
   */
  private async secret(record: ConnectorRecord, projectId?: string | null): Promise<ConnectorSecret | null> {
    const key = this.definitionOf(record.name).key
    const identity = projectId === undefined ? null : (this.host.identityOf?.(projectId) ?? null)
    const own = identity && record.credentials[key.id]?.identities?.[identity] ? identity : null
    return this.secretFor(record, key, own)
  }

  /** The saved value (one identity's, or the shared one), renewing a sign-in that is about to expire. */
  private async secretFor(
    record: ConnectorRecord,
    key: ConnectorKey,
    identity: string | null,
  ): Promise<ConnectorSecret | null> {
    const saved = this.saved(record.id, key.id, identity)
    const value = await saved.read()
    if (!value) return null
    if (key.signIn && value.refreshToken && value.expiresAt && value.expiresAt - Date.now() < 5 * 60_000) {
      const renewed = await this.renew(key, value)
      await saved.save(renewed)
      return renewed
    }
    return value
  }

  /** Puts the key's values in the headers of the connector's servers that name them; a server missing one waits. */
  private async refillSecrets(record: ConnectorRecord, identity: string | null = null) {
    const definition = this.definitionOrNull(record.name)
    if (!definition) return
    const key = definition.key
    const secret = await this.secretFor(record, key, identity).catch(() => null)
    const values: Record<string, string> = {}
    if (secret) {
      values[key.env] = secret.token
      for (const field of key.fields ?? []) if (secret.fields[field.id]) values[field.env] = secret.fields[field.id]!
    }
    const fill = (value: string) =>
      value.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (whole, name: string) => values[name] ?? whole)
    for (const [name, server] of Object.entries(definition.servers)) {
      const base = record.parts.mcp[name]
      if (!base) continue
      // An identity's own values go to that identity's account on the server, which its projects use instead.
      const connectionId = identity ? this.host.mcp.splitFor?.(base, identity).id : base
      if (!connectionId) continue
      for (const [header, value] of Object.entries(server.headers ?? {})) {
        const filled = fill(value)
        if (!/\$\{[A-Z]/.test(filled)) await this.host.mcp.setSecret(connectionId, 'header', header, filled)
      }
    }
  }

  private checkFields(key: ConnectorKey, input: Record<string, string>): Record<string, string> {
    const fields: Record<string, string> = {}
    for (const field of key.fields ?? []) {
      const value = (input[field.id] ?? '').trim()
      if (!value) continue
      if (value.length > 2000) throw new Error(`${field.label} is too long.`)
      if (field.kind === 'url') {
        let url: URL
        try {
          // A site typed without its scheme (acme.atlassian.net) means its https address.
          url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`)
        } catch {
          throw new Error(`${field.label} must be an address.`)
        }
        if (url.protocol !== 'https:') throw new Error(`${field.label} must be an https address.`)
        fields[field.id] = url.origin
        continue
      }
      fields[field.id] = value
    }
    return fields
  }

  private mark(id: string, slotId: string, value: ConnectorRecord['credentials'][string]) {
    this.update(id, (record) => ({ ...record, credentials: { ...record.credentials, [slotId]: value } }))
  }

  /** Checks a pasted key with the service, then keeps it; a key the service refuses keeps nothing. */
  async setCredential(
    id: string,
    slotId: string,
    input: { token: string; fields: Record<string, string> },
    /** Keep it for one identity, splitting the key: that identity's projects use it, the others the shared one. */
    identity: string | null = null,
  ): Promise<InstalledConnector> {
    const record = this.record(id)
    const key = this.key(record, slotId)
    if (key.kind !== 'token') throw new Error('This key is a sign-in. Use Sign in.')
    if (isBuiltInConnector(record.name) && !isBuiltInTracker(record.name))
      throw new Error('This key is a sign-in. Use Sign in.')
    const token = input.token.trim()
    if (!token || token.length > 16_000) throw new Error('Paste the token.')
    if (key.pattern && !new RegExp(key.pattern).test(token)) throw new Error(`That does not look like a ${key.label}.`)
    const fields = this.checkFields(key, input.fields)
    const check = isBuiltInTracker(record.name)
      ? TRACKERS[record.name].check({ token, fields }, this.fetcher)
      : this.tokenAccount(key, token)
    const account = await check.catch((error: unknown) => {
      throw error instanceof KeyRefused
        ? new Error(`${error.service} did not accept this key. Check it, or make a new one, and paste it again.`)
        : error
    })
    await this.saved(id, slotId, identity).save({ token, fields, account })
    const current = record.credentials[slotId]
    this.mark(
      id,
      slotId,
      identity
        ? {
            account: current?.account ?? null,
            failed: current?.failed ?? null,
            identities: { ...(current?.identities ?? {}), [identity]: account },
          }
        : { account, failed: null, ...(current?.identities ? { identities: current.identities } : {}) },
    )
    await this.refillSecrets(this.record(id), identity)
    return this.view(this.record(id))
  }

  async removeCredential(id: string, slotId: string, identity: string | null = null): Promise<InstalledConnector> {
    const record = this.record(id)
    this.key(record, slotId)
    const current = record.credentials[slotId]
    if (identity) {
      await this.saved(id, slotId, identity).remove()
      const { [identity]: _gone, ...others } = current?.identities ?? {}
      this.mark(id, slotId, { account: current?.account ?? null, failed: current?.failed ?? null, identities: others })
      return this.view(this.record(id))
    }
    await this.saved(id, slotId).remove()
    // Values kept for single identities stay; only the shared one goes.
    const { [slotId]: _removed, ...rest } = record.credentials
    if (current?.identities && Object.keys(current.identities).length)
      rest[slotId] = { account: null, failed: null, identities: current.identities }
    this.update(id, (entry) => ({ ...entry, credentials: rest }))
    return this.view(this.record(id))
  }

  // ---- Sign-in ----

  /** The authorize URL for a sign-in, with PKCE; `completeSignIn` exchanges the code the loopback callback received. */
  async startSignIn(
    id: string,
    slotId: string,
    input: { clientId: string; clientSecret?: string; redirectUri: string },
  ): Promise<{ url: string; state: string }> {
    const record = this.record(id)
    const signIn = this.key(record, slotId).signIn
    if (!signIn) throw new Error('This key is a token. Paste it instead.')
    const clientId = input.clientId.trim()
    if (!/^[\w.~-]{1,500}$/.test(clientId)) throw new Error('Paste the client id.')
    const clientSecret = signIn.clientSecret ? (input.clientSecret ?? '').trim() : ''
    if (signIn.clientSecret && !/^[\w.~-]{1,500}$/.test(clientSecret)) throw new Error('Paste the client secret too.')
    const { createHash, randomBytes } = await import('node:crypto')
    const verifier = randomBytes(32).toString('base64url')
    const state = randomBytes(16).toString('base64url')
    const url = new URL(signIn.authorizeUrl)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', clientId)
    url.searchParams.set('redirect_uri', input.redirectUri)
    url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'))
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set('state', state)
    if (signIn.scopes.length) url.searchParams.set('scope', signIn.scopes.join(' '))
    for (const [name, value] of Object.entries(signIn.params ?? {})) url.searchParams.set(name, value)
    this.signIns.set(state, {
      connectorId: id,
      verifier,
      clientId,
      clientSecret,
      redirectUri: input.redirectUri,
      expires: Date.now() + 10 * 60_000,
    })
    return { url: url.toString(), state }
  }

  async completeSignIn(state: string, code: string): Promise<InstalledConnector> {
    const pending = this.signIns.get(state)
    this.signIns.delete(state)
    if (!pending || pending.expires < Date.now()) throw new Error('This sign-in expired. Start it again.')
    const record = this.record(pending.connectorId)
    const key = this.definitionOf(record.name).key
    const tokens = await this.tokenCall(key.signIn!.tokenUrl, {
      grant_type: 'authorization_code',
      code,
      client_id: pending.clientId,
      ...(pending.clientSecret ? { client_secret: pending.clientSecret } : {}),
      redirect_uri: pending.redirectUri,
      code_verifier: pending.verifier,
    })
    const value = this.fromTokens(key, tokens, { clientId: pending.clientId, clientSecret: pending.clientSecret })
    value.account = await this.accountOf(key, value.token).catch(() => key.label)
    await this.saved(record.id, key.id).save(value)
    this.mark(record.id, key.id, { account: value.account, failed: null })
    await this.refillSecrets(this.record(record.id))
    return this.view(this.record(record.id))
  }

  /**
   * Whose a plugin connector's pasted token is: the address its key names, read with the token; a refusal keeps
   * nothing. A key that names no address is kept as it is, named by its label.
   */
  private async tokenAccount(key: ConnectorKey, token: string): Promise<string> {
    if (!key.account) return key.label
    const response = await this.fetcher(key.account.url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
    if (response.status === 401 || response.status === 403) throw new KeyRefused(key.label)
    if (!response.ok) throw new Error(`${key.label} could not be checked (${response.status}). Try again.`)
    const answer = JSON.parse(await readBounded(response, 256 * 1024)) as unknown
    const account = key.account.field
      .split('.')
      .reduce<unknown>(
        (value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined),
        answer,
      )
    return typeof account === 'string' && account ? account.slice(0, 200) : key.label
  }

  /**
   * The variables a connector's key sets, for a plugin's CLI or deliver target: the token under its own name and each
   * field under its own. Null when the connector isn't added, is off, or has no key saved for the project's identity.
   */
  async environment(name: string, projectId: string | null): Promise<Record<string, string> | null> {
    const record = this.byName(name)
    const definition = record ? this.definitionOrNull(record.name) : null
    if (!record || !definition || !record.enabled) return null
    const secret = await this.secret(record, projectId)
    if (!secret) return null
    const env: Record<string, string> = { [definition.key.env]: secret.token }
    for (const field of definition.key.fields ?? [])
      if (secret.fields[field.id]) env[field.env] = secret.fields[field.id]!
    return env
  }

  /** Who a sign-in belongs to, read from the service with its new token. */
  private async accountOf(key: ConnectorKey, token: string): Promise<string> {
    const signIn = key.signIn!
    const response = await this.fetcher(signIn.account.url, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) return key.label
    const answer = JSON.parse(await readBounded(response, 256 * 1024)) as Record<string, unknown>
    const account = answer[signIn.account.field]
    return typeof account === 'string' && account ? account.slice(0, 200) : key.label
  }

  private async tokenCall(url: string, params: Record<string, string>) {
    const response = await this.fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
    const text = await readBounded(response, 256 * 1024)
    let parsed: Record<string, unknown> = {}
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      // Reported below.
    }
    if (!response.ok || typeof parsed.access_token !== 'string')
      throw new Error(
        `The sign-in was refused: ${String(parsed.error_description ?? parsed.error ?? response.status).slice(0, 200)}`,
      )
    return parsed
  }

  private fromTokens(
    key: ConnectorKey,
    tokens: Record<string, unknown>,
    context: { clientId: string; clientSecret?: string; previous?: ConnectorSecret },
  ): ConnectorSecret {
    const expiresIn = typeof tokens.expires_in === 'number' ? tokens.expires_in : Number(tokens.expires_in)
    return {
      token: String(tokens.access_token),
      fields: context.previous?.fields ?? {},
      account: context.previous?.account ?? key.label,
      refreshToken: typeof tokens.refresh_token === 'string' ? tokens.refresh_token : context.previous?.refreshToken,
      // A token response without a lifetime is renewed hourly.
      expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn * 1000 : 60 * 60_000),
      clientId: context.clientId,
      ...(context.clientSecret ? { clientSecret: context.clientSecret } : {}),
    }
  }

  private async renew(key: ConnectorKey, value: ConnectorSecret): Promise<ConnectorSecret> {
    const tokens = await this.tokenCall(key.signIn!.tokenUrl, {
      grant_type: 'refresh_token',
      refresh_token: value.refreshToken!,
      client_id: value.clientId ?? '',
      ...(value.clientSecret ? { client_secret: value.clientSecret } : {}),
    })
    return this.fromTokens(key, tokens, {
      clientId: value.clientId ?? '',
      clientSecret: value.clientSecret,
      previous: value,
    })
  }

  // ---- Suites ----

  /**
   * An MCP client for a connection that is a part of a suite, served inside the host with the suite's sign-in (the
   * project's identity's own when it has one); null for every other connection.
   */
  async suiteClient(connection: McpConnectorConnection, projectId: string | null): Promise<Client | null> {
    const id = connection.split?.base ?? connection.id
    for (const record of this.records()) {
      if (!isBuiltInSuite(record.name)) continue
      const server = Object.entries(record.parts.mcp).find(([, connectionId]) => connectionId === id)?.[0]
      const suite = SUITES[record.name]
      const part = suite.parts.find((entry) => entry.server === server)
      if (part) return suitePartClient(part, this.suiteApi(record, suite, projectId))
    }
    return null
  }

  /**
   * The parts named in `servers` that are on and signed in, each with its suite's API, for the host's own reads (new
   * mail, upcoming meetings) that start routines without a model. `source` names the connector and part.
   */
  async suiteParts(
    servers: string[],
    projectId: string | null,
  ): Promise<{ source: string; part: SuitePart; api: SuiteApi }[]> {
    const found: { source: string; part: SuitePart; api: SuiteApi }[] = []
    for (const record of this.records()) {
      if (!isBuiltInSuite(record.name) || !record.enabled) continue
      const suite = SUITES[record.name]
      if (!(await this.secret(record, projectId))) continue
      for (const part of suite.parts)
        if (servers.includes(part.server) && !record.partsOff?.includes(part.server))
          found.push({ source: `${record.id}:${part.server}`, part, api: this.suiteApi(record, suite, projectId) })
    }
    return found
  }

  private suiteApi(record: ConnectorRecord, suite: Suite, projectId: string | null): SuiteApi {
    const token = async () => {
      const secret = await this.secret(record, projectId)
      if (!secret) throw new Error(`Sign in to ${suite.label} in Customize → Connectors first.`)
      return secret.token
    }
    return suiteApi(suite, token, this.fetcher)
  }

  // ---- Trackers ----

  /** The saved key of a tracker that is on, or null when it is not signed in here. */
  private async trackerKey(name: BuiltInTracker) {
    const record = this.byName(name)
    return record?.enabled ? this.secret(record) : null
  }

  private async signedInKey(name: BuiltInTracker) {
    const key = await this.trackerKey(name)
    if (!key) throw new Error(`${TRACKERS[name].label} is not signed in on this host.`)
    return key
  }

  /** Whether a tracker is on and its key is saved, so its issues can be read and linked. */
  trackerReady(name: BuiltInTracker): boolean {
    const record = this.byName(name)
    return !!record?.enabled && !!record.credentials[TRACKERS[name].key.id]?.account
  }

  /**
   * Whether a pull request can be linked on a tracker's issues here: a built-in tracker signed in. A thread started from
   * another tracker's issue is never linked.
   */
  issueLinkReady(tracker: string): boolean {
    return isBuiltInTracker(tracker) && this.trackerReady(tracker)
  }

  /** Links a pull request on a tracker's issue with its saved key. */
  async linkPullRequest(tracker: string, issue: { key: string; url: string }, pr: { url: string; title: string }) {
    if (!isBuiltInTracker(tracker)) throw new Error(`Ramu does not link pull requests on ${tracker} issues.`)
    return TRACKERS[tracker].linkPullRequest(await this.signedInKey(tracker), this.fetcher, issue.key, pr)
  }

  /** Where Work → Issues reads issues from connectors: each signed-in tracker (Jira, Linear). */
  issueSources(): { id: string; label: string; tracker: BuiltInTracker }[] {
    return BUILT_IN_TRACKERS.filter((name) => this.trackerReady(name)).map((name) => ({
      id: `built-in:${name}`,
      label: TRACKERS[name].label,
      tracker: name,
    }))
  }

  /** One page of the issues a signed-in tracker lists, in the cursor's state and from where it points. */
  async trackerIssues(
    name: BuiltInTracker,
    cursor: ListCursor,
  ): Promise<{ issues: ConnectorIssueRow[]; cursor: ListCursor | null }> {
    const page = await TRACKERS[name].issues(await this.signedInKey(name), this.fetcher, cursor)
    return { issues: page.issues.map(connectorRow), cursor: page.cursor }
  }

  /** A signed-in tracker's own search. */
  async searchTrackerIssues(name: BuiltInTracker, search: TrackerSearch, limit: number): Promise<ConnectorIssueRow[]> {
    return (await TRACKERS[name].search(await this.signedInKey(name), this.fetcher, search, limit)).map(connectorRow)
  }

  /** One of a signed-in tracker's issues in full. */
  async trackerIssue(name: BuiltInTracker, issueKey: string): Promise<IssueDetail> {
    return TRACKERS[name].issue(await this.signedInKey(name), this.fetcher, issueKey)
  }
}
