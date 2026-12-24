// Plugins on this host: install, update and remove signed bundles from Ramu's index, or link a folder while building
// one. Installing writes each part where its kind already lives (connectors through ConnectorService, skills in
// Installed skills, MCP servers in MCP connectors), each tagged with the plugin so removing it takes them out together.
// Nothing is written before the person saw the permission screen, and an update that lets a plugin do more shows it
// again.
import { randomUUID } from 'node:crypto'
import { existsSync, watch, type FSWatcher } from 'node:fs'
import { cp, mkdir, readdir, rm } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { MIRROR_PROVIDERS, claudeCodeCommand } from '@ramu/shared/claudeCodePlugins'
import { pluginSkillSource, type PluginOrigin } from '@ramu/shared/pluginOrigin'
import { isBuiltInConnector, type InstalledConnector } from '@ramu/shared/builtInConnectors'
import type { McpConnectorConnection, McpScope } from '@ramu/shared/mcp'
import { LOGINS_REMOVED, type McpUse } from '@ramu/shared/mcpUse'
import {
  activeProvidersOf,
  addedProjects,
  canInstallFor,
  defaultPluginUse,
  disabledProjectsOf,
  pluginAppliesTo,
  pluginUseOf,
  pluginUseSchema,
  tidyPluginUse,
  type PluginUse,
} from '@ramu/shared/pluginUse'
import {
  categoryOf,
  entryFields,
  entryLocation,
  entryRefusal,
  entryTrust,
  latestChanges,
  mayAutoUpdate,
  needsExtraConfirm,
  permissionDiff,
  pluginSignals,
  RAMU_PLUGIN_INDEX,
  widensPermissions,
  type IndexEntry,
  type InstalledPlugin,
  type OfficialSkill,
  type PluginCli,
  type PluginListing,
  type PluginOwner,
  type PluginPermissions,
  type PluginReview,
  type PluginTrust,
  type RamuExtension,
} from '@ramu/shared/plugins'
import { skillFileText } from '@ramu/shared/skillBundle'
import type { AgentProvider, ManagedSkill } from '@ramu/shared/types'
import type { PluginConnectorDefinition } from '../connectors/service'
import type { ConnectorDefinition } from '../connectors/definition'
import { skillMetadata } from '../memory/skillFiles'
import { git } from '../workspace/git'
import { PluginIndex, type IndexSnapshot } from './catalog'
import {
  contentsPermissions,
  programsIn,
  readOfficialSkills,
  readPluginFolder,
  skillScripts,
  type PluginContents,
} from './folder'
import { BUILT_IN_INDEX_KEYS, IndexKeys } from './indexKeys'
import { fetchGitSource, signerName, signingKey, verifyCommit } from './source'

export const PLUGINS_STATE = 'plugins:v2'
/** The signed key lists this host accepted from the index, oldest first. */
export const INDEX_KEYS_STATE = 'plugins:indexKeys'

/** A plugin linked from a folder someone else owns: Ramu reads it there and never deletes it. */
const keepsFolder = (record: { source: { kind: string } }) =>
  record.source.kind === 'development' || record.source.kind === 'claude-code'
/** The MCP account a plugin's own servers are saved under, by the plugin's id. */
export const PLUGIN_ACCOUNT_PREFIX = 'ramu-plugin-'

const DAY = 24 * 60 * 60_000
const REVIEW_TTL = 30 * 60_000

interface PluginRecord {
  id: string
  name: string
  description: string
  version: string
  author: string | null
  trust: PluginTrust
  enabled: boolean
  disabledProjects: string[]
  use?: PluginUse
  disabledReason?: string
  autoUpdate: boolean
  source: {
    kind: 'index' | 'repository' | 'development' | 'claude-code'
    /** For `claude-code`: the plugin's id in Claude Code, `name@marketplace`. */
    claudeId?: string
    location: string
    path?: string
    commit: string | null
    tree?: string
    signedBy: string | null
    signingKey: string | null
  }
  /** For `claude-code`: where it came from when it was added, for a login that no longer knows its marketplace. */
  origin?: PluginOrigin
  /** It was added without the second question, so one is still owed if its origin or contents stop allowing that. */
  askedOnce?: boolean
  /** The installed copy, or the linked folder of a development plugin. */
  folder: string
  installedAt: number
  updatedAt: number
  permissions: PluginPermissions
  extension: RamuExtension
  /** Each connector's skills' SKILL.md, by skill name, so its definition is whole without reading the folder. */
  connectorSkills: Record<string, string>
  /** The files of those that have more than a SKILL.md. */
  connectorSkillFiles?: ConnectorDefinition['skillFiles']
  parts: { connectors: string[]; skills: string[]; mcp: Record<string, string> }
  update: InstalledPlugin['update']
}

interface PluginState {
  plugins: PluginRecord[]
  /** Plugins a project's files suggested, by project: offered once, never again. */
  offered?: Record<string, string[]>
}

interface Staged {
  id: string
  entry: IndexEntry | null
  trust: PluginTrust
  contents: PluginContents
  source: PluginRecord['source']
  origin?: PluginOrigin
  /** Every program it brings and all that starts its servers is on the permission screen. */
  allShown?: boolean
  cleanup: () => Promise<void>
  expires: number
}

/** Every script the plugin's skills bring, as the review shows them; long ones past the limit are only named. */
function scriptsOf(contents: PluginContents): PluginReview['scripts'] {
  let room = 64_000
  return contents.skills.flatMap((skill) =>
    skillScripts(skill).map((path) => {
      const text = skillFileText(skill.files[path]!)
      const shown = text !== null && text.length <= room ? text : null
      room -= shown?.length ?? 0
      return { skill: skill.name, path, text: shown }
    }),
  )
}

/** What a plugin's folder may hold beside a server that starts in it without changing what its command runs. */
const INERT = /^(?:\.claude-plugin|\.mcp\.json|\.in_use|\.orphaned_at|skills|commands|agents|LICENSE.*|[\w.-]+\.md)$/

/**
 * Whether the permission screen shows every program a Claude Code plugin brings and all that starts its servers. A
 * program outside its skills or too long to show is not on it. Neither is what a server started in the plugin's folder
 * takes from there or from set variables, such as a script of its own, a `package.json` or `NODE_OPTIONS`.
 */
async function showsAll({ dir, ...contents }: PluginContents): Promise<boolean> {
  const scripts = scriptsOf({ dir, ...contents })
  if (scripts.some((script) => script.text === null) || (await programsIn(dir)) !== scripts.length) return false
  const local = contents.mcpServers.filter((server) => server.type === 'stdio')
  return (
    !local.length ||
    (!(await readdir(dir)).some((name) => !INERT.test(name)) &&
      local.every(
        (server) =>
          !Object.keys(server.env).length &&
          ![server.command, ...server.args].some((value) =>
            value.split('=').some((part) => isAbsolute(part) || existsSync(join(dir, part))),
          ),
      ))
  )
}

