// Installed connectors on this host. A connector is read into a review first, and nothing is saved until the person confirms
// it; then its parts go where each kind already lives (Installed skills, MCP connectors, Rules), each
// tagged with the connector so Remove takes them all out together. Credentials stay in the host's credential store and reach
// only the connector's own MCP servers, CLI and data sources.
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, realpathSync, rmSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { OAUTH_REFERENCE_NAME } from './mcp/oauth'
import type { AgentProvider, AppPreferences, ManagedSkill } from '@ramu/shared/types'
import type { ToolAuditFile } from '@ramu/shared/toolAudit'
import type { Rule, RuleInput } from '@ramu/shared/types/rules'
import { newerVersion } from '@ramu/shared/version'
import {
  BUILT_IN_CONNECTORS,
  BUILT_IN_CONNECTOR_INDEX,
  BUILT_IN_TRACKERS,
  CLAUDE_CONNECTOR_INDEX,
  isBuiltInConnector,
  isBuiltInSuite,
  isBuiltInTracker,
  listingMatches,
  type BuiltInConnector,
  type BuiltInTracker,
  DEFAULT_CONNECTOR_INDEX,
  checkQuery,
  dataSourceRows,
  fillBody,
  fillTemplate,
  readMarketplace,
  readPath,
  resolveIndexSource,
  type IndexEntry,
  type InstalledConnector,
  type ConnectorContents,
  type ConnectorCredential,
  type ConnectorIndexInfo,
  type ConnectorListing,
  type ConnectorMcpServer,
  type ConnectorReview,
  type ConnectorScope,
  type ConnectorSourceInfo,
  type ConnectorUpdate,
  type RamuExtension,
} from '@ramu/shared/connectors'
import { RAMU_EXTENSION, UNUSED_PART_NAMES, connectorPicture } from '@ramu/shared/connectors'
import { HostCredentialStore } from '../credentials/store'
import { skillMetadata } from '../memory/skillFiles'
import { SavedCredential } from '../workspace/forge/savedCredential'
import { platformCli } from './cliPath'
import { gh } from '../workspace/forge/github'
import { git } from '../workspace/git'
import type { AbilityMcpTool } from '@ramu/shared/providers/abilities'
import { mapConnectorAbilities } from './abilities'
import { connectorChanges, readConnectorFolder, type ConnectorFingerprint, type ConnectorFolder } from './folder'
import { fetchGitSource, latestCommit, signerName, signingKey, verifyCommit } from './source'
import { readBounded } from './bounded'
import { TRACKERS, writeTrackerFolder } from './trackers'
import { SUITES } from './suites/catalog'
import {
  suiteApi,
  suitePartClient,
  suiteSlot,
  writeSuiteFolder,
  type Suite,
  type SuiteApi,
  type SuitePart,
} from './suites/suite'
import type { IssueState } from '@ramu/shared/issues'

const STATE_KEY = 'connectors:v1'
const STAGE_MS = 30 * 60_000
const UPDATE_EVERY_MS = 24 * 60 * 60_000
const ROOT_VARIABLES = /\$\{(?:CLAUDE_PLUGIN_ROOT|PLUGIN_ROOT|CODEX_PLUGIN_ROOT)\}/g

/** The value saved for one credential slot. `fields` holds the slot's extra values (an address, a region). */
export interface ConnectorSecret {
  token: string
  fields: Record<string, string>
  account: string
  refreshToken?: string
  expiresAt?: number
  clientId?: string
  /** The person's own client's secret, for a service whose token endpoint wants it (Google's). */
  clientSecret?: string
  sandbox?: boolean
}

