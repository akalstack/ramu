// Plugins: signed bundles from Ramu's index (akalstack/ramu-plugins) that add connectors, skills, MCP servers, a safe
// CLI, routine templates and deliver targets with one install. A plugin folder uses Claude Code's layout, so the same
// repository is a Claude Code plugin; Ramu's own parts sit under `extensions["dev.getramu"]`, which other tools ignore.
// This file holds what every app needs to read: the manifest's shape, how far a plugin is trusted, what it is allowed
// to do (its permissions) and what an update changes about that.
import type { PluginOrigin } from './pluginOrigin'
import { z } from 'zod'
import type { AgentProvider } from './types'
import type { PluginUse } from './pluginUse'

/** Ramu's index. Its commits are signed with a key the host trusts (apps/server/src/plugins/indexKeys.ts). */
export const RAMU_PLUGIN_INDEX = 'https://github.com/akalstack/ramu-plugins'
/** The repository `ramu plugin new` starts a plugin from. */
export const PLUGIN_TEMPLATE = 'https://github.com/akalstack/ramu-plugin-template'
/** The manifest key Ramu's own fields sit under. */
export const RAMU_EXTENSION = 'dev.getramu'

/** Lowercase words joined by dashes, as Claude Code names plugins. */
export const PLUGIN_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/
const ENV = /^[A-Z][A-Z0-9_]{0,63}$/
const ID = /^[a-z][a-z0-9_-]{0,39}$/
/** A domain a plugin talks to: a host name, optionally with a leading `*.` for its subdomains. */
const DOMAIN = /^(\*\.)?([a-z0-9-]+\.)+[a-z]{2,}$/

/**
 * How far to trust a plugin, shown everywhere it appears:
 * - `official`: Ramu's own, kept in the index's `plugins/` folder and signed with Akalstack's key.
 * - `verified`: a community plugin in its author's repository, signed by the author's key the index names, listed
 *   after review through a pull request to the index.
 * - `community`: listed in the index but not reviewed. Installing asks for one more confirmation.
 * - `development`: a folder on this host linked with `ramu plugin dev`; never signed, never updated from an index.
 */
export const PLUGIN_TRUST = ['official', 'verified', 'community', 'development'] as const
export type PluginTrust = (typeof PLUGIN_TRUST)[number]

/** English copy keys for each trust level, translated where shown. */
export const TRUST_LABEL: Record<PluginTrust, { title: string; help: string }> = {
  official: { title: 'Ramu official', help: 'Made by Akalstack and signed with its key.' },
  verified: { title: 'Verified', help: 'Signed by its author and reviewed before it was listed.' },
  community: {
    title: 'Community',
    help: 'Listed but not reviewed. Read what it adds before you install it.',
  },
  development: { title: 'Development', help: 'A folder on this host, reloaded when it changes.' },
}

/** Whether installing asks for a second, explicit confirmation because nobody reviewed the plugin. */
export const needsExtraConfirm = (trust: PluginTrust) => trust === 'community'

/** Only Ramu's own plugins may update by themselves, and only when the person turned that on. */
export const mayAutoUpdate = (trust: PluginTrust) => trust === 'official'

/** The categories Browse groups plugins, connectors, MCP servers and skills by. */
export const PLUGIN_CATEGORIES = [
  'deploy',
  'issues',
  'monitoring',
  'design',
  'data',
  'productivity',
  'development',
  'media',
  'other',
] as const
export type PluginCategory = (typeof PLUGIN_CATEGORIES)[number]
export const CATEGORY_LABEL: Record<PluginCategory, string> = {
  deploy: 'Deploy and hosting',
  issues: 'Issues and projects',
  monitoring: 'Monitoring',
  design: 'Design',
  data: 'Data',
  productivity: 'Productivity',
  development: 'Development',
  media: 'Media',
  other: 'Other',
}
export const categoryOf = (value: unknown): PluginCategory =>
  (PLUGIN_CATEGORIES as readonly unknown[]).includes(value) ? (value as PluginCategory) : 'other'

// ---- The manifest ----

