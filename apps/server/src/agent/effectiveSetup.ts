import { ruleCharacters, ruleDelivery, ruleDeliveryBlock } from '@ramu/shared/rules'
import type { McpConnectionProblem, McpProblemKind } from '@ramu/shared/mcpProblem'
import type { AgentSetupSnapshot, SetupItem, ToolRequirementStatus } from '@ramu/shared/agentSetup'
import { RULE_TOTAL_LIMIT, type AgentProvider, type Rule } from '@ramu/shared/types'
import type { McpConnectorAccountReadiness } from '@ramu/shared/mcp'

export interface SetupInputs {
  sessionId: string
  provider: AgentProvider
  accountId: string
  projectId: string | null
  /** When the thread started: guidance is composed once at that point. */
  startedAt: number
  rules: readonly Rule[]
  /** Servers Ramu adds to this thread's launch from the person's own configuration (names only). */
  addedServers: readonly string[]
  /** Names among `addedServers` and `sharedSkills` whose source file changed after the thread started. */
  changedSources?: readonly string[]
  /** What the live runtime reports, when it reports anything; undefined when it cannot be asked. */
  runtimeServers?: readonly { name: string; status: string }[]
  /** Skills Ramu copies into this login's skill export for the person (names only). */
  sharedSkills: readonly string[]
  /** MCP tools each shared skill asks for (`allowed-tools`), by skill name. */
  skillTools?: Readonly<Record<string, readonly string[]>>
  connections: readonly {
    connectionId?: string
    name: string
    status: McpConnectorAccountReadiness['status']
    /** Its last check or call could not reach the service. */
    unreachable?: boolean
    problem?: McpConnectionProblem
  }[]
  /** Connection ids the provider also loads from its own configuration, and the ones this thread hides. */
  duplicates?: ReadonlySet<string>
  hidden?: readonly string[]
  now: number
}

/** The provider-side name of Ramu's shared MCP gateway (`EXTERNAL_MCP_SERVER`). */
const EXTERNAL_SERVER = 'shared_mcp'

/**
 * What this thread has for the MCP server a skill's tool names. Resolved to the server: the shared gateway
 * (`shared_mcp`) by its connections' readiness, other servers by what the launch added or the runtime reports. A tool's own
 * approval is only known when it is called, so `available` means the server is usable, not that every tool is allowed.
 */
export function resolveSkillTools(
  tools: readonly string[],
  input: Pick<SetupInputs, 'addedServers' | 'runtimeServers' | 'connections'>,
): NonNullable<SetupItem['requires']> {
  return tools.flatMap((tool) => {
    const match = /^mcp__(.+?)__(.+)$/.exec(tool)
    if (!match) return []
    const server = match[1]!
    let status: ToolRequirementStatus
    if (server === EXTERNAL_SERVER) {
      const states = input.connections.map((c) => c.status)
      status = states.includes('ready')
        ? 'available'
        : states.includes('sign-in-required')
          ? 'sign-in-required'
          : states.includes('approval-needed')
            ? 'approval-needed'
            : 'missing'
    } else {
      const reported = input.runtimeServers?.find((s) => s.name === server)
      status = reported
        ? reported.status === 'connected'
          ? 'available'
          : 'not-connected'
        : input.addedServers.includes(server)
          ? 'not-connected'
          : 'missing'
    }
    return [{ tool, server, status }]
  })
}

/** Ramu's own tool servers, never provider-managed. */
const INTERNAL = ['ramu', 'shared_mcp']

const PROVIDER_MANAGED =
  "Managed by the provider. Only it has this server's definition, so Ramu cannot share it with other logins. Manage it in the provider."
const PROVIDER_MANAGED_DOWN =
  "Managed by the provider and not connected. Only it has this server's definition, so Ramu cannot share or repair it. Manage it in the provider."

const DUPLICATE_BOTH =
  'This provider also loads the same server from its own configuration, so the model sees two copies. Choose one for this thread.'
const DUPLICATE_NATIVE =
  "Hidden for this thread. It uses the provider's own copy of this server. Ramu did not change the provider's configuration."

const UNREACHABLE = 'It could not be reached last time. Open it in Customize → MCP servers to see why.'

