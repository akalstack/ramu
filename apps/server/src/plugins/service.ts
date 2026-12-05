// Installed plugins on this host. A plugin is read into a review first, and nothing is saved until the person confirms
// it; then its parts go where each kind already lives (Installed skills, MCP connectors, Rules), each
// tagged with the plugin so Remove takes them all out together. Credentials stay in the host's credential store and reach
// only the plugin's own MCP servers, CLI and data sources. Ramu's built-in connectors (Jira, Linear, Google, Microsoft)
// are kept here too, as packages from the `ramu:built-in` index, so their key, servers and card work as a plugin's do;
// people see them under Connectors, never as plugins.
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, realpathSync, rmSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { AGENT_PROVIDERS } from '@ramu/shared/providers/providers'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { OAUTH_REFERENCE_NAME } from '../connectors/mcp/oauth'
import type { AgentProvider, AppPreferences, ManagedSkill } from '@ramu/shared/types'
import type { ToolAuditFile } from '@ramu/shared/toolAudit'
import type { Rule, RuleInput } from '@ramu/shared/types/rules'
import { newerVersion } from '@ramu/shared/version'
import { THEME_FILE_EXTENSION, importThemeBytes } from '@ramu/shared/theme'
import {
  BUILT_IN_CONNECTORS,
  BUILT_IN_CONNECTOR_INDEX,
  BUILT_IN_TRACKERS,
  CLAUDE_PLUGIN_INDEX,
  isBuiltInConnector,
  isBuiltInSuite,
  isBuiltInTracker,
  listingMatches,
  listedKinds,
  listedRunsCode,
  pluginInstallLink,
  pluginKinds,
  pluginRunsCode,
  type PluginKind,
  type BuiltInConnector,
  type BuiltInTracker,
  DEFAULT_PLUGIN_INDEX,
  checkQuery,
  dataSourceRows,
  fillBody,
  fillTemplate,
  readMarketplace,
  readPath,
  resolveIndexSource,
  type IndexEntry,
  type InstalledPlugin,
  type PluginContents,
  type PluginCredential,
  type PluginIndexInfo,
  type PluginListing,
  type PluginPublication,
  type PluginPublishCheck,
  type PluginPublishFailure,
  type PluginTheme,
  type PluginLanguage,
  type PluginMcpServer,
  type PluginReview,
  type PluginScope,
  type PluginSourceInfo,
  type PluginUpdate,
  type RamuExtension,
} from '@ramu/shared/plugins'
import { RAMU_EXTENSION, UNUSED_PART_NAMES, pluginPicture, pluginSourceAddress } from '@ramu/shared/plugins'
import { HostCredentialStore } from '../credentials/store'
import { skillMetadata } from '../memory/skillFiles'
import { SavedCredential } from '../workspace/forge/savedCredential'
import { platformCli } from './cliPath'
import { gh } from '../workspace/forge/github'
import { git } from '../workspace/git'
import type { AbilityMcpTool } from '@ramu/shared/providers/abilities'
import { mapPluginAbilities } from './abilities'
import { pluginChanges, readPluginFolder, type PluginFingerprint, type PluginFolder } from './folder'
import { loadPluginTheme, themePluginName, writeThemePlugin } from './themes'
import {
  PublishError,
  execTool,
  folderDigest,
  githubAccount,
  publishFolder,
  type PublishRecord,
  type PublishTools,
} from './publish'
import { checkPlugin } from './authoring'
import { draftPluginsFolder } from './tools'
import { loadPluginLanguage } from './locales'
import { fetchGitSource, latestCommit, signerName, signingKey, verifyCommit } from './source'
import { readBounded } from '../connectors/bounded'
import { KeyRefused, TRACKERS, writeTrackerFolder } from '../connectors/trackers'
import { SUITES } from '../connectors/suites/catalog'
import {
  suiteApi,
  suitePartClient,
  suiteSlot,
  writeSuiteFolder,
  type Suite,
  type SuiteApi,
  type SuitePart,
} from '../connectors/suites/suite'
import type { IssueState } from '@ramu/shared/issues'

const STATE_KEY = 'plugins:v1'
const STAGE_MS = 30 * 60_000
const UPDATE_EVERY_MS = 24 * 60 * 60_000
const ROOT_VARIABLES = /\$\{(?:CLAUDE_PLUGIN_ROOT|PLUGIN_ROOT|CODEX_PLUGIN_ROOT)\}/g

