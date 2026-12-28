// Customize → Browse: one catalogue across plugins, connectors, MCP servers and skills. Each source keeps its own list
// and its own way of adding; this turns them into rows with one shape, so search, kinds, categories and installed
// state work the same for all of them.
import type { ConnectorListing, InstalledConnector } from './builtInConnectors'
import type { RecommendedMcpServer } from './mcpCatalog'
import {
  PERMISSION_KINDS,
  categoryOf,
  shownKinds,
  type InstalledPlugin,
  type PermissionKind,
  type PluginCategory,
  type PluginListing,
  type PluginReview,
  type PluginTrust,
} from './plugins'
import { claudeCodeRows, type ClaudeCodeInstalledPlugin, type ClaudeCodePlugins } from './claudeCodePlugins'
import { matchesWords, searchWords } from './listView'
import type { DirectorySkill } from './types'

export const BROWSE_KINDS = ['all', 'plugin', 'connector', 'mcp', 'skill'] as const
export type BrowseKind = (typeof BROWSE_KINDS)[number]
export const BROWSE_KIND_LABEL: Record<BrowseKind, string> = {
  all: 'All',
  plugin: 'Plugins',
  connector: 'Connectors',
  mcp: 'MCP servers',
  skill: 'Skills',
}

export interface BrowseItem {
  key: string
  kind: Exclude<BrowseKind, 'all'>
  name: string
  title: string
  description: string
  category: PluginCategory
  /** For a plugin, or a connector a plugin added. */
  trust?: PluginTrust
  /** A plugin connector's plugin, so its row says where it came from. */
  plugin?: string
  installed: boolean
  /** What opens it once installed: a connector's or MCP connection's id, an installed skill's. */
  openId?: string
  /** Words search matches besides the title and description. */
  keywords: string[]
  /** Why it can't be installed, such as a plugin listed without its author's key. */
  refusal?: string
  /** A directory skill's source, for its install review. */
  source?: { repo: string; skill: string }
  installs?: number
}

/** Where Ramu's own connectors and the recommended servers sit, so the category chips cover them too. */
const CATEGORY_OF: Record<string, PluginCategory> = {
  jira: 'issues',
  linear: 'issues',
  atlassian: 'issues',
  google: 'productivity',
  microsoft: 'productivity',
  notion: 'productivity',
  figma: 'design',
  sentry: 'monitoring',
  vercel: 'deploy',
  stripe: 'data',
  supabase: 'data',
  context7: 'development',
  deepwiki: 'development',
}

export function browseItems(input: {
  plugins: readonly PluginListing[]
  connectors: readonly ConnectorListing[]
  installedConnectors: readonly InstalledConnector[]
  servers: readonly RecommendedMcpServer[]
  /** Added MCP connections by address, so a recommended server shows as installed. */
  serverAddresses: ReadonlyMap<string, string>
  skills: readonly DirectorySkill[]
  /** Installed skills by name. */
  installedSkills: ReadonlyMap<string, string>
}): BrowseItem[] {
  const items: BrowseItem[] = []
  for (const plugin of input.plugins)
    items.push({
      key: `plugin:${plugin.name}`,
      kind: 'plugin',
      name: plugin.name,
      title: plugin.name,
      description: plugin.description,
      category: plugin.category,
      trust: plugin.trust,
      installed: plugin.installed,
      keywords: [...plugin.keywords, plugin.author ?? ''],
      ...(plugin.refusal ? { refusal: plugin.refusal } : {}),
    })
  for (const connector of input.connectors) {
    const added = input.installedConnectors.find((entry) => entry.name === connector.name)
    items.push({
      key: `connector:${connector.name}`,
      kind: 'connector',
      name: connector.name,
      title: connector.label,
      description: connector.description,
      category: connector.plugin
        ? (input.plugins.find((plugin) => plugin.name === connector.plugin!.name)?.category ?? 'other')
        : (CATEGORY_OF[connector.name] ?? 'other'),
      ...(connector.plugin ? { trust: connector.plugin.trust, plugin: connector.plugin.name } : {}),
      installed: connector.added,
      ...(added ? { openId: added.id } : {}),
      keywords: connector.keywords,
    })
  }
  for (const server of input.servers) {
    const id = input.serverAddresses.get(server.url)
    items.push({
      key: `mcp:${server.name}`,
      kind: 'mcp',
      name: server.name,
      title: server.title,
      description: server.description,
      category: CATEGORY_OF[server.name] ?? 'other',
      installed: !!id,
      ...(id ? { openId: id } : {}),
      keywords: [server.url],
    })
  }
  for (const skill of input.skills) {
    const id = input.installedSkills.get(skill.skill)
    items.push({
      key: `skill:${skill.id}`,
      kind: 'skill',
      name: skill.skill,
      title: skill.name,
      description: skill.source,
      category: 'development',
      installed: !!id,
      ...(id ? { openId: id } : {}),
      keywords: [skill.source],
      source: { repo: skill.source, skill: skill.skill },
      installs: skill.installs,
    })
  }
  return items
}