const unreachableReasons: Partial<Record<McpProblemKind, string>> = {
  'service-unavailable': 'The service was down or did not answer last time. Open it in Customize → MCP servers.',
  'no-network': 'This host had no way to reach it last time. Open it in Customize → MCP servers.',
  'private-address': 'Its name leads to a private network address. Open it in Customize → MCP servers.',
  certificate: 'Its security certificate could not be verified. Open it in Customize → MCP servers.',
  'wrong-address': 'No MCP server answers at its address. Open it in Customize → MCP servers.',
  'not-mcp': 'It answered, but not as an MCP server. Open it in Customize → MCP servers.',
}

/** Why a server's tools are missing here, in one of Ramu's own sentences. */
function downReason(problem: McpConnectionProblem | undefined): string {
  if (!problem) return UNREACHABLE
  if (problem.storeLocked) return 'What is saved for it could not be read: this host’s credential store is locked.'
  if (problem.start)
    return 'Its command did not start or keeps stopping. Open it in Customize → MCP servers to see why.'
  if (problem.statusCode === 429) return 'It had too many requests last time. Try again in a few minutes.'
  return unreachableReasons[problem.kind] ?? UNREACHABLE
}

function hiddenOrBoth(
  connectionId: string,
  { status, unreachable, problem }: SetupInputs['connections'][number],
  hidden: readonly string[],
): Pick<SetupItem, 'state' | 'reason' | 'duplicate'> {
  const native = hidden.includes(connectionId)
  return {
    state: native ? 'omitted' : status === 'ready' ? 'configured' : 'omitted',
    reason: native
      ? DUPLICATE_NATIVE
      : status === 'ready'
        ? DUPLICATE_BOTH
        : unreachable
          ? downReason(problem)
          : connectionReasons[status],
    duplicate: { connectionId, use: native ? 'native' : 'both' },
  }
}

const connectionReasons: Record<McpConnectorAccountReadiness['status'], string> = {
  ready:
    'Checked and approved for this login. Its approved tools reach the thread through the shared_mcp server, and follow the thread’s access mode.',
  'approval-needed': 'Review access for this login in Customize → MCP servers.',
  'sign-in-required': 'Sign in to the service in Customize → MCP servers.',
  unsupported: 'This connection cannot be used from this provider.',
  'not-checked': 'Check this connection in Customize → MCP servers.',
}

/** Servers the runtime reports that neither Ramu's launch nor a shared connection explains. */
export function providerManagedServers(
  input: Pick<SetupInputs, 'addedServers' | 'connections' | 'runtimeServers'>,
): { name: string; status: string }[] {
  const known = new Set([...input.addedServers, ...input.connections.map((connection) => connection.name), ...INTERNAL])
  return (input.runtimeServers ?? []).filter((server) => !known.has(server.name))
}

/**
 * What a thread has from Ramu's agent setup, from the same resolvers a launch uses. It lists names and states only,
 * never rule text, server addresses, headers or credentials, and never claims a runtime loaded or used something it
 * did not report.
 */