/** The value saved for one credential slot. `fields` holds the slot's extra values (an address, a region). */
export interface PluginSecret {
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

interface PluginRecord {
  id: string
  name: string
  contents: PluginContents
  source: PluginSourceInfo
  scope: PluginScope
  installedAt: number
  updatedAt: number
  enabled: boolean
  /** The agents its skills, MCP servers and rule are for; absent means every agent. */
  providers?: AgentProvider[]
  fingerprint: PluginFingerprint
  extension: RamuExtension
  mcpServers: Record<string, PluginMcpServer>
  parts: { skills: string[]; mcp: Record<string, string>; rule: string | null }
  /** A built-in suite's products the person turned off, by server name: their servers stay off while it is on. */
  partsOff?: string[]
  /** The installed copy's folder; for a Development plugin, the person's own folder. */
  root: string
  ref: string | null
  signingKey: string | null
  byRamu: boolean
  /**
   * The index entry's name it was installed from, when that differs from its manifest's (Meshy lists `meshy-3d-agent`
   * as `meshy-3d-generation`), so companions, listings and updates find it by either.
   */
  listedAs?: string
  update: PluginUpdate | null
  /** A Development plugin's last publish to Ramu's index. */
  publish?: PublishRecord
  /** Why its last publish stopped, until one succeeds. */
  publishFailure?: PluginPublishFailure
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

/** The agents chosen for a plugin, or undefined when that is every agent. */
function chosenProviders(providers: AgentProvider[] | undefined): AgentProvider[] | undefined {
  if (!providers) return undefined
  const chosen = AGENT_PROVIDERS.filter((provider) => providers.includes(provider))
  if (!chosen.length) throw new Error('Choose at least one agent to use it.')
  return chosen.length < AGENT_PROVIDERS.length ? chosen : undefined
}

interface State {
  plugins: PluginRecord[]
  indexes: { url: string; name: string }[]
}

interface Staged {
  review: PluginReview
  folder: PluginFolder
  cleanup: () => Promise<void>
  expires: number
  signingKey: string | null
  ref: string | null
  /** The index entry's name, when the review came from one. */
  listedAs: string | null
}

export interface PluginHost {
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
  /** Whether a plugin may reach a project under that project's identity; every plugin is for every identity by default. */
  identityAllows?(pluginId: string, projectId: string | null): boolean
  /** App preferences, for pointing Auto at a plugin's ability tools. */
  preferences?: { load(): AppPreferences; save(preferences: AppPreferences): void }
  changed(): void
  credentials?: HostCredentialStore
  fetch?: typeof fetch
  /** The Akalstack key the built-in index's commits are signed with. */
  indexKey?: string
  /** Ramu's folder for key files, such as the SSH key it signs published plugins with; never inside a plugin. */
  keysDir?: string
  /** Where a plugin made from a theme is written: `~/Ramu Plugins` unless set. */
  drafts?: string
  /** The commands publishing runs: `git`, `gh` and key tools. */
  publishing?: Partial<PublishTools>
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
  pluginRoot?: string
  /** What each plugin kept inside the index's own repository is, read from its folder while the index was. */
  folders?: Record<string, { kinds: PluginKind[]; runsCode: boolean }>
}

/** Whether installing adds anything: a plugin of only hooks or language servers would add nothing here. */
const usable = (contents: PluginContents) => pluginKinds(contents).length > 0

/** An MCP address without its query, so a plugin's `?utm_source=plugin` still matches the same server. */
function serverAddress(url: string) {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}`
  } catch {
    return url
  }
}

/** One issue a plugin's issue data source listed, as its fields map it. */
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

export class PluginService {
  private staged = new Map<string, Staged>()
  private watchers = new Map<string, FSWatcher>()
  private listings = new Map<string, IndexListing>()
  private readonly credentials: HostCredentialStore
  private readonly fetcher: typeof fetch

  constructor(private readonly host: PluginHost) {
    this.credentials = host.credentials ?? new HostCredentialStore()
    this.fetcher = host.fetch ?? fetch
    mkdirSync(host.dir, { recursive: true, mode: 0o700 })
  }

  private state(): State {
    const saved = this.host.getState<Partial<State> | null>(STATE_KEY, null)
    return { plugins: saved?.plugins ?? [], indexes: saved?.indexes ?? [] }
  }

  private save(state: State) {
    this.host.setState(STATE_KEY, state)
    this.host.changed()
  }

  private record(id: string): PluginRecord {
    const found = this.state().plugins.find((plugin) => plugin.id === id)
    if (!found) throw new Error('That plugin is not installed.')
    return found
  }

  list(): InstalledPlugin[] {
    const skills = this.host.skills.list()
    return this.state().plugins.map((plugin) => this.view(plugin, skills))
  }

  private view(plugin: PluginRecord, skills = this.host.skills.list()): InstalledPlugin {
    return {
      id: plugin.id,
      name: plugin.name,
      contents: plugin.contents,
      source: plugin.source,
      scope: plugin.scope,
      providers: plugin.providers ?? [...AGENT_PROVIDERS],
      installedAt: plugin.installedAt,
      updatedAt: plugin.updatedAt,
      enabled: plugin.enabled,
      mcpConnections: Object.entries(plugin.parts.mcp).map(([name, id]) => ({ name, id })),
      skills: skills
        .filter((skill) => plugin.parts.skills.includes(skill.id))
        .map((skill) => ({ name: skill.name, id: skill.id })),
      accounts: (plugin.extension.accounts ?? []).map((account) => {
        const connectionId = plugin.parts.mcp[account.server] ?? null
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
      ...(plugin.source.kind === 'built-in' && isBuiltInSuite(plugin.name)
        ? {
            parts: SUITES[plugin.name].parts.map((part) => ({
              server: part.server,
              label: part.label,
              connectionId: plugin.parts.mcp[part.server] ?? null,
              on: !plugin.partsOff?.includes(part.server),
            })),
          }
        : {}),
      credentials: plugin.extension.credentials.map((slot) => {
        const saved = plugin.credentials[slot.id]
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
      update: plugin.update,
      byRamu: plugin.byRamu,
      picture: plugin.source.kind === 'git' ? pluginPicture(pluginSourceAddress(plugin.source)) : null,
      companion: this.companionOf(plugin.name, plugin.extension.companion, plugin.extension.companionFrom),
      ...(plugin.source.kind === 'development'
        ? { publication: this.publication(plugin), publishFailure: plugin.publishFailure ?? null }
        : {}),
    }
  }

  // ---- Review ----

  /**
   * Reads a plugin into a review: a Git URL (`ref` a branch, tag or commit), a folder on this host, or a listing in an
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
  }): Promise<PluginReview> {
    this.sweep()
    if (this.staged.size >= 20) throw new Error('Too many plugin reviews are open. Finish or cancel one first.')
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
    let read: PluginFolder
    try {
      read = readPluginFolder(path ? join(dir, path) : dir)
    } catch (error) {
      await cleanup()
      throw error
    }
    const old = input.replaces
      ? this.record(input.replaces)
      : this.state().plugins.find((plugin) => plugin.name === read.manifest.name)
    if (old && !input.replaces) throw new Error(`${read.manifest.name} is already installed. Use Update on its card.`)
    if (old && old.name !== read.manifest.name) throw new Error('That source is a different plugin.')
    const keyChanged = !!old && (old.signingKey ?? null) !== (listing?.signingKey ?? old.signingKey ?? null)
    const diff = old ? pluginChanges(old.fingerprint, read.fingerprint) : { changes: [], needsApproval: true }
    for (const replaced of this.replacedServers(read.mcpServers))
      diff.changes.push(`Takes over your ${replaced.name} MCP server; turn its tools on again after installing`)
    if (keyChanged) diff.changes.unshift('The author’s signing key changed')
    const requires = read.extension.requires?.ramu
    const blocked =
      requires && newerVersion(requires, this.host.ramuVersion)
        ? `This plugin needs Ramu ${requires} or newer. Update Ramu first.`
        : read.contents.problems.length
          ? `Fix ${read.contents.problems.length === 1 ? 'one problem' : `${read.contents.problems.length} problems`} first.`
          : !usable(read.contents)
            ? `Nothing in this plugin works in Ramu: it only has ${read.contents.unused.map((part) => UNUSED_PART_NAMES[part].toLowerCase()).join(', ') || 'nothing Ramu reads'}.`
            : this.dataSourceClash(read, old?.id)
    const stageId = randomUUID()
    const review: PluginReview = {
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

  private dataSourceClash(read: PluginFolder, except?: string): string | null {
    const taken = new Map(
      this.state()
        .plugins.filter((plugin) => plugin.id !== except)
        .flatMap((plugin) => plugin.extension.dataSources.map((source) => [source.id, plugin.name] as const)),
    )
    const clash = read.extension.dataSources.find((source) => taken.has(source.id))
    return clash ? `${taken.get(clash.id)} already provides the data source ${clash.id}.` : null
  }

  review(stageId: string): PluginReview {
    return this.stagedFor(stageId).review
  }

  /**
   * What a staged or installed plugin hands agents, as text for a safety read: its skills and their scripts, the
   * commands its MCP servers run, its rule's instructions, and the commands it lets run without asking.
   */
  auditFiles(ref: { stageId: string } | { pluginId: string }): { name: string; files: ToolAuditFile[] } {
    const folder =
      'stageId' in ref ? this.stagedFor(ref.stageId).folder : readPluginFolder(this.record(ref.pluginId).root)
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
    if (!staged || staged.expires < Date.now()) throw new Error('This review expired. Open the plugin again.')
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
   * Saves every part of a reviewed plugin, its skills' scripts included since the skills call them; Ramu never runs
   * them itself. An update keeps the projects and agents the plugin already has.
   */
  async confirm(
    stageId: string,
    options: {
      scope: PluginScope
      /** The agents it is for; every agent when left out. */
      providers?: AgentProvider[]
      development?: boolean
      /** A Development plugin the person asked an agent to make: its abilities are offered to Auto at once. */
      offerAbilities?: boolean
    },
  ): Promise<InstalledPlugin> {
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
    const record: PluginRecord = {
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
      ...(old?.publish ? { publish: old.publish } : {}),
      ...(old?.publishFailure ? { publishFailure: old.publishFailure } : {}),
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
    this.save({ ...state, plugins: [...state.plugins.filter((plugin) => plugin.id !== id), record] })
    if (old && old.root !== root && old.source.kind !== 'development')
      rmSync(old.root, { recursive: true, force: true })
    this.staged.delete(stageId)
    if (!development) await staged.cleanup()
    if (development) this.watch(record)
    await this.refillSecrets(record)
    // A Development plugin's abilities are not offered to Auto until it is installed normally, unless the person asked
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
    if (this.host.preferences) mapPluginAbilities(this.host.preferences, tools, removed)
  }

  private projectIdOf(scope: PluginScope) {
    return scope.kind === 'project' ? scope.projectId : null
  }

  /** Writes the plugin's parts, replacing the previous version's in place so their ids (and approvals) carry over. */
  private async apply(record: PluginRecord, folder: PluginFolder, old: PluginRecord | null) {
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
    // A server the person added by hand at the same address becomes the plugin's, instead of a second copy beside it.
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
        name: `${record.name} plugin`,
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

  private transport(server: PluginMcpServer, root: string): McpConnectorConnection['transport'] {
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
   * Puts the plugin's environment and headers on its MCP servers: plain values from `.mcp.json`, `${VAR}` filled from
   * the saved credentials, and every slot's value under its own variable. A server whose credential is missing waits.
   */
  private async refillSecrets(record: PluginRecord, identity: string | null = null) {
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

  private saved(pluginId: string, slotId: string, identity: string | null = null) {
    const suffix = identity ? `@${identity}` : ''
    return new SavedCredential<PluginSecret>(
      {
        key: `plugin-credential:${pluginId}:${slotId}${suffix}`,
        connectionId: `plugin-${pluginId}-${slotId}${suffix}`,
        shown: 'account',
      },
      (key, fallback) => this.host.getState(key, fallback),
      (key, value) => this.host.setState(key, value),
      this.credentials,
    )
  }

  private slot(record: PluginRecord, slotId: string): PluginCredential {
    const slot = record.extension.credentials.find((entry) => entry.id === slotId)
    if (!slot) throw new Error('That plugin has no such credential.')
    return slot
  }

  /** The saved value for a slot of the installed plugin named `name`, for a Ramu feature built on that service. */
  async credentialOf(name: string, slotId: string): Promise<PluginSecret | null> {
    const plugin = this.state().plugins.find((entry) => entry.name === name && entry.enabled)
    return plugin && plugin.extension.credentials.some((slot) => slot.id === slotId)
      ? this.secret(plugin.id, slotId)
      : null
  }

  /** Whether a slot of the installed plugin named `name` has a value saved, without reading it. */
  hasCredential(name: string, slotId: string): boolean {
    const plugin = this.state().plugins.find((entry) => entry.name === name && entry.enabled)
    return !!plugin?.credentials[slotId]?.account
  }

  /**
   * The value a project uses: its identity's own when the slot was split for it, otherwise the one for every identity.
   * An identity is never given another identity's value.
   */
  async secret(pluginId: string, slotId: string, projectId?: string | null): Promise<PluginSecret | null> {
    const identity = projectId === undefined ? null : (this.host.identityOf?.(projectId) ?? null)
    const own = identity && this.record(pluginId).credentials[slotId]?.identities?.[identity] ? identity : null
    return this.secretFor(pluginId, slotId, own)
  }

  /** The saved value for a slot (one identity's, or the shared one), renewing a sign-in that is about to expire. */
  private async secretFor(pluginId: string, slotId: string, identity: string | null): Promise<PluginSecret | null> {
    const record = this.record(pluginId)
    const slot = this.slot(record, slotId)
    const saved = this.saved(pluginId, slotId, identity)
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
    pluginId: string,
    slotId: string,
    input: { token: string; fields: Record<string, string> },
    /** Keep it for one identity, splitting the slot: that identity's projects use it, the others the shared one. */
    identity: string | null = null,
  ) {
    const record = this.record(pluginId)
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
        ? await TRACKERS[record.name].check({ token, fields }, this.fetcher).catch((error: unknown) => {
            throw error instanceof KeyRefused
              ? new Error(`${error.service} did not accept this key. Check it, or make a new one, and paste it again.`)
              : error
          })
        : await this.check(slot, { token, fields })
    await this.saved(pluginId, slotId, identity).save({ token, fields, account })
    const current = this.record(pluginId).credentials[slotId]
    this.mark(
      pluginId,
      slotId,
      identity
        ? {
            account: current?.account ?? null,
            failed: current?.failed ?? null,
            identities: { ...(current?.identities ?? {}), [identity]: account },
          }
        : { account, failed: null, ...(current?.identities ? { identities: current.identities } : {}) },
    )
    await this.refillSecrets(this.record(pluginId), identity)
    return this.view(this.record(pluginId))
  }

  private checkFields(slot: PluginCredential, input: Record<string, string>): Record<string, string> {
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
    slot: PluginCredential,
    values: { token: string; fields: Record<string, string> },
  ): Promise<string> {
    if (!slot.check) return slot.label
    const response = await this.request(slot, slot.check.request, values, {})
    const identity = slot.check.identity ? readPath(response, slot.check.identity) : null
    return typeof identity === 'string' && identity ? identity.slice(0, 200) : slot.label
  }

  private mark(pluginId: string, slotId: string, value: PluginRecord['credentials'][string]) {
    const state = this.state()
    this.save({
      ...state,
      plugins: state.plugins.map((plugin) =>
        plugin.id === pluginId ? { ...plugin, credentials: { ...plugin.credentials, [slotId]: value } } : plugin,
      ),
    })
  }

  async removeCredential(pluginId: string, slotId: string, identity: string | null = null) {
    const record = this.record(pluginId)
    this.slot(record, slotId)
    if (identity) {
      await this.saved(pluginId, slotId, identity).remove()
      const current = record.credentials[slotId]
      const { [identity]: _gone, ...others } = current?.identities ?? {}
      this.mark(pluginId, slotId, {
        account: current?.account ?? null,
        failed: current?.failed ?? null,
        identities: others,
      })
      return this.view(this.record(pluginId))
    }
    await this.saved(pluginId, slotId).remove()
    const { [slotId]: removed, ...rest } = record.credentials
    // Values kept for single identities stay; only the shared one goes.
    if (removed?.identities && Object.keys(removed.identities).length)
      rest[slotId] = { account: null, failed: null, identities: removed.identities }
    const state = this.state()
    this.save({
      ...state,
      plugins: state.plugins.map((plugin) => (plugin.id === pluginId ? { ...plugin, credentials: rest } : plugin)),
    })
    return this.view(this.record(pluginId))
  }

  /**
   * One HTTPS request with a slot's value, to the origin the slot or manifest names, bounded in size and time. The
   * value is sent only in the headers or body the template asks for, never logged, and replaced in any error text.
   */
  async request(
    slot: PluginCredential,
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
          ? `${slot.label} was refused (${response.status}). Check it in Settings → Work and tools → Plugins.`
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
    pluginId: string,
    slotId: string,
    input: { clientId: string; clientSecret?: string; sandbox: boolean; redirectUri: string },
  ) {
    const record = this.record(pluginId)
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
      pluginId,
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
      pluginId: string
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
    const record = this.record(pending.pluginId)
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
    slot: PluginCredential,
    tokens: Record<string, unknown>,
    context: { clientId: string; clientSecret?: string; sandbox: boolean; previous?: PluginSecret },
  ): PluginSecret {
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

  private async renew(slot: PluginCredential, value: PluginSecret): Promise<PluginSecret> {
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

  /** Checks each Git plugin's source for a newer commit, at most once a day per plugin unless forced. */
  async checkUpdates(force = false) {
    for (const plugin of this.state().plugins) {
      if (plugin.source.kind !== 'git') continue
      if (!force && plugin.update && Date.now() - plugin.update.checkedAt < UPDATE_EVERY_MS) continue
      try {
        const listing = plugin.source.index
          ? await this.listing(plugin.source.index, plugin.listedAs ?? plugin.name).catch(() => null)
          : null
        const commit =
          listing?.sha ?? (await latestCommit(listing?.url ?? plugin.source.location, plugin.ref ?? undefined))
        if (commit === plugin.source.commit) {
          this.setUpdate(plugin.id, null)
          continue
        }
        const review = await this.stage({
          source: plugin.source.index ? (plugin.listedAs ?? plugin.name) : plugin.source.location,
          index: plugin.source.index ?? undefined,
          ref: commit,
          path: plugin.source.path,
          replaces: plugin.id,
        })
        this.setUpdate(plugin.id, {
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

  private setUpdate(id: string, update: PluginUpdate | null) {
    const state = this.state()
    this.save({
      ...state,
      plugins: state.plugins.map((plugin) => (plugin.id === id ? { ...plugin, update } : plugin)),
    })
  }

  /** A review of the update the daily check found: the same review as an install, naming what changed. */
  updateReview(id: string, commit?: string) {
    const plugin = this.record(id)
    if (plugin.source.kind !== 'git') throw new Error('Only plugins installed from Git update.')
    return this.stage({
      source: plugin.source.index ? plugin.name : plugin.source.location,
      index: plugin.source.index ?? undefined,
      ref: plugin.update?.commit ?? plugin.ref ?? undefined,
      path: plugin.source.path,
      replaces: plugin.id,
      ...(commit ? { commit } : {}),
    })
  }

  private async removeParts(record: PluginRecord, keep: PluginRecord | null) {
    const kept = (list: string[], value: string) => keep && list.includes(value)
    for (const id of record.parts.skills) if (!kept(keep?.parts.skills ?? [], id)) this.host.skills.remove(id)
    for (const id of Object.values(record.parts.mcp))
      if (!kept(Object.values(keep?.parts.mcp ?? {}), id))
        await Promise.resolve(this.host.mcp.remove(id)).catch(() => {})
    if (record.parts.rule && record.parts.rule !== keep?.parts.rule) this.host.rules.remove(record.parts.rule)
  }

  /** Takes out every skill, server, rule and credential the plugin added. */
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
    this.save({ ...state, plugins: state.plugins.filter((plugin) => plugin.id !== id) })
  }

  /**
   * Moves an installed plugin to other projects or agents: its parts are written again from its installed folder, in
   * place, so its MCP servers keep their tool choices and its keys stay.
   */
  async setUse(id: string, use: { scope: PluginScope; providers: AgentProvider[] }) {
    const old = this.record(id)
    const scope = use.scope
    if (scope.kind === 'project' && !this.host.projects().some((project) => project.id === scope.projectId))
      throw new Error('Choose a project on this host.')
    const { providers: _previous, ...rest } = old
    const providers = chosenProviders(use.providers)
    const record: PluginRecord = {
      ...rest,
      scope,
      ...(providers ? { providers } : {}),
      updatedAt: Date.now(),
      parts: { skills: [], mcp: {}, rule: null },
    }
    await this.apply(record, readPluginFolder(old.root), old)
    const state = this.state()
    this.save({ ...state, plugins: state.plugins.map((plugin) => (plugin.id === id ? record : plugin)) })
    return this.view(record)
  }

  /** Turns one MCP server of a plugin on or off, keeping its definition, so its approvals carry over. */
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
      plugins: state.plugins.map((plugin) => (plugin.id === id ? { ...plugin, enabled } : plugin)),
    })
    return this.view(this.record(id))
  }

  /**
   * Turns one product of a built-in suite on or off. Off disables its server, so threads lose its tools at their next
   * step while the suite's other products keep working on the same sign-in.
   */
  setPart(id: string, server: string, on: boolean): InstalledPlugin {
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
      plugins: state.plugins.map((plugin) => (plugin.id === id ? { ...plugin, partsOff } : plugin)),
    })
    return this.view(this.record(id))
  }

  /**
   * An MCP client for a connection that is a part of a built-in suite, served inside the host with the suite's sign-in
   * (the project's identity's own when it has one); null for every other connection.
   */
  async suiteClient(connection: McpConnectorConnection, projectId: string | null): Promise<Client | null> {
    const id = connection.split?.base ?? connection.id
    for (const record of this.state().plugins) {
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
   * mail, upcoming meetings) that start routines without a model. `source` names the plugin and part.
   */
  async suiteParts(
    servers: string[],
    projectId: string | null,
  ): Promise<{ source: string; part: SuitePart; api: SuiteApi }[]> {
    const found: { source: string; part: SuitePart; api: SuiteApi }[] = []
    for (const record of this.state().plugins) {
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

  private suiteRecordApi(record: PluginRecord, suite: Suite, projectId: string | null): SuiteApi {
    const slot = suiteSlot(suite)
    const token = async () => {
      const secret = await this.secret(record.id, slot, projectId)
      if (!secret) throw new Error(`Sign in to ${suite.label} in Settings → Work and tools → Connectors first.`)
      return secret.token
    }
    return suiteApi(suite, token, this.fetcher)
  }

  // ---- Built in ----

  private builtIn(name: BuiltInConnector): PluginRecord | undefined {
    return this.state().plugins.find((plugin) => plugin.source.kind === 'built-in' && plugin.name === name)
  }

  /**
   * Adds one of Ramu's built-in connectors, which ship in Ramu and need no review: its folder is written from Ramu's own
   * manifest and installed for every project and agent, waiting for its sign-in. Adding it again returns the same one.
   */
  async addBuiltIn(name: BuiltInConnector): Promise<InstalledPlugin> {
    const existing = this.builtIn(name)
    if (existing) return this.view(existing)
    if (this.state().plugins.some((plugin) => plugin.name === name))
      throw new Error(
        `A plugin named ${name} is already added. Remove it to use Ramu’s built-in ${builtInLabel(name)}.`,
      )
    const id = randomUUID()
    const root = writeBuiltInFolder(join(this.host.dir, 'installed', id, 'built-in'), name)
    const folder = readPluginFolder(root)
    const now = Date.now()
    const record: PluginRecord = {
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
    this.save({ ...state, plugins: [...state.plugins, record] })
    return this.view(record)
  }

  /**
   * Writes each added built-in connector again from the manifest this version of Ramu ships, in place, so a changed
   * server address reaches it while its key, sign-in and tool choices stay.
   */
  private async refreshBuiltIns() {
    for (const old of this.state().plugins) {
      if (old.source.kind !== 'built-in' || !isBuiltInConnector(old.name)) continue
      const folder = readPluginFolder(writeBuiltInFolder(old.root, old.name))
      if (JSON.stringify(folder.fingerprint) === JSON.stringify(old.fingerprint)) continue
      const record: PluginRecord = {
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
      this.save({ ...state, plugins: state.plugins.map((entry) => (entry.id === old.id ? record : entry)) })
      await this.refillSecrets(record)
    }
  }

  /** Ramu's built-in connectors as listings, beside the indexes' plugins. */
  private builtInListings(): PluginListing[] {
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
      kinds: ['sign-in', 'tools'],
      runsCode: false,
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

  /**
   * Whether a pull request can be linked on a tracker's issues here: a built-in tracker signed in, or a plugin's issue
   * source (`connector:<id>`) that declares a link request and has its credential saved.
   */
  issueLinkReady(tracker: string): boolean {
    if (isBuiltInTracker(tracker)) return this.trackerReady(tracker)
    const found = this.dataSource(tracker.replace(/^connector:/, ''))
    return !!found?.source.issues?.link && !!found.plugin.credentials[found.slot.id]?.account
  }

  /** Links a pull request on a tracker's issue: a built-in tracker's with its saved key, a plugin's with its link request. */
  async linkPullRequest(tracker: string, issue: { key: string; url: string }, pr: { url: string; title: string }) {
    if (isBuiltInTracker(tracker)) {
      const key = await this.trackerKey(tracker)
      if (!key) throw new Error(`${TRACKERS[tracker].label} is not signed in on this host.`)
      return TRACKERS[tracker].linkPullRequest(key, this.fetcher, issue.key, pr)
    }
    const found = this.dataSource(tracker.replace(/^connector:/, ''))
    const link = found?.source.issues?.link
    if (!found || !link) throw new Error(`No added plugin links pull requests on ${tracker} issues.`)
    const secret = await this.secret(found.plugin.id, found.slot.id, null)
    if (!secret) throw new Error(`${found.slot.label} for ${found.plugin.name} is not saved on this host.`)
    await this.request(found.slot, link, secret, {
      issueKey: issue.key,
      issueUrl: issue.url,
      pullRequestUrl: pr.url,
      pullRequestTitle: pr.title,
    })
  }

  // ---- Development ----

  /** Installs a folder as a Development plugin, reloaded whenever one of its files changes. */
  async dev(folder: string): Promise<InstalledPlugin> {
    const root = resolve(folder)
    const existing = this.state().plugins.find((plugin) => plugin.source.kind === 'development' && plugin.root === root)
    if (existing?.publish) this.noteFolder(existing)
    const review = await this.stage({ source: root, ...(existing ? { replaces: existing.id } : {}) })
    return this.confirm(review.stageId, { scope: existing?.scope ?? { kind: 'all' }, development: true })
  }

  // ---- Publishing ----

  /** Each published Development plugin's folder digest as last read, to tell when it changed since its publish. */
  private digests = new Map<string, string>()
  private publishing = new Set<string>()

  private noteFolder(record: PluginRecord) {
    try {
      this.digests.set(record.id, folderDigest(record.root))
    } catch {
      // A folder that is gone or unreadable keeps its last digest; its card says why when it reloads.
    }
  }

  private publishTools(): PublishTools {
    return { git, gh, exec: execTool, ...this.host.publishing }
  }

  private publication(record: PluginRecord): PluginPublication | null {
    const published = record.publish
    if (!published) return null
    const entry = this.listings.get(DEFAULT_PLUGIN_INDEX)?.entries.find((candidate) => candidate.name === record.name)
    const source = entry ? resolveIndexSource(entry.source, { url: DEFAULT_PLUGIN_INDEX }) : null
    const ours =
      !!source &&
      source.url.replace(/\.git$/, '').toLowerCase() === `https://github.com/${published.repo}`.toLowerCase()
    const listed = ours && source?.sha === published.commit
    const digest = this.digests.get(record.id)
    return {
      account: published.account,
      repo: published.repo,
      commit: published.commit,
      publishedAt: published.at,
      pullRequest: published.pullRequest,
      signedWith: published.signedWith,
      listed,
      changed: !!digest && digest !== published.digest,
      installLink: ours
        ? pluginInstallLink(record.name, DEFAULT_PLUGIN_INDEX)
        : pluginInstallLink(`https://github.com/${published.repo}`),
    }
  }