const ORDER: Record<BrowseItem['kind'], number> = { plugin: 0, connector: 1, mcp: 2, skill: 3 }
const TRUST_ORDER: Record<PluginTrust, number> = { official: 0, verified: 1, development: 2, community: 3 }
/** A connector or server no plugin added comes last, just after a level only a newer host knows. */
const trustOrder = (trust: PluginTrust | undefined) => (trust ? (TRUST_ORDER[trust] ?? 4) : 9)

/** The rows a search, a kind and a category leave, plugins first and Ramu's own before others. */
export function filterBrowse(items: readonly BrowseItem[], filter: BrowseFilter): BrowseItem[] {
  const words = searchWords(filter.query)
  return items
    .filter(
      (item) =>
        (filter.kind === 'all' || item.kind === filter.kind) &&
        (filter.category === 'all' || item.category === filter.category) &&
        matchesWords([item.name, item.title, item.description, ...item.keywords].join(' '), words),
    )
    .sort(
      (a, b) =>
        ORDER[a.kind] - ORDER[b.kind] ||
        trustOrder(a.trust) - trustOrder(b.trust) ||
        (b.installs ?? 0) - (a.installs ?? 0) ||
        a.title.localeCompare(b.title),
    )
}

/** What Claude Code's marketplaces call some of Browse's categories; any other they use lists under Other. */
const CLAUDE_CATEGORY: Record<string, PluginCategory> = {
  deployment: 'deploy',
  database: 'data',
  testing: 'development',
  migration: 'development',
}

type ClaudeCodeListedOffer = ReturnType<typeof claudeCodeRows>['offers'][number]

export interface BrowseFilter {
  query: string
  kind: BrowseKind
  category: PluginCategory | 'all'
}

/** Everything Browse lists under a search, a kind and a category, each thing once, and how many rows each kind has. */
export interface BrowseSections {
  /** Ramu's installed plugins. */
  installed: InstalledPlugin[]
  /** What Claude Code has, and what its marketplaces offer. */
  claudeInstalled: ClaudeCodeInstalledPlugin[]
  claudeOffers: ClaudeCodeListedOffer[]
  /** The rest: what the installed list above does not show already. */
  catalogue: BrowseItem[]
  /** Rows per kind under this search and category; none for a kind whose sources are not all read. */
  counts: Partial<Record<BrowseKind, number>>
}

/**
 * The lists Browse draws and their counts, from one place so a count is always the number of rows. A source that is
 * still being read, or could not be, is left out of `known`.
 */
