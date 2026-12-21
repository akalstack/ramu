// Remove, the same on the desktop and the phone: what taking a plugin out removes, by name, so nobody confirms
// something they have not seen, and which plugins and rows are left once it is done.
import type { ClaudeCodeInstalledPlugin, ClaudeCodePlugins, ClaudeCodeRemoval } from './claudeCodePlugins'
import type { InstalledPlugin, PluginListing } from './plugins'

/** Names of one kind, under the English copy key for it. */
export interface RemovedParts {
  label: string
  names: string[]
  /** The names are copy keys themselves, such as Hooks. */
  words?: true
}

export interface PluginRemoval {
  name: string
  method: 'plugins.uninstall' | 'claudePlugins.remove'
  target: string
  /** What Ramu takes out: its own plugin's parts, or those a Claude Code plugin has on the other providers. */
  ramu: RemovedParts[]
  /** What Claude Code loses outside the projects that keep it; empty when nothing is removed there. */
  claude: RemovedParts[]
  /** A connector or server goes, and with it the keys and sign-ins saved for it. */
  keys: boolean
  /** How Claude Code has it; null for a plugin Claude Code does not have. */
  claudeCode: ClaudeCodeRemoval | null
  /** Nothing can be removed from here, so the dialog only says why. */
  blocked: boolean
}

const filled = (parts: RemovedParts[]) => parts.filter((part) => part.names.length > 0)

function partsOf({ parts }: Pick<InstalledPlugin, 'parts'>): RemovedParts[] {
  const { connectors, skills, mcp, routines } = parts
  return filled([
    { label: 'Connectors', names: connectors.map((part) => part.label) },
    {
      label: 'Skills',
      names: [...connectors.flatMap((part) => part.skills ?? []), ...skills.map((part) => part.name)],
    },
    {
      label: 'MCP servers',
      names: [...new Set([...connectors.flatMap((part) => part.servers ?? []), ...mcp.map((part) => part.name)])],
    },
    { label: 'Routine templates', names: routines.map((part) => part.name) },
  ])
}

const holdsKeys = ({ parts }: Pick<InstalledPlugin, 'parts'>) => parts.connectors.length + parts.mcp.length > 0

/** Removing a plugin Ramu installed, or a Claude Code plugin's copy whose original Claude Code no longer lists. */
export const pluginRemoval = (plugin: InstalledPlugin): PluginRemoval => ({
  name: plugin.name,
  method: 'plugins.uninstall',
  target: plugin.id,
  ramu: partsOf(plugin),
  claude: [],
  keys: holdsKeys(plugin),
  claudeCode: null,
  blocked: false,
})

/**
 * Removing a plugin Claude Code has, with `copy`, what Ramu gave the other providers from it. Null on a host from before
 * it could remove one.
 */
export function claudeCodePluginRemoval(
  plugin: ClaudeCodeInstalledPlugin,
  copy: InstalledPlugin | null,
): PluginRemoval | null {
  const { removal, parts } = plugin
  if (!removal) return null
  return {
    name: plugin.name,
    method: 'claudePlugins.remove',
    target: plugin.id,
    ramu: copy ? partsOf(copy) : [],
    claude: removal.command
      ? filled([
          { label: 'Skills', names: parts.skills },
          { label: 'Commands', names: parts.commands },
          { label: 'Agents', names: parts.agents },
          { label: 'MCP servers', names: parts.mcp },
          { label: 'Claude Code only', names: parts.claudeOnly, words: true },
        ])
      : [],
    keys: !!copy && holdsKeys(copy),
    claudeCode: removal,
    blocked: !removal.command && !copy,
  }
}

/** Ramu's catalogue right after a plugin went, so its row offers Install before the list is read again. */
export const listingsWithout = (listings: PluginListing[] | null, name: string) =>
  listings?.map((entry) => (entry.name === name ? { ...entry, installed: false } : entry)) ?? null

/** Claude Code's plugins right after a removal; one that a project keeps stays, with what is left of it. */
export function claudeCodeWithout(state: ClaudeCodePlugins, done: PluginRemoval): ClaudeCodePlugins {
  const stays = !done.claudeCode?.command || done.claudeCode.projects.length > 0
  return {
    ...state,
    installed: stays
      ? state.installed.map((plugin) =>
          plugin.id === done.target
            ? { ...plugin, mirror: null, removal: plugin.removal && { ...plugin.removal, command: null } }
            : plugin,
        )
      : state.installed.filter((plugin) => plugin.id !== done.target),
    marketplaces: stays
      ? state.marketplaces
      : state.marketplaces.map((market) => ({
          ...market,
          plugins: market.plugins.map((plugin) =>
            plugin.id === done.target ? { ...plugin, installed: false } : plugin,
          ),
        })),
  }
}