  private setPublish(id: string, change: Pick<PluginRecord, 'publish' | 'publishFailure'>) {
    const state = this.state()
    this.save({
      ...state,
      plugins: state.plugins.map((plugin) => {
        if (plugin.id !== id) return plugin
        const { publish: _publish, publishFailure: _failure, ...rest } = plugin
        return {
          ...rest,
          ...((change.publish ?? plugin.publish) ? { publish: change.publish ?? plugin.publish } : {}),
          ...(change.publishFailure ? { publishFailure: change.publishFailure } : {}),
        }
      }),
    })
  }

  private development(id: string): PluginRecord {
    const record = this.record(id)
    if (record.source.kind !== 'development') throw new Error('Only a Development plugin is published from its folder.')
    return record
  }

  /**
   * What **Publish** would do, before the person is asked: the problems `ramu plugin check` finds (servers started),
   * and the GitHub account the repository goes to, or why there is none.
   */
  async publishCheck(id: string): Promise<PluginPublishCheck> {
    const record = this.development(id)
    const report = await checkPlugin(record.root)
    let account: string | null = null
    let failure: PluginPublishFailure | null = null
    try {
      account = await githubAccount(this.publishTools(), record.root)
    } catch (error) {
      if (!(error instanceof PublishError)) throw error
      failure = error.failure
    }
    return { problems: report.problems, account, failure, update: !!record.publish }
  }