const connectorKey = z.object({
  id: z.string().regex(ID),
  label: z.string().min(1).max(80),
  env: z.string().regex(ENV),
  kind: z.enum(['token', 'sign-in']),
  page: z.url().max(500).optional(),
  scope: z.string().max(300).default(''),
  pattern: z.string().max(200).optional(),
  fields: z
    .array(
      z.object({
        id: z.string().regex(ID),
        label: z.string().min(1).max(80),
        env: z.string().regex(ENV),
        kind: z.enum(['text', 'url']).optional(),
      }),
    )
    .max(4)
    .optional(),
  /** For a token: an https address read with it (as `Authorization: Bearer`) and the answer's field naming whose it is. */
  account: z.object({ url: z.url().max(500), field: z.string().min(1).max(100) }).optional(),
  signIn: z
    .object({
      authorizeUrl: z.url().max(500),
      tokenUrl: z.url().max(500),
      scopes: z.array(z.string().max(200)).max(40),
      clientPage: z.url().max(500),
      clientSecret: z.boolean().optional(),
      params: z.record(z.string().max(60), z.string().max(200)).optional(),
      account: z.object({ url: z.url().max(500), field: z.string().min(1).max(100) }),
    })
    .optional(),
})

/** A connector a plugin adds: the same definition Ramu's built-in connectors use, with its skills from `skills/`. */
const pluginConnector = z.object({
  name: z.string().regex(PLUGIN_NAME),
  label: z.string().min(1).max(60),
  description: z.string().max(300).default(''),
  keywords: z.array(z.string().max(40)).max(20).default([]),
  key: connectorKey,
  servers: z
    .record(
      z.string().regex(PLUGIN_NAME),
      z.object({ url: z.url().max(500), headers: z.record(z.string().max(100), z.string().max(500)).optional() }),
    )
    .default({}),
  accounts: z.array(z.object({ server: z.string().regex(PLUGIN_NAME), label: z.string().max(80) })).optional(),
  /** Skills from the plugin's `skills/` folder that belong to this connector, by folder name. */
  skills: z.array(z.string().regex(PLUGIN_NAME)).max(20).default([]),
})
export type PluginConnector = z.infer<typeof pluginConnector>

/** Argument prefixes of a CLI that only read, so they run without asking. */
const cli = z.object({
  binaries: z
    .array(z.string().regex(/^[\w.-]{1,40}$/))
    .min(1)
    .max(4),
  /** The npm package that has the CLI, run with `npx` when none of the binaries is installed. */
  npx: z
    .string()
    .regex(/^(@[\w.-]+\/)?[\w.-]+(@[\w.^~-]+)?$/)
    .max(100)
    .optional(),
  reads: z
    .array(z.array(z.string().max(60)).min(1).max(6))
    .max(80)
    .default([]),
  /** The connector whose key signs the CLI in; its values reach the CLI's environment only. */
  connector: z.string().regex(PLUGIN_NAME).optional(),
})
export type PluginCli = z.infer<typeof cli>

/** A routine a person adds in one click: its prompt and when it runs, in the project they choose. */
const routineTemplate = z.object({
  id: z.string().regex(PLUGIN_NAME),
  name: z.string().min(1).max(80),
  description: z.string().max(300).default(''),
  prompt: z.string().min(1).max(8000),
  schedule: z.union([
    z.object({ kind: z.literal('daily'), time: z.string().regex(/^\d{2}:\d{2}$/) }),
    z.object({
      kind: z.literal('weekly'),
      time: z.string().regex(/^\d{2}:\d{2}$/),
      weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    }),
  ]),
  readOnly: z.boolean().default(false),
  /** Connectors its runs need signed in, by name. */
  connectors: z.array(z.string().regex(PLUGIN_NAME)).max(8).default([]),
})
export type PluginRoutineTemplate = z.infer<typeof routineTemplate>

/**
 * A skill the vendor publishes, used as it is instead of a copy kept by hand: one folder of a GitHub repository at one
 * commit, fetched when the plugin is installed or updated. It comes beside the plugin's own `skills/`.
 */
