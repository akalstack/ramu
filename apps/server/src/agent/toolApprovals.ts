// Which MCP calls skip the provider's own approval card, decided the same way for every provider from Ramu's autonomy
// policy (packages/shared/src/autonomy.ts). A call skips it when Ramu already decides on the host: the policy runs it
// by itself or with Undo, the tool's handler asks the person itself, or the person's access mode trusts Ramu's server.
import { autonomyGroup, autonomyTier } from '@ramu/shared/autonomy'
import { removedTool } from '@ramu/shared/toolNames'
import type { AgentSettings } from '@ramu/shared/types'

const gated = (name: string, input?: unknown) => {
  // It only answers that it is gone, which nobody needs to allow.
  if (removedTool(name)) return true
  if (autonomyTier(name, input) !== 'ask') return true
  // Going ahead anyway (force, a publish) waits for the person even where the handler would show its own card.
  const args = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return !!autonomyGroup(name)?.ownCard && args.force !== true
}

/** A Ramu tool by its bare name; a deferred call through tool_invoke is judged by the tool it invokes. */
export function selfGatedRamuTool(name: string, input?: Record<string, unknown>): boolean {
  if (name === 'tool_invoke') return typeof input?.name === 'string' && gated(input.name, input.arguments)
  return gated(name, input)
}

/** The server a provider-side MCP call went to, as far as the approval card needs to know. */
export type McpCallServer = 'ramu' | 'shared_mcp' | 'other'

/**
 * True when Ramu answers a provider's approval request for this MCP call itself, without a card. Auto and Full trust
 * Ramu's own server, whose handlers still check scope; MCP connector tools are authorized again by the gateway on every
 * call, which asks the person when the approval requires it, so a provider card would ask twice for one call.
 */
export function mcpCallSkipsCard(
  access: AgentSettings['access'],
  server: McpCallServer,
  tool: string,
  input?: Record<string, unknown>,
): boolean {
  if (server === 'shared_mcp') return true
  if (server !== 'ramu') return false
  return access === 'auto' || access === 'full' || selfGatedRamuTool(tool, input)
}