  /**
   * Publishes a Development plugin to Ramu's index once the person agreed: a public repository on their GitHub
   * account, a signed commit pushed to it, and a pull request adding or updating its entry. A stop the person can act
   * on is kept on the card instead of thrown, and trying again continues from where it stopped.
   */
  async publish(id: string, options: { repoName?: string } = {}): Promise<InstalledPlugin> {
    const record = this.development(id)
    if (this.publishing.has(id)) throw new Error(`${record.name} is already being published.`)
    this.publishing.add(id)
    try {
      const report = await checkPlugin(record.root, { startServers: false })
      if (report.problems.length)
        throw new PublishError({
          kind: 'problems',
          message: `Fix ${report.problems.length === 1 ? 'one problem' : `${report.problems.length} problems`} first: ${report.problems
            .slice(0, 3)
            .map((problem) => `${problem.file}: ${problem.message}`)
            .join('; ')}`,
        })
      const published = await publishFolder({
        root: record.root,
        name: record.name,
        contents: record.contents,
        extension: record.extension,
        previous: record.publish ?? null,
        ...(options.repoName ? { repoName: options.repoName } : {}),
        keysDir: this.host.keysDir ?? join(this.host.dir, 'credentials'),
        tools: this.publishTools(),
        pushed: (pushed) => this.setPublish(id, { publish: pushed }),
      })
      this.setPublish(id, { publish: published })
    } catch (error) {
      const failure: PluginPublishFailure =
        error instanceof PublishError
          ? error.failure
          : { kind: 'other', message: `Publishing stopped: ${(error as Error).message.slice(0, 300)}` }
      this.setPublish(id, { publishFailure: failure })
    } finally {
      this.publishing.delete(id)
    }
    const after = this.record(id)
    this.noteFolder(after)
    return this.view(after)
  }