const officialSkill = z.object({
  repo: z
    .string()
    .max(100)
    .regex(/^[\w-][\w.-]*\/[\w-][\w.-]*$/, 'A GitHub repository as owner/name'),
  commit: z.string().regex(/^[0-9a-f]{40}$/, 'A full commit id'),
  /** The folder that holds its SKILL.md. */
  path: z
    .string()
    .max(200)
    .refine((path) => path.split('/').every((part) => /^[\w-][\w.-]*$/.test(part)), 'A folder in the repository'),
})
export type OfficialSkill = z.infer<typeof officialSkill>

export const ramuExtension = z.object({
  officialSkills: z.array(officialSkill).max(12).default([]),
  category: z.string().max(40).optional(),
  connectors: z.array(pluginConnector).max(4).default([]),
  cli: cli.optional(),
  /** Every domain the plugin's servers, CLI and checks talk to, so the permission screen can name them. */
  network: z.array(z.string().regex(DOMAIN)).max(40).default([]),
  routines: z.array(routineTemplate).max(10).default([]),
  /** Files whose presence in a project suggests this plugin there once, such as `fly.toml`. */
  signals: z
    .array(z.string().regex(/^[\w.*/-]{1,80}$/))
    .max(10)
    .default([]),
  requires: z.object({ ramu: z.string().max(40) }).optional(),
})
export type RamuExtension = z.infer<typeof ramuExtension>

const author = z.union([
  z
    .string()
    .max(100)
    .transform((name) => ({ name })),
  z.object({ name: z.string().max(100), email: z.string().max(200).optional(), url: z.string().max(300).optional() }),
])

export const pluginManifest = z.object({
  $schema: z.string().optional(),
  name: z.string().regex(PLUGIN_NAME),
  version: z.string().max(40).default('0.0.0'),
  description: z.string().max(500).default(''),
  author: author.optional(),
  homepage: z.string().max(300).optional(),
  repository: z.string().max(300).optional(),
  license: z.string().max(60).optional(),
  keywords: z.array(z.string().max(40)).max(30).default([]),
  /** Claude Code's inline servers, read the same as a `.mcp.json`. */
  mcpServers: z.record(z.string(), z.unknown()).optional(),
  extensions: z.record(z.string(), z.unknown()).optional(),
})
export type PluginManifest = z.infer<typeof pluginManifest>

/** Where getramu.dev serves the manifest's JSON Schema, which manifests name in `$schema`. */
export const PLUGIN_SCHEMA_URL = 'https://getramu.dev/schema/plugin.json'

/** The manifest's JSON Schema, with Ramu's fields spelled out, so an editor checks a manifest as Ramu reads it. */
export function pluginJsonSchema(): Record<string, unknown> {
  const schema = pluginManifest.extend({
    extensions: z
      .object({ [RAMU_EXTENSION]: ramuExtension.optional() })
      .catchall(z.unknown())
      .optional(),
  })
  return {
    ...z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }),
    $id: PLUGIN_SCHEMA_URL,
    title: 'Ramu plugin manifest',
  }
}

/** The manifest's Ramu fields, or their defaults when it has none. Unknown fields, such as removed ones, are ignored. */
export function ramuFields(manifest: Pick<PluginManifest, 'extensions'>): RamuExtension {
  return ramuExtension.parse(manifest.extensions?.[RAMU_EXTENSION] ?? {})
}

/** An MCP server a plugin starts or calls, as its `.mcp.json` names it. */
export type PluginMcpServer =
  | { name: string; type: 'stdio'; command: string; args: string[]; env: Record<string, string> }
  | { name: string; type: 'http'; url: string; headers: Record<string, string> }

const mcpEntry = z.union([
  z.object({
    command: z.string().min(1).max(300),
    args: z.array(z.string().max(500)).max(40).default([]),
    env: z.record(z.string().max(100), z.string().max(500)).default({}),
  }),
  z.object({
    type: z.enum(['http', 'sse', 'streamable-http']).optional(),
    url: z.string().max(500),
    headers: z.record(z.string().max(100), z.string().max(500)).default({}),
  }),
])

