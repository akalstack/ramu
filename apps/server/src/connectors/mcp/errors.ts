import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js'
import {
  OAuthError,
  ServerError,
  TemporarilyUnavailableError,
  TooManyRequestsError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { McpConnectionProblem, McpProblemKind } from '@ramu/shared/mcpProblem'

/** What an agent whose call failed reads; the apps have words of their own for the person. */
const MESSAGES: Record<McpProblemKind, string> = {
  'sign-in-required': 'Sign in to the external service before connecting this server.',
  'insufficient-permission':
    'The external service denied access. Check the selected service account and organization permissions.',
  'service-unavailable': 'The external service is down or did not answer in time. Try again later.',
  'no-network': 'This host could not reach the external service. Check its internet connection, VPN or DNS.',
  'private-address': 'The server leads to a private network address, which was denied.',
  certificate: 'This host could not verify the external service’s security certificate.',
  'wrong-address': 'No MCP server answers at the configured address.',
  'not-mcp': 'The external service did not answer as an MCP server.',
}

/** Safe connection categories may cross the host boundary; upstream response text never does. */
export class McpConnectorConnectionError extends Error {
  constructor(
    readonly kind: McpProblemKind,
    readonly statusCode?: number,
    /** The system's own name for a network failure, such as ENOTFOUND, for the problem log. */
    readonly code?: string,
  ) {
    super(MESSAGES[kind])
  }

  get problem(): McpConnectionProblem {
    return { kind: this.kind, ...(this.statusCode ? { statusCode: this.statusCode } : {}) }
  }
}

const NO_NETWORK = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'EAI_FAIL',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ENETDOWN',
  'EHOSTDOWN',
])
const CERTIFICATE =
  /^(CERT_|ERR_TLS_CERT|ERR_SSL_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_(GET|VERIFY)_|HOSTNAME_MISMATCH|INVALID_CA|EPROTO$)/

/** The first system error code in an error's chain of causes: `fetch failed` keeps the real one a level or two down. */
function systemCode(error: unknown): string | undefined {
  let current: unknown = error
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth++) {
    const { code, cause, errors } = current as { code?: unknown; cause?: unknown; errors?: unknown }
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(code)) return code
    // Every address of a name failed: the last says why as well as any.
    current = cause ?? (Array.isArray(errors) ? errors.at(-1) : undefined)
  }
  return undefined
}

/** A request that got no answer: no way there, an untrusted certificate, or a service that did not respond. */
export function networkProblem(error: unknown): McpConnectorConnectionError {
  const cause = (error as { cause?: unknown } | null)?.cause
  if (cause instanceof McpConnectorConnectionError) return cause
  const code = systemCode(error)
  const kind = !code
    ? 'service-unavailable'
    : NO_NETWORK.has(code)
      ? 'no-network'
      : CERTIFICATE.test(code)
        ? 'certificate'
        : 'service-unavailable'
  return new McpConnectorConnectionError(kind, undefined, code)
}

function statusProblem(status: number): McpProblemKind {
  if (status === 401) return 'sign-in-required'
  if (status === 403) return 'insufficient-permission'
  if (status >= 500 || status === 408 || status === 425 || status === 429) return 'service-unavailable'
  if ((status >= 300 && status < 400) || status === 404 || status === 405 || status === 410) return 'wrong-address'
  return 'not-mcp'
}

/**
 * What went wrong while connecting, as a kind with nothing of the service's own text. `seen` is what the connection
 * observed: its last HTTP status, the status a refresh of the sign-in was refused with, and whether the server refused the saved sign-in, which leaves only signing in again
 * for any later step that failed without a reason of its own.
 */
export function connectionProblem(
  error: unknown,
  seen: { status?: number; refused?: boolean; refresh?: number } = {},
): McpConnectorConnectionError {
  const { status } = seen
  if (error instanceof McpConnectorConnectionError)
    return error.kind === 'wrong-address' && seen.refused
      ? new McpConnectorConnectionError('sign-in-required', error.statusCode)
      : error
  const signIn = () =>
    seen.refresh
      ? new McpConnectorConnectionError('sign-in-required', seen.refresh, 'REFRESH_REFUSED')
      : new McpConnectorConnectionError('sign-in-required', status !== undefined && status >= 400 ? status : undefined)
  if (error instanceof UnauthorizedError) return signIn()
  if (error instanceof StreamableHTTPError && error.code !== undefined && error.code > 0)
    return new McpConnectorConnectionError(statusProblem(error.code), error.code)
  if (error instanceof OAuthError) {
    const busy =
      error instanceof TemporarilyUnavailableError ||
      error instanceof TooManyRequestsError ||
      // Also what an answer that is not an OAuth error becomes, so its status decides.
      (error instanceof ServerError && (status === undefined || statusProblem(status) === 'service-unavailable'))
    return busy ? new McpConnectorConnectionError('service-unavailable', status) : signIn()
  }
  const timedOut =
    (error instanceof McpError &&
      (error.code === ErrorCode.RequestTimeout || error.code === ErrorCode.ConnectionClosed)) ||
    (error instanceof Error && error.name === 'TimeoutError')
  if (timedOut) return new McpConnectorConnectionError('service-unavailable')
  if (seen.refused)
    return status !== undefined && status >= 500
      ? new McpConnectorConnectionError('service-unavailable', status)
      : signIn()
  if (systemCode(error)) return networkProblem(error)
  return new McpConnectorConnectionError('not-mcp', status)
}