export function buildSetupSnapshot(input: SetupInputs): AgentSetupSnapshot {
  const items: SetupItem[] = []
  const reaches = (rule: Rule) =>
    rule.enabled &&
    (rule.projectId === null || rule.projectId === input.projectId) &&
    (rule.providers.length === 0 || rule.providers.includes(input.provider))
  let rulesCharacters = 0
  const reached = input.rules.filter(reaches)
  // Claude Code reads path rules from the rules files Ramu writes; every other runtime receives them as text.
  const nativePaths = (rule: Rule) => rule.activation === 'paths' && input.provider === 'claude-code'
  const asText = (rule: Rule) => rule.activation !== 'manual' && !nativePaths(rule)
  const overSize =
    ruleDeliveryBlock(
      input.provider,
      reached.filter(asText).reduce((sum, rule) => sum + ruleCharacters(rule), 0),
    ) !== null
  for (const rule of reached) {
    if (rule.activation === 'manual') {
      items.push({
        kind: 'rule',
        name: rule.name,
        state: 'omitted',
        reason: 'Manual rule: kept in Settings, not sent on its own.',
      })
      continue
    }
    if (nativePaths(rule)) {
      items.push({
        kind: 'rule',
        name: rule.name,
        state: 'not-observable',
        reason:
          "Written as a Claude Code rules file. Claude loads it when it works on files matching the rule's patterns.",
      })
      continue
    }
    rulesCharacters += ruleCharacters(rule)
    if (overSize) {
      items.push({
        kind: 'rule',
        name: rule.name,
        state: 'omitted',
        reason:
          'Not sent: these rules are over the size this runtime can receive. Shorten or turn off a rule in Settings → Permissions.',
      })
      continue
    }
    const changed = rule.updatedAt > input.startedAt
    items.push({
      kind: 'rule',
      name: rule.name,
      state: changed ? 'needs-refresh' : 'delivered',
      reason: changed
        ? ruleDelivery(input.provider).path === 'first-message'
          ? 'Changed after this thread started. The changed rules are sent with your next message.'
          : 'Changed after this thread started. It applies to a new thread; a running thread keeps what it was given.'
        : `${ruleDelivery(input.provider).detail} Whether the model followed it is not observable.`,
    })
  }
  const stale = new Set(input.changedSources ?? [])
  // Runtimes Ramu launches as runners restart on the same session with the next message; Claude keeps what it started with.
  const staleReason =
    input.provider === 'claude-code'
      ? 'Its source file changed after this thread started. New threads use the current version, and this one keeps what it was given.'
      : 'Its source file changed after this thread started. The change applies to your next message once nothing is running.'
  for (const name of input.addedServers) {
    const reported = input.runtimeServers?.find((server) => server.name === name)
    if (stale.has(`server:${name}`)) {
      items.push({ kind: 'native-mcp', name, state: 'needs-refresh', reason: staleReason })
      continue
    }
    items.push(
      reported?.status === 'connected'
        ? {
            kind: 'native-mcp',
            name,
            state: 'runtime-confirmed',
            reason: 'The runtime reports this server as connected.',
          }
        : reported
          ? {
              kind: 'native-mcp',
              name,
              state: 'configured',
              reason: 'The runtime reports this server as not connected.',
            }
          : {
              kind: 'native-mcp',
              name,
              state: 'configured',
              reason: input.runtimeServers
                ? 'Added to the launch; the runtime has not reported this server.'
                : 'Added to the launch; this runtime does not report its servers.',
            },
    )
  }
  // Servers only the provider knows (its own account connectors, plugins, managed config): Ramu cannot read a definition,
  // so it cannot share them, and it never rewrites the provider's configuration to change that.
  for (const server of providerManagedServers(input)) {
    items.push({
      kind: 'native-mcp',
      name: server.name,
      state: server.status === 'connected' ? 'runtime-confirmed' : 'configured',
      reason: server.status === 'connected' ? PROVIDER_MANAGED : PROVIDER_MANAGED_DOWN,
    })
  }
  for (const name of input.sharedSkills) {
    const requires = resolveSkillTools(input.skillTools?.[name] ?? [], input)
    const unmet = requires.some((r) => r.status !== 'available')
    items.push({
      ...(stale.has(`skill:${name}`)
        ? { kind: 'skill' as const, name, state: 'needs-refresh' as const, reason: staleReason }
        : {
            kind: 'skill' as const,
            name,
            state: 'configured' as const,
            reason: unmet
              ? "Copied to this login's skill export for new threads. Some MCP tools it needs aren't ready here, so it may not work fully."
              : "Copied into this login's skill export for new threads. Ramu cannot see whether the model reads a skill.",
          }),
      ...(requires.length ? { requires } : {}),
    })
  }
  for (const connection of input.connections)
    items.push({
      kind: 'mcp-connector',
      name: connection.name,
      ...(connection.connectionId && input.duplicates?.has(connection.connectionId)
        ? hiddenOrBoth(connection.connectionId, connection, input.hidden ?? [])
        : {
            state: connection.status === 'ready' ? 'configured' : 'omitted',
            reason: connection.unreachable ? downReason(connection.problem) : connectionReasons[connection.status],
          }),
    })
  return {
    sessionId: input.sessionId,
    projectId: input.projectId,
    provider: input.provider,
    accountId: input.accountId,
    generatedAt: input.now,
    rulesCharacters,
    rulesLimit: RULE_TOTAL_LIMIT,
    items,
  }
}
