/** What a thread drew on besides its own files: the MCP servers (connectors) and the skills its agents used. */
export interface ThreadSources {
  connectors: string[]
  skills: string[]
}

/** Ramu's own tools are how agents work with Ramu, not a source the thread drew on. */
const OWN_SERVERS = new Set(['ramu'])

/**
 * The servers and skills behind the tool names a thread's agents called. Providers name an MCP tool
 * `mcp__server__tool` or, Antigravity, `mcp_server_tool`; a Skill call names its skill in its input.
 */
export function threadSources(toolNames: readonly string[], skillInputs: readonly string[]): ThreadSources {
  const connectors = new Set<string>()
  for (const name of toolNames) {
    const server = (/^mcp__(.+?)__./.exec(name) ?? /^mcp_([^_]+)_./.exec(name))?.[1]
    if (server && !OWN_SERVERS.has(server.toLowerCase())) connectors.add(server)
  }
  const skills = new Set<string>()
  for (const input of skillInputs) {
    const skill = skillOf(input)
    if (skill) skills.add(skill)
  }
  return { connectors: [...connectors].sort(), skills: [...skills].sort() }
}

function skillOf(input: string): string | null {
  try {
    const value: unknown = JSON.parse(input)
    if (value && typeof value === 'object') {
      const named = (value as Record<string, unknown>).skill ?? (value as Record<string, unknown>).command
      return typeof named === 'string' && named.trim() ? named.trim().replace(/^\//, '') : null
    }
  } catch {
    // A plain-text input names the skill itself.
  }
  const text = input.trim().replace(/^\//, '')
  return text && !/\s/.test(text) && text.length <= 120 ? text : null
}

/** One call of a connector's tool or a skill, as the thread's Sources list it; what it returned is read when opened. */
export interface SourceCall {
  /** The provider's id for the call, which names it with its session. */
  id: string
  sessionId: string
  /** The tool's name as the provider called it. */
  name: string
  /** A Skill call's input, which names the skill. */
  input?: string
}

/** What one call was given and returned, each capped; `truncated` says the result is only its start. */
export interface SourceCallDetail {
  input?: string
  result?: string
  truncated: boolean
  isError: boolean
}

export interface SourceTool {
  /** The tool's own name, which groups its calls. */
  key: string
  /** The tool in words: "Search Jira issues". */
  label: string
  calls: SourceCall[]
}

export interface SourceGroup {
  key: string
  kind: 'connector' | 'skill'
  /** The connector in words ("Atlassian"); a skill group is the skills as a whole. */
  label: string
  count: number
  tools: SourceTool[]
}

/** The server and tool of an MCP tool name in either provider spelling. */
export function mcpParts(name: string): { server: string; tool: string } | null {
  const match = /^mcp__(.+?)__(.+)$/.exec(name) ?? /^mcp_([^_]+)_(.+)$/.exec(name)
  return match ? { server: match[1]!, tool: match[2]! } : null
}

/** Product names that keep their capital inside a tool's name. */
const PROPER_NAMES = new Set([
  'jira',
  'confluence',
  'compass',
  'slack',
  'gmail',
  'github',
  'gitlab',
  'notion',
  'linear',
  'figma',
  'google',
  'asana',
  'canva',
  'hubspot',
  'intercom',
  'bitbucket',
  'atlassian',
  'vercel',
  'sentry',
  'teamwork',
])

const ACRONYMS = new Set([
  'api',
  'cql',
  'id',
  'ids',
  'jql',
  'mcp',
  'pr',
  'sql',
  'ui',
  'url',
  'urls',
  'uri',
  'html',
  'json',
])

/** Words of a name written in camelCase, snake_case, kebab-case or all run together: "searchJiraIssues" → ["search", "Jira", "issues"]. */
function nameWords(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_.:/-]+/)
    .filter(Boolean)
}

