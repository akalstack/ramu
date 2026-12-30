// What Claude Code itself has on a host: the plugins installed there, the marketplaces added, and what those
// marketplaces offer. Ramu lists it beside its own plugins and runs the `claude plugin` commands only when asked.
// A plugin can also be used by Ramu's other providers: its skills, commands, agents and MCP servers map to Ramu's own
// skills and MCP connections, while what only Claude Code runs (hooks, language servers, output styles) stays there.
import { AGENT_PROVIDERS, providerName } from './providers/providers'
import { githubRepo, type PluginOrigin } from './pluginOrigin'
import type { AgentProvider } from './types'
import type { InstalledPlugin } from './plugins'

/** Ramu's own index, which Claude Code can also have as a marketplace. */
const RAMU_CLAUDE_MARKETPLACE = 'akalstack/ramu-plugins'

/** What a Claude Code plugin's folder holds, by name. Read from its files; nothing in it runs. */
export interface ClaudeCodeParts {
  skills: string[]
  /** Slash commands, which other providers get as skills. */
  commands: string[]
  /** Subagents, which other providers get as read-only-aware helper skills. */
  agents: string[]
  mcp: string[]
  /** Parts only Claude Code runs: Hooks, Language servers, Output styles. */
  claudeOnly: string[]
}

/** The copy of a plugin Ramu keeps for its other providers. */
export interface ClaudeCodeMirror {
  /** The plugin's id in Ramu's plugin list. */
  id: string
  /** Off stops the skills and servers on every provider other than Claude Code. */
  enabled: boolean
  /** Claude Code has a different version than the one Ramu mapped. */
  stale: boolean
  /** The providers that get the mapped parts. */
  providers: AgentProvider[]
  skills: number
  mcp: number
}

export interface ClaudeCodeInstalledPlugin {
  /** `name@marketplace`, as Claude Code writes it. */
  id: string
  name: string
  marketplace: string
  version: string
  /** The commit Claude Code installed; absent on older hosts and where it kept none. */
  commit?: string
  /** Where its marketplace really is; absent on older hosts. */
  origin?: PluginOrigin
  description: string | null
  scope: string
  /** Absent when Claude Code's settings do not say. */
  enabled: boolean | null
  /** Claude login ids that have this plugin installed. Absent on older hosts (implies `accountId`). */
  accounts?: string[]
  /** Per-login enabled state from each login's settings. */
  enabledByAccount?: Record<string, boolean | null>
  parts: ClaudeCodeParts
  /** Set once the plugin was added for Ramu's other providers. */
  mirror: ClaudeCodeMirror | null
  /** Why the plugin cannot be added for other providers: its name is not one Ramu can use, or it has nothing to map. */
  unshareable: 'name' | 'empty' | null
  /** What removing it from Claude Code can do here; absent on older hosts, which cannot remove it. */
  removal?: ClaudeCodeRemoval
}

/** Claude Code installs one plugin for the login, for single projects, or by an organisation's rules, also at once. */
export interface ClaudeCodeRemoval {
  /** The command that removes it for the login; null when it is not installed there, or an organisation set it. */
  command: string | null
  /** Projects that keep it whatever the login does: each names it in its own settings. */
  projects: { path: string; command: string }[]
  /** An organisation's settings on this host put it there. */
  managed: boolean
}

export interface ClaudeCodeOffer {
  id: string
  name: string
  description: string
  category: string | null
  installed: boolean
  /** The exact command Install runs on the host. */
  command: string
}

export interface ClaudeCodeMarketplace {
  name: string
  /** `owner/repo`, a URL or a folder, as it was added. */
  source: string
  /** What its plugins' labels say; absent on older hosts. */
  origin?: PluginOrigin
  plugins: ClaudeCodeOffer[]
}

export interface ClaudeCodePlugins {
  /** False when Claude Code is not installed or not signed in on this host; the rest is then empty. */
  available: boolean
  /** The login whose plugins these are. */
  accountId: string
  /** Every signed-in Claude login checked on this host. Absent on older hosts. */
  accounts?: string[]
  /** True when the host supports multi-login install, edit and remove. Absent on older hosts. */
  multiLogin?: true
  installed: ClaudeCodeInstalledPlugin[]
  marketplaces: ClaudeCodeMarketplace[]
}

/** Outcome of running a `claude plugin` command for one Claude login. */
export interface ClaudeCodeLoginResult {
  accountId: string
  ok: boolean
  command: string
  output?: string
  error?: string
}

/** Outcome of installing, editing or removing a Claude Code plugin across logins and other providers. */
export interface ClaudeCodeBatchResult {
  results: ClaudeCodeLoginResult[]
  mirror?: InstalledPlugin | null
  mirrorError?: string | null
}

/** What went wrong for some of the logins, in the words of the first one that failed, or null when all of it worked. */
export function batchProblem({ results, mirrorError }: ClaudeCodeBatchResult): string | null {
  const failed = results.find((entry) => !entry.ok)
  return failed ? failed.error || failed.output || failed.command : mirrorError || null
}

/** The commands the host runs, by what was asked. */
export type ClaudeCodeAction =
  | { kind: 'install'; id: string }
  | { kind: 'uninstall'; id: string }
  | { kind: 'enable'; id: string }
  | { kind: 'disable'; id: string }

/** The providers that get a mirrored plugin's parts: Claude Code already has them itself. */
export const MIRROR_PROVIDERS: readonly AgentProvider[] = AGENT_PROVIDERS.filter(
  (provider) => provider !== 'claude-code',
)

