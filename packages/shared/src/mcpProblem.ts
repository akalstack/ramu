import { displayName } from './browseCatalog'
import type { McpConnectorManagement } from './mcp'

/** Why a server could not be used, as a kind that carries nothing the service said. */
export type McpProblemKind =
  | 'sign-in-required'
  | 'insufficient-permission'
  | 'service-unavailable'
  | 'no-network'
  | 'private-address'
  | 'certificate'
  | 'wrong-address'
  | 'not-mcp'

/** How a sign-in the person started ended without one. */
export type McpSignInFailure = 'cancelled' | 'timed-out' | 'declined' | 'unfinished' | 'unsupported'

export interface McpConnectionProblem {
  kind: McpProblemKind
  /** The HTTP status behind it, when the service answered. */
  statusCode?: number
  signIn?: McpSignInFailure
  /** Seconds the service asked to be left alone for; with status 429, it had too many requests. */
  retryAfter?: number
  /** The sign-in works, but the server named access it does not include: signing in again asks for it. */
  moreAccess?: true
  /** This host's credential store is locked or missing, so what was saved could not be read; it is still there. */
  storeLocked?: true
  /** How a local command failed to become a running server. */
  start?: McpStartFailure
  /** The code the command ended with, when it ended by itself. */
  exitCode?: number
  /** Where the address redirects to, for the person to take over; without a query, and never followed by itself. */
  movedTo?: string
  /** It answers only in the older SSE way, which Ramu does not speak. */
  oldTransport?: true
}

/** `stopped`: it started and ended so often that it is left alone for a while. */
export type McpStartFailure = 'not-found' | 'exited' | 'no-answer' | 'stopped'

/** What the person can do about it, offered beside the sentence. */
export type McpProblemAction = 'sign-in' | 'try-again' | 'edit' | 'connector'

export interface McpProblemView {
  /** Two or three words in place of "On for …". */
  state: string
  text: string
  action: McpProblemAction | null
}

type Entry = McpConnectorManagement['connections'][number]
type Translate = (text: string, values?: Record<string, string | number>) => string

/** The name the person knows a server by: the connector it comes with, such as Jira for Atlassian's, else its own. */
const mcpServerLabel = (entry: Pick<Entry, 'connection' | 'connector'>): string =>
  displayName(entry.connector?.name ?? entry.connection.name)

/** The host of a remote server's address, which says more in little room than its start does; null for a command. */
export function mcpServerHost(connection: Entry['connection']): string | null {
  if (connection.transport.type !== 'http') return null
  try {
    return new URL(connection.transport.url).host
  } catch {
    return connection.transport.url
  }
}

/** The kind a host reports, or the one its status names on a host that predates kinds. */
function kindOf(entry: Entry): McpConnectionProblem | null {
  if (entry.status === 'sign-in-required' || entry.status === 'insufficient-permission')
    return entry.problem ?? { kind: entry.status }
  return entry.status === 'failed' ? (entry.problem ?? null) : null
}

const SIGN_IN_FAILED: Record<McpSignInFailure, string | null> = {
  cancelled: null,
  'timed-out': 'The sign-in to {name} timed out. Start it again.',
  declined: '{name} declined the sign-in. Start it again.',
  unfinished: 'The sign-in to {name} could not be finished. Start it again.',
  unsupported: '{name} did not offer a sign-in Ramu can use.',
}

/**
 * What keeps a server from being used, in one sentence, and what to do about it; null while nothing is known to be
 * wrong. A server from a connector is never edited here, so its address problems ask for nothing the person cannot do.
 */
export function mcpProblemView(entry: Entry, t: Translate): McpProblemView | null {
  const { connection } = entry
  if (!connection.enabled) return null
  if (entry.status === 'unsupported')
    return { state: t('Not supported'), text: t(entry.reason ?? 'Could not connect'), action: null }
  const problem = kindOf(entry)
  const unreachable = t('Cannot be reached')
  if (!problem)
    return entry.status === 'failed'
      ? { state: unreachable, text: t(entry.reason ?? 'Could not connect'), action: 'try-again' }
      : null
  const name = mcpServerLabel(entry)
  const host = mcpServerHost(connection) ?? name
  const owned = !!entry.connector
  const refs = connection.transport.type === 'http' ? Object.keys(connection.transport.headerSecretRefs) : []
  const signedIn = refs.includes('mcp-oauth')
  // A server set up with a key of its own has no sign-in page to offer.
  const keyed = refs.length > 0 && !signedIn
  const newKey: McpProblemAction = owned ? 'connector' : 'edit'
  const fixAddress: McpProblemAction = owned ? 'try-again' : 'edit'
  switch (problem.kind) {
    case 'sign-in-required': {
      if (keyed)
        return {
          state: t('Needs a new key'),
          text: t('The saved key for {name} does not work. Enter a new one.', { name }),
          action: newKey,
        }
      const failed = problem.signIn && SIGN_IN_FAILED[problem.signIn]
      return {
        state: t('Needs sign-in'),
        text: failed
          ? t(failed, { name })
          : signedIn
            ? t('Your sign-in to {name} has ended. Sign in again.', { name })
            : t('{name} asks you to sign in with your account.', { name }),
        action: 'sign-in',
      }
    }
    case 'insufficient-permission':
      return {
        state: t('No permission'),
        text: t('{name} does not allow this account. Sign in with another one, or ask its admin for access.', { name }),
        action: keyed ? newKey : 'sign-in',
      }
    case 'service-unavailable':
      return {
        state: unreachable,
        text: t('{name} is down or slow to answer. Try again in a few minutes.', { name }),
        action: 'try-again',
      }
    case 'no-network':
      return {
        state: unreachable,
        text: t('This host could not reach {host}. Check its internet connection, VPN or DNS.', { host }),
        action: 'try-again',
      }
    case 'private-address':
      return {
        state: unreachable,
        text: owned
          ? t('{host} leads to a private network address here. Check this host’s VPN or DNS filter.', { host })
          : t('{host} leads to a private network address. If the server is yours, allow that in its settings.', {
              host,
            }),
        action: fixAddress,
      }
    case 'certificate':
      return {
        state: unreachable,
        text: t('This host could not verify the security certificate of {host}. A proxy or VPN can cause this.', {
          host,
        }),
        action: 'try-again',
      }
    case 'wrong-address':
      return {
        state: owned ? unreachable : t('Wrong address'),
        text: owned
          ? t('{name} no longer answers at the address Ramu uses. Update Ramu, then try again.', { name })
          : t('No MCP server answers at this address. Check it.'),
        action: fixAddress,
      }
    case 'not-mcp':
      return {
        state: owned ? unreachable : t('Wrong address'),
        text: owned
          ? t('{name} gave an answer Ramu could not read. Try again in a few minutes.', { name })
          : t('{host} answered, but not as an MCP server. Check the address.', { host }),
        action: fixAddress,
      }
  }
}