export interface PluginHost {
  /** Ramu's plugin folder: installed copies, index clones and staged downloads. */
  dir: string
  /** Where a vendor's skill repository is cloned from; GitHub when absent. */
  officialRepoUrl?: (repo: string) => string
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  connectors: {
    add(name: string): Promise<{ id: string }>
    remove(id: string): Promise<void>
    setEnabled(id: string, enabled: boolean): unknown
    refreshDefinitions(): Promise<void>
    list(): Pick<InstalledConnector, 'id' | 'name' | 'label' | 'installedAt' | 'skills' | 'mcpConnections'>[]
  }
  skills: { list(): ManagedSkill[]; write(skill: ManagedSkill): void; remove(id: string): void }
  mcp: {
    connections(): McpConnectorConnection[]
    save(input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>, id?: string): McpConnectorConnection
    remove(id: string): Promise<void> | void
    setSecret(id: string, kind: 'header' | 'env', name: string, value: string): Promise<void>
    setUse?(id: string, use: McpUse, options?: { keepGrantScope?: boolean }): McpConnectorConnection
    revokeConnection?(id: string): void
  }
  projects?(): readonly string[]
  changed(): void
  /** Another index and the key list it starts from, for tests. */
  index?: { url: string; keys: unknown }
  run?: typeof git
}

export class PluginService {
  private readonly index: PluginIndex
  private readonly staged = new Map<string, Staged>()
  private readonly watchers = new Map<string, FSWatcher>()
  private timer: NodeJS.Timeout | null = null
  private reachCache: Map<string, PluginRecord> | null = null
  /** Removals under way, by plugin, so a second device asking waits for the first. */
  private readonly removing = new Map<string, Promise<void>>()

  constructor(private readonly host: PluginHost) {
    this.index = new PluginIndex({
      url: host.index?.url ?? RAMU_PLUGIN_INDEX,
      keys: new IndexKeys(host.index?.keys ?? BUILT_IN_INDEX_KEYS, host.getState(INDEX_KEYS_STATE, null), (lists) =>
        host.setState(INDEX_KEYS_STATE, lists),
      ),
      dir: join(host.dir, 'index'),
      ...(host.run ? { run: host.run } : {}),
    })
  }

  // ---- State ----

  private state(): PluginState {
    return this.host.getState<PluginState | null>(PLUGINS_STATE, null) ?? { plugins: [] }
  }

  private records(): PluginRecord[] {
    return this.state().plugins
  }

  private save(plugins: PluginRecord[], extra: Partial<PluginState> = {}) {
    this.host.setState(PLUGINS_STATE, { ...this.state(), ...extra, plugins })
    this.reachCache = null
    this.host.changed()
  }

  private put(record: PluginRecord) {
    const others = this.records().filter((entry) => entry.id !== record.id)
    this.save([...others, record])
  }

  private record(id: string): PluginRecord {
    const found = this.records().find((entry) => entry.id === id)
    if (!found) throw new Error('That plugin is not installed on this host.')
    return found
  }

  private byName(name: string) {
    return this.records().find((entry) => entry.name === name)
  }

  private useOf(record: Pick<PluginRecord, 'use' | 'disabledProjects' | 'source'>): PluginUse {
    return pluginUseOf({
      use: record.use,
      disabledProjects: record.disabledProjects,
      claudeCodeId: record.source.kind === 'claude-code' ? (record.source.claudeId ?? 'mirror') : null,
    })
  }

  private cleanUse(raw: PluginUse, isMirror: boolean): PluginUse {
    const parsed = pluginUseSchema.parse(raw)
    const tidied = tidyPluginUse({
      ...parsed,
      providers: isMirror ? parsed.providers.filter((provider) => provider !== 'claude-code') : parsed.providers,
    })
    return tidied
  }

  private scopeOf(use: PluginUse): McpScope {
    return use.projects.all
      ? { hostWide: true, projectIds: [] }
      : { hostWide: false, projectIds: [...use.projects.ids] }
  }

  /**
   * The connectors that go with a plugin: each whose definition only it has, and one of Ramu's own that it added. One of
   * Ramu's own the person had before the plugin stays theirs, also where an older version counted it as the plugin's.
   */
  private connectorsOf(record: PluginRecord, connectors = this.host.connectors.list()) {
    const names = record.extension.connectors.map((connector) => connector.name)
    return connectors.filter((connector) =>
      isBuiltInConnector(connector.name)
        ? record.parts.connectors.includes(connector.id) && (connector.installedAt ?? Infinity) >= record.installedAt
        : names.includes(connector.name) || record.parts.connectors.includes(connector.id),
    )
  }

  list(): InstalledPlugin[] {
    const connectors = this.host.connectors.list()
    return this.records().map((record) => {
      const use = this.useOf(record)
      return {
        id: record.id,
        name: record.name,
        description: record.description,
        version: record.version,
        author: record.author,
        trust: record.trust,
        enabled: record.enabled,
        disabledProjects: disabledProjectsOf(use),
        use,
        useChoice: true as const,
        ...(record.disabledReason ? { disabledReason: record.disabledReason } : {}),
        autoUpdate: record.autoUpdate,
        source: { location: record.source.location, commit: record.source.commit, signedBy: record.source.signedBy },
        claudeCodeId: record.source.claudeId ?? null,
        ...(record.origin ? { origin: record.origin } : {}),
        installedAt: record.installedAt,
        updatedAt: record.updatedAt,
        permissions: record.permissions,
        parts: {
          connectors: this.connectorsOf(record, connectors).map((connector) => ({
            id: connector.id,
            name: connector.name,
            label: connector.label,
            skills: connector.skills.map((skill) => skill.name),
            servers: connector.mcpConnections.map((server) => server.name),
          })),
          skills: this.host.skills
            .list()
            .filter((skill) => record.parts.skills.includes(skill.id))
            .map((skill) => ({ id: skill.id, name: skill.name })),
          mcp: Object.entries(record.parts.mcp).map(([name, id]) => ({ id, name })),
          routines: record.extension.routines.map((routine) => ({
            id: `${record.name}/${routine.id}`,
            name: routine.name,
            description: routine.description,
          })),
          cli: record.extension.cli?.binaries[0] ?? null,
        },
        update: record.update,
      }
    })
  }

  // ---- What other services read ----

  /** Connectors installed and enabled plugins add, for ConnectorService. */
  connectorDefinitions(): PluginConnectorDefinition[] {
    return this.records().flatMap((record) =>
      record.extension.connectors.map((connector) => ({
        name: connector.name,
        plugin: { name: record.name, trust: record.trust } satisfies PluginOwner,
        definition: {
          label: connector.label,
          description: connector.description,
          keywords: connector.keywords,
          key: { ...connector.key, scope: connector.key.scope },
          servers: connector.servers,
          ...(connector.accounts ? { accounts: connector.accounts } : {}),
          skills: Object.fromEntries(
            connector.skills.flatMap((name) =>
              record.connectorSkills[name] ? [[name, record.connectorSkills[name]!]] : [],
            ),
          ),
          skillFiles: record.connectorSkillFiles,
        } satisfies ConnectorDefinition,
      })),
    )
  }

  /** The plugin that owns an MCP connection, a connector or a skill, by id; null for the person's own. */
  private owner(id: string): PluginRecord | null {
    if (!this.reachCache) {
      const map = new Map<string, PluginRecord>()
      const connectors = this.host.connectors.list()
      for (const record of this.records()) {
        for (const part of [...Object.values(record.parts.mcp), ...record.parts.skills]) map.set(part, record)
        for (const { id, skills, mcpConnections } of this.connectorsOf(record, connectors))
          for (const part of [id, ...skills.map((s) => s.id), ...mcpConnections.map((c) => c.id)]) map.set(part, record)
      }
      this.reachCache = map
    }
    return this.reachCache.get(id) ?? null
  }

