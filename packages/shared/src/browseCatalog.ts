// Customize → Browse: one catalogue across plugins, connectors, MCP servers and skills. Each source keeps its own list
// and its own way of adding; this turns them into rows with one shape, so search, kinds, categories and installed
// state work the same for all of them.
import type { ConnectorListing, InstalledConnector } from './builtInConnectors'
import type { RecommendedMcpServer } from './mcpCatalog'
import {
  PERMISSION_KINDS,
  shownKinds,
  type InstalledPlugin,
  type PermissionKind,
  type PluginCategory,
  type PluginListing,
  type PluginReview,
  type PluginTrust,
} from './plugins'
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
export function filterBrowse(
  items: readonly BrowseItem[],
  filter: { query: string; kind: BrowseKind; category: PluginCategory | 'all' },
): BrowseItem[] {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean)
  return items
    .filter(
      (item) =>
        (filter.kind === 'all' || item.kind === filter.kind) &&
        (filter.category === 'all' || item.category === filter.category) &&
        words.every((word) =>
          [item.name, item.title, item.description, ...item.keywords].join(' ').toLowerCase().includes(word),
        ),
    )
    .sort(
      (a, b) =>
        ORDER[a.kind] - ORDER[b.kind] ||
        trustOrder(a.trust) - trustOrder(b.trust) ||
        (b.installs ?? 0) - (a.installs ?? 0) ||
        a.title.localeCompare(b.title),
    )
}

/** Counts per kind for the tabs, under the current search and category. */
export function browseCounts(
  items: readonly BrowseItem[],
  filter: { query: string; category: PluginCategory | 'all' },
): Record<BrowseKind, number> {
  const shown = filterBrowse(items, { ...filter, kind: 'all' })
  return {
    all: shown.length,
    plugin: shown.filter((item) => item.kind === 'plugin').length,
    connector: shown.filter((item) => item.kind === 'connector').length,
    mcp: shown.filter((item) => item.kind === 'mcp').length,
    skill: shown.filter((item) => item.kind === 'skill').length,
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
