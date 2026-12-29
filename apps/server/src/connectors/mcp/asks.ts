import type { AgentSettings } from '@ramu/shared/types'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'

/** How a thread's calls to MCP servers are decided, from the thread's own record on this host. */
export interface CallMode {
  access: AgentSettings['access']
  /** In Auto, whether the agent's own reviewer judges each call before it reaches Ramu. */
  reviewed: boolean
}

/** The tool's maker says a person must take part in every call, whatever the access mode. */
export const needsPerson = (tool: Pick<Tool, '_meta'>) => tool._meta?.['anthropic/requiresUserInteraction'] === true

/**
 * Whether a call to a server's tool waits for the person. Full access never asks. Auto leaves it to the agent's own
 * reviewer; an agent without one asks only for what the server marks destructive. That mark is the server's word, so it
 * can add a card there and never takes one away elsewhere. The other modes ask unless the tool is always allowed.
 */
export function callAsks(
  tool: Pick<Tool, '_meta' | 'annotations'>,
  alwaysAllowed: boolean,
  { access, reviewed }: CallMode,
): boolean {
  if (needsPerson(tool)) return true
  if (alwaysAllowed || access === 'full') return false
  if (access !== 'auto') return true
  return !reviewed && tool.annotations?.destructiveHint === true
}