/** A `.mcp.json` (with or without its `mcpServers` wrapper) as servers; one that does not parse is a problem. */
export function readMcpServers(json: unknown): { servers: PluginMcpServer[]; problems: string[] } {
  const record = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>
  const entries = (record.mcpServers && typeof record.mcpServers === 'object' ? record.mcpServers : record) as Record<
    string,
    unknown
  >
  const servers: PluginMcpServer[] = []
  const problems: string[] = []
  for (const [name, value] of Object.entries(entries)) {
    if (!PLUGIN_NAME.test(name)) {
      problems.push(`MCP server name "${name}" must be lowercase words joined by dashes.`)
      continue
    }
    const parsed = mcpEntry.safeParse(value)
    if (!parsed.success) {
      problems.push(`MCP server ${name} needs a command or an address.`)
      continue
    }
    const entry = parsed.data
    if ('command' in entry)
      servers.push({ name, type: 'stdio', command: entry.command, args: entry.args, env: entry.env })
    else servers.push({ name, type: 'http', url: entry.url, headers: entry.headers })
  }
  return { servers, problems }
}

// ---- The index ----

/** A plugin's source in an index entry, in Claude Code's marketplace format. */
const entrySource = z.union([
  z.string().max(300),
  z.object({ source: z.literal('github'), repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/), sha: z.string().optional() }),
  z.object({ source: z.enum(['url', 'git']), url: z.string().max(500), sha: z.string().optional() }),
])

export const indexEntry = z.object({
  name: z.string().regex(PLUGIN_NAME),
  source: entrySource,
  description: z.string().max(500).default(''),
  version: z.string().max(40).optional(),
  author: author.optional(),
  homepage: z.string().max(300).optional(),
  category: z.string().max(40).optional(),
  keywords: z.array(z.string().max(40)).max(30).default([]),
  extensions: z.record(z.string(), z.unknown()).optional(),
})
export type IndexEntry = z.infer<typeof indexEntry>

const entryExtension = z.object({
  /** The author's SSH public key line or armored GPG key; the pinned commit must be signed by it. */
  signingKey: z.string().max(10_000).optional(),
  /** `community` lists a plugin before it is reviewed; reviewed entries leave it out. */
  trust: z.enum(['verified', 'community']).optional(),
  signals: z.array(z.string().max(80)).max(10).default([]),
  /** What the plugin adds, so Browse can show it before anything is fetched. */
  adds: z
    .object({
      connectors: z.array(z.string().max(60)).max(4).optional(),
      skills: z.number().int().min(0).max(100).optional(),
      mcpServers: z.array(z.string().max(60)).max(20).optional(),
      cli: z.string().max(40).optional(),
      routines: z.array(z.string().max(80)).max(10).optional(),
    })
    .default({}),
})
export type EntryExtension = z.infer<typeof entryExtension>

export function entryFields(entry: Pick<IndexEntry, 'extensions'>): EntryExtension {
  const parsed = entryExtension.safeParse(entry.extensions?.[RAMU_EXTENSION] ?? {})
  return parsed.success ? parsed.data : entryExtension.parse({})
}

/** Where an entry's files are: inside the index at its signed commit, or in another repository at a pinned commit. */
export type EntryLocation = { kind: 'index'; path: string } | { kind: 'repository'; url: string; commit: string | null }

const SHA = /^[0-9a-f]{40}$/

const SSH_SIGNING_KEY = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp\d+|sk-ssh-ed25519@openssh\.com) [A-Za-z0-9+/=]+( .*)?$/

/** Which kind of signing key `text` is, or null for one this version of Ramu can't check. */
export function signingKeyKind(text: string): 'ssh' | 'gpg' | null {
  if (SSH_SIGNING_KEY.test(text.trim())) return 'ssh'
  return text.includes('-----BEGIN PGP PUBLIC KEY BLOCK-----') ? 'gpg' : null
}