export function browseSections(
  input: {
    items: readonly BrowseItem[]
    installed: readonly InstalledPlugin[]
    /** Claude Code's plugins, null while they are not known or where there are none. */
    claude: ClaudeCodePlugins | null
    /** The names Ramu's own catalogue lists, null until it is read. */
    ramu: readonly string[] | null
    known: Record<'plugins' | 'installed' | 'claude' | 'connectors' | 'skills', boolean>
  },
  filter: BrowseFilter,
): BrowseSections {
  const words = searchWords(filter.query)
  const fits = (category: PluginCategory, text: readonly (string | null)[]) =>
    (filter.category === 'all' || category === filter.category) && matchesWords(text.join(' '), words)
  const listed = new Map(input.items.flatMap((item) => (item.kind === 'plugin' ? [[item.name, item] as const] : [])))
  const claude = input.claude && claudeCodeRows(input.claude, input.ramu)
  const inClaude = new Set(claude?.installed.map((plugin) => plugin.id))
  // A Claude Code plugin added for other providers is managed from the Claude Code list, not listed twice. One that
  // list does not show, because Claude Code lost it or signed out, is managed here.
  const own = input.installed.filter(
    (plugin) => !plugin.claudeCodeId || (input.known.claude && !inClaude.has(plugin.claudeCodeId)),
  )
  const ownNames = new Set(own.map((plugin) => plugin.name))
  const installed = own.filter((plugin) => {
    const entry = listed.get(plugin.name)
    return fits(entry?.category ?? 'other', [
      plugin.name,
      displayName(plugin.name),
      plugin.description,
      ...(entry?.keywords ?? []),
    ])
  })
  const categories = new Map(
    input.claude?.marketplaces.flatMap((market) => market.plugins.map(({ id, category }) => [id, category] as const)),
  )
  const claudeFits = (plugin: { id: string; name: string; description: string | null; marketplace: string }) => {
    const category = categories.get(plugin.id) ?? null
    return fits(CLAUDE_CATEGORY[category ?? ''] ?? categoryOf(category), [
      plugin.name,
      displayName(plugin.name),
      plugin.description,
      category,
      plugin.marketplace,
    ])
  }
  const claudeInstalled = claude?.installed.filter(claudeFits) ?? []
  const claudeOffers = claude?.offers.filter(claudeFits) ?? []
  const catalogue = filterBrowse(
    input.items.filter((item) => item.kind !== 'plugin' || !ownNames.has(item.name)),
    { ...filter, kind: 'all' },
  )
  const of = (kind: BrowseItem['kind']) => catalogue.filter((item) => item.kind === kind).length
  const { known } = input
  const kinds: Partial<Record<Exclude<BrowseKind, 'all'>, number>> = {
    ...(known.plugins && known.installed && known.claude
      ? { plugin: installed.length + claudeInstalled.length + claudeOffers.length + of('plugin') }
      : {}),
    ...(known.connectors ? { connector: of('connector') } : {}),
    mcp: of('mcp'),
    ...(known.skills ? { skill: of('skill') } : {}),
  }
  const each = Object.values(kinds)
  const plugins = filter.kind === 'all' || filter.kind === 'plugin'
  return {
    installed: plugins ? installed : [],
    claudeInstalled: plugins ? claudeInstalled : [],
    claudeOffers: plugins ? claudeOffers : [],
    catalogue: catalogue.filter((item) => filter.kind === 'all' || item.kind === filter.kind),
    counts: {
      ...kinds,
      ...(each.length === BROWSE_KINDS.length - 1 ? { all: each.reduce((sum, count) => sum + count, 0) } : {}),
    },
  }
}

/** A name as people read it: a lowercase id gets a capital first letter. */
const ACRONYMS = new Set(['cli', 'mcp', 'lsp', 'api', 'sdk', 'ai', 'aws', 'gcp', 'sql', 'ui', 'pr', 'md'])
/** A plugin, connector, skill or server's name as words: "fly-cli" reads "Fly CLI". */
export const displayName = (name: string) =>
  name
    .split('-')
    .filter(Boolean)
    .map((word, index) =>
      ACRONYMS.has(word) ? word.toUpperCase() : index ? word : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ')

/** What an installed plugin added, each with the English copy key for its kind. */
export const installedParts = ({ parts }: Pick<InstalledPlugin, 'parts'>): { kind: string; name: string }[] => [
  ...parts.connectors.map((part) => ({ kind: 'Connector', name: part.label })),
  ...parts.skills.map((part) => ({ kind: 'Skill', name: part.name })),
  ...parts.mcp.map((part) => ({ kind: 'MCP server', name: part.name })),
  ...parts.routines.map((part) => ({ kind: 'Routine template', name: part.name })),
  ...(parts.cli ? [{ kind: 'Command-line tool', name: parts.cli }] : []),
]

/** Kinds that let a plugin act, listed first and marked, so what it may do stands out from what it only adds. */
export const ACTING_KINDS: readonly PermissionKind[] = ['commands', 'network', 'secrets', 'mcpServers', 'cli']

/** The kinds a permission screen lists: all it adds, or for an update only what changes; acting kinds first. */
export function reviewKinds(review: Pick<PluginReview, 'permissions' | 'update'>): PermissionKind[] {
  const update = review.update
  const kinds = update
    ? PERMISSION_KINDS.filter((kind) => update.diff[kind].added.length || update.diff[kind].removed.length)
    : shownKinds(review.permissions)
  return [...kinds].sort((a, b) => Number(ACTING_KINDS.includes(b)) - Number(ACTING_KINDS.includes(a)))
}
