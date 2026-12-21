// Which MCP server a call really went to, for the checks that trust Ramu's own. Ramu registers `ramu` (OpenCode also gets
// `ramu_tools`) and, when a thread has MCP connectors, `shared_mcp`. A tool name is only text: a server called `ramu_ask`
// with a tool `user` spells the same `ramu_ask_user` as Ramu's own, and `ramu_` gives `mcp__ramu___x`. So a name counts
// only for a server Ramu registered, confirmed by what the provider says about it or by no other server fitting the name.
import type { McpConnection } from '@ramu/shared/types'
import type { McpCallServer } from './toolApprovals'

/** What of a thread's connection says which of Ramu's servers it was given. */
export type OwnServers = Pick<McpConnection, 'externalUrl'>

/** A server name as providers write it in a tool name. */
const inToolName = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, '_')

/** Whether tools of a server with this name could be taken for Ramu's own, so Ramu never adds it to a thread. */
export const reservedServerName = (name: string) => /^(?:ramu|shared_mcp)(?:_|$)/.test(inToolName(name))

/** Whether Ramu registered this server for the thread; without that, the name is someone else's. */
export function registeredServer(own: OwnServers | undefined, server: McpCallServer): boolean {
  if (!own) return false
  return server === 'ramu' || (server === 'shared_mcp' && !!own.externalUrl)
}

/**
 * Whether a tool name (without any `mcp_` prefix) could belong to one of these servers instead of Ramu's. Ramu's own names
 * are skipped: its registration replaces a configured server of the same name.
 */
export function couldBeAnother(toolName: string, servers: readonly string[]): boolean {
  const own = new Set(['ramu', 'ramu_tools', 'shared_mcp'])
  return servers.some((name) => !own.has(name) && toolName.startsWith(`${inToolName(name)}_`))
}

/**
 * The server a Claude tool call went to. Claude Code says which server serves the tool and where that was defined: Ramu's
 * are the ones it was launched with (`dynamic`). A Claude Code too old to say leaves only the name, where a tool of `ramu`
 * is told from one of `ramu_` or `ramu__x` by its shape; a connector tool cannot be, so it asks.
 */
export function claudeMcpCall(
  toolName: string,
  own: OwnServers | undefined,
  provenance?: { name: string; source: string },
): { server: McpCallServer; tool: string } {
  const [, server, tool] = /^mcp__(ramu|shared_mcp)__(.+)$/.exec(toolName) ?? []
  if (!tool || !registeredServer(own, server as McpCallServer)) return { server: 'other', tool: toolName }
  const ours = provenance
    ? provenance.name === server && provenance.source === 'dynamic'
    : server === 'ramu' && plainToolName(tool)
  return ours ? { server: server as McpCallServer, tool } : { server: 'other', tool: toolName }
}

/** Ramu's tool names are words joined by single underscores, which no `ramu_…` server's prefix leaves behind. */
export const plainToolName = (tool: string) => /^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)*$/.test(tool)