/** A tool's name as a sentence: "searchJiraIssuesUsingJql" → "Search Jira issues using JQL". Words keep a capital they were written with. */
export function readableToolName(tool: string): string {
  const words = nameWords(tool).map((word, i) => {
    const lower = word.toLowerCase()
    if (ACRONYMS.has(lower)) return lower.toUpperCase()
    return PROPER_NAMES.has(lower) && i > 0 ? lower.charAt(0).toUpperCase() + lower.slice(1) : lower
  })
  const text = words.join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** A connector's server name in words: "claude_ai_Gmail" → "Claude ai Gmail"; a plain name is only capitalised. */
export function readableServerName(server: string): string {
  // claude.ai's own connectors are named after it (claude_ai_Gmail); the person knows them as Gmail.
  const words = nameWords(server.replace(/^claude[_ -]ai[_ -]/i, '')).map((word) =>
    /[A-Z]/.test(word) ? word : word.toLowerCase(),
  )
  const text = words.join(' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * A thread's calls grouped by connector, then by tool, the most used first. Skill calls are one group of their own,
 * a tool for each skill. Ramu's own tools are left out, as they are of `threadSources`.
 */
export function groupSourceCalls(calls: readonly SourceCall[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>()
  const add = (
    kind: SourceGroup['kind'],
    key: string,
    label: string,
    toolKey: string,
    toolLabel: string,
    call: SourceCall,
  ) => {
    const group = groups.get(key) ?? { key, kind, label, count: 0, tools: [] }
    groups.set(key, group)
    group.count++
    let tool = group.tools.find((entry) => entry.key === toolKey)
    if (!tool) group.tools.push((tool = { key: toolKey, label: toolLabel, calls: [] }))
    tool.calls.push(call)
  }
  for (const call of calls) {
    const parts = mcpParts(call.name)
    if (parts) {
      if (OWN_SERVERS.has(parts.server.toLowerCase())) continue
      add(
        'connector',
        `connector:${parts.server}`,
        readableServerName(parts.server),
        parts.tool,
        readableToolName(parts.tool),
        call,
      )
    } else if (call.name === 'Skill') {
      const skill = call.input ? skillOf(call.input) : null
      if (skill) add('skill', 'skill', 'Skills', skill, skill, call)
    }
  }
  const byUse = <T extends { count: number; label: string }>(a: T, b: T) =>
    b.count - a.count || a.label.localeCompare(b.label)
  const sorted = [...groups.values()].map((group) => ({
    ...group,
    tools: group.tools.sort((a, b) => b.calls.length - a.calls.length || a.label.localeCompare(b.label)),
  }))
  return sorted.sort(byUse)
}

/** The first `limit` of a list, and how many more there are. */
export function capSources<T>(items: readonly T[], limit = 3): { shown: T[]; hidden: number } {
  return { shown: items.slice(0, limit), hidden: Math.max(0, items.length - limit) }
}

/** The fields of a JSON result that say most about it, first: a title or name, a summary, a status and a link. */
export function keyFields(value: unknown): { key: string; value: string }[] {
  const fields: { key: string; value: string }[] = []
  const take = (source: unknown, depth: number) => {
    if (!source || typeof source !== 'object' || fields.length >= 6) return
    if (Array.isArray(source)) return source.slice(0, 1).forEach((item) => take(item, depth + 1))
    const record = source as Record<string, unknown>
    for (const [key, entry] of Object.entries(record)) {
      if (fields.length >= 6) return
      if (typeof entry !== 'string' && typeof entry !== 'number' && typeof entry !== 'boolean') continue
      if (!KEY_FIELD.test(key) || fields.some((field) => field.key === key)) continue
      fields.push({ key, value: String(entry).slice(0, 300) })
    }
    if (depth < 4) for (const entry of Object.values(record)) take(entry, depth + 1)
  }
  take(value, 0)
  return fields
}

const KEY_FIELD = /^(title|name|summary|subject|status|state|key|id|url|html_url|link|self|description|message)$/i