  /**
   * Makes a theme the person kept into a theme-only plugin in `~/Ramu Plugins/<name>` and installs it as a Development
   * plugin, so it can be published like any other. Publishing the same theme again rewrites the folder it was made in.
   */
  async fromTheme(bytes: Uint8Array): Promise<InstalledPlugin> {
    const read = await importThemeBytes(bytes)
    if (!read.ok) throw new Error(read.error)
    const drafts = this.host.drafts ?? draftPluginsFolder()
    const made = this.state().plugins.find(
      (plugin) =>
        plugin.source.kind === 'development' &&
        dirname(plugin.root) === resolve(drafts) &&
        (plugin.contents.themes ?? []).some((theme) => theme.id === read.theme.id),
    )
    let folder = made?.root
    let name = made?.name ?? themePluginName(read.theme.name)
    if (!folder) {
      const base = name
      const taken = new Set(this.state().plugins.map((plugin) => plugin.name))
      // A folder made for this theme before, whose plugin was removed since, is the same plugin and its repository.
      const ours = (candidate: string) =>
        existsSync(join(drafts, candidate, 'themes', `${read.theme.id}${THEME_FILE_EXTENSION}`))
      for (let n = 2; !ours(name) && (existsSync(join(drafts, name)) || taken.has(name)); n++)
        name = `${base}-${n}`.slice(0, 64)
      folder = join(drafts, name)
    }
    mkdirSync(folder, { recursive: true })
    await writeThemePlugin(folder, name, bytes)
    return this.dev(folder)
  }

