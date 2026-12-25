// Tools suggested while a thread runs. The thread's agent suggests most of them with `tool_suggest` when it judges one
// would help; a cheap rule adds the clearest case without asking a model: a link a known service's tool handles.
import { RECOMMENDED_MCP_SERVERS, linkMatches } from './mcpCatalog'

/** A recommended MCP connector by its catalog name, or a skill in skills.sh. */
export type SuggestedTool =
  | { kind: 'mcp'; name: string }
  /** `source` is the skill's GitHub repository (`owner/repo`), `name` the skill in it. */
  | { kind: 'skill'; source: string; name: string }
  /** A plugin Ramu's index lists, by name; installing it goes through its permission screen in Customize → Browse. */
  | { kind: 'plugin'; name: string }

export type SuggestionReason =
  | { kind: 'link'; host: string }
  /** A file in the project points to the plugin, such as `fly.toml`. Offered once per project. */
  | { kind: 'project'; file: string }
  /** The agent's own one-sentence reason, and where it thinks the tool belongs. */
  | { kind: 'agent'; reason: string; scope: 'project' | 'everywhere' }

/** One suggestion as the host keeps it; whether it is on is read from the host each time the card is drawn. */
export interface ToolSuggestionCard {
  id: string
  sessionId: string
  taskId: string
  projectId: string
  tool: SuggestedTool
  /** The service's own name, such as Figma. */
  title: string
  /** What it lets an agent do. */
  description: string
  /** The service asks the person to sign in before its tools work. */
  signIn: boolean
  reason: SuggestionReason
  /** **Not now**: hidden for this project. */
  dismissed: boolean
  createdAt: number
}

export type ToolSuggestionStatus =
  | { state: 'open' }
  | { state: 'dismissed' }
  | { state: 'on' }
  /** The server is added but no agent has it yet, such as after a sign-in. */
  | { state: 'added'; connectionId: string }
  | { state: 'sign-in'; connectionId: string }

export interface ToolSuggestionView {
  card: ToolSuggestionCard
  status: ToolSuggestionStatus
  /** Turning tools on is for the computer running the host, as in Customize. */
  canTurnOn: boolean
  /** Viewer devices see the card without its buttons. */
  canAnswer: boolean
}

export const toolKey = (tool: SuggestedTool) =>
  tool.kind === 'skill' ? `skill:${tool.source}/${tool.name}` : `${tool.kind}:${tool.name}`

/** Suggestions one thread's agent may make, so an agent can't fill a thread with cards. */
export const AGENT_SUGGESTIONS_PER_THREAD = 3

const LINK = /\bhttps?:\/\/[^\s<>()[\]{}"'`]+/gi

/** The web links in a piece of text, at most `limit`. */
export function linksIn(text: string, limit = 20): URL[] {
  const out: URL[] = []
  for (const match of text.slice(0, 20_000).matchAll(LINK)) {
    try {
      out.push(new URL(match[0].replace(/[.,;:!?]+$/, '')))
    } catch {
      // Not a link after all, such as a lone `https://`.
    }
    if (out.length >= limit) break
  }
  return out
}

/** The recommended server a link belongs to. */
export function toolForLink(url: URL): SuggestedTool | null {
  const server = RECOMMENDED_MCP_SERVERS.find((entry) => entry.links?.some((rule) => linkMatches(url, rule)))
  return server ? { kind: 'mcp', name: server.name } : null
}

/** Why a tool is suggested, as an English copy key and its values for the person's language. */
export function reasonCopy(reason: SuggestionReason): { text: string; values: Record<string, string | number> } {
  if (reason.kind === 'link') return { text: 'This thread links to {0}.', values: { 0: reason.host } }
  if (reason.kind === 'project') return { text: 'This repository has {0}.', values: { 0: reason.file } }
  return { text: 'Suggested by the agent: {0}', values: { 0: reason.reason } }
}
