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