  /** Watches every Development plugin again after a restart. */
  start() {
    for (const plugin of this.state().plugins)
      if (plugin.source.kind === 'development') {
        this.watch(plugin)
        if (plugin.publish) this.noteFolder(plugin)
      }
    this.settleCommands()
    void this.refreshBuiltIns().catch(() => {})
    void this.checkUpdates().catch(() => {})
    const timer = setInterval(() => void this.checkUpdates().catch(() => {}), 60 * 60_000)
    timer.unref?.()
  }

  /**
   * The plugin one pairs with: a Ramu plugin's companion in Claude's directory or the marketplace it names, or for a
   * plugin there, the Ramu plugin that names it (read from Ramu's index as last fetched).
   */
  /** Every name an installed plugin goes by: its manifest's, and the index entry's it was installed from. */
  private installedNames() {
    return new Set(
      this.state().plugins.flatMap((plugin) => [plugin.name, ...(plugin.listedAs ? [plugin.listedAs] : [])]),
    )
  }

  private companionOf(name: string, declared: string | undefined, from?: { name: string; index: string }) {
    const installed = this.installedNames()
    if (from) return { index: from.index, name: from.name, installed: installed.has(from.name) }
    if (declared) return { index: CLAUDE_PLUGIN_INDEX, name: declared, installed: installed.has(declared) }
    const ramu = this.listings
      .get(DEFAULT_PLUGIN_INDEX)
      ?.entries.find((entry) => entry.extensions?.[RAMU_EXTENSION]?.companion === name)
    return ramu ? { index: DEFAULT_PLUGIN_INDEX, name: ramu.name, installed: installed.has(ramu.name) } : null
  }