export function entryLocation(source: IndexEntry['source']): EntryLocation {
  if (typeof source === 'string') {
    const path = source.replace(/^\.\//, '').replace(/\/$/, '')
    if (!path || path.split('/').some((part) => part === '..' || part === '' || part === '.'))
      throw new Error('A plugin inside the index names a folder in it, such as ./plugins/name.')
    return { kind: 'index', path }
  }
  const url = source.source === 'github' ? `https://github.com/${source.repo}` : source.url
  const sha = source.sha && SHA.test(source.sha) ? source.sha : null
  return { kind: 'repository', url, commit: sha }
}

/**
 * How far an index entry is trusted. Only Ramu's index lists plugins at all: a folder in its `plugins/` is official,
 * another repository is verified once reviewed (its entry names the author's key and no `community` mark) and
 * community otherwise.
 */
export function entryTrust(entry: Pick<IndexEntry, 'source' | 'extensions'>): PluginTrust {
  const location = entryLocation(entry.source)
  if (location.kind === 'index') return location.path.startsWith('plugins/') ? 'official' : 'community'
  const fields = entryFields(entry)
  return fields.signingKey && fields.trust !== 'community' ? 'verified' : 'community'
}

/**
 * Why an entry can't be installed, or null when it can: a plugin from another repository must be pinned to a commit
 * and name its author's signing key, so the bytes installed are the ones that were listed.
 */
export function entryRefusal(entry: Pick<IndexEntry, 'name' | 'source' | 'extensions'>): string | null {
  const location = entryLocation(entry.source)
  if (location.kind === 'index') return null
  if (!location.commit) return `${entry.name} is not pinned to a commit in the index.`
  const { signingKey } = entryFields(entry)
  if (!signingKey) return `${entry.name} is listed without its author's signing key.`
  if (!signingKeyKind(signingKey)) return `${entry.name} is signed with a kind of key this version of Ramu can't check.`
  return null
}

// ---- Permissions ----

/** What a plugin may do once installed: the permission screen shows it, and an update compares two of them. */
export interface PluginPermissions {
  connectors: string[]
  skills: string[]
  /** Each MCP server and what it runs or calls. */
  mcpServers: string[]
  /** Domains its servers, CLI, sign-ins and checks reach. */
  network: string[]
  /** CLI commands that run without asking, such as `fly status`. */
  commands: string[]
  /** CLIs it runs, with or without asking. */
  cli: string[]
  /** Keys and sign-ins it keeps in the host's credential store. */
  secrets: string[]
  routines: string[]
}
export const PERMISSION_KINDS = [
  'connectors',
  'mcpServers',
  'network',
  'commands',
  'cli',
  'secrets',
  'skills',
  'routines',
] as const satisfies readonly (keyof PluginPermissions)[]
export type PermissionKind = (typeof PERMISSION_KINDS)[number]

/** English copy keys for each kind, as the permission screen titles them. */
export const PERMISSION_LABEL: Record<PermissionKind, string> = {
  connectors: 'Connectors',
  mcpServers: 'MCP servers it starts or calls',
  network: 'Network domains',
  commands: 'Commands it runs without asking',
  cli: 'Command-line tools',
  secrets: 'Secrets it stores',
  skills: 'Skills',
  routines: 'Routine templates',
}

/** Kinds whose additions let a plugin do more than before; an update adding any of them asks again. */
const WIDENING: readonly PermissionKind[] = ['connectors', 'mcpServers', 'network', 'commands', 'cli', 'secrets']

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

/** Everything a plugin's contents allow it to do. */
export function permissionsOf(contents: {
  extension: RamuExtension
  skills: readonly string[]
  mcpServers: readonly PluginMcpServer[]
}): PluginPermissions {
  const { extension } = contents
  const network = new Set(extension.network)
  for (const connector of extension.connectors) {
    for (const server of Object.values(connector.servers)) network.add(hostOf(server.url) ?? '')
    for (const url of [connector.key.account?.url, connector.key.signIn?.authorizeUrl, connector.key.signIn?.tokenUrl])
      if (url) network.add(hostOf(url) ?? '')
  }
  for (const server of contents.mcpServers) if (server.type === 'http') network.add(hostOf(server.url) ?? '')
  network.delete('')
  const binary = extension.cli?.binaries[0]
  return {
    connectors: extension.connectors.map((connector) => connector.label),
    skills: [...contents.skills].sort(),
    mcpServers: [
      ...extension.connectors.flatMap((connector) =>
        Object.entries(connector.servers).map(([name, server]) => `${name}: ${server.url}`),
      ),
      ...contents.mcpServers.map((server) =>
        server.type === 'stdio'
          ? `${server.name}: ${[server.command, ...server.args].join(' ')}`
          : `${server.name}: ${server.url}`,
      ),
    ],
    network: [...network].sort(),
    commands: binary ? (extension.cli?.reads ?? []).map((read) => [binary, ...read].join(' ')) : [],
    cli: extension.cli
      ? [extension.cli.binaries.join(' / ') + (extension.cli.npx ? ` (npx ${extension.cli.npx})` : '')]
      : [],
    secrets: extension.connectors.flatMap((connector) => [
      connector.key.label,
      ...(connector.key.fields ?? []).map((field) => field.label),
    ]),
    routines: extension.routines.map((routine) => routine.name),
  }
}

export type PermissionDiff = Record<PermissionKind, { added: string[]; removed: string[] }>

/** What an update changes about a plugin's permissions, kind by kind. */
export function permissionDiff(before: PluginPermissions, after: PluginPermissions): PermissionDiff {
  return Object.fromEntries(
    PERMISSION_KINDS.map((kind) => {
      const old = new Set(before[kind] ?? [])
      const next = new Set(after[kind] ?? [])
      return [
        kind,
        { added: [...next].filter((item) => !old.has(item)), removed: [...old].filter((item) => !next.has(item)) },
      ]
    }),
  ) as PermissionDiff
}

/** Whether an update lets the plugin do something it could not before, so it needs the permission screen again. */
export const widensPermissions = (diff: PermissionDiff) =>
  WIDENING.some((kind) => diff[kind].added.length > 0) ||
  // New or changed scripts are read by the person before agents can run them.
  diff.skills.added.some((skill) => SCRIPTED_SKILL.test(skill))

/** How `skills` names one that brings scripts: its name, then `#` and a fingerprint of them. */
const SCRIPTED_SKILL = / #[0-9a-f]{8}$/

export const diffIsEmpty = (diff: PermissionDiff) =>
  PERMISSION_KINDS.every((kind) => !diff[kind].added.length && !diff[kind].removed.length)

/** The kinds a permission list has something in, in the order the screen shows them. */
export const shownKinds = (permissions: PluginPermissions) =>
  PERMISSION_KINDS.filter((kind) => (permissions[kind] ?? []).length > 0)

/** The newest section of a CHANGELOG.md, up to the next heading of the same level, for an update's what-changed. */
export function latestChanges(changelog: string, limit = 4000): string {
  const lines = changelog.replace(/\r/g, '').split('\n')
  const start = lines.findIndex((line) => /^#{2,3}\s/.test(line))
  if (start < 0) return changelog.trim().slice(0, limit)
  const level = /^#+/.exec(lines[start]!)![0].length
  const end = lines.findIndex((line, index) => index > start && new RegExp(`^#{1,${level}}\\s`).test(line))
  return lines
    .slice(start, end < 0 ? undefined : end)
    .join('\n')
    .trim()
    .slice(0, limit)
}

// ---- What clients see ----

/** A plugin the index lists, as Browse shows it. */
export interface PluginListing {
  name: string
  description: string
  version: string | null
  author: string | null
  homepage: string | null
  category: PluginCategory
  keywords: string[]
  trust: PluginTrust
  /** What its entry says it adds, before anything is fetched. */
  adds: EntryExtension['adds']
  /** Why it can't be installed, such as a missing signing key. */
  refusal: string | null
  installed: boolean
  /** The commit Install would review: the index's own, or the one its entry pins. Absent on older hosts. */
  commit?: string | null
}

/** One install or update waiting for the person's decision, with everything the permission screen shows. */
export interface PluginReview {
  id: string
  name: string
  description: string
  version: string
  author: string | null
  license: string | null
  trust: PluginTrust
  source: { location: string; commit: string | null; signedBy: string | null }
  permissions: PluginPermissions
  /** Set for an update: the installed version and what changes. */
  update: {
    fromVersion: string
    fromCommit: string | null
    diff: PermissionDiff
    /** The update lets it do more, so the permission screen is required. */
    widens: boolean
    changelog: string | null
  } | null
  /** Where a Claude Code plugin comes from; absent for Ramu's own and on older hosts, which sent only `trust`. */
  origin?: PluginOrigin
  /** Nobody known vouches for it, or not all it runs is shown: a second confirmation is asked. */
  extraConfirm: boolean
  /** Claude Code parts Ramu doesn't run, such as hooks. */
  unused: string[]
  /** Every script its skills bring, to read before installing; `text` is null for a binary or very long one. */
  scripts: { skill: string; path: string; text: string | null }[]
  /** Set when this adds a plugin Claude Code installed to Ramu's other providers. */
  claudeCode?: {
    providers: AgentProvider[]
    claudeOnly: string[]
    /** The `claude plugin` commands that will run for chosen Claude logins. */
    commands?: string[]
    /** Claude login ids that already have this plugin installed. */
    installedAccounts?: string[]
    /** True when reviewing a marketplace offer not yet installed in Claude Code. */
    offer?: boolean
    /** Counts of parts read from the plugin folder, so each provider row can say what it gets. */
    counts?: { skills: number; mcp: number }
  }
  /** True when the host accepts a `PluginUse` choice on confirm. Absent on older hosts. */
  useChoice?: true
}

/** A plugin installed on this host. */
export interface InstalledPlugin {
  id: string
  name: string
  description: string
  version: string
  author: string | null
  trust: PluginTrust
  enabled: boolean
  /** Projects it is turned off in; it applies to every other project. */
  disabledProjects: string[]
  /** Providers, logins and projects that get this plugin. Absent on older hosts. */
  use?: PluginUse
  /** True when the host supports editing `use`. Absent on older hosts. */
  useChoice?: true
  /** Why the plugin turned itself off, such as removed logins leaving nobody. */
  disabledReason?: string
  autoUpdate: boolean
  source: { location: string; commit: string | null; signedBy: string | null }
  /** The plugin's id in Claude Code when it was added from there for other providers; absent on older hosts. */
  claudeCodeId?: string | null
  /** Where that plugin comes from; absent on older hosts. */
  origin?: PluginOrigin
  installedAt: number
  updatedAt: number
  permissions: PluginPermissions
  parts: {
    /** `skills` and `servers` are what the connector itself added, by name; absent on older hosts. */
    connectors: { id: string; name: string; label: string; skills?: string[]; servers?: string[] }[]
    skills: { id: string; name: string }[]
    mcp: { id: string; name: string }[]
    routines: { id: string; name: string; description: string }[]
    cli: string | null
  }
  /** A newer pinned commit waits; `widens` when applying it needs the permission screen. */
  update: { version: string; commit: string; widens: boolean } | null
}

/** The plugin a part belongs to, as connector and server cards name it. */
export interface PluginOwner {
  name: string
  trust: PluginTrust
}

/**
 * The plugins a project's files suggest, from the file names its root holds. Each plugin names its own signals in its
 * index entry; a few well-known ones are built in so the first offers work before an index names them.
 */
export const BUILT_IN_SIGNALS: Record<string, string[]> = {
  'fly-cli': ['fly.toml'],
  godot: ['project.godot'],
  sentry: ['sentry.properties', '.sentryclirc', 'sentry.client.config.*', 'sentry.server.config.*'],
  vercel: ['vercel.json', '.vercel'],
  cloudflare: ['wrangler.toml', 'wrangler.json', 'wrangler.jsonc'],
}

const globMatches = (pattern: string, file: string) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`).test(file)

/** The listed plugins a project's root files point to, each with the file that did, leaving out installed ones. */
export function pluginSignals(
  files: readonly string[],
  listings: readonly { name: string; signals?: readonly string[]; installed: boolean }[],
): { name: string; file: string }[] {
  const out: { name: string; file: string }[] = []
  for (const listing of listings) {
    if (listing.installed) continue
    const signals = [...(listing.signals ?? []), ...(BUILT_IN_SIGNALS[listing.name] ?? [])]
    const file = files.find((name) => signals.some((signal) => globMatches(signal, name)))
    if (file) out.push({ name: listing.name, file })
  }
  return out
}
