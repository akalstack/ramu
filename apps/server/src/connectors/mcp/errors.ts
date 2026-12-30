import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js'
import {
  OAuthError,
  ServerError,
  TemporarilyUnavailableError,
  TooManyRequestsError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import type { McpConnectionProblem, McpProblemKind, McpStartFailure } from '@ramu/shared/mcpProblem'

/** What an agent reads when a server cannot be used; the apps have words of their own for the person. */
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

type ProblemDetail = Omit<McpConnectionProblem, 'kind' | 'statusCode' | 'signIn'>

const START_MESSAGES: Record<McpStartFailure, string> = {
  'not-found': 'The command of this MCP server was not found on this host.',
  'no-folder': 'The working folder of this MCP server was not found on this host.',
  exited: 'The command of this MCP server ended before it was ready.',
  'no-answer': 'The command of this MCP server started but did not answer in time.',
  stopped: 'The command of this MCP server keeps stopping. Try again in a few minutes.',
}

function messageOf(kind: McpProblemKind, statusCode: number | undefined, detail: ProblemDetail): string {
  if (detail.start) return START_MESSAGES[detail.start]
  if (detail.storeLocked)
    return 'The secure credential store of this host is unavailable or locked, so what is saved for this server could not be read.'
  if (detail.moreAccess)
    return 'This needs a sign-in to the external service, or more access than the one there is has. The person can allow it in Customize → MCP servers. The other tools of this server still work.'
  if (statusCode === 429)
    return `The external service has too many requests. ${detail.retryAfter ? `Try again in ${detail.retryAfter} seconds.` : 'Try again later.'}`
  return MESSAGES[kind]
}

/** Safe connection categories may cross the host boundary; upstream response text never does. */
export class McpConnectorConnectionError extends Error {
  constructor(
    readonly kind: McpProblemKind,
    readonly statusCode?: number,
    /** The system's own name for a network failure, such as ENOTFOUND, for the problem log. */
    readonly code?: string,
    readonly detail: ProblemDetail = {},
    /** The access the server asked for, which is its own text: only a sign-in uses it, and nothing shows or logs it. */
    readonly wantedScope?: string,
  ) {
    super(messageOf(kind, statusCode, detail))
  }

  get problem(): McpConnectionProblem {
    return { kind: this.kind, ...(this.statusCode ? { statusCode: this.statusCode } : {}), ...this.detail }
  }
}

/** An answer Ramu stopped reading because of its size; the tool that sent it did run. */
export class McpAnswerTooLarge extends Error {
  constructor() {
    super('MCP response exceeds the supported size')
  }
}

/** A stream that ended before the answer it was opened for arrived. */
export class McpAnswerLost extends Error {
  constructor() {
    super('The connection ended before the answer arrived')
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

const CONNECTION_LOST = 'CONNECTION_LOST'
const SESSION_ENDED = 'SESSION_ENDED'
/** A connection that was there and dropped, unlike one that was refused or never answered. */
const DROPPED = new Set([CONNECTION_LOST, SESSION_ENDED, 'ECONNRESET', 'ECONNABORTED', 'EPIPE', 'UND_ERR_SOCKET'])
const NEVER_CONNECTED = new Set([...NO_NETWORK, 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT'])

/** The SDK's own notice, not a service's error: services use the same code for whatever they like. */
const isLost = (error: unknown) =>
  error instanceof McpError &&
  error.code === ErrorCode.ConnectionClosed &&
  (error.data instanceof McpAnswerLost || (error.data === undefined && /: Connection closed$/.test(error.message)))
const ranOut = (error: McpError) =>
  error.code === ErrorCode.RequestTimeout &&
  !!error.data &&
  typeof error.data === 'object' &&
  ('timeout' in error.data || 'maxTotalTimeout' in error.data)

/** Whether connecting once more may help: the connection dropped, or the service had ended its session. */
export const wasDropped = (error: unknown) =>
  error instanceof McpConnectorConnectionError && error.code !== undefined && DROPPED.has(error.code)

/** An address that answered as an MCP server before and is not found now: the service ended the session. */
export const sessionEnded = (statusCode?: number) =>
  new McpConnectorConnectionError('service-unavailable', statusCode, SESSION_ENDED)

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
  if (timedOut)
    return new McpConnectorConnectionError(
      'service-unavailable',
      undefined,
      isLost(error) ? CONNECTION_LOST : undefined,
    )
  if (seen.refused)
    return status !== undefined && status >= 500
      ? new McpConnectorConnectionError('service-unavailable', status)
      : signIn()
  if (systemCode(error)) return networkProblem(error)
  return new McpConnectorConnectionError('not-mcp', status)
}

/**
 * Why a tool call failed, in words of Ramu's own, for the agent and the person. `outcome` is what is known about the
 * tool: `tool-error` when the service answered without running it or with an error, `completed` when it ran but its
 * answer could not be used, and `unknown` when it may have run.
 */
export class McpToolCallError extends Error {
  constructor(
    why: string,
    readonly outcome: 'tool-error' | 'completed' | 'unknown',
    consequence: string,
    /** What it says about the server itself, when that is for the person to fix. */
    readonly connection?: McpConnectorConnectionError,
    /** The service no longer knows this session, so the next call needs a new one. */
    readonly sessionEnded = false,
  ) {
    super(`${why} ${consequence}`)
  }
}

/**
 * Sorts out a failed call. `readOnly` is the server's own word about its tool, so it only decides how the failure is
 * worded: a call is never sent again here, whatever the tool says about itself.
 */
export function toolCallProblem(error: unknown, readOnly: boolean, stopped: boolean): McpToolCallError {
  const ran = readOnly
    ? 'The tool ran and only reads, so it can be called again.'
    : 'The tool did run. Inspect the service before calling it again.'
  const maybe = readOnly
    ? 'The tool only reads, so it can be called again.'
    : 'The write outcome is unknown. Inspect the service before trying again.'
  const notRun = 'The tool did not run.'
  if (stopped) return new McpToolCallError('The call was cancelled while the tool was working.', 'unknown', maybe)
  const cause = error instanceof McpError ? error.data : error
  if (cause instanceof McpAnswerTooLarge)
    return new McpToolCallError('The answer is larger than Ramu accepts. Ask for less at once.', 'completed', ran)
  if (error instanceof McpError) {
    if (isLost(error))
      return new McpToolCallError('The connection to the service was lost during the call.', 'unknown', maybe)
    if (ranOut(error)) return new McpToolCallError('The service did not finish the call in time.', 'unknown', maybe)
    // The SDK checks the answer against the tool's own output schema and reports a mismatch as an error of its own.
    if (/ has an output schema but did not |tructured content/.test(error.message))
      return new McpToolCallError('The answer does not match what the tool says it returns.', 'completed', ran)
    if (error.code === ErrorCode.InvalidParams)
      return new McpToolCallError('The service did not accept the arguments of this call.', 'tool-error', notRun)
    if (error.code === ErrorCode.MethodNotFound)
      return new McpToolCallError('The service does not know this tool any more.', 'tool-error', notRun)
    return new McpToolCallError('The service answered with an error instead of a result.', 'tool-error', maybe)
  }
  const problem = connectionProblem(error)
  // Refused at the door, or never reached: the request did not get as far as a tool.
  const refused =
    problem.statusCode === 429 || problem.kind === 'sign-in-required' || problem.kind === 'insufficient-permission'
  const unsent =
    problem.kind === 'no-network' ||
    problem.kind === 'certificate' ||
    problem.kind === 'private-address' ||
    (problem.code !== undefined && NEVER_CONNECTED.has(problem.code))
  if (refused || unsent) return new McpToolCallError(problem.message, 'tool-error', notRun, problem)
  if (problem.kind === 'wrong-address')
    return new McpToolCallError(
      'The service had ended its session. The next call starts a new one.',
      'unknown',
      maybe,
      undefined,
      true,
    )
  if (wasDropped(problem))
    return new McpToolCallError('The connection to the service was lost during the call.', 'unknown', maybe)
  if (problem.kind === 'service-unavailable') return new McpToolCallError(problem.message, 'unknown', maybe)
  return new McpToolCallError('The external tool did not return a usable response.', 'unknown', maybe)
}