  /** Hand-added MCP servers at the same address as one of these, which installing them would duplicate. */
  private replacedServers(servers: Record<string, PluginMcpServer>) {
    const owned = new Set(this.state().plugins.flatMap((plugin) => Object.values(plugin.parts.mcp)))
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
    const owned = new Set(this.state().plugins.flatMap((plugin) => Object.values(plugin.parts.mcp)))
    for (const connection of this.host.mcp.connections()) {
      if (!owned.has(connection.id) || connection.transport.type !== 'stdio') continue
      const lasting = lastingPath(connection.transport.command)
      if (lasting === connection.transport.command) continue
      const { id, hostId: _hostId, revision: _revision, ...definition } = connection
      this.host.mcp.save({ ...definition, transport: { ...connection.transport, command: lasting } }, id)
    }
  }

  private watch(record: PluginRecord) {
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
      // Recursive watching is unavailable on this platform; `ramu plugin dev` again reloads it.
    }
  }

  close() {
    for (const watcher of this.watchers.values()) watcher.close()
    this.watchers.clear()
  }

  // ---- What the agent and dashboards use ----

  /** Installed, enabled plugins that apply to a project. */
  forProject(projectId: string | null) {
    return this.state().plugins.filter(
      (plugin) =>
        plugin.enabled &&
        (plugin.scope.kind === 'all' || (plugin.scope.kind === 'project' && plugin.scope.projectId === projectId)) &&
        (this.host.identityAllows?.(plugin.id, projectId) ?? true),
    )
  }

  /**
   * The CLIs of plugins that apply to a project, with the slot that signs each in. A plugin with no credential slot
   * runs a local tool (a game engine) that has nothing to sign in.
   */
  clis(projectId: string | null) {
    return this.forProject(projectId).flatMap((plugin) => {
      const cli = plugin.extension.cli
      const slot = plugin.extension.credentials.find(
        (entry) => entry.id === (cli?.credential ?? plugin.extension.credentials[0]?.id),
      )
      return cli
        ? [
            {
              plugin: plugin.name,
              pluginId: plugin.id,
              development: plugin.source.kind === 'development',
              cli,
              ...(slot ? { slot } : {}),
            },
          ]
        : []
    })
  }

  /** The data source a dashboard names, with its plugin and slot. */
  dataSource(id: string) {
    for (const plugin of this.state().plugins) {
      if (!plugin.enabled) continue
      const source = plugin.extension.dataSources.find((entry) => entry.id === id)
      if (source) return { plugin, source, slot: this.slot(plugin, source.credential) }
    }
    return null
  }

  /**
   * Runs a data source's query with its plugin's saved credential: the fields are checked against what the source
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
      throw new Error(`No added plugin provides ${id}. Add its plugin in Settings → Work and tools → Plugins.`)
    const checked = checkQuery(found.source.query, input)
    if (!checked.ok) throw new Error(`${found.source.label}: ${checked.error}`)
    const secret = await this.secret(found.plugin.id, found.slot.id, projectId ?? null)
    if (!secret)
      throw new Error(
        `${found.slot.label} for ${found.plugin.name} is not saved on this host. Add it in Settings → Work and tools → Plugins.`,
      )
    const response = await this.request(found.slot, found.source.request, secret, checked.query)
    return dataSourceRows(response, found.source.rows, columns, limit, checked.query)
  }

  /**
   * Where Work → Issues reads issues from plugins: each signed-in built-in tracker (Jira, Linear), and enabled
   * plugins' data sources that list issues.
   */
  issueSources(): { id: string; label: string; plugin: string; tracker?: BuiltInTracker }[] {
    return [
      // A data source's id has no colon, so a built-in tracker's never clashes with one.
      ...BUILT_IN_TRACKERS.filter((name) => this.trackerReady(name)).map((name) => ({
        id: `built-in:${name}`,
        label: TRACKERS[name].label,
        plugin: name,
        tracker: name,
      })),
      ...this.state().plugins.flatMap((plugin) =>
        plugin.enabled
          ? plugin.extension.dataSources.flatMap((source) =>
              source.issues ? [{ id: source.id, label: source.label, plugin: plugin.name }] : [],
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
   * The issues an issue data source lists, at most `limit`, read with its query's defaults and the plugin's saved
   * credential. Rows missing a key, title or web address are skipped.
   */
  async issues(id: string, limit: number): Promise<ConnectorIssueRow[]> {
    const fields = this.dataSource(id)?.source.issues
    if (!fields) throw new Error(`No added plugin lists issues as ${id}.`)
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
    return this.state().plugins.flatMap((plugin) =>
      plugin.enabled
        ? plugin.extension.dataSources.map((source) => ({
            id: source.id,
            label: source.label,
            plugin: plugin.name,
          }))
        : [],
    )
  }

  /** The themes enabled plugins add, read from their folders so a removed or disabled plugin's themes are gone. */
  async themes(): Promise<PluginTheme[]> {
    const found: PluginTheme[] = []
    for (const plugin of this.state().plugins) {
      if (!plugin.enabled || plugin.source.kind === 'built-in') continue
      for (const part of plugin.contents.themes ?? []) {
        const loaded = await loadPluginTheme(plugin.root, plugin.name, part.file).catch(() => null)
        if (loaded) found.push({ pluginId: plugin.id, plugin: plugin.name, ...loaded })
      }
    }
    return found
  }

  /** The languages enabled plugins add, read from their folders so a removed or disabled plugin's are gone. */
  languages(): PluginLanguage[] {
    return this.state().plugins.flatMap((plugin) =>
      plugin.enabled && plugin.source.kind !== 'built-in'
        ? (plugin.contents.locales ?? []).flatMap((part) => {
            const strings = loadPluginLanguage(plugin.root, part.file)
            return strings ? [{ code: part.code, pluginId: plugin.id, plugin: plugin.name, strings }] : []
          })
        : [],
    )
  }

  /** Ability mappings of installed plugins, as MCP connector connection and tool. */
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

  indexes(): PluginIndexInfo[] {
    const all = [
      { url: DEFAULT_PLUGIN_INDEX, name: 'ramu-plugins', builtIn: true },
      { url: CLAUDE_PLUGIN_INDEX, name: 'claude-plugins-official', builtIn: true },
      ...this.state()
        .indexes.filter((entry) => entry.url !== CLAUDE_PLUGIN_INDEX)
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
    if (url === DEFAULT_PLUGIN_INDEX || url === CLAUDE_PLUGIN_INDEX)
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
      if (url === DEFAULT_PLUGIN_INDEX && this.host.indexKey) {
        if (!(await verifyCommit(fetched.dir, fetched.commit, signingKey(this.host.indexKey))))
          throw new Error('The Ramu index is not signed by Akalstack’s key. Nothing from it was read.')
      }
      const { readFileSync } = await import('node:fs')
      const file = ['.claude-plugin/marketplace.json', 'marketplace.json']
        .map((path) => join(fetched!.dir, path))
        .find((path) => existsSync(path))
      if (!file) throw new Error('This repository has no .claude-plugin/marketplace.json.')
      const parsed = readMarketplace(JSON.parse(readFileSync(file, 'utf8')))
      const folders: Record<string, { kinds: PluginKind[]; runsCode: boolean }> = {}
      for (const plugin of parsed.plugins) {
        const source = resolveIndexSource(plugin.source, { url, pluginRoot: parsed.pluginRoot })
        const folder = resolve(fetched.dir, source.path)
        if (source.url !== url || !(folder + sep).startsWith(resolve(fetched.dir) + sep)) continue
        try {
          const { contents } = readPluginFolder(folder)
          folders[plugin.name] = { kinds: pluginKinds(contents), runsCode: pluginRunsCode(contents) }
        } catch {
          // A folder Ramu cannot read keeps the kinds its entry gives; its review names the problem.
        }
      }
      const entry = {
        folders,
        at: Date.now(),
        entries: parsed.plugins,
        name: parsed.name,
        error: null,
        commit: fetched.commit,
        skipped: parsed.skipped.length,
        ...(parsed.pluginRoot ? { pluginRoot: parsed.pluginRoot } : {}),
      }
      this.listings.set(url, entry)
      // A published plugin's card says once Ramu's index lists it.
      if (url === DEFAULT_PLUGIN_INDEX && this.state().plugins.some((plugin) => plugin.publish)) this.host.changed()
      return entry
    } catch (error) {
      const failed = {
        at: Date.now(),
        entries: cached?.entries ?? [],
        name: cached?.name ?? url,
        error: (error as Error).message.slice(0, 300),
        commit: null,
        ...(cached?.pluginRoot ? { pluginRoot: cached.pluginRoot } : {}),
        ...(cached?.folders ? { folders: cached.folders } : {}),
      }
      this.listings.set(url, failed)
      if (force) throw error
      return failed
    } finally {
      await fetched?.cleanup()
    }
  }

  /** Every listed plugin across indexes, matching `query` in its name, description or keywords. */
  async browse(query = '', only?: 'built-in'): Promise<PluginListing[]> {
    if (only === 'built-in') return this.builtInListings().filter((listing) => listingMatches(listing, query))
    for (const index of this.indexes()) await this.readIndex(index.url)
    return this.listed(query)
  }

  /** The listings as the indexes were last read, without reading them again; empty until something browses. */
  listed(query = ''): PluginListing[] {
    const installed = this.installedNames()
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const out: PluginListing[] = this.builtInListings().filter((listing) => listingMatches(listing, query))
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
          // Ramu's own only when its index was checked against Akalstack's key; anything else is the community's.
          byRamu: !!ramu?.byRamu && index.url === DEFAULT_PLUGIN_INDEX && !!this.host.indexKey,
          signed:
            !!ramu?.signingKey ||
            (index.url === DEFAULT_PLUGIN_INDEX && !!this.host.indexKey && source.url === index.url),
          stacks: ramu?.stacks ?? [],
          keywords,
          category: entry.category ?? null,
          picture: pluginPicture(source.url),
          installed: installed.has(entry.name),
          alternatives: [],
          companion: (() => {
            const found = this.companionOf(entry.name, ramu?.companion, ramu?.companionFrom)
            return found ? { index: found.index, name: found.name } : null
          })(),
          kinds: read.folders?.[entry.name]?.kinds ?? listedKinds(ramu?.adds),
          runsCode: read.folders?.[entry.name]?.runsCode ?? listedRunsCode(ramu?.adds),
        })
      }
    }
    // One card per plugin name: the first index's listing (Ramu's own before Claude's), the others offered on it.
    const byName = new Map<string, PluginListing>()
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
      pluginRoot: read.pluginRoot,
    })
    // A plugin kept inside the index itself is pinned by the index's own signed commit.
    const inIndex = source.url === indexUrl
    const signing = ramu?.signingKey ?? (inIndex && indexUrl === DEFAULT_PLUGIN_INDEX ? this.host.indexKey : undefined)
    if (indexUrl === DEFAULT_PLUGIN_INDEX && !signing)
      throw new Error(`${name} is listed without a signing key. The Ramu index installs signed plugins only.`)
    return {
      entry,
      url: source.url,
      path: source.path,
      ref: source.ref,
      sha: source.sha ?? (inIndex ? (read.commit ?? undefined) : undefined),
      signingKey: signing ?? null,
      byRamu: !!ramu?.byRamu && indexUrl === DEFAULT_PLUGIN_INDEX && !!this.host.indexKey,
    }
  }
}
