import type { AgentProvider } from '@ramu/shared/types'
import type { McpConnectorAccountReadiness, McpConnectorConnection, McpConnectorManagement } from '@ramu/shared/mcp'

export type ConnectionAvailability =
  | 'shared'
  | 'approval-needed'
  | 'sign-in-required'
  | 'unreachable'
  | 'not-checked'
  | 'disabled'
  | 'unsupported'
  | 'native-only'

/**
 * What one provider gets from a MCP connector connection, with a reason in English the caller translates. Only a checked
 * catalog with a matching approval on every set-up login of that provider counts as shared; a grant, a provider
 * sign-in or a quota reading never does.
 */
export function connectionAvailability(
  connection: McpConnectorConnection,
  status: McpConnectorManagement['connections'][number]['status'],
  readiness: readonly McpConnectorAccountReadiness[] | undefined,
  provider: AgentProvider,
  providerManaged: McpConnectorManagement['providerManaged'] = [],
): { state: ConnectionAvailability; reason: string } {
  if (!connection.enabled) return { state: 'disabled', reason: 'The connection is disabled.' }
  if (
    connection.enabled &&
    !connection.providers.includes(provider) &&
    providerManaged.some((entry) => entry.provider === provider && entry.name === connection.name)
  )
    return {
      state: 'native-only',
      reason:
        'This provider already has a server with this name that only it manages, and Ramu does not share this one with it.',
    }
  if (!connection.providers.includes(provider))
    return { state: 'disabled', reason: 'This connection is not enabled for this provider.' }
  if (status === 'unsupported')
    return { state: 'unsupported', reason: 'This provider’s runtime cannot use this kind of server.' }
  if (status === 'sign-in-required' || status === 'insufficient-permission')
    return { state: 'sign-in-required', reason: 'Sign in to the service before any login can use it.' }
  if (status === 'failed') return { state: 'unreachable', reason: 'It could not be reached last time.' }
  const logins = (readiness ?? [])
    .filter((entry) => entry.provider === provider)
    .flatMap((entry) =>
      entry.connections.filter((item) => item.connectionId === connection.id).map((item) => item.status),
    )
  if (!logins.length)
    return { state: 'not-checked', reason: 'No login of this provider is set up for shared approvals yet.' }
  if (logins.includes('sign-in-required'))
    return { state: 'sign-in-required', reason: 'A login of this provider needs the service sign-in.' }
  if (logins.includes('approval-needed'))
    return { state: 'approval-needed', reason: 'Review access for a login of this provider.' }
  if (logins.includes('unsupported'))
    return { state: 'unsupported', reason: 'A login of this provider cannot use this connection.' }
  if (logins.includes('not-checked'))
    return { state: 'not-checked', reason: 'Check the connection to verify it for this provider.' }
  return { state: 'shared', reason: 'Checked and approved for every set-up login of this provider.' }
}

export const availabilityLabels: Record<ConnectionAvailability, string> = {
  shared: 'Shared',
  'approval-needed': 'Approval needed',
  'sign-in-required': 'Sign-in required',
  unreachable: 'Cannot be reached',
  'not-checked': 'Not checked',
  disabled: 'Disabled',
  unsupported: 'Unsupported',
  'native-only': 'Native only',
}