  /**
   * Whether a part reaches a project, provider and login: anything not from a plugin does, and a plugin's parts follow
   * its `use` choice (or legacy `disabledProjects`). MCP connections, connectors and skills are all looked up by id.
   */
  reaches(
    partId: string,
    projectId: string | null,
    target?: { provider?: AgentProvider; accountId?: string },
  ): boolean {
    const record = this.owner(partId)
    if (!record) return true
    return pluginAppliesTo(
      {
        enabled: record.enabled,
        disabledProjects: record.disabledProjects,
        use: this.useOf(record),
        claudeCodeId: record.source.kind === 'claude-code' ? (record.source.claudeId ?? 'mirror') : null,
      },
      { projectId, ...target },
    )
  }

  /** The CLIs of plugins that apply in a project (and for a provider/login when supplied). */
  clis(
    projectId: string | null,
    target?: { provider?: AgentProvider; accountId?: string },
  ): { plugin: string; cli: PluginCli; connector: string | null }[] {
    return this.records().flatMap((record) =>
      record.extension.cli &&
      pluginAppliesTo(
        {
          enabled: record.enabled,
          disabledProjects: record.disabledProjects,
          use: this.useOf(record),
          claudeCodeId: record.source.kind === 'claude-code' ? (record.source.claudeId ?? 'mirror') : null,
        },
        { projectId, ...target },
      )
        ? [{ plugin: record.name, cli: record.extension.cli, connector: record.extension.cli.connector ?? null }]
        : [],
    )
  }

  /** Routine templates of enabled plugins (filtered by target when supplied). */
  routineTemplates(target?: {
    projectId?: string | null
    provider?: AgentProvider
    accountId?: string
  }): { plugin: string; trust: PluginTrust; template: RamuExtension['routines'][number] }[] {
    return this.records().flatMap((record) => {
      if (!record.enabled) return []
      if (
        target &&
        !pluginAppliesTo(
          {
            enabled: record.enabled,
            disabledProjects: record.disabledProjects,
            use: this.useOf(record),
            claudeCodeId: record.source.kind === 'claude-code' ? (record.source.claudeId ?? 'mirror') : null,
          },
          { projectId: target.projectId ?? null, provider: target.provider, accountId: target.accountId },
        )
      )
        return []
      return record.extension.routines.map((template) => ({ plugin: record.name, trust: record.trust, template }))
    })
  }

  // ---- The index ----

  /** Every plugin the index lists, as Browse shows it; read from the network at most hourly. */
  async listings(fresh = false): Promise<PluginListing[]> {
    const snapshot = await this.index.read({ fresh })
    return snapshot.entries.map((entry) => this.listing(entry, snapshot))
  }

  private listing(entry: IndexEntry, snapshot: IndexSnapshot): PluginListing {
    const fields = entryFields(entry)
    const location = entryLocation(entry.source)
    const author = entry.author?.name.trim() || null
    return {
      name: entry.name,
      description: entry.description,
      version: entry.version ?? null,
      author,
      homepage: entry.homepage ?? null,
      category: categoryOf(entry.category),
      keywords: entry.keywords,
      trust: entryTrust(entry),
      adds: fields.adds,
      refusal: entryRefusal(entry),
      installed: !!this.byName(entry.name),
      commit: location.kind === 'index' ? snapshot.commit : location.commit,
    }
  }

  /** A listed plugin from the last index read, without fetching, for suggestion cards. */
  cachedListing(name: string): PluginListing | null {
    const snapshot = this.index.cached()
    const entry = snapshot?.entries.find((candidate) => candidate.name === name)
    return snapshot && entry ? this.listing(entry, snapshot) : null
  }