/** How many skills (skills, commands and agents all become skills elsewhere) and servers a plugin's folder holds. */
export const mappableCounts = (parts: ClaudeCodeParts) => ({
  skills: parts.skills.length + parts.commands.length + parts.agents.length,
  mcp: parts.mcp.length,
})

/** Where a plugin works right now, for its one-line summary and its detail view. */
export function claudeCodeAvailability(plugin: Pick<ClaudeCodeInstalledPlugin, 'enabled' | 'parts' | 'mirror'>) {
  const mapped = mappableCounts(plugin.parts)
  const claude = plugin.enabled !== false
  const others = plugin.mirror?.enabled ? plugin.mirror.providers : []
  const providers: AgentProvider[] = [...(claude ? (['claude-code'] as const) : []), ...others]
  const counts = plugin.mirror?.enabled ? { skills: plugin.mirror.skills, mcp: plugin.mirror.mcp } : mapped
  return {
    counts,
    providers,
    names: providers.map(providerName),
    /** Parts that exist only on Claude Code, so a summary can say so. */
    claudeOnly: plugin.parts.claudeOnly,
    /** Nothing Ramu's other providers could use. */
    nothingToShare: mapped.skills + mapped.mcp === 0,
  }
}

/** The plugin name in an id, `name@marketplace`. */
export const claudeCodeName = (id: string) => id.slice(0, id.lastIndexOf('@'))

const PLUGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}@[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

/** The arguments after `claude` for an action, or null when the action names something Ramu will not pass on. */
export function claudeCodeArgs(action: ClaudeCodeAction): string[] | null {
  return PLUGIN_ID.test(action.id) ? ['plugin', action.kind, action.id] : null
}

const isRamuMarketplace = (source: string) => (githubRepo(source) ?? source.toLowerCase()) === RAMU_CLAUDE_MARKETPLACE

/**
 * What Browse's Claude Code group lists: the plugins Claude Code has and those its marketplaces offer. Where Ramu's own
 * index is one of those marketplaces, a plugin Ramu lists itself (`ramu`, by name; null until that list is read) is left
 * to Ramu's entry, so nothing shows twice.
 */
export function claudeCodeRows(
  state: ClaudeCodePlugins,
  ramu: readonly string[] | null,
): {
  installed: ClaudeCodeInstalledPlugin[]
  offers: (ClaudeCodeOffer & { marketplace: string; origin?: PluginOrigin })[]
  /** Those Claude Code has that only Ramu's own entry shows, which that entry's menu can remove. */
  behind: ClaudeCodeInstalledPlugin[]
} {
  const own = new Set(state.marketplaces.filter((market) => isRamuMarketplace(market.source)).map(({ name }) => name))
  const once = (plugin: { name: string; marketplace: string }) =>
    !own.has(plugin.marketplace) || (ramu !== null && !ramu.includes(plugin.name))
  return {
    installed: state.installed.filter(once),
    behind: ramu === null ? [] : state.installed.filter((plugin) => !once(plugin)),
    offers: state.marketplaces
      .flatMap((market) =>
        market.plugins.map((plugin) => ({ ...plugin, marketplace: market.name, origin: market.origin })),
      )
      .filter((plugin) => !plugin.installed && once(plugin)),
  }
}

export const claudeCodeCommand = (args: readonly string[]) => ['claude', ...args].join(' ')

/** What `say` turns into the reader's language; both apps pass their own, so this stays pure. */
export type ClaudeCodeSay = (text: string, params?: Record<string, string | number>) => string

/** Brief note beside each provider row saying what it gets from a Claude Code plugin. */
export function claudeCodeProviderNote(
  counts: { skills: number; mcp: number },
  claudeOnly: readonly string[],
  provider: AgentProvider,
  say: ClaudeCodeSay,
): string {
  const parts = [
    ...(counts.skills ? [say('Skills {count}', { count: counts.skills })] : []),
    ...(counts.mcp ? [say('MCP {count}', { count: counts.mcp })] : []),
  ]
  if (provider === 'claude-code') {
    const only = claudeOnly.length
      ? say('{parts} work only in Claude', { parts: claudeOnly.map((part) => say(part)).join(', ') })
      : ''
    return [...parts, only].filter(Boolean).join(' · ') || say('Claude Code')
  }
  if (!parts.length)
    return claudeOnly.length
      ? say('{parts} work only in Claude', { parts: claudeOnly.map((p) => say(p)).join(', ') })
      : say('Nothing to add')
  return parts.join(', ')
}

/** The one quiet line under a plugin: what its parts add where it works, then what only Claude Code has. */
export function claudeCodeLine(
  plugin: Pick<ClaudeCodeInstalledPlugin, 'enabled' | 'parts' | 'mirror'>,
  say: ClaudeCodeSay,
): string {
  const { counts, providers, claudeOnly, nothingToShare } = claudeCodeAvailability(plugin)
  const added = [
    ...(counts.skills ? [say('Skills {count}', { count: counts.skills })] : []),
    ...(counts.mcp ? [say('MCP {count}', { count: counts.mcp })] : []),
  ].join(' · ')
  const names = providers.map(providerName)
  const where = !providers.length
    ? say('Off')
    : providers.length === 1
      ? say('{provider} only', { provider: names[0]! })
      : names.length > 3
        ? `${names.slice(0, 2).join(', ')} ${say('+{count} more', { count: names.length - 2 })}`
        : names.join(', ')
  const lines = [
    nothingToShare ? '' : added && providers.length ? `${added} — ${where}` : where,
    claudeOnly.length ? say('{parts} — Claude only', { parts: claudeOnly.map((part) => say(part)).join(', ') }) : '',
    plugin.mirror?.stale ? say('Update for other providers') : '',
  ].filter(Boolean)
  return lines.length ? lines.join(' · ') : where
}
