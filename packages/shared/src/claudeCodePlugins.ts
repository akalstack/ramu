// What Claude Code itself has on a host: the plugins installed there, the marketplaces added, and what those
// marketplaces offer. Ramu lists it beside its own plugins and runs the `claude plugin` commands only when asked.

/** Ramu's own marketplace, offered to add on a host that has Claude Code. */
export const RAMU_CLAUDE_MARKETPLACE = 'akalstack/ramu-plugins'

export interface ClaudeCodeInstalledPlugin {
  /** `name@marketplace`, as Claude Code writes it. */
  id: string
  name: string
  marketplace: string
  version: string
  description: string | null
  scope: string
  /** Absent when Claude Code's settings do not say. */
  enabled: boolean | null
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
  plugins: ClaudeCodeOffer[]
}

export interface ClaudeCodePlugins {
  /** False when Claude Code is not installed or not signed in on this host; the rest is then empty. */
  available: boolean
  /** The login whose plugins these are. */
  accountId: string
  installed: ClaudeCodeInstalledPlugin[]
  marketplaces: ClaudeCodeMarketplace[]
  /** Ramu's marketplace when it is not added yet, with the command that adds it. */
  addRamu: { source: string; command: string } | null
}

/** The commands the host runs, by what was asked. */
export type ClaudeCodeAction = { kind: 'marketplace-add'; source: string } | { kind: 'install'; id: string }

const PLUGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}@[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/
const MARKETPLACE_SOURCE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

/** The arguments after `claude` for an action, or null when the action names something Ramu will not pass on. */
export function claudeCodeArgs(action: ClaudeCodeAction): string[] | null {
  if (action.kind === 'install') return PLUGIN_ID.test(action.id) ? ['plugin', 'install', action.id] : null
  return MARKETPLACE_SOURCE.test(action.source) ? ['plugin', 'marketplace', 'add', action.source] : null
}

export const claudeCodeCommand = (args: readonly string[]) => ['claude', ...args].join(' ')