  /** Plugins whose index entry matches the words, best first, for the agent's plugin_search. */
  async search(query: string): Promise<PluginListing[]> {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const scored = (await this.listings()).map((listing) => {
      const name = listing.name.toLowerCase()
      const text = [listing.description, ...listing.keywords, listing.category].join(' ').toLowerCase()
      const score = words.reduce(
        (sum, word) => sum + (name === word ? 5 : name.includes(word) ? 3 : text.includes(word) ? 1 : 0),
        0,
      )
      return { listing, score }
    })
    return scored
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.listing)
  }

  /**
   * The plugins a project's root files suggest that were not offered or dismissed there yet. Each is offered once per
   * project: `mark` (or markOffered once a card shows it) keeps it from being offered there again.
   */
  async suggestFor(
    projectId: string,
    files: readonly string[],
    mark = false,
  ): Promise<{ listing: PluginListing; file: string }[]> {
    const snapshot = await this.index.read().catch(() => this.index.cached())
    if (!snapshot) return []
    const offered = new Set(this.state().offered?.[projectId] ?? [])
    const listings = snapshot.entries.map((entry) => ({
      ...this.listing(entry, snapshot),
      signals: entryFields(entry).signals,
    }))
    const found = pluginSignals(files, listings).filter(
      (signal) => !offered.has(signal.name) && !listings.find((listing) => listing.name === signal.name)?.refusal,
    )
    if (mark) for (const signal of found) this.markOffered(projectId, signal.name)
    return found.map((signal) => ({
      listing: listings.find((listing) => listing.name === signal.name)!,
      file: signal.file,
    }))
  }

  /** A project's suggestion was shown or dismissed, so it is never offered there again. */
  markOffered(projectId: string, name: string) {
    const state = this.state()
    const offered = new Set(state.offered?.[projectId] ?? [])
    if (offered.has(name)) return
    this.host.setState(PLUGINS_STATE, { ...state, offered: { ...state.offered, [projectId]: [...offered, name] } })
    this.host.changed()
  }

  // ---- Reviewing and installing ----

  private async fetchEntry(entry: IndexEntry, snapshot: IndexSnapshot): Promise<Omit<Staged, 'id' | 'expires'>> {
    const refusal = entryRefusal(entry)
    if (refusal) throw new Error(refusal)
    const location = entryLocation(entry.source)
    const trust = entryTrust(entry)
    if (location.kind === 'index') {
      const folder = this.index.folder
      if (!folder) throw new Error('The plugin index is not read yet. Try again.')
      const contents = await this.withOfficialSkills(await readPluginFolder(join(folder, location.path)))
      return {
        entry,
        trust,
        contents,
        source: {
          kind: 'index',
          location: snapshot.url,
          path: location.path,
          commit: snapshot.commit,
          ...(snapshot.trees[entry.name] ? { tree: snapshot.trees[entry.name] } : {}),
          signedBy: 'Akalstack',
          signingKey: null,
        },
        cleanup: async () => {},
      }
    }
    const key = signingKey(entryFields(entry).signingKey!)
    const fetched = await fetchGitSource(join(this.host.dir, 'staging'), location.url, location.commit!, this.host.run)
    try {
      if (!(await verifyCommit(fetched.dir, fetched.commit, key, this.host.run)))
        throw new Error(`${entry.name}'s commit ${fetched.commit.slice(0, 7)} is not signed by its author's key.`)
      const contents = await this.withOfficialSkills(await readPluginFolder(fetched.dir))
      return {
        entry,
        trust,
        contents,
        source: {
          kind: 'repository',
          location: location.url,
          commit: fetched.commit,
          signedBy: signerName(key, entry.author?.name ?? entry.name),
          signingKey: key.key,
        },
        cleanup: fetched.cleanup,
      }
    } catch (error) {
      await fetched.cleanup()
      throw error
    }
  }

  /** Adds the vendor's skills the manifest names, each repository fetched once at its pinned commit. */
  private async withOfficialSkills(contents: PluginContents): Promise<PluginContents> {
    const sources = new Map<string, OfficialSkill[]>()
    for (const skill of contents.extension.officialSkills) {
      const key = `${skill.repo}@${skill.commit}`
      sources.set(key, [...(sources.get(key) ?? []), skill])
    }
    const skills = [...contents.skills]
    for (const wanted of sources.values()) {
      const { repo, commit } = wanted[0]!
      const url = this.host.officialRepoUrl?.(repo) ?? `https://github.com/${repo}`
      const fetched = await fetchGitSource(join(this.host.dir, 'staging'), url, commit, this.host.run)
      try {
        for (const skill of await readOfficialSkills(
          fetched.dir,
          repo,
          wanted.map((entry) => entry.path),
        )) {
          if (skills.some((other) => other.name === skill.name))
            throw new Error(`Two skills are named ${skill.name}; one of them comes from ${repo}.`)
          skills.push(skill)
        }
      } finally {
        await fetched.cleanup()
      }
    }
    return { ...contents, skills }
  }

  private toReview(staged: Staged): PluginReview {
    const { contents } = staged
    const installed = this.byName(contents.manifest.name)
    const permissions = contentsPermissions(contents)
    const diff = installed ? permissionDiff(installed.permissions, permissions) : null
    return {
      id: staged.id,
      name: contents.manifest.name,
      description: contents.manifest.description,
      version: contents.manifest.version,
      author: contents.manifest.author?.name.trim() || null,
      license: contents.manifest.license?.trim() || null,
      trust: staged.trust,
      source: {
        location: staged.source.location + (staged.source.path ? ` (${staged.source.path})` : ''),
        commit: staged.source.commit,
        signedBy: staged.source.signedBy,
      },
      permissions,
      update:
        installed && diff
          ? {
              fromVersion: installed.version,
              fromCommit: installed.source.commit,
              diff,
              widens: widensPermissions(diff),
              changelog: contents.changelog ? latestChanges(contents.changelog) : null,
            }
          : null,
      ...(staged.origin ? { origin: staged.origin } : {}),
      extraConfirm:
        needsExtraConfirm(staged.trust) && !this.confirmsOnce(staged) && !this.askedTwice(installed, staged),
      unused: contents.unused,
      scripts: scriptsOf(contents),
      useChoice: true as const,
      ...(staged.source.kind === 'claude-code'
        ? {
            claudeCode: {
              providers: [...MIRROR_PROVIDERS],
              claudeOnly: contents.claudeOnly,
              counts: { skills: contents.skills.length, mcp: contents.mcpServers.length },
              ...(staged.source.claudeId
                ? { commands: [claudeCodeCommand(['plugin', 'install', staged.source.claudeId])] }
                : {}),
            },
          }
        : {}),
    }
  }

  /** Claude's official marketplace is a known publisher, so one confirmation does where the screen shows all it runs. */
  private confirmsOnce(staged: Staged) {
    return staged.origin?.kind === 'claude-official' && staged.allShown === true
  }

  /** The second question was already answered for this same plugin at this trust level. */
  private askedTwice(installed: PluginRecord | undefined, staged: Staged) {
    return (
      !!installed &&
      !installed.askedOnce &&
      installed.trust === staged.trust &&
      installed.source.claudeId === staged.source.claudeId
    )
  }

  private stage(staged: Omit<Staged, 'id' | 'expires'>): PluginReview {
    for (const [id, old] of this.staged)
      if (old.expires < Date.now()) {
        void old.cleanup()
        this.staged.delete(id)
      }
    if (staged.contents.problems.length)
      throw new Error(
        `${staged.contents.manifest.name} has problems: ${staged.contents.problems.slice(0, 3).join(' ')}`,
      )
    const id = randomUUID()
    const full = { ...staged, id, expires: Date.now() + REVIEW_TTL }
    this.staged.set(id, full)
    return this.toReview(full)
  }

  /** Fetches and checks a listed plugin and returns its permission screen; nothing is installed yet. */
  async review(name: string): Promise<PluginReview> {
    const snapshot = await this.index.read()
    const entry = snapshot.entries.find((candidate) => candidate.name === name)
    if (!entry) throw new Error(`The plugin index lists no plugin named ${name}.`)
    const staged = await this.fetchEntry(entry, snapshot)
    if (staged.contents.manifest.name !== entry.name) {
      await staged.cleanup()
      throw new Error(`The folder ${entry.name} points to is the ${staged.contents.manifest.name} plugin.`)
    }
    return this.stage(staged)
  }

  /**
   * The permission screen for a plugin Claude Code installed in `folder`, to use on Ramu's other providers. The folder
   * is read where it is. Trust is always the lowest: `origin` only labels it, and never gives it more rights.
   */
  async reviewClaudeCode(input: {
    id: string
    name: string
    folder: string
    /** As Claude Code recorded them, since a manifest often states no version. */
    version?: string
    commit?: string
    /** Where its marketplace really is, read by the host. */
    origin?: PluginOrigin
  }): Promise<PluginReview> {
    const old = this.byName(input.name)
    if (old && old.source.kind !== 'claude-code')
      throw new Error(`${input.name} is already a Ramu plugin. Manage it from Installed plugins.`)
    const read = await readPluginFolder(input.folder, { name: input.name })
    // The permission screen shows the command as it will run, so the folder is filled in before anyone reviews it.
    const here = (value: string) => value.replaceAll('${CLAUDE_PLUGIN_ROOT}', input.folder)
    const contents: PluginContents = {
      ...read,
      manifest: { ...read.manifest, version: input.version?.slice(0, 80) || read.manifest.version },
      mcpServers: read.mcpServers.map((server) =>
        server.type === 'stdio'
          ? { ...server, command: here(server.command), args: server.args.map(here), env: { ...server.env } }
          : { ...server, url: here(server.url) },
      ),
    }
    if (!contents.skills.length && !contents.mcpServers.length)
      throw new Error(`${input.name} has no skills, commands, agents or MCP servers other providers could use.`)
    return this.stage({
      entry: null,
      trust: 'community',
      contents,
      source: {
        kind: 'claude-code',
        claudeId: input.id,
        location: input.folder,
        commit: input.commit ?? null,
        signedBy: null,
        signingKey: null,
      },
      origin: input.origin,
      allShown: await showsAll(contents),
      cleanup: async () => {},
    })
  }

  /**
   * The permission screen for a Claude Code marketplace offer before installing it. Reads the offer's folder when it
   * lives inside the marketplace checkout; otherwise returns a minimal review with the exact `claude plugin install`
   * command so nothing runs before confirmation.
   */
  async reviewClaudeCodeOffer(input: {
    id: string
    name: string
    folder: string | null
    description: string
    marketplace: string
    installedAccounts: string[]
  }): Promise<PluginReview> {
    const command = claudeCodeCommand(['plugin', 'install', input.id])
    if (input.folder) {
      try {
        const read = await readPluginFolder(input.folder, { name: input.name })
        const here = (value: string) => value.replaceAll('${CLAUDE_PLUGIN_ROOT}', input.folder!)
        const contents: PluginContents = {
          ...read,
          mcpServers: read.mcpServers.map((server) =>
            server.type === 'stdio'
              ? { ...server, command: here(server.command), args: server.args.map(here), env: { ...server.env } }
              : { ...server, url: here(server.url) },
          ),
        }
        const review = this.stage({
          entry: null,
          trust: 'community',
          contents,
          source: {
            kind: 'claude-code',
            claudeId: input.id,
            location: input.folder,
            commit: null,
            signedBy: null,
            signingKey: null,
          },
          cleanup: async () => {},
        })
        return {
          ...review,
          author: review.author ?? input.marketplace,
          description: review.description || input.description,
          claudeCode: {
            providers: [...MIRROR_PROVIDERS],
            claudeOnly: contents.claudeOnly,
            commands: [command],
            installedAccounts: input.installedAccounts,
            offer: true,
            counts: { skills: contents.skills.length, mcp: contents.mcpServers.length },
          },
        }
      } catch {
        // Fall through to metadata-only review so the person can still install via `claude plugin install`.
      }
    }
    return {
      id: `offer:${input.id}`,
      name: input.name,
      description: input.description,
      version: '',
      author: input.marketplace,
      license: null,
      trust: 'community',
      source: { location: input.marketplace, commit: null, signedBy: null },
      permissions: {
        connectors: [],
        skills: [],
        mcpServers: [],
        network: [],
        commands: [],
        cli: [],
        secrets: [],
        routines: [],
      },
      update: null,
      extraConfirm: true,
      unused: [],
      scripts: [],
      useChoice: true,
      claudeCode: {
        providers: [...MIRROR_PROVIDERS],
        claudeOnly: [],
        commands: [command],
        installedAccounts: input.installedAccounts,
        offer: true,
        counts: { skills: 0, mcp: 0 },
      },
    }
  }

  /**
   * Installs or updates the Ramu mirror of a Claude Code plugin for non-Claude providers. Claude Code itself is always
   * excluded from the mirror so a Claude session never loads the plugin twice. Removes any existing mirror when no
   * non-Claude providers (or no projects) remain chosen.
   */
  async upsertClaudeCodeMirror(input: {
    claudeId: string
    name: string
    folder: string
    use: PluginUse
  }): Promise<InstalledPlugin | null> {
    const old = this.records().find((entry) => entry.source.claudeId === input.claudeId) ?? this.byName(input.name)
    if (old && old.source.kind !== 'claude-code')
      throw new Error(`${input.name} is already a Ramu plugin. Manage it from Installed plugins.`)
    const use = this.cleanUse(input.use, true)
    const active = activeProvidersOf(use)
    if (!active.length || (!use.projects.all && use.projects.ids.length === 0)) {
      if (old) await this.uninstall(old.id)
      return null
    }
    const read = await readPluginFolder(input.folder, { name: input.name })
    const here = (value: string) => value.replaceAll('${CLAUDE_PLUGIN_ROOT}', input.folder)
    const contents: PluginContents = {
      ...read,
      mcpServers: read.mcpServers.map((server) =>
        server.type === 'stdio'
          ? { ...server, command: here(server.command), args: server.args.map(here), env: { ...server.env } }
          : { ...server, url: here(server.url) },
      ),
    }
    if (!contents.skills.length && !contents.mcpServers.length) {
      if (old) await this.uninstall(old.id)
      return null
    }
    const before = old ? this.useOf(old) : undefined
    const record = await this.write(
      old,
      contents,
      input.folder,
      'community',
      {
        kind: 'claude-code',
        claudeId: input.claudeId,
        location: input.folder,
        commit: null,
        signedBy: null,
        signingKey: null,
      },
      use,
    )
    if (old && before) this.applyGrantRules(record, before, use)
    return this.list().find((entry) => entry.id === record.id) ?? null
  }

  /** The mirrored copy of a Claude Code plugin, if the person added it for other providers. */
  mirrorOf(claudeId: string): InstalledPlugin | null {
    return this.list().find((entry) => entry.claudeCodeId === claudeId) ?? null
  }

  /** Drops a review the person closed. */
  async cancel(reviewId: string) {
    const staged = this.staged.get(reviewId)
    this.staged.delete(reviewId)
    await staged?.cleanup()
  }

  /**
   * Installs (or updates to) what a review showed. A community plugin needs `community` set, which the second
   * confirmation sets; nothing else installs it.
   */
  async confirm(reviewId: string, options: { community?: boolean; use?: PluginUse } = {}): Promise<InstalledPlugin> {
    const staged = this.staged.get(reviewId)
    // A newer index takes the place of the clone an official plugin was reviewed from.
    if (!staged || staged.expires < Date.now() || !existsSync(staged.contents.dir))
      throw new Error('This review expired. Open it again.')
    const review = this.toReview(staged)
    if (review.extraConfirm && !options.community)
      throw new Error(
        review.claudeCode
          ? 'Nothing vouches for all this plugin runs. Confirm that you want it before adding it.'
          : 'This is a community plugin nobody reviewed. Confirm that you want it before installing.',
      )
    const isMirror = staged.source.kind === 'claude-code'
    const old = this.byName(review.name)
    const chosenUse = options.use
      ? this.cleanUse(options.use, isMirror)
      : old
        ? this.useOf(old)
        : this.cleanUse(defaultPluginUse(), isMirror)
    const allowed = canInstallFor(chosenUse)
    if (!allowed.ok) throw new Error(allowed.reason)
    this.staged.delete(reviewId)
    try {
      const folder = join(
        this.host.dir,
        'installed',
        review.name,
        (staged.source.tree ?? staged.source.commit ?? randomUUID()).slice(0, 12),
      )
      // A plugin Claude Code installed is used where Claude Code keeps it, so both read the same files.
      const inPlace = staged.source.kind === 'claude-code'
      if (!inPlace && old?.folder !== folder) {
        await rm(folder, { recursive: true, force: true })
        await mkdir(join(folder, '..'), { recursive: true, mode: 0o700 })
        await cp(staged.contents.dir, folder, {
          recursive: true,
          filter: (path) => !/[/\\]\.git([/\\]|$)/.test(path),
        })
      }
      const before = old ? this.useOf(old) : undefined
      const record = await this.write(
        old,
        staged.contents,
        inPlace ? staged.contents.dir : folder,
        staged.trust,
        staged.source,
        chosenUse,
        { origin: staged.origin, askedOnce: this.confirmsOnce(staged) && !this.askedTwice(old, staged) },
      )
      if (old && before && options.use) this.applyGrantRules(record, before, chosenUse)
      if (old && old.folder !== record.folder && !keepsFolder(old))
        await rm(old.folder, { recursive: true, force: true }).catch(() => {})
      return this.list().find((entry) => entry.id === record.id)!
    } finally {
      await staged.cleanup()
    }
  }

  /** Writes a plugin's parts from its contents, in place for an update so ids and tool choices carry over. */
  private async write(
    old: PluginRecord | undefined,
    contents: PluginContents,
    folder: string,
    trust: PluginTrust,
    source: PluginRecord['source'],
    chosenUse?: PluginUse,
    asked: Pick<PluginRecord, 'origin' | 'askedOnce'> = {},
  ): Promise<PluginRecord> {
    const { manifest, extension } = contents
    const connectorSkillNames = new Set(extension.connectors.flatMap((connector) => connector.skills))
    for (const connector of extension.connectors) {
      const other = this.records().find(
        (record) => record.name !== manifest.name && record.extension.connectors.some((c) => c.name === connector.name),
      )
      if (other) throw new Error(`The ${other.name} plugin already adds a connector named ${connector.name}.`)
    }
    const isMirror = source.kind === 'claude-code'
    const use = chosenUse
      ? this.cleanUse(chosenUse, isMirror)
      : old
        ? this.useOf(old)
        : this.cleanUse(defaultPluginUse(), isMirror)
    const now = Date.now()
    const record: PluginRecord = {
      id: old?.id ?? randomUUID(),
      name: manifest.name,
      description: manifest.description,
      version: manifest.version,
      author: manifest.author?.name.trim() || null,
      trust,
      enabled: old?.enabled ?? true,
      disabledProjects: disabledProjectsOf(use),
      use,
      ...(old?.disabledReason ? { disabledReason: old.disabledReason } : {}),
      autoUpdate: old?.autoUpdate ?? false,
      source,
      ...(asked.origin ? { origin: asked.origin } : {}),
      ...(asked.askedOnce ? { askedOnce: true } : {}),
      folder,
      installedAt: old?.installedAt ?? now,
      updatedAt: now,
      permissions: contentsPermissions(contents),
      extension,
      connectorSkills: Object.fromEntries(
        contents.skills.filter((skill) => connectorSkillNames.has(skill.name)).map((s) => [s.name, s.markdown]),
      ),
      connectorSkillFiles: Object.fromEntries(
        contents.skills
          .filter((skill) => connectorSkillNames.has(skill.name) && Object.keys(skill.files).length > 1)
          .map((s) => [s.name, { files: s.files, executable: s.executable }]),
      ),
      parts: old?.parts ?? { connectors: [], skills: [], mcp: {} },
      update: null,
    }
    // The record goes first, so ConnectorService finds the plugin's connector definitions when they are added.
    this.put(record)
    try {
      await this.writeConnectors(record, old)
      this.writeSkills(record, contents, connectorSkillNames)
      await this.writeServers(record, contents)
    } catch (error) {
      if (!old) await this.removeParts(record).catch(() => {})
      if (old) this.put(old)
      else this.save(this.records().filter((entry) => entry.id !== record.id))
      throw error
    }
    this.put(record)
    return record
  }

  private async writeConnectors(record: PluginRecord, old: PluginRecord | undefined) {
    await this.host.connectors.refreshDefinitions()
    const ids: string[] = []
    const own = new Set([...(old ? this.connectorsOf(old) : []), ...this.connectorsOf(record)].map(({ id }) => id))
    for (const connector of record.extension.connectors) {
      // The person's own connector of that name already does what the plugin needs, and stays theirs.
      if (this.host.connectors.list().some((entry) => entry.name === connector.name && !own.has(entry.id))) continue
      const added = await this.host.connectors.add(connector.name)
      if (!record.enabled) this.host.connectors.setEnabled(added.id, false)
      ids.push(added.id)
    }
    for (const id of own) if (!ids.includes(id)) await this.host.connectors.remove(id)
    record.parts.connectors = ids
    const use = this.useOf(record)
    const mcpUse: McpUse = {
      providers: [...use.providers],
      ...(use.logins ? { logins: use.logins } : {}),
      scope: this.scopeOf(use),
    }
    for (const connector of this.host.connectors.list().filter((entry) => ids.includes(entry.id))) {
      for (const skillRef of connector.skills) {
        const skill = this.host.skills.list().find((entry) => entry.id === skillRef.id)
        if (skill) this.host.skills.write({ ...skill, providers: [...use.providers], updatedAt: Date.now() })
      }
      for (const mcpRef of connector.mcpConnections) {
        const connection = this.host.mcp.connections().find((entry) => entry.id === mcpRef.id)
        if (!connection) continue
        if (this.host.mcp.setUse) this.host.mcp.setUse(mcpRef.id, mcpUse, { keepGrantScope: true })
        else {
          const { id: _id, hostId: _hostId, revision: _revision, logins: _oldLogins, ...definition } = connection
          this.host.mcp.save(
            {
              ...definition,
              providers: mcpUse.providers,
              ...(mcpUse.logins ? { logins: mcpUse.logins } : {}),
              scope: mcpUse.scope,
            },
            mcpRef.id,
          )
        }
      }
    }
  }

  private writeSkills(record: PluginRecord, contents: PluginContents, connectorSkills: Set<string>) {
    const previous = new Map(
      this.host.skills
        .list()
        .filter((skill) => record.parts.skills.includes(skill.id))
        .map((skill) => [skill.name, skill]),
    )
    const ids: string[] = []
    for (const plugin of contents.skills) {
      if (connectorSkills.has(plugin.name)) continue
      const old = previous.get(plugin.name)
      if (!old && this.host.skills.list().some((entry) => entry.name === plugin.name && entry.projectId === null)) {
        // The person already has the vendor's skill, which is the same thing; only the plugin's own must not clash.
        // A plugin Claude Code installed never blocks on a name the person already uses: theirs stays.
        if (plugin.from || record.source.kind === 'claude-code') continue
        throw new Error(`A skill named ${plugin.name} already exists. Remove or rename it first.`)
      }
      const metadata = skillMetadata(plugin.markdown)
      const now = Date.now()
      const skill: ManagedSkill = {
        id: old?.id ?? randomUUID(),
        projectId: null,
        name: plugin.name,
        description: metadata.description,
        content: metadata.content,
        pinned: true,
        status: record.enabled ? 'active' : 'disabled',
        providers: [...this.useOf(record).providers],
        ...(plugin.readOnly ? { readOnly: true } : {}),
        revision: (old?.revision ?? 0) + 1,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        lastUsedAt: old?.lastUsedAt ?? null,
        useCount: old?.useCount ?? 0,
        sourceSessionId: '',
        sourceSeq: 0,
        changedBy: 'user',
        installation: {
          source: pluginSkillSource(record.name),
          skill: plugin.name,
          cliVersion: record.version,
          markdown: plugin.markdown,
          files: plugin.files,
          executable: plugin.executable,
        },
      }
      this.host.skills.write(skill)
      ids.push(skill.id)
    }
    for (const stale of previous.values()) if (!ids.includes(stale.id)) this.host.skills.remove(stale.id)
    record.parts.skills = ids
  }

  private async writeServers(record: PluginRecord, contents: PluginContents) {
    const own = new Set(Object.values(record.parts.mcp))
    const taken = new Set(
      this.host.mcp
        .connections()
        .filter((connection) => !own.has(connection.id))
        .map((connection) => connection.name),
    )
    const root = (value: string) => value.replaceAll('${CLAUDE_PLUGIN_ROOT}', record.folder)
    const literal = (value: string) => !/\$\{[A-Za-z_]/.test(value)
    const use = this.useOf(record)
    const mcp: Record<string, string> = {}
    for (const server of contents.mcpServers) {
      const shown = taken.has(server.name) ? `${record.name}-${server.name}` : server.name
      if (taken.has(shown)) throw new Error(`An MCP server named ${shown} already exists.`)
      const connection = this.host.mcp.save(
        {
          name: shown,
          serviceAccountId: `${PLUGIN_ACCOUNT_PREFIX}${record.id}`,
          enabled: record.enabled,
          scope: this.scopeOf(use),
          providers: [...use.providers],
          ...(use.logins ? { logins: use.logins } : {}),
          transport:
            server.type === 'stdio'
              ? {
                  type: 'stdio',
                  command: root(server.command),
                  args: server.args.map(root),
                  cwd: record.folder,
                  envSecretRefs: {},
                }
              : { type: 'http', url: server.url, headerSecretRefs: {} },
        },
        record.parts.mcp[server.name],
      )
      const values = server.type === 'stdio' ? server.env : server.headers
      for (const [name, value] of Object.entries(values))
        if (literal(value))
          await this.host.mcp.setSecret(connection.id, server.type === 'stdio' ? 'env' : 'header', name, root(value))
      mcp[server.name] = connection.id
    }
    for (const [name, id] of Object.entries(record.parts.mcp))
      if (!mcp[name]) await Promise.resolve(this.host.mcp.remove(id)).catch(() => {})
    record.parts.mcp = mcp
  }

  /** Takes out the parts a plugin added and returns those that would not go. One already gone counts as removed. */
  private async removeParts(record: PluginRecord): Promise<PluginRecord['parts']> {
    const left: PluginRecord['parts'] = { connectors: [], skills: [], mcp: {} }
    const attempt = async (name: string, remove: () => Promise<void> | void, keep: () => void) => {
      try {
        await remove()
      } catch (error) {
        console.error(`Removing ${name} of ${record.name}:`, error)
        keep()
      }
    }
    for (const { id, name } of this.connectorsOf(record))
      await attempt(
        name,
        () => this.host.connectors.remove(id),
        () => left.connectors.push(id),
      )
    for (const { id, name } of this.host.skills.list().filter((skill) => record.parts.skills.includes(skill.id)))
      await attempt(
        name,
        () => this.host.skills.remove(id),
        () => left.skills.push(id),
      )
    const servers = new Set(this.host.mcp.connections().map((connection) => connection.id))
    for (const [name, id] of Object.entries(record.parts.mcp))
      if (servers.has(id))
        await attempt(
          name,
          () => this.host.mcp.remove(id),
          () => void (left.mcp[name] = id),
        )
    return left
  }

  /**
   * Takes out every connector, skill, server and saved key the plugin added, and its files. When a part will not go,
   * the plugin stays listed with what is left, so removing it again finishes.
   */
  uninstall(id: string): Promise<void> {
    const started = this.removing.get(id)
    if (started) return started
    const run = this.remove(id).finally(() => this.removing.delete(id))
    this.removing.set(id, run)
    return run
  }

  private async remove(id: string) {
    const record = this.record(id)
    this.watchers.get(id)?.close()
    this.watchers.delete(id)
    const left = await this.removeParts(record)
    if (left.connectors.length || left.skills.length || Object.keys(left.mcp).length) {
      this.put({ ...record, parts: left })
      throw new Error(`Some of ${record.name} could not be removed. Try again to remove the rest.`)
    }
    this.save(this.records().filter((entry) => entry.id !== id))
    await this.host.connectors.refreshDefinitions().catch(() => {})
    if (!keepsFolder(record)) await rm(record.folder, { recursive: true, force: true }).catch(() => {})
  }

  /** Off keeps everything, but its connectors, skills and servers stop until it is on again. */
  setEnabled(id: string, enabled: boolean): InstalledPlugin {
    const record = this.record(id)
    if (enabled && activeProvidersOf(this.useOf(record)).length === 0)
      throw new Error('Choose who uses this plugin before turning it on.')
    for (const connector of this.connectorsOf(record)) this.host.connectors.setEnabled(connector.id, enabled)
    for (const skill of this.host.skills.list().filter((entry) => record.parts.skills.includes(entry.id)))
      this.host.skills.write({ ...skill, status: enabled ? 'active' : 'disabled', updatedAt: Date.now() })
    for (const connectionId of Object.values(record.parts.mcp)) {
      const connection = this.host.mcp.connections().find((entry) => entry.id === connectionId)
      if (!connection) continue
      const { id: _id, hostId: _hostId, revision: _revision, ...definition } = connection
      this.host.mcp.save({ ...definition, enabled }, connectionId)
    }
    this.put({ ...record, enabled, ...(enabled ? { disabledReason: undefined } : {}) })
    return this.list().find((entry) => entry.id === id)!
  }

  /** Every MCP connection belonging to a plugin, both its own and those of its connectors. */
  private mcpIdsOf(record: PluginRecord): string[] {
    const connectorMcp = this.host.connectors
      .list()
      .filter((connector) => record.parts.connectors.includes(connector.id))
      .flatMap((connector) => connector.mcpConnections.map((entry) => entry.id))
    return [...new Set([...Object.values(record.parts.mcp), ...connectorMcp])]
  }

  /**
   * Ensures adding a project never silently carries tool approvals over. Narrowed scopes keep their existing grant
   * scopes; un-excluding a project from an "all projects" plugin revokes host-wide grants on its connections.
   */
  private applyGrantRules(record: PluginRecord, before: PluginUse, after: PluginUse) {
    const newlyAdded = addedProjects(before, after, this.host.projects?.() ?? [])
    if (!newlyAdded.length) return
    if (before.projects.all && after.projects.all)
      for (const connectionId of this.mcpIdsOf(record)) this.host.mcp.revokeConnection?.(connectionId)
  }

  /** Updates every skill and MCP connection owned by a plugin to match its `use` choice. */
  private syncPartsUse(record: PluginRecord, before: PluginUse, after: PluginUse) {
    for (const skill of this.host.skills.list().filter((entry) => record.parts.skills.includes(entry.id)))
      this.host.skills.write({
        ...skill,
        providers: [...after.providers],
        status: record.enabled ? 'active' : 'disabled',
        updatedAt: Date.now(),
      })
    for (const connector of this.host.connectors.list().filter((entry) => record.parts.connectors.includes(entry.id))) {
      for (const skillRef of connector.skills) {
        const skill = this.host.skills.list().find((entry) => entry.id === skillRef.id)
        if (skill)
          this.host.skills.write({
            ...skill,
            providers: [...after.providers],
            status: record.enabled ? 'active' : 'disabled',
            updatedAt: Date.now(),
          })
      }
    }
    const mcpUse: McpUse = {
      providers: [...after.providers],
      ...(after.logins ? { logins: after.logins } : {}),
      scope: this.scopeOf(after),
    }
    for (const connectionId of this.mcpIdsOf(record)) {
      const connection = this.host.mcp.connections().find((entry) => entry.id === connectionId)
      if (!connection) continue
      if (this.host.mcp.setUse) this.host.mcp.setUse(connectionId, mcpUse, { keepGrantScope: true })
      else {
        const { id: _id, hostId: _hostId, revision: _revision, logins: _oldLogins, ...definition } = connection
        this.host.mcp.save(
          {
            ...definition,
            providers: mcpUse.providers,
            ...(mcpUse.logins ? { logins: mcpUse.logins } : {}),
            scope: mcpUse.scope,
          },
          connectionId,
        )
      }
    }
    this.applyGrantRules(record, before, after)
  }

  /** Changes which providers, logins and projects get an installed plugin. */
  setUse(id: string, rawUse: PluginUse): InstalledPlugin {
    const record = this.record(id)
    const before = this.useOf(record)
    const next = this.cleanUse(rawUse, record.source.kind === 'claude-code')
    const allowed = canInstallFor(next)
    if (!allowed.ok) throw new Error(allowed.reason)
    const updated: PluginRecord = {
      ...record,
      use: next,
      disabledProjects: disabledProjectsOf(next),
      disabledReason: undefined,
    }
    this.put(updated)
    this.syncPartsUse(updated, before, next)
    return this.list().find((entry) => entry.id === id)!
  }

  /**
   * Drops removed logins from every plugin's login choice. An empty list stays empty rather than silently widening to
   * every login; a plugin left with nobody turns itself off with a clear reason.
   */
  keepLogins(known: (provider: AgentProvider) => readonly string[]): boolean {
    let changed = false
    const nextRecords = this.records().map((record) => {
      const use = this.useOf(record)
      if (!use.logins) return record
      const entries = Object.entries(use.logins) as [AgentProvider, string[]][]
      const nextLogins = Object.fromEntries(
        entries.map(([provider, ids]) => [provider, ids.filter((accountId) => known(provider).includes(accountId))]),
      ) as NonNullable<PluginUse['logins']>
      if (!entries.some(([provider, ids]) => nextLogins[provider]!.length !== ids.length)) return record
      changed = true
      const nextUse: PluginUse = { ...use, logins: nextLogins }
      const noneLeft = activeProvidersOf(nextUse).length === 0
      const updated: PluginRecord = {
        ...record,
        use: nextUse,
        enabled: noneLeft ? false : record.enabled,
        ...(noneLeft ? { disabledReason: LOGINS_REMOVED } : {}),
      }
      if (noneLeft) {
        for (const connectorId of updated.parts.connectors) this.host.connectors.setEnabled(connectorId, false)
        const connectorSkillIds = this.host.connectors
          .list()
          .filter((entry) => updated.parts.connectors.includes(entry.id))
          .flatMap((entry) => entry.skills.map((skill) => skill.id))
        const allSkillIds = new Set([...updated.parts.skills, ...connectorSkillIds])
        for (const skill of this.host.skills.list().filter((entry) => allSkillIds.has(entry.id)))
          this.host.skills.write({ ...skill, status: 'disabled', updatedAt: Date.now() })
        for (const connectionId of this.mcpIdsOf(updated)) {
          const connection = this.host.mcp.connections().find((entry) => entry.id === connectionId)
          if (!connection || !connection.enabled) continue
          const { id: _id, hostId: _hostId, revision: _revision, ...definition } = connection
          this.host.mcp.save({ ...definition, enabled: false }, connectionId)
        }
      }
      return updated
    })
    if (changed) this.save(nextRecords)
    return changed
  }

  /** Turns a plugin off or on again in one project; its parts stop reaching that project's threads. */
  setProjectEnabled(id: string, projectId: string, enabled: boolean): InstalledPlugin {
    const record = this.record(id)
    const before = this.useOf(record)
    let nextProjects: PluginUse['projects']
    if (before.projects.all) {
      const excluded = enabled
        ? (before.projects.excluded ?? []).filter((project) => project !== projectId)
        : [...new Set([...(before.projects.excluded ?? []), projectId])]
      nextProjects = excluded.length ? { all: true, excluded } : { all: true }
    } else {
      const ids = enabled
        ? [...new Set([...before.projects.ids, projectId])]
        : before.projects.ids.filter((project) => project !== projectId)
      nextProjects = { all: false, ids }
    }
    const nextUse: PluginUse = { ...before, projects: nextProjects }
    const updated: PluginRecord = { ...record, use: nextUse, disabledProjects: disabledProjectsOf(nextUse) }
    this.put(updated)
    this.syncPartsUse(updated, before, nextUse)
    return this.list().find((entry) => entry.id === id)!
  }

  /** Lets an official plugin update by itself when an update adds no permission. */
  setAutoUpdate(id: string, on: boolean): InstalledPlugin {
    const record = this.record(id)
    if (on && !mayAutoUpdate(record.trust)) throw new Error('Only Ramu official plugins update by themselves.')
    this.put({ ...record, autoUpdate: on })
    return this.list().find((entry) => entry.id === id)!
  }

  // ---- Updates ----

  /**
   * Looks for a newer pinned version of each installed plugin. An official plugin set to update by itself does so when
   * the update adds no permission; every other update waits on its card for a click.
   */
  async checkUpdates(): Promise<InstalledPlugin[]> {
    const snapshot = await this.index.read({ fresh: true })
    for (const record of this.records()) {
      if (keepsFolder(record)) continue
      const entry = snapshot.entries.find((candidate) => candidate.name === record.name)
      if (!entry || entryRefusal(entry)) continue
      const location = entryLocation(entry.source)
      const same =
        location.kind === 'index'
          ? !!record.source.tree && record.source.tree === snapshot.trees[record.name]
          : location.commit === record.source.commit
      if (same) {
        if (record.update) this.put({ ...record, update: null })
        continue
      }
      let staged: Omit<Staged, 'id' | 'expires'>
      try {
        staged = await this.fetchEntry(entry, snapshot)
      } catch (error) {
        console.error(`Checking ${record.name} for an update:`, error)
        continue
      }
      const diff = permissionDiff(record.permissions, contentsPermissions(staged.contents))
      const widens = widensPermissions(diff)
      if (record.autoUpdate && mayAutoUpdate(record.trust) && !widens && !staged.contents.problems.length) {
        const review = this.stage(staged)
        await this.confirm(review.id).catch((error: unknown) => console.error(`Updating ${record.name}:`, error))
        continue
      }
      await staged.cleanup()
      this.put({
        ...this.record(record.id),
        update: {
          version: staged.contents.manifest.version,
          commit: staged.source.tree ?? staged.source.commit ?? '',
          widens,
        },
      })
    }
    return this.list()
  }

  /** The permission screen for a waiting update: what changed in its permissions and its changelog. */
  async reviewUpdate(id: string): Promise<PluginReview> {
    const record = this.record(id)
    if (record.source.kind === 'claude-code')
      throw new Error('Claude Code owns this plugin. Add it again from its page.')
    if (record.source.kind === 'development') throw new Error('A development plugin reloads from its folder.')
    return this.review(record.name)
  }

  // ---- Development ----

  /**
   * Links a folder as a development plugin: installed from the folder itself, unsigned, and written again whenever a
   * file in it changes, so the next thread uses the edits.
   */
  async dev(folder: string): Promise<InstalledPlugin> {
    if (!existsSync(folder)) throw new Error(`${folder} does not exist on this host.`)
    const contents = await this.withOfficialSkills(await readPluginFolder(folder))
    if (contents.problems.length)
      throw new Error(`${contents.manifest.name} has problems: ${contents.problems.slice(0, 5).join(' ')}`)
    const old = this.byName(contents.manifest.name)
    if (old && old.source.kind !== 'development')
      throw new Error(`${old.name} is installed from the index. Remove it first to link your folder.`)
    const record = await this.write(old, contents, folder, 'development', {
      kind: 'development',
      location: folder,
      commit: null,
      signedBy: null,
      signingKey: null,
    })
    this.watch(record)
    return this.list().find((entry) => entry.id === record.id)!
  }

  private watch(record: PluginRecord) {
    if (this.watchers.has(record.id)) return
    let timer: NodeJS.Timeout | null = null
    try {
      const watcher = watch(record.folder, { recursive: true }, () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => void this.reload(record.id), 500)
        timer.unref?.()
      })
      watcher.on('error', () => this.watchers.delete(record.id))
      this.watchers.set(record.id, watcher)
    } catch (error) {
      console.error(`Watching ${record.folder}:`, error)
    }
  }

  private async reload(id: string) {
    const record = this.records().find((entry) => entry.id === id)
    if (!record || record.source.kind !== 'development') return
    try {
      const contents = await this.withOfficialSkills(await readPluginFolder(record.folder))
      if (contents.problems.length) return console.error(`${record.name}: ${contents.problems.join(' ')}`)
      await this.write(record, contents, record.folder, 'development', record.source)
    } catch (error) {
      console.error(`Reloading ${record.name}:`, error)
    }
  }

  /** Watches linked folders again, and looks for updates once a day. */
  start() {
    for (const record of this.records()) if (record.source.kind === 'development') this.watch(record)
    const check = () => void this.checkUpdates().catch((error: unknown) => console.error('Plugin updates:', error))
    const first = setTimeout(check, 2 * 60_000)
    first.unref?.()
    this.timer = setInterval(check, DAY)
    this.timer.unref?.()
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    for (const watcher of this.watchers.values()) watcher.close()
    this.watchers.clear()
  }
}