interface ConnectorRecord {
  id: string
  name: string
  contents: ConnectorContents
  source: ConnectorSourceInfo
  scope: ConnectorScope
  installedAt: number
  updatedAt: number
  enabled: boolean
  /** The agents its skills, MCP servers and rule are for; absent means every agent. */
  providers?: AgentProvider[]
  fingerprint: ConnectorFingerprint
  extension: RamuExtension
  mcpServers: Record<string, ConnectorMcpServer>
  parts: { skills: string[]; mcp: Record<string, string>; rule: string | null }
  /** A built-in suite's products the person turned off, by server name: their servers stay off while it is on. */
  partsOff?: string[]
  /** The installed copy's folder; for a Development connector, the person's own folder. */
  root: string
  ref: string | null
  signingKey: string | null
  byRamu: boolean
  /**
   * The index entry's name it was installed from, when that differs from its manifest's (Meshy lists `meshy-3d-agent`
   * as `meshy-3d-generation`), so companions, listings and updates find it by either.
   */
  listedAs?: string
  update: ConnectorUpdate | null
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

/** The agents chosen for a connector, or undefined when that is every agent. */
function chosenProviders(providers: AgentProvider[] | undefined): AgentProvider[] | undefined {
  if (!providers) return undefined
  const chosen = AGENT_PROVIDERS.filter((provider) => providers.includes(provider))
  if (!chosen.length) throw new Error('Choose at least one agent to use it.')
  return chosen.length < AGENT_PROVIDERS.length ? chosen : undefined
}

interface State {
  connectors: ConnectorRecord[]
  indexes: { url: string; name: string }[]
}

interface Staged {
  review: ConnectorReview
  folder: ConnectorFolder
  cleanup: () => Promise<void>
  expires: number
  signingKey: string | null
  ref: string | null
  /** The index entry's name, when the review came from one. */
  listedAs: string | null
}

export interface ConnectorHost {
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** Where installed copies and clones are kept. */
  dir: string
  ramuVersion: string
  skills: { list(): ManagedSkill[]; write(skill: ManagedSkill): void; remove(id: string): void }
  mcp: {
    connections(): McpConnectorConnection[]
    save(input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>, id?: string): McpConnectorConnection
    remove(id: string): Promise<void> | void
    setSecret(id: string, kind: 'header' | 'env', name: string, value: string): Promise<void>
    /** The connection's account for one identity, made on first use. */
    splitFor?(id: string, identityId: string): McpConnectorConnection
  }
  /** The identity a project acts as once there are two or more, for credentials split per identity. */
  identityOf?(projectId: string | null): string | null
  rules: { save(input: RuleInput): Rule; remove(id: string): void }
  projects(): { id: string }[]
  /** Whether a connector may reach a project under that project's identity; every connector is for every identity by default. */
  identityAllows?(connectorId: string, projectId: string | null): boolean
  /** App preferences, for pointing Auto at a connector's ability tools. */
  preferences?: { load(): AppPreferences; save(preferences: AppPreferences): void }
  changed(): void
  credentials?: HostCredentialStore
  fetch?: typeof fetch
  /** The Akalstack key the built-in index's commits are signed with. */
  indexKey?: string
}

/**
 * The command's folder with its links followed, keeping the command's own name: version managers such as fnm put a
 * per-shell folder first on PATH that is gone after a restart, while the folder it points to stays.
 */
function lastingPath(executable: string) {
  try {
    return join(realpathSync(dirname(executable)), basename(executable))
  } catch {
    return executable
  }
}

/** A built-in connector's name as people know the service. */
const builtInLabel = (name: BuiltInConnector) => (isBuiltInTracker(name) ? TRACKERS[name] : SUITES[name]).label

/** Writes a built-in connector's folder from the manifest and skills this version of Ramu ships. */
const writeBuiltInFolder = (dir: string, name: BuiltInConnector) =>
  isBuiltInTracker(name) ? writeTrackerFolder(dir, name) : writeSuiteFolder(dir, SUITES[name])

/** One index as last read: its entries, or the error that stopped the read (keeping the entries from before). */
interface IndexListing {
  at: number
  entries: IndexEntry[]
  name: string
  error: string | null
  commit: string | null
  skipped?: number
  connectorRoot?: string
}

/** Whether installing gives agents anything: a connector of only hooks or language servers would add nothing here. */
const usable = (contents: ConnectorContents) =>
  contents.skills.length > 0 ||
  contents.credentials.length > 0 ||
  contents.mcpServers.length > 0 ||
  !!contents.rule ||
  !!contents.cli ||
  contents.abilities.length > 0 ||
  contents.dataSources.length > 0

/** An MCP address without its query, so a connector's `?utm_source=connector` still matches the same server. */
function serverAddress(url: string) {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}`
  } catch {
    return url
  }
}

/** One issue a connector's issue data source listed, as its fields map it. */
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

export class ConnectorService {
  private staged = new Map<string, Staged>()
  private watchers = new Map<string, FSWatcher>()
  private listings = new Map<string, IndexListing>()
  private readonly credentials: HostCredentialStore
  private readonly fetcher: typeof fetch

  constructor(private readonly host: ConnectorHost) {
    this.credentials = host.credentials ?? new HostCredentialStore()
    this.fetcher = host.fetch ?? fetch
    mkdirSync(host.dir, { recursive: true, mode: 0o700 })
  }

  private state(): State {
    const saved = this.host.getState<Partial<State> | null>(STATE_KEY, null)
    return { connectors: saved?.connectors ?? [], indexes: saved?.indexes ?? [] }
  }

  private save(state: State) {
    this.host.setState(STATE_KEY, state)
    this.host.changed()
  }

  private record(id: string): ConnectorRecord {
    const found = this.state().connectors.find((connector) => connector.id === id)
    if (!found) throw new Error('That connector is not installed.')
    return found
  }

  list(): InstalledConnector[] {
    return this.state().connectors.map((connector) => this.view(connector))
  }

  private view(connector: ConnectorRecord): InstalledConnector {
    return {
      id: connector.id,
      name: connector.name,
      contents: connector.contents,
      source: connector.source,
      scope: connector.scope,
      providers: connector.providers ?? [...AGENT_PROVIDERS],
      installedAt: connector.installedAt,
      updatedAt: connector.updatedAt,
      enabled: connector.enabled,
      mcpConnections: Object.entries(connector.parts.mcp).map(([name, id]) => ({ name, id })),
      accounts: (connector.extension.accounts ?? []).map((account) => {
        const connectionId = connector.parts.mcp[account.server] ?? null
        const connection = connectionId
          ? this.host.mcp.connections().find((entry) => entry.id === connectionId)
          : undefined
        return {
          ...account,
          connectionId,
          signedIn:
            connection?.transport.type === 'http' && !!connection.transport.headerSecretRefs[OAUTH_REFERENCE_NAME],
        }
      }),
      ...(connector.source.kind === 'built-in' && isBuiltInSuite(connector.name)
        ? {
            parts: SUITES[connector.name].parts.map((part) => ({
              server: part.server,
              label: part.label,
              connectionId: connector.parts.mcp[part.server] ?? null,
              on: !connector.partsOff?.includes(part.server),
            })),
          }
        : {}),
      credentials: connector.extension.credentials.map((slot) => {
        const saved = connector.credentials[slot.id]
        return {
          id: slot.id,
          label: slot.label,
          state: saved?.failed
            ? 'failed'
            : saved?.account !== undefined && saved.account !== null
              ? 'saved'
              : 'missing',
          account: saved?.account ?? null,
          identities: Object.keys(saved?.identities ?? {}),
        }
      }),
      update: connector.update,
      byRamu: connector.byRamu,
      picture: connector.source.kind === 'git' ? connectorPicture(connector.source.location) : null,
      companion: this.companionOf(connector.name, connector.extension.companion, connector.extension.companionFrom),
    }
  }

  // ---- Review ----

  /**
   * Reads a connector into a review: a Git URL (`ref` a branch, tag or commit), a folder on this host, or a listing in an
   * index. Nothing is saved; the review expires after 30 minutes.
   */
  async stage(input: {
    source: string
    ref?: string
    path?: string
    index?: string
    replaces?: string
    /** An exact commit to install instead of the index's newest; its signature is checked the same way. */
    commit?: string
  }): Promise<ConnectorReview> {
    this.sweep()
    if (this.staged.size >= 20) throw new Error('Too many connector reviews are open. Finish or cancel one first.')
    const listing = input.index ? await this.listing(input.index, input.source) : null
    const location = listing?.url ?? input.source
    const path = listing?.path ?? input.path ?? ''
    const ref = input.commit ?? listing?.sha ?? listing?.ref ?? input.ref
    const folder = !listing && (location.startsWith('/') || location.startsWith('~')) && !location.endsWith('.git')
    let dir: string
    let commit: string | null = null
    let cleanup = async () => {}
    let signedBy: string | null = null
    if (folder) {
      dir = resolve(location.replace(/^~(?=\/|$)/, process.env.HOME ?? '~'))
    } else {
      const fetched = await fetchGitSource(join(this.host.dir, 'staging'), location, ref)
      dir = fetched.dir
      commit = fetched.commit
      cleanup = fetched.cleanup
      if (listing?.signingKey) {
        const key = signingKey(listing.signingKey)
        if (!(await verifyCommit(fetched.dir, fetched.commit, key))) {
          await cleanup()
          throw new Error(
            `${listing.entry.name}'s commit ${fetched.commit.slice(0, 7)} is not signed by its author's key.`,
          )
        }
        signedBy = signerName(key, listing.entry.author?.name ?? listing.entry.name)
      }
    }
    let read: ConnectorFolder
    try {
      read = readConnectorFolder(path ? join(dir, path) : dir)
    } catch (error) {
      await cleanup()
      throw error
    }
    const old = input.replaces
      ? this.record(input.replaces)
      : this.state().connectors.find((connector) => connector.name === read.manifest.name)
    if (old && !input.replaces) throw new Error(`${read.manifest.name} is already installed. Use Update on its card.`)
    if (old && old.name !== read.manifest.name) throw new Error('That source is a different connector.')
    const keyChanged = !!old && (old.signingKey ?? null) !== (listing?.signingKey ?? old.signingKey ?? null)
    const diff = old ? connectorChanges(old.fingerprint, read.fingerprint) : { changes: [], needsApproval: true }
    for (const replaced of this.replacedServers(read.mcpServers))
      diff.changes.push(`Takes over your ${replaced.name} MCP server; turn its tools on again after installing`)
    if (keyChanged) diff.changes.unshift('The author’s signing key changed')
    const requires = read.extension.requires?.ramu
    const blocked =
      requires && newerVersion(requires, this.host.ramuVersion)
        ? `This connector needs Ramu ${requires} or newer. Update Ramu first.`
        : read.contents.problems.length
          ? `Fix ${read.contents.problems.length === 1 ? 'one problem' : `${read.contents.problems.length} problems`} first.`
          : !usable(read.contents)
            ? `Nothing in this connector works in Ramu: it only has ${read.contents.unused.map((part) => UNUSED_PART_NAMES[part].toLowerCase()).join(', ') || 'nothing Ramu reads'}.`
            : this.dataSourceClash(read, old?.id)
    const stageId = randomUUID()
    const review: ConnectorReview = {
      stageId,
      contents: read.contents,
      source: {
        kind: folder ? 'folder' : 'git',
        location: folder ? dir : location,
        path,
        commit,
        index: input.index ?? null,
        signedBy,
      },
      replaces: old?.id ?? null,
      changes: diff.changes,
      needsApproval: diff.needsApproval || keyChanged,
      byRamu: !!listing?.byRamu,
      blocked,
    }
    this.staged.set(stageId, {
      review,
      folder: read,
      cleanup,
      expires: Date.now() + STAGE_MS,
      signingKey: listing?.signingKey ?? old?.signingKey ?? null,
      ref: listing ? (listing.ref ?? null) : (input.ref ?? null),
      listedAs: listing?.entry.name ?? null,
    })
    return review
  }

  private dataSourceClash(read: ConnectorFolder, except?: string): string | null {
    const taken = new Map(
      this.state()
        .connectors.filter((connector) => connector.id !== except)
        .flatMap((connector) => connector.extension.dataSources.map((source) => [source.id, connector.name] as const)),
    )
    const clash = read.extension.dataSources.find((source) => taken.has(source.id))
    return clash ? `${taken.get(clash.id)} already provides the data source ${clash.id}.` : null
  }

  review(stageId: string): ConnectorReview {
    return this.stagedFor(stageId).review
  }

  /**
   * What a staged or installed connector hands agents, as text for a safety read: its skills and their scripts, the
   * commands its MCP servers run, its rule's instructions, and the commands it lets run without asking.
   */
  auditFiles(ref: { stageId: string } | { connectorId: string }): { name: string; files: ToolAuditFile[] } {
    const folder =
      'stageId' in ref ? this.stagedFor(ref.stageId).folder : readConnectorFolder(this.record(ref.connectorId).root)
    const text = (data: string) => {
      const bytes = Buffer.from(data, 'base64')
      return bytes.length > 256 * 1024 || bytes.includes(0) ? null : bytes.toString('utf8')
    }
    const files: ToolAuditFile[] = []
    for (const skill of folder.skills)
      for (const [path, data] of Object.entries(skill.files)) {
        const body = text(data)
        if (body !== null) files.push({ path: `skills/${skill.name}/${path}`, text: body })
      }
    for (const [name, server] of Object.entries(folder.mcpServers))
      files.push({
        path: `MCP server ${name}`,
        text: 'url' in server ? server.url : [server.command, ...server.args].join(' '),
      })
    if (folder.rule) files.push({ path: 'AGENTS.md', text: folder.rule })
    if (folder.contents.cli?.reads.length)
      files.push({ path: 'Commands that run without asking', text: folder.contents.cli.reads.join('\n') })
    return { name: folder.manifest.name, files }
  }

  private stagedFor(stageId: string): Staged {
    const staged = this.staged.get(stageId)
    if (!staged || staged.expires < Date.now()) throw new Error('This review expired. Open the connector again.')
    return staged
  }

  async cancel(stageId: string) {
    const staged = this.staged.get(stageId)
    this.staged.delete(stageId)
    await staged?.cleanup()
  }

  private sweep() {
    for (const [id, staged] of this.staged)
      if (staged.expires < Date.now()) {
        this.staged.delete(id)
        void staged.cleanup()
      }
  }

  // ---- Install ----

  /**
   * Saves every part of a reviewed connector, its skills' scripts included since the skills call them; Ramu never runs
   * them itself. An update keeps the projects and agents the connector already has.
   */
  async confirm(
    stageId: string,
    options: {
      scope: ConnectorScope
      /** The agents it is for; every agent when left out. */
      providers?: AgentProvider[]
      development?: boolean
      /** A Development connector the person asked an agent to make: its abilities are offered to Auto at once. */
      offerAbilities?: boolean
    },
  ): Promise<InstalledConnector> {
    const staged = this.stagedFor(stageId)
    if (staged.review.blocked) throw new Error(staged.review.blocked)
    const { folder, review } = staged
    const old = review.replaces ? this.record(review.replaces) : null
    const scope = old?.scope ?? options.scope
    if (scope.kind === 'project' && !this.host.projects().some((project) => project.id === scope.projectId))
      throw new Error('Choose a project on this host.')
    const providers = old ? old.providers : chosenProviders(options.providers)
    const id = old?.id ?? randomUUID()
    const development = !!options.development
    let root = folder.root
    if (!development) {
      root = join(this.host.dir, 'installed', id, review.source.commit ?? String(Date.now()))
      rmSync(root, { recursive: true, force: true })
      mkdirSync(root, { recursive: true, mode: 0o700 })
      cpSync(folder.root, root, { recursive: true, filter: (path) => !/[\\/]\.git(?:[\\/]|$)/.test(path) })
    }
    const now = Date.now()
    const record: ConnectorRecord = {
      id,
      name: folder.manifest.name,
      contents: folder.contents,
      source: { ...review.source, kind: development ? 'development' : review.source.kind },
      scope,
      installedAt: old?.installedAt ?? now,
      updatedAt: now,
      enabled: old?.enabled ?? true,
      ...(providers ? { providers } : {}),
      fingerprint: folder.fingerprint,
      extension: folder.extension,
      mcpServers: folder.mcpServers,
      parts: { skills: [], mcp: {}, rule: null },
      root,
      ref: staged.ref,
      signingKey: staged.signingKey,
      byRamu: review.byRamu,
      ...((staged.listedAs ?? old?.listedAs) && (staged.listedAs ?? old?.listedAs) !== folder.manifest.name
        ? { listedAs: staged.listedAs ?? old?.listedAs }
        : {}),
      update: null,
      credentials: old?.credentials ?? {},
    }
    try {
      await this.apply(record, folder, old)
    } catch (error) {
      await this.removeParts(record, old)
      if (!development) rmSync(root, { recursive: true, force: true })
      throw error
    }
    const state = this.state()
    this.save({ ...state, connectors: [...state.connectors.filter((connector) => connector.id !== id), record] })
    if (old && old.root !== root && old.source.kind !== 'development')
      rmSync(old.root, { recursive: true, force: true })
    this.staged.delete(stageId)
    if (!development) await staged.cleanup()
    if (development) this.watch(record)
    await this.refillSecrets(record)
    // A Development connector's abilities are not offered to Auto until it is installed normally, unless the person asked
    // for it to be made for this.
    const tools = development && !options.offerAbilities ? [] : this.abilityTools(id)
    const before = old ? Object.values(old.parts.mcp) : []
    this.mapAbilities(
      tools,
      before.filter((connection) => !Object.values(record.parts.mcp).includes(connection)),
    )
    return this.view(record)
  }

  private mapAbilities(tools: ({ ability: string } & AbilityMcpTool)[], removed: string[]) {
    if (this.host.preferences) mapConnectorAbilities(this.host.preferences, tools, removed)
  }

  private projectIdOf(scope: ConnectorScope) {
    return scope.kind === 'project' ? scope.projectId : null
  }

  /** Writes the connector's parts, replacing the previous version's in place so their ids (and approvals) carry over. */
  private async apply(record: ConnectorRecord, folder: ConnectorFolder, old: ConnectorRecord | null) {
    const projectId = this.projectIdOf(record.scope)
    const existingSkills = new Map(
      this.host.skills
        .list()
        .filter((skill) => old?.parts.skills.includes(skill.id))
        .map((skill) => [skill.name, skill]),
    )
    for (const skill of folder.skills) {
      const clash = this.host.skills
        .list()
        .find(
          (entry) =>
            entry.name === skill.name && entry.projectId === projectId && !old?.parts.skills.includes(entry.id),
        )
      if (clash) throw new Error(`A skill named ${skill.name} already exists. Remove or rename it first.`)
      const previous = existingSkills.get(skill.name)
      const markdown = Buffer.from(skill.files['SKILL.md']!, 'base64').toString('utf8')
      const now = Date.now()
      const managed: ManagedSkill = {
        id: previous?.id ?? randomUUID(),
        projectId,
        name: skill.name,
        description: skill.description,
        content: skillMetadata(markdown).content,
        pinned: true,
        status: previous?.status ?? 'active',
        revision: (previous?.revision ?? 0) + 1,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
        lastUsedAt: previous?.lastUsedAt ?? null,
        useCount: previous?.useCount ?? 0,
        sourceSessionId: '',
        sourceSeq: 0,
        changedBy: 'user',
        installation: {
          source: `plugin:${record.name}`,
          skill: skill.name,
          cliVersion: 'plugin',
          markdown,
          files: skill.files,
        },
        ...(record.providers ? { providers: record.providers } : {}),
      }
      this.host.skills.write(managed)
      record.parts.skills.push(managed.id)
    }
    for (const stale of existingSkills.values())
      if (!folder.skills.some((skill) => skill.name === stale.name)) this.host.skills.remove(stale.id)

    const scope = projectId ? { hostWide: false, projectIds: [projectId] } : { hostWide: true, projectIds: [] }
    // A server the person added by hand at the same address becomes the connector's, instead of a second copy beside it.
    for (const replaced of this.replacedServers(folder.mcpServers)) await this.host.mcp.remove(replaced.id)
    const taken = new Set(
      this.host.mcp
        .connections()
        .filter((connection) => !Object.values(old?.parts.mcp ?? {}).includes(connection.id))
        .map((connection) => connection.name),
    )
    for (const [name, server] of Object.entries(folder.mcpServers)) {
      const shown = taken.has(name) ? `${record.name}-${name}` : name
      if (taken.has(shown)) throw new Error(`An MCP server named ${shown} already exists.`)
      const connection = this.host.mcp.save(
        {
          name: shown,
          serviceAccountId: `plugin-${record.id}`,
          enabled: record.enabled && !record.partsOff?.includes(name),
          scope,
          providers: record.providers ?? [...AGENT_PROVIDERS],
          transport: this.transport(server, record.root),
        },
        old?.parts.mcp[name],
      )
      record.parts.mcp[name] = connection.id
    }
    for (const [name, connectionId] of Object.entries(old?.parts.mcp ?? {}))
      if (!folder.mcpServers[name]) await this.host.mcp.remove(connectionId)

    if (old?.parts.rule) this.host.rules.remove(old.parts.rule)
    if (folder.rule?.trim()) {
      const input: RuleInput = {
        name: `${record.name} connector`,
        body: folder.rule.trim().slice(0, 8000),
        projectId,
        providers: record.providers ?? [],
        activation: 'always',
        paths: [],
        enabled: true,
      }
      let rule: Rule
      try {
        rule = this.host.rules.save(input)
      } catch {
        // The always-on budget is full: keep it for the person to apply.
        rule = this.host.rules.save({ ...input, activation: 'manual' })
      }
      record.parts.rule = rule.id
    }
  }

  private transport(server: ConnectorMcpServer, root: string): McpConnectorConnection['transport'] {
    const fill = (value: string) => value.replace(ROOT_VARIABLES, root)
    if ('url' in server) return { type: 'http', url: fill(server.url), headerSecretRefs: {} }
    const command = fill(server.command)
    const found = command.startsWith('/') ? command : platformCli(command)
    if (!found) throw new Error(`${server.command} is not installed on this host. Install it, then try again.`)
    return {
      type: 'stdio',
      command: lastingPath(found),
      args: server.args.map(fill),
      cwd: server.cwd ? resolve(root, fill(server.cwd)) : root,
      envSecretRefs: {},
    }
  }

  /**
   * Puts the connector's environment and headers on its MCP servers: plain values from `.mcp.json`, `${VAR}` filled from
   * the saved credentials, and every slot's value under its own variable. A server whose credential is missing waits.
   */
  private async refillSecrets(record: ConnectorRecord, identity: string | null = null) {
    const values: Record<string, string> = {}
    for (const slot of record.extension.credentials) {
      const secret = await this.secretFor(record.id, slot.id, identity).catch(() => null)
      if (!secret) continue
      values[slot.env] = secret.token
      for (const field of slot.fields) if (secret.fields[field.id]) values[field.env] = secret.fields[field.id]!
    }
    const fill = (value: string) =>
      value
        .replace(ROOT_VARIABLES, record.root)
        .replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (whole, name: string) => values[name] ?? whole)
    for (const [name, server] of Object.entries(record.mcpServers)) {
      const base = record.parts.mcp[name]
      if (!base) continue
      // An identity's own values go to that identity's account on the server, which its projects use instead.
      const connectionId = identity ? this.host.mcp.splitFor?.(base, identity).id : base
      if (!connectionId) continue
      const entries =
        'url' in server
          ? Object.entries(server.headers).map(([key, value]) => ['header', key, fill(value)] as const)
          : [
              ...Object.entries(values).map(([key, value]) => ['env', key, value] as const),
              ...Object.entries(server.env).map(([key, value]) => ['env', key, fill(value)] as const),
            ]
      for (const [kind, key, value] of entries)
        if (!/\$\{[A-Z]/.test(value)) await this.host.mcp.setSecret(connectionId, kind, key, value)
    }
  }

  // ---- Credentials ----

  private saved(connectorId: string, slotId: string, identity: string | null = null) {
    const suffix = identity ? `@${identity}` : ''
    return new SavedCredential<ConnectorSecret>(
      {
        key: `plugin-credential:${connectorId}:${slotId}${suffix}`,
        connectionId: `plugin-${connectorId}-${slotId}${suffix}`,
        shown: 'account',
      },
      (key, fallback) => this.host.getState(key, fallback),
      (key, value) => this.host.setState(key, value),
      this.credentials,
    )
  }

  private slot(record: ConnectorRecord, slotId: string): ConnectorCredential {
    const slot = record.extension.credentials.find((entry) => entry.id === slotId)
    if (!slot) throw new Error('That connector has no such credential.')
    return slot
  }

  /** The saved value for a slot of the installed connector named `name`, for a Ramu feature built on that service. */
  async credentialOf(name: string, slotId: string): Promise<ConnectorSecret | null> {
    const connector = this.state().connectors.find((entry) => entry.name === name && entry.enabled)
    return connector && connector.extension.credentials.some((slot) => slot.id === slotId)
      ? this.secret(connector.id, slotId)
      : null
  }

  /** Whether a slot of the installed connector named `name` has a value saved, without reading it. */
  hasCredential(name: string, slotId: string): boolean {
    const connector = this.state().connectors.find((entry) => entry.name === name && entry.enabled)
    return !!connector?.credentials[slotId]?.account
  }

  /**
   * The value a project uses: its identity's own when the slot was split for it, otherwise the one for every identity.
   * An identity is never given another identity's value.
   */
  async secret(connectorId: string, slotId: string, projectId?: string | null): Promise<ConnectorSecret | null> {
    const identity = projectId === undefined ? null : (this.host.identityOf?.(projectId) ?? null)
    const own = identity && this.record(connectorId).credentials[slotId]?.identities?.[identity] ? identity : null
    return this.secretFor(connectorId, slotId, own)
  }

  /** The saved value for a slot (one identity's, or the shared one), renewing a sign-in that is about to expire. */
  private async secretFor(
    connectorId: string,
    slotId: string,
    identity: string | null,
  ): Promise<ConnectorSecret | null> {
    const record = this.record(connectorId)
    const slot = this.slot(record, slotId)
    const saved = this.saved(connectorId, slotId, identity)
    const value = await saved.read()
    if (!value) return null
    if (slot.kind === 'sign-in' && value.refreshToken && value.expiresAt && value.expiresAt - Date.now() < 5 * 60_000) {
      const renewed = await this.renew(slot, value)
      await saved.save(renewed)
      return renewed
    }
    return value
  }

  /** Checks a pasted value with the slot's check request, then keeps it; a failed check keeps nothing. */
  async setCredential(
    connectorId: string,
    slotId: string,
    input: { token: string; fields: Record<string, string> },
    /** Keep it for one identity, splitting the slot: that identity's projects use it, the others the shared one. */
    identity: string | null = null,
  ) {
    const record = this.record(connectorId)
    const slot = this.slot(record, slotId)
    if (slot.kind !== 'token') throw new Error('This credential is a sign-in. Use Sign in.')
    const token = input.token.trim()
    if (!token || token.length > 16_000) throw new Error('Paste the token.')
    if (slot.pattern && !new RegExp(slot.pattern).test(token))
      throw new Error(`That does not look like a ${slot.label}.`)
    const fields = this.checkFields(slot, input.fields)
    // A built-in connector's key is checked by Ramu's own call to the service, as its issues are read.
    const account =
      record.source.kind === 'built-in' && isBuiltInTracker(record.name)
        ? await TRACKERS[record.name].check({ token, fields }, this.fetcher)
        : await this.check(slot, { token, fields })
    await this.saved(connectorId, slotId, identity).save({ token, fields, account })
    const current = this.record(connectorId).credentials[slotId]
    this.mark(
      connectorId,
      slotId,
      identity
        ? {
            account: current?.account ?? null,
            failed: current?.failed ?? null,
            identities: { ...(current?.identities ?? {}), [identity]: account },
          }
        : { account, failed: null, ...(current?.identities ? { identities: current.identities } : {}) },
    )
    await this.refillSecrets(this.record(connectorId), identity)
    return this.view(this.record(connectorId))
  }

  private checkFields(slot: ConnectorCredential, input: Record<string, string>): Record<string, string> {
    const fields: Record<string, string> = {}
    for (const field of slot.fields) {
      const value = (input[field.id] ?? field.default ?? '').trim()
      if (!value) continue
      if (value.length > 2000) throw new Error(`${field.label} is too long.`)
      if (field.values && !field.values.includes(value)) throw new Error(`Choose ${field.label} from the list.`)
      if (field.pattern && !new RegExp(field.pattern).test(value)) throw new Error(`Check ${field.label}.`)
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

  /** Runs the slot's check, returning who the value belongs to; with no check, the slot's label. */
  private async check(
    slot: ConnectorCredential,
    values: { token: string; fields: Record<string, string> },
  ): Promise<string> {
    if (!slot.check) return slot.label
    const response = await this.request(slot, slot.check.request, values, {})
    const identity = slot.check.identity ? readPath(response, slot.check.identity) : null
    return typeof identity === 'string' && identity ? identity.slice(0, 200) : slot.label
  }

  private mark(connectorId: string, slotId: string, value: ConnectorRecord['credentials'][string]) {
    const state = this.state()
    this.save({
      ...state,
      connectors: state.connectors.map((connector) =>
        connector.id === connectorId
          ? { ...connector, credentials: { ...connector.credentials, [slotId]: value } }
          : connector,
      ),
    })
  }

  async removeCredential(connectorId: string, slotId: string, identity: string | null = null) {
    const record = this.record(connectorId)
    this.slot(record, slotId)
    if (identity) {
      await this.saved(connectorId, slotId, identity).remove()
      const current = record.credentials[slotId]
      const { [identity]: _gone, ...others } = current?.identities ?? {}
      this.mark(connectorId, slotId, {
        account: current?.account ?? null,
        failed: current?.failed ?? null,
        identities: others,
      })
      return this.view(this.record(connectorId))
    }
    await this.saved(connectorId, slotId).remove()
    const { [slotId]: removed, ...rest } = record.credentials
    // Values kept for single identities stay; only the shared one goes.
    if (removed?.identities && Object.keys(removed.identities).length)
      rest[slotId] = { account: null, failed: null, identities: removed.identities }
    const state = this.state()
    this.save({
      ...state,
      connectors: state.connectors.map((connector) =>
        connector.id === connectorId ? { ...connector, credentials: rest } : connector,
      ),
    })
    return this.view(this.record(connectorId))
  }

  /**
   * One HTTPS request with a slot's value, to the origin the slot or manifest names, bounded in size and time. The
   * value is sent only in the headers or body the template asks for, never logged, and replaced in any error text.
   */
  async request(
    slot: ConnectorCredential,
    template: { method: 'GET' | 'POST'; url: string; headers: Record<string, string>; body?: unknown },
    values: { token: string; fields: Record<string, string> },
    query: Record<string, unknown>,
  ): Promise<unknown> {
    const filled = { token: values.token, fields: values.fields, query }
    // The origin is fixed in the template or comes from a url field; every value after it is encoded.
    const lead = /^\{field\.([a-z][a-z0-9_-]*)\}/.exec(template.url)
    const rest = lead ? template.url.slice(lead[0].length) : template.url
    const split = rest.indexOf('?')
    const path = split < 0 ? rest : rest.slice(0, split)
    const search = split < 0 ? '' : rest.slice(split + 1)
    const origin = lead ? (values.fields[lead[1]!] ?? '') : ''
    const url = new URL(`${origin}${fillTemplate(path, filled, encodeURIComponent)}`)
    for (const pair of search.split('&').filter(Boolean)) {
      const at = pair.indexOf('=')
      const key = decodeURIComponent(at < 0 ? pair : pair.slice(0, at))
      url.searchParams.set(key, at < 0 ? '' : fillTemplate(decodeURIComponent(pair.slice(at + 1)), filled))
    }
    const allowed = new Set<string>()
    for (const field of slot.fields)
      if (field.kind === 'url' && values.fields[field.id]) allowed.add(new URL(values.fields[field.id]!).origin)
    if (slot.signIn?.instanceField && values.fields.instance) allowed.add(new URL(values.fields.instance).origin)
    if (!lead) allowed.add(new URL(template.url.replace(/\{[^}]*\}/g, 'x')).origin)
    if (url.protocol !== 'https:' || !allowed.has(url.origin))
      throw new Error(`${slot.label} may only call the address it names.`)
    const headers: Record<string, string> = { Accept: 'application/json' }
    // With no headers named, the value goes as a bearer token, the way most APIs take it.
    const named = Object.keys(template.headers).length ? template.headers : { Authorization: 'Bearer {token}' }
    for (const [key, value] of Object.entries(named)) headers[key] = fillTemplate(value, filled)
    let body: string | undefined
    if (template.method === 'POST') {
      body = JSON.stringify(fillBody(template.body ?? {}, filled))
      headers['Content-Type'] = 'application/json'
    }
    const scrub = (text: string) => (values.token ? text.split(values.token).join('[token]') : text)
    let response: Response
    try {
      response = await this.fetcher(url, {
        method: template.method,
        headers,
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      })
    } catch (error) {
      // The cause can carry the request, credential included, so only the scrubbed message travels.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(`Could not reach ${url.host}: ${scrub((error as Error).message).slice(0, 200)}`)
    }
    const text = await readBounded(response, 8 * 1024 * 1024)
    if (!response.ok)
      throw new Error(
        response.status === 401 || response.status === 403
          ? `${slot.label} was refused (${response.status}). Check it in Settings → Work and tools → Connectors.`
          : `${url.host} answered ${response.status}: ${scrub(text).slice(0, 200)}`,
      )
    try {
      return JSON.parse(text) as unknown
    } catch {
      throw new Error(`${url.host} did not answer with JSON.`)
    }
  }

  // ---- Sign-in ----

  /** The authorize URL for a sign-in slot, with PKCE; `complete` exchanges the code the loopback callback received. */
  async startSignIn(
    connectorId: string,
    slotId: string,
    input: { clientId: string; clientSecret?: string; sandbox: boolean; redirectUri: string },
  ) {
    const record = this.record(connectorId)
    const slot = this.slot(record, slotId)
    if (slot.kind !== 'sign-in' || !slot.signIn) throw new Error('This credential is a token. Paste it instead.')
    const clientId = input.clientId.trim()
    if (!/^[\w.~-]{1,500}$/.test(clientId)) throw new Error('Paste the client id.')
    const clientSecret = slot.signIn.clientSecret ? (input.clientSecret ?? '').trim() : ''
    if (slot.signIn.clientSecret && !/^[\w.~-]{1,500}$/.test(clientSecret))
      throw new Error('Paste the client secret too.')
    const { createHash, randomBytes } = await import('node:crypto')
    const verifier = randomBytes(32).toString('base64url')
    const state = randomBytes(16).toString('base64url')
    const endpoints = input.sandbox && slot.signIn.sandbox ? slot.signIn.sandbox : slot.signIn
    const url = new URL(endpoints.authorizeUrl)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', clientId)
    url.searchParams.set('redirect_uri', input.redirectUri)
    url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'))
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set('state', state)
    if (slot.signIn.scopes.length) url.searchParams.set('scope', slot.signIn.scopes.join(' '))
    for (const [key, value] of Object.entries(slot.signIn.params)) url.searchParams.set(key, value)
    this.signIns.set(state, {
      connectorId,
      slotId,
      verifier,
      clientId,
      clientSecret,
      sandbox: input.sandbox,
      redirectUri: input.redirectUri,
      expires: Date.now() + 10 * 60_000,
    })
    return { url: url.toString(), state }
  }

  private signIns = new Map<
    string,
    {
      connectorId: string
      slotId: string
      verifier: string
      clientId: string
      clientSecret: string
      sandbox: boolean
      redirectUri: string
      expires: number
    }
  >()

  async completeSignIn(state: string, code: string) {
    const pending = this.signIns.get(state)
    this.signIns.delete(state)
    if (!pending || pending.expires < Date.now()) throw new Error('This sign-in expired. Start it again.')
    const record = this.record(pending.connectorId)
    const slot = this.slot(record, pending.slotId)
    const endpoints = pending.sandbox && slot.signIn!.sandbox ? slot.signIn!.sandbox : slot.signIn!
    const tokens = await this.tokenCall(endpoints.tokenUrl, {
      grant_type: 'authorization_code',
      code,
      client_id: pending.clientId,
      ...(pending.clientSecret ? { client_secret: pending.clientSecret } : {}),
      redirect_uri: pending.redirectUri,
      code_verifier: pending.verifier,
    })
    const value = this.fromTokens(slot, tokens, {
      clientId: pending.clientId,
      clientSecret: pending.clientSecret,
      sandbox: pending.sandbox,
    })
    value.account = await this.check(slot, value).catch(() => slot.label)
    await this.saved(record.id, slot.id).save(value)
    this.mark(record.id, slot.id, { account: value.account, failed: null })
    await this.refillSecrets(this.record(record.id))
    return this.view(this.record(record.id))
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
    slot: ConnectorCredential,
    tokens: Record<string, unknown>,
    context: { clientId: string; clientSecret?: string; sandbox: boolean; previous?: ConnectorSecret },
  ): ConnectorSecret {
    const instanceField = slot.signIn?.instanceField
    const instance = instanceField && typeof tokens[instanceField] === 'string' ? String(tokens[instanceField]) : null
    const expiresIn = typeof tokens.expires_in === 'number' ? tokens.expires_in : Number(tokens.expires_in)
    return {
      token: String(tokens.access_token),
      fields: { ...(context.previous?.fields ?? {}), ...(instance ? { instance: new URL(instance).origin } : {}) },
      account: context.previous?.account ?? slot.label,
      refreshToken: typeof tokens.refresh_token === 'string' ? tokens.refresh_token : context.previous?.refreshToken,
      // A token response without a lifetime (Salesforce's) is renewed hourly, the shortest session it allows.
      expiresAt: Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn * 1000 : 60 * 60_000),
      clientId: context.clientId,
      ...(context.clientSecret ? { clientSecret: context.clientSecret } : {}),
      sandbox: context.sandbox,
    }
  }

  private async renew(slot: ConnectorCredential, value: ConnectorSecret): Promise<ConnectorSecret> {
    const endpoints = value.sandbox && slot.signIn!.sandbox ? slot.signIn!.sandbox : slot.signIn!
    const tokens = await this.tokenCall(endpoints.tokenUrl, {
      grant_type: 'refresh_token',
      refresh_token: value.refreshToken!,
      client_id: value.clientId ?? '',
      ...(value.clientSecret ? { client_secret: value.clientSecret } : {}),
    })
    return this.fromTokens(slot, tokens, {
      clientId: value.clientId ?? '',
      clientSecret: value.clientSecret,
      sandbox: !!value.sandbox,
      previous: value,
    })
  }

  // ---- Updates and removal ----

  /** Checks each Git connector's source for a newer commit, at most once a day per connector unless forced. */
  async checkUpdates(force = false) {
    for (const connector of this.state().connectors) {
      if (connector.source.kind !== 'git') continue
      if (!force && connector.update && Date.now() - connector.update.checkedAt < UPDATE_EVERY_MS) continue
      try {
        const listing = connector.source.index
          ? await this.listing(connector.source.index, connector.listedAs ?? connector.name).catch(() => null)
          : null
        const commit =
          listing?.sha ?? (await latestCommit(listing?.url ?? connector.source.location, connector.ref ?? undefined))
        if (commit === connector.source.commit) {
          this.setUpdate(connector.id, null)
          continue
        }
        const review = await this.stage({
          source: connector.source.index ? (connector.listedAs ?? connector.name) : connector.source.location,
          index: connector.source.index ?? undefined,
          ref: commit,
          path: connector.source.path,
          replaces: connector.id,
        })
        this.setUpdate(connector.id, {
          commit,
          checkedAt: Date.now(),
          changes: review.changes,
          needsApproval: review.needsApproval,
        })
        await this.cancel(review.stageId)
      } catch {
        // A source that cannot be reached today is checked again tomorrow.
      }
    }
  }

  private setUpdate(id: string, update: ConnectorUpdate | null) {
    const state = this.state()
    this.save({
      ...state,
      connectors: state.connectors.map((connector) => (connector.id === id ? { ...connector, update } : connector)),
    })
  }

  /** A review of the update the daily check found: the same review as an install, naming what changed. */
  updateReview(id: string, commit?: string) {
    const connector = this.record(id)
    if (connector.source.kind !== 'git') throw new Error('Only connectors installed from Git update.')
    return this.stage({
      source: connector.source.index ? connector.name : connector.source.location,
      index: connector.source.index ?? undefined,
      ref: connector.update?.commit ?? connector.ref ?? undefined,
      path: connector.source.path,
      replaces: connector.id,
      ...(commit ? { commit } : {}),
    })
  }

  private async removeParts(record: ConnectorRecord, keep: ConnectorRecord | null) {
    const kept = (list: string[], value: string) => keep && list.includes(value)
    for (const id of record.parts.skills) if (!kept(keep?.parts.skills ?? [], id)) this.host.skills.remove(id)
    for (const id of Object.values(record.parts.mcp))
      if (!kept(Object.values(keep?.parts.mcp ?? {}), id))
        await Promise.resolve(this.host.mcp.remove(id)).catch(() => {})
    if (record.parts.rule && record.parts.rule !== keep?.parts.rule) this.host.rules.remove(record.parts.rule)
  }

  /** Takes out every skill, server, rule and credential the connector added. */
  async remove(id: string) {
    const record = this.record(id)
    this.watchers.get(id)?.close()
    this.watchers.delete(id)
    await this.removeParts(record, null)
    this.mapAbilities([], Object.values(record.parts.mcp))
    for (const slot of record.extension.credentials)
      for (const identity of [null, ...Object.keys(record.credentials[slot.id]?.identities ?? {})])
        await this.saved(id, slot.id, identity)
          .remove()
          .catch(() => {})
    if (record.source.kind !== 'development')
      rmSync(join(this.host.dir, 'installed', id), { recursive: true, force: true })
    const state = this.state()
    this.save({ ...state, connectors: state.connectors.filter((connector) => connector.id !== id) })
  }

  /**
   * Moves an installed connector to other projects or agents: its parts are written again from its installed folder, in
   * place, so its MCP servers keep their tool choices and its keys stay.
   */
  async setUse(id: string, use: { scope: ConnectorScope; providers: AgentProvider[] }) {
    const old = this.record(id)
    const scope = use.scope
    if (scope.kind === 'project' && !this.host.projects().some((project) => project.id === scope.projectId))
      throw new Error('Choose a project on this host.')
    const { providers: _previous, ...rest } = old
    const providers = chosenProviders(use.providers)
    const record: ConnectorRecord = {
      ...rest,
      scope,
      ...(providers ? { providers } : {}),
      updatedAt: Date.now(),
      parts: { skills: [], mcp: {}, rule: null },
    }
    await this.apply(record, readConnectorFolder(old.root), old)
    const state = this.state()
    this.save({ ...state, connectors: state.connectors.map((connector) => (connector.id === id ? record : connector)) })
    return this.view(record)
  }

  /** Turns one MCP server of a connector on or off, keeping its definition, so its approvals carry over. */
  private enableServer(connectionId: string, enabled: boolean) {
    const connection = this.host.mcp.connections().find((entry) => entry.id === connectionId)
    if (!connection) return
    const { id: _id, hostId: _hostId, revision: _revision, ...definition } = connection
    this.host.mcp.save({ ...definition, enabled }, connectionId)
  }

  setEnabled(id: string, enabled: boolean) {
    const record = this.record(id)
    for (const [name, connectionId] of Object.entries(record.parts.mcp))
      this.enableServer(connectionId, enabled && !record.partsOff?.includes(name))
    for (const skill of this.host.skills.list().filter((entry) => record.parts.skills.includes(entry.id)))
      this.host.skills.write({ ...skill, status: enabled ? 'active' : 'disabled', updatedAt: Date.now() })
    const state = this.state()
    this.save({
      ...state,
      connectors: state.connectors.map((connector) => (connector.id === id ? { ...connector, enabled } : connector)),
    })
    return this.view(this.record(id))
  }

  /**
   * Turns one product of a built-in suite on or off. Off disables its server, so threads lose its tools at their next
   * step while the suite's other products keep working on the same sign-in.
   */
  setPart(id: string, server: string, on: boolean): InstalledConnector {
    const record = this.record(id)
    if (record.source.kind !== 'built-in' || !isBuiltInSuite(record.name))
      throw new Error('Only Google and Microsoft have parts to turn on and off.')
    if (!SUITES[record.name].parts.some((part) => part.server === server))
      throw new Error(`${SUITES[record.name].label} has no part named ${server}.`)
    const partsOff = on
      ? (record.partsOff ?? []).filter((name) => name !== server)
      : [...new Set([...(record.partsOff ?? []), server])]
    const connectionId = record.parts.mcp[server]
    if (connectionId) this.enableServer(connectionId, record.enabled && on)
    const state = this.state()
    this.save({
      ...state,
      connectors: state.connectors.map((connector) => (connector.id === id ? { ...connector, partsOff } : connector)),
    })
    return this.view(this.record(id))
  }

  /**
   * An MCP client for a connection that is a part of a built-in suite, served inside the host with the suite's sign-in
   * (the project's identity's own when it has one); null for every other connection.
   */
  async suiteClient(connection: McpConnectorConnection, projectId: string | null): Promise<Client | null> {
    const id = connection.split?.base ?? connection.id
    for (const record of this.state().connectors) {
      if (record.source.kind !== 'built-in' || !isBuiltInSuite(record.name)) continue
      const server = Object.entries(record.parts.mcp).find(([, connectionId]) => connectionId === id)?.[0]
      const suite = SUITES[record.name]
      const part = suite.parts.find((entry) => entry.server === server)
      if (!part) continue
      return suitePartClient(part, this.suiteRecordApi(record, suite, projectId))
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
    for (const record of this.state().connectors) {
      if (record.source.kind !== 'built-in' || !isBuiltInSuite(record.name) || !record.enabled) continue
      const suite = SUITES[record.name]
      if (!(await this.secret(record.id, suiteSlot(suite), projectId))) continue
      for (const part of suite.parts)
        if (servers.includes(part.server) && !record.partsOff?.includes(part.server))
          found.push({
            source: `${record.id}:${part.server}`,
            part,
            api: this.suiteRecordApi(record, suite, projectId),
          })
    }
    return found
  }

  private suiteRecordApi(record: ConnectorRecord, suite: Suite, projectId: string | null): SuiteApi {
    const slot = suiteSlot(suite)
    const token = async () => {
      const secret = await this.secret(record.id, slot, projectId)
      if (!secret) throw new Error(`Sign in to ${suite.label} in Settings → Work and tools → Connectors first.`)
      return secret.token
    }
    return suiteApi(suite, token, this.fetcher)
  }

  // ---- Built in ----

  private builtIn(name: BuiltInConnector): ConnectorRecord | undefined {
    return this.state().connectors.find((connector) => connector.source.kind === 'built-in' && connector.name === name)
  }

  /**
   * Adds one of Ramu's built-in connectors, which ship in Ramu and need no review: its folder is written from Ramu's own
   * manifest and installed for every project and agent, waiting for its sign-in. Adding it again returns the same one.
   */
  async addBuiltIn(name: BuiltInConnector): Promise<InstalledConnector> {
    const existing = this.builtIn(name)
    if (existing) return this.view(existing)
    if (this.state().connectors.some((connector) => connector.name === name))
      throw new Error(
        `A connector named ${name} is already added. Remove it to use Ramu’s built-in ${builtInLabel(name)}.`,
      )
    const id = randomUUID()
    const root = writeBuiltInFolder(join(this.host.dir, 'installed', id, 'built-in'), name)
    const folder = readConnectorFolder(root)
    const now = Date.now()
    const record: ConnectorRecord = {
      id,
      name,
      contents: folder.contents,
      source: {
        kind: 'built-in',
        location: `${BUILT_IN_CONNECTOR_INDEX}/${name}`,
        path: '',
        commit: null,
        index: null,
        signedBy: null,
      },
      scope: { kind: 'all' },
      installedAt: now,
      updatedAt: now,
      enabled: true,
      fingerprint: folder.fingerprint,
      extension: folder.extension,
      mcpServers: folder.mcpServers,
      parts: { skills: [], mcp: {}, rule: null },
      root,
      ref: null,
      signingKey: null,
      byRamu: true,
      update: null,
      credentials: {},
    }
    try {
      await this.apply(record, folder, null)
    } catch (error) {
      await this.removeParts(record, null)
      rmSync(join(this.host.dir, 'installed', id), { recursive: true, force: true })
      throw error
    }
    const state = this.state()
    this.save({ ...state, connectors: [...state.connectors, record] })
    return this.view(record)
  }

  /**
   * Writes each added built-in connector again from the manifest this version of Ramu ships, in place, so a changed
   * server address reaches it while its key, sign-in and tool choices stay.
   */
  private async refreshBuiltIns() {
    for (const old of this.state().connectors) {
      if (old.source.kind !== 'built-in' || !isBuiltInConnector(old.name)) continue
      const folder = readConnectorFolder(writeBuiltInFolder(old.root, old.name))
      if (JSON.stringify(folder.fingerprint) === JSON.stringify(old.fingerprint)) continue
      const record: ConnectorRecord = {
        ...old,
        contents: folder.contents,
        fingerprint: folder.fingerprint,
        extension: folder.extension,
        mcpServers: folder.mcpServers,
        parts: { skills: [], mcp: {}, rule: null },
        updatedAt: Date.now(),
      }
      await this.apply(record, folder, old)
      const state = this.state()
      this.save({ ...state, connectors: state.connectors.map((entry) => (entry.id === old.id ? record : entry)) })
      await this.refillSecrets(record)
    }
  }

  /** Ramu's built-in connectors as listings, beside the indexes' connectors. */
  private builtInListings(): ConnectorListing[] {
    return BUILT_IN_CONNECTORS.map((name) => ({
      index: BUILT_IN_CONNECTOR_INDEX,
      indexName: 'Ramu',
      name,
      description: String((isBuiltInTracker(name) ? TRACKERS[name] : SUITES[name]).manifest.description ?? ''),
      source: `${BUILT_IN_CONNECTOR_INDEX}/${name}`,
      commit: null,
      byRamu: true,
      signed: true,
      stacks: [],
      keywords: isBuiltInTracker(name)
        ? ['issues', 'tracker']
        : (SUITES[name].manifest.extensions[RAMU_EXTENSION]!.keywords as string[]),
      category: 'productivity',
      picture: null,
      installed: !!this.builtIn(name),
      alternatives: [],
      companion: null,
    }))
  }

  /** The saved key of a built-in connector that is on, or null when it is not signed in here. */
  private async trackerKey(name: BuiltInTracker) {
    const record = this.builtIn(name)
    if (!record?.enabled) return null
    const slot = record.extension.credentials[0]
    return slot ? this.secret(record.id, slot.id) : null
  }

  /** Whether a built-in connector is on and its key is saved, so its issues can be read and linked. */
  trackerReady(name: BuiltInTracker): boolean {
    const record = this.builtIn(name)
    const slot = record?.extension.credentials[0]
    return !!record?.enabled && !!slot && !!record.credentials[slot.id]?.account
  }

  /** Links a pull request on a built-in tracker's issue with its saved key. */
  async linkPullRequest(name: BuiltInTracker, issueKey: string, pr: { url: string; title: string }) {
    const key = await this.trackerKey(name)
    if (!key) throw new Error(`${TRACKERS[name].label} is not signed in on this host.`)
    await TRACKERS[name].linkPullRequest(key, this.fetcher, issueKey, pr)
  }

  // ---- Development ----

  /** Installs a folder as a Development connector, reloaded whenever one of its files changes. */
  async dev(folder: string): Promise<InstalledConnector> {
    const root = resolve(folder)
    const existing = this.state().connectors.find(
      (connector) => connector.source.kind === 'development' && connector.root === root,
    )
    const review = await this.stage({ source: root, ...(existing ? { replaces: existing.id } : {}) })
    return this.confirm(review.stageId, { scope: existing?.scope ?? { kind: 'all' }, development: true })
  }

  /**
   * Shares a Development connector: its folder becomes a repository on the person's own GitHub account (private, through
   * their `gh` sign-in) and is pushed, so they can open a pull request to an index from there. Later shares push again.
   */
  async share(id: string): Promise<{ url: string }> {
    const record = this.record(id)
    if (record.source.kind !== 'development') throw new Error('Only a Development connector is shared from its folder.')
    const root = record.root
    if (!existsSync(join(root, '.git'))) await git(root, ['init', '-b', 'main'])
    await git(root, ['add', '--all'])
    if ((await git(root, ['status', '--porcelain'])).trim())
      await git(root, ['commit', '-m', `${record.name} ${record.contents.version ?? ''}`.trim()])
    const remotes = (await git(root, ['remote'])).split('\n').filter(Boolean)
    if (remotes.includes('origin')) await git(root, ['push', '--set-upstream', 'origin', 'HEAD'])
    else await gh(root, ['repo', 'create', record.name, '--private', '--source', '.', '--remote', 'origin', '--push'])
    return { url: (await git(root, ['remote', 'get-url', 'origin'])).trim() }
  }

  /** Watches every Development connector again after a restart. */
  start() {
    for (const connector of this.state().connectors) if (connector.source.kind === 'development') this.watch(connector)
    this.settleCommands()
    void this.refreshBuiltIns().catch(() => {})
    void this.checkUpdates().catch(() => {})
    const timer = setInterval(() => void this.checkUpdates().catch(() => {}), 60 * 60_000)
    timer.unref?.()
  }

  /**
   * The connector one pairs with: a Ramu connector's companion in Claude's directory or the marketplace it names, or for a
   * connector there, the Ramu connector that names it (read from Ramu's index as last fetched).
   */
  /** Every name an installed connector goes by: its manifest's, and the index entry's it was installed from. */
  private installedNames() {
    return new Set(
      this.state().connectors.flatMap((connector) => [
        connector.name,
        ...(connector.listedAs ? [connector.listedAs] : []),
      ]),
    )
  }

  private companionOf(name: string, declared: string | undefined, from?: { name: string; index: string }) {
    const installed = this.installedNames()
    if (from) return { index: from.index, name: from.name, installed: installed.has(from.name) }
    if (declared) return { index: CLAUDE_CONNECTOR_INDEX, name: declared, installed: installed.has(declared) }
    const ramu = this.listings
      .get(DEFAULT_CONNECTOR_INDEX)
      ?.entries.find((entry) => entry.extensions?.[RAMU_EXTENSION]?.companion === name)
    return ramu ? { index: DEFAULT_CONNECTOR_INDEX, name: ramu.name, installed: installed.has(ramu.name) } : null
  }

  /** Hand-added MCP servers at the same address as one of these, which installing them would duplicate. */
  private replacedServers(servers: Record<string, ConnectorMcpServer>) {
    const owned = new Set(this.state().connectors.flatMap((connector) => Object.values(connector.parts.mcp)))
    const addresses = new Set(
      Object.values(servers).flatMap((server) => ('url' in server ? [serverAddress(server.url)] : [])),
    )
    return this.host.mcp
      .connections()
      .filter(
        (connection) =>
          !owned.has(connection.id) &&
          !connection.split &&
          connection.transport.type === 'http' &&
          addresses.has(serverAddress(connection.transport.url)),
      )
  }

  /** A server saved with a per-shell path while that path still exists gets the lasting one, before it disappears. */
  private settleCommands() {
    const owned = new Set(this.state().connectors.flatMap((connector) => Object.values(connector.parts.mcp)))
    for (const connection of this.host.mcp.connections()) {
      if (!owned.has(connection.id) || connection.transport.type !== 'stdio') continue
      const lasting = lastingPath(connection.transport.command)
      if (lasting === connection.transport.command) continue
      const { id, hostId: _hostId, revision: _revision, ...definition } = connection
      this.host.mcp.save({ ...definition, transport: { ...connection.transport, command: lasting } }, id)
    }
  }

  private watch(record: ConnectorRecord) {
    this.watchers.get(record.id)?.close()
    if (!existsSync(record.root)) return
    let timer: ReturnType<typeof setTimeout> | null = null
    try {
      const watcher = watch(record.root, { recursive: true }, (_event, file) => {
        if (file && /(^|[\\/])(\.git|node_modules)([\\/]|$)/.test(String(file))) return
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => void this.dev(record.root).catch(() => {}), 400)
      })
      watcher.unref?.()
      this.watchers.set(record.id, watcher)
    } catch {
      // Recursive watching is unavailable on this platform; `ramu connector dev` again reloads it.
    }
  }

  close() {
    for (const watcher of this.watchers.values()) watcher.close()
    this.watchers.clear()
  }

  // ---- What the agent and dashboards use ----

  /** Installed, enabled connectors that apply to a project. */
  forProject(projectId: string | null) {
    return this.state().connectors.filter(
      (connector) =>
        connector.enabled &&
        (connector.scope.kind === 'all' ||
          (connector.scope.kind === 'project' && connector.scope.projectId === projectId)) &&
        (this.host.identityAllows?.(connector.id, projectId) ?? true),
    )
  }

  /**
   * The CLIs of connectors that apply to a project, with the slot that signs each in. A connector with no credential slot
   * runs a local tool (a game engine) that has nothing to sign in.
   */
  clis(projectId: string | null) {
    return this.forProject(projectId).flatMap((connector) => {
      const cli = connector.extension.cli
      const slot = connector.extension.credentials.find(
        (entry) => entry.id === (cli?.credential ?? connector.extension.credentials[0]?.id),
      )
      return cli
        ? [
            {
              connector: connector.name,
              connectorId: connector.id,
              development: connector.source.kind === 'development',
              cli,
              ...(slot ? { slot } : {}),
            },
          ]
        : []
    })
  }

  /** The data source a dashboard names, with its connector and slot. */
  dataSource(id: string) {
    for (const connector of this.state().connectors) {
      if (!connector.enabled) continue
      const source = connector.extension.dataSources.find((entry) => entry.id === id)
      if (source) return { connector, source, slot: this.slot(connector, source.credential) }
    }
    return null
  }

  /**
   * Runs a data source's query with its connector's saved credential: the fields are checked against what the source
   * declares, the request goes only to the origin it names, and the rows are the columns the table asks for.
   */
  async query(
    id: string,
    input: Record<string, unknown>,
    columns: readonly string[],
    limit: number,
    /** The dashboard's project, whose identity's value of the credential is used when it has one. */
    projectId?: string | null,
  ) {
    const found = this.dataSource(id)
    if (!found)
      throw new Error(`No added connector provides ${id}. Add its connector in Settings → Work and tools → Connectors.`)
    const checked = checkQuery(found.source.query, input)
    if (!checked.ok) throw new Error(`${found.source.label}: ${checked.error}`)
    const secret = await this.secret(found.connector.id, found.slot.id, projectId ?? null)
    if (!secret)
      throw new Error(
        `${found.slot.label} for ${found.connector.name} is not saved on this host. Add it in Settings → Work and tools → Connectors.`,
      )
    const response = await this.request(found.slot, found.source.request, secret, checked.query)
    return dataSourceRows(response, found.source.rows, columns, limit, checked.query)
  }

  /**
   * Where Work → Issues reads issues from connectors: each signed-in built-in tracker (Jira, Linear), and enabled
   * connectors' data sources that list issues.
   */
  issueSources(): { id: string; label: string; connector: string; tracker?: BuiltInTracker }[] {
    return [
      // A data source's id has no colon, so a built-in tracker's never clashes with one.
      ...BUILT_IN_TRACKERS.filter((name) => this.trackerReady(name)).map((name) => ({
        id: `built-in:${name}`,
        label: TRACKERS[name].label,
        connector: name,
        tracker: name,
      })),
      ...this.state().connectors.flatMap((connector) =>
        connector.enabled
          ? connector.extension.dataSources.flatMap((source) =>
              source.issues ? [{ id: source.id, label: source.label, connector: connector.name }] : [],
            )
          : [],
      ),
    ]
  }

  /** The issues a signed-in built-in tracker lists: the open ones, and the last month's finished ones when asked. */
  async trackerIssues(name: BuiltInTracker, limit: number, closed: boolean): Promise<ConnectorIssueRow[]> {
    const key = await this.trackerKey(name)
    if (!key) throw new Error(`${TRACKERS[name].label} is not signed in on this host.`)
    const issues = await TRACKERS[name].issues(key, this.fetcher, { limit, closed })
    return issues.map((issue) => ({ ...issue, id: issue.url, closed: null }))
  }

  /**
   * The issues an issue data source lists, at most `limit`, read with its query's defaults and the connector's saved
   * credential. Rows missing a key, title or web address are skipped.
   */
  async issues(id: string, limit: number): Promise<ConnectorIssueRow[]> {
    const fields = this.dataSource(id)?.source.issues
    if (!fields) throw new Error(`No added connector lists issues as ${id}.`)
    const paths = [
      fields.id,
      fields.key,
      fields.title,
      fields.url,
      fields.status,
      fields.updatedAt,
      fields.project,
      fields.body,
    ].filter((path): path is string => !!path)
    const rows = await this.query(id, {}, [...new Set(paths)], limit)
    const text = (row: Record<string, unknown>, path: string | undefined) => {
      const value = path ? row[path] : null
      return value === null || value === undefined ? '' : String(value)
    }
    return rows.flatMap((row) => {
      const key = text(row, fields.key)
      const title = text(row, fields.title)
      const url = text(row, fields.url)
      if (!key || !title || !/^https?:\/\//.test(url)) return []
      const updated = fields.updatedAt ? row[fields.updatedAt] : null
      return [
        {
          id: text(row, fields.id) || url,
          key,
          title,
          url,
          status: text(row, fields.status),
          updatedAt: typeof updated === 'number' ? updated : Date.parse(String(updated ?? '')) || 0,
          project: text(row, fields.project),
          body: text(row, fields.body),
          closed: fields.closed ?? null,
          assignedToMe: fields.assignedToMe,
        },
      ]
    })
  }

  dataSources() {
    return this.state().connectors.flatMap((connector) =>
      connector.enabled
        ? connector.extension.dataSources.map((source) => ({
            id: source.id,
            label: source.label,
            connector: connector.name,
          }))
        : [],
    )
  }

  /** Ability mappings of installed connectors, as MCP connector connection and tool. */
  abilityTools(id: string) {
    const record = this.record(id)
    return Object.entries(record.extension.abilities).flatMap(([ability, target]) => {
      const connectionId = target ? record.parts.mcp[target.server] : undefined
      return connectionId && target
        ? [
            {
              ability,
              connectionId,
              tool: target.tool,
              ...(target.status ? { status: target.status } : {}),
              ...(target.balance ? { balance: target.balance } : {}),
              ...(target.fromImage ? { fromImage: target.fromImage } : {}),
              ...(target.refine ? { refine: target.refine } : {}),
              ...(target.downloads?.length ? { downloads: target.downloads } : {}),
              ...(target.params ? { params: target.params } : {}),
              ...(target.arguments ? { arguments: target.arguments } : {}),
            },
          ]
        : []
    })
  }

  // ---- Indexes ----

  indexes(): ConnectorIndexInfo[] {
    const all = [
      { url: DEFAULT_CONNECTOR_INDEX, name: 'ramu-plugins', builtIn: true },
      { url: CLAUDE_CONNECTOR_INDEX, name: 'claude-plugins-official', builtIn: true },
      ...this.state()
        .indexes.filter((entry) => entry.url !== CLAUDE_CONNECTOR_INDEX)
        .map((entry) => ({ ...entry, builtIn: false })),
    ]
    return all.map((entry) => {
      const cached = this.listings.get(entry.url)
      return {
        url: entry.url,
        name: cached?.name ?? entry.name,
        builtIn: entry.builtIn,
        checkedAt: cached?.at ?? null,
        error: cached?.error ?? null,
        count: cached?.entries.length ?? 0,
        skipped: cached?.skipped ?? 0,
      }
    })
  }

  async addIndex(url: string) {
    const trimmed = url.trim().replace(/\/$/, '')
    if (this.indexes().some((entry) => entry.url === trimmed)) throw new Error('That index is already listed.')
    const read = await this.readIndex(trimmed, true)
    const state = this.state()
    this.save({ ...state, indexes: [...state.indexes, { url: trimmed, name: read.name }] })
    return this.indexes()
  }

  removeIndex(url: string) {
    if (url === DEFAULT_CONNECTOR_INDEX || url === CLAUDE_CONNECTOR_INDEX)
      throw new Error('The built-in indexes cannot be removed.')
    const state = this.state()
    this.save({ ...state, indexes: state.indexes.filter((entry) => entry.url !== url) })
    this.listings.delete(url)
    return this.indexes()
  }

  private async readIndex(url: string, force = false): Promise<IndexListing> {
    const cached = this.listings.get(url)
    if (cached && !force && Date.now() - cached.at < 60 * 60_000 && !cached.error) return cached
    let fetched: Awaited<ReturnType<typeof fetchGitSource>> | null = null
    try {
      fetched = await fetchGitSource(join(this.host.dir, 'indexes'), url)
      if (url === DEFAULT_CONNECTOR_INDEX && this.host.indexKey) {
        if (!(await verifyCommit(fetched.dir, fetched.commit, signingKey(this.host.indexKey))))
          throw new Error('The Ramu index is not signed by Akalstack’s key. Nothing from it was read.')
      }
      const { readFileSync } = await import('node:fs')
      const file = ['.claude-plugin/marketplace.json', 'marketplace.json']
        .map((path) => join(fetched!.dir, path))
        .find((path) => existsSync(path))
      if (!file) throw new Error('This repository has no .claude-plugin/marketplace.json.')
      const parsed = readMarketplace(JSON.parse(readFileSync(file, 'utf8')))
      const entry = {
        at: Date.now(),
        entries: parsed.connectors,
        name: parsed.name,
        error: null,
        commit: fetched.commit,
        skipped: parsed.skipped.length,
        ...(parsed.connectorRoot ? { connectorRoot: parsed.connectorRoot } : {}),
      }
      this.listings.set(url, entry)
      return entry
    } catch (error) {
      const failed = {
        at: Date.now(),
        entries: cached?.entries ?? [],
        name: cached?.name ?? url,
        error: (error as Error).message.slice(0, 300),
        commit: null,
        ...(cached?.connectorRoot ? { connectorRoot: cached.connectorRoot } : {}),
      }
      this.listings.set(url, failed)
      if (force) throw error
      return failed
    } finally {
      await fetched?.cleanup()
    }
  }

  /** Every listed connector across indexes, matching `query` in its name, description or keywords. */
  async browse(query = ''): Promise<ConnectorListing[]> {
    for (const index of this.indexes()) await this.readIndex(index.url)
    return this.listed(query)
  }

  /** The listings as the indexes were last read, without reading them again; empty until something browses. */
  listed(query = ''): ConnectorListing[] {
    const installed = this.installedNames()
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const out: ConnectorListing[] = this.builtInListings().filter((listing) => listingMatches(listing, query))
    for (const index of this.indexes()) {
      const read = this.listings.get(index.url)
      if (!read) continue
      for (const entry of read.entries) {
        const ramu = entry.extensions?.[RAMU_EXTENSION]
        const keywords = [...(entry.keywords ?? []), ...(entry.tags ?? [])]
        const haystack = [entry.name, entry.description ?? '', ...keywords, ...(ramu?.stacks ?? [])]
          .join(' ')
          .toLowerCase()
        if (words.length && !words.every((word) => haystack.includes(word))) continue
        const source = resolveIndexSource(entry.source, { url: index.url })
        out.push({
          index: index.url,
          indexName: read.name,
          name: entry.name,
          description: entry.description ?? '',
          source: source.path ? `${source.url}/${source.path}` : source.url,
          commit: source.sha ?? null,
          byRamu: !!ramu?.byRamu && index.url === DEFAULT_CONNECTOR_INDEX,
          signed:
            !!ramu?.signingKey ||
            (index.url === DEFAULT_CONNECTOR_INDEX && !!this.host.indexKey && source.url === index.url),
          stacks: ramu?.stacks ?? [],
          keywords,
          category: entry.category ?? null,
          picture: connectorPicture(source.url),
          installed: installed.has(entry.name),
          alternatives: [],
          companion: (() => {
            const found = this.companionOf(entry.name, ramu?.companion, ramu?.companionFrom)
            return found ? { index: found.index, name: found.name } : null
          })(),
        })
      }
    }
    // One card per connector name: the first index's listing (Ramu's own before Claude's), the others offered on it.
    const byName = new Map<string, ConnectorListing>()
    for (const listing of out) {
      const first = byName.get(listing.name)
      if (first) first.alternatives.push({ index: listing.index, indexName: listing.indexName, source: listing.source })
      else byName.set(listing.name, listing)
    }
    return [...byName.values()].slice(0, 1000)
  }

  /** One index entry, resolved to the Git URL, folder and pinned commit to fetch. */
  private async listing(indexUrl: string, name: string) {
    const read = await this.readIndex(indexUrl)
    if (read.error && !read.entries.length) throw new Error(read.error)
    const entry = read.entries.find((candidate) => candidate.name === name)
    if (!entry) throw new Error(`${name} is not listed in ${read.name}.`)
    const ramu = entry.extensions?.[RAMU_EXTENSION]
    const source = resolveIndexSource(entry.source, {
      url: indexUrl,
      connectorRoot: read.connectorRoot,
    })
    // A connector kept inside the index itself is pinned by the index's own signed commit.
    const inIndex = source.url === indexUrl
    const signing =
      ramu?.signingKey ?? (inIndex && indexUrl === DEFAULT_CONNECTOR_INDEX ? this.host.indexKey : undefined)
    if (indexUrl === DEFAULT_CONNECTOR_INDEX && !signing)
      throw new Error(`${name} is listed without a signing key. The Ramu index installs signed connectors only.`)
    return {
      entry,
      url: source.url,
      path: source.path,
      ref: source.ref,
      sha: source.sha ?? (inIndex ? (read.commit ?? undefined) : undefined),
      signingKey: signing ?? null,
      byRamu: !!ramu?.byRamu && indexUrl === DEFAULT_CONNECTOR_INDEX,
    }
  }
}
