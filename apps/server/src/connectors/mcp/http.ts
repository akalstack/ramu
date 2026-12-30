import { lookup } from 'node:dns/promises'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { Agent, fetch as request, type Dispatcher } from 'undici'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { extractWWWAuthenticateParams } from '@modelcontextprotocol/sdk/client/auth.js'
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js'
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { CredentialAbsentError } from '../../credentials/store'
import type { HostSecretReader } from './stdio'
import {
  connectionProblem,
  McpAnswerLost,
  McpAnswerTooLarge,
  McpConnectorConnectionError,
  networkProblem,
} from './errors'
import {
  HostOAuthProvider,
  isTokenRefresh,
  lockedOAuthRecord,
  OAUTH_REFERENCE_NAME,
  shareTokenRefresh,
  type StoredOAuth,
} from './oauth'

const privateV4 = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  privateV4.addSubnet(address, prefix, 'ipv4')
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')
const specialV6 = new BlockList()
specialV6.addSubnet('2001::', 23, 'ipv6')
specialV6.addSubnet('2001:db8::', 32, 'ipv6')
specialV6.addSubnet('2002::', 16, 'ipv6')

export function isPublicMcpAddress(address: string): boolean {
  const family = isIP(address)
  return family === 4
    ? !privateV4.check(address, 'ipv4')
    : family === 6 && globalV6.check(address, 'ipv6') && !specialV6.check(address, 'ipv6')
}

/** The vetted DNS answers are the addresses actually used by the socket, avoiding a second DNS lookup/rebinding gap. */
export function mcpConnectorLookup(allowPrivate: boolean, resolve = lookup): LookupFunction {
  return (hostname, options, callback) => {
    void resolve(hostname, { all: true, verbatim: true })
      .then((addresses) => {
        if (!addresses.length || (!allowPrivate && addresses.some((entry) => !isPublicMcpAddress(entry.address))))
          throw new McpConnectorConnectionError('private-address')
        const selected = options.family ? addresses.filter((entry) => entry.family === options.family) : addresses
        if (!selected.length) throw new Error('No supported address for the MCP server')
        if (options.all) callback(null, selected)
        else callback(null, selected[0]!.address, selected[0]!.family)
      })
      .catch((error: NodeJS.ErrnoException) =>
        callback(
          error instanceof McpConnectorConnectionError
            ? error
            : Object.assign(new Error('MCP server network access was unavailable'), { code: error.code }),
          '',
          0,
        ),
      )
  }
}

/** Most services answer at once; a tool may work for as long as a call may take before its answer begins. */
const HEADERS_MS = 15_000
const TOOL_HEADERS_MS = 16 * 60_000

interface SentMessage {
  id?: number | string
  method?: string
  params?: { requestId?: unknown }
}

/** The JSON-RPC message in a request of Ramu's own; an authorization request carries none. */
function messageIn(body: unknown): SentMessage | null {
  if (typeof body !== 'string') return null
  try {
    const message = JSON.parse(body) as unknown
    return message && typeof message === 'object' && !Array.isArray(message) ? (message as SentMessage) : null
  } catch {
    return null
  }
}

/**
 * The address a server says it moved to, only as one the person could type here themselves. A 302 or 303 is left out:
 * it is how a web page sends someone to sign in, not how a server moves.
 */
function newAddress(status: number, location: string | null, from: URL): string | null {
  if (![301, 307, 308].includes(status) || !location || !URL.canParse(location, from.href)) return null
  const to = new URL(location, from.href)
  to.search = ''
  to.hash = ''
  if (to.protocol !== 'https:' || to.username || to.password || to.href.length > 500 || to.href === from.href)
    return null
  return to.href
}

/** Each upstream session gets its own TLS pool and exact-origin fetch boundary. */
export function mcpConnectorHttpFetch(endpoint: string, allowPrivate = false, dispatcher?: Dispatcher, oauth = false) {
  const origin = new URL(endpoint)
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash)
    throw new Error('Use an HTTPS MCP URL without credentials, query parameters or fragments')
  const literal = origin.hostname.replace(/^\[|\]$/g, '')
  if (isIP(literal) && !allowPrivate && !isPublicMcpAddress(literal))
    throw new McpConnectorConnectionError('private-address')
  const agent =
    dispatcher ??
    new Agent({
      // The server's own stream holds one, up to four calls that only read run at once, and stopping one needs another.
      connections: 6,
      pipelining: 1,
      // Sign-in talks to the authorization server too; each origin still gets the same vetted-address lookup.
      maxOrigins: oauth ? 4 : 1,
      headersTimeout: TOOL_HEADERS_MS,
      bodyTimeout: 60_000,
      connect: { lookup: mcpConnectorLookup(allowPrivate), timeout: 15_000 },
    })
  const headerRecord = (headers: Headers) => {
    const record: Record<string, string> = {}
    headers.forEach((value, key) => {
      record[key] = value
    })
    return record
  }
  const fetch: FetchLike = async (input, init = {}) => {
    const url = new URL(input)
    const sameOrigin = url.origin === origin.origin
    if (
      (!sameOrigin && !(oauth && url.protocol === 'https:' && !isIP(url.hostname.replace(/^\[|\]$/g, '')))) ||
      url.username ||
      url.password ||
      url.hash
    )
      throw new Error('Cross-origin MCP requests are not permitted')
    // Nothing meant for the MCP server (static headers, its bearer token) follows a request to another origin.
    const outgoing = new Headers(init.headers)
    if (!sameOrigin)
      for (const name of (() => {
        const names: string[] = []
        outgoing.forEach((_value, key) => names.push(key))
        return names
      })()) {
        const allowed =
          name === 'content-type' ||
          name === 'accept' ||
          (name === 'authorization' && /^Basic /i.test(outgoing.get(name) ?? ''))
        if (!allowed) outgoing.delete(name)
      }
    const headersLate = new AbortController()
    const waiting =
      messageIn(init.body)?.method === 'tools/call'
        ? undefined
        : setTimeout(() => headersLate.abort(new DOMException('No answer in time', 'TimeoutError')), HEADERS_MS)
    // No proxy or global dispatcher is used. Redirects, cookies and credential-bearing origin changes are never automatic.
    const response = await request(url, {
      method: init.method,
      headers: Object.fromEntries(outgoing as unknown as Iterable<[string, string]>),
      body: init.body as string | undefined,
      signal: AbortSignal.any([headersLate.signal, ...(init.signal ? [init.signal] : [])]),
      dispatcher: agent,
      redirect: 'manual',
    })
      .catch((error: unknown) => {
        if (init.signal?.aborted) throw error
        throw networkProblem(error)
      })
      .finally(() => clearTimeout(waiting))
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      const movedTo =
        url.href === origin.href ? newAddress(response.status, response.headers.get('location'), url) : null
      throw new McpConnectorConnectionError('wrong-address', response.status, undefined, movedTo ? { movedTo } : {})
    }
    const limit = 4 * 1024 * 1024
    if (Number(response.headers.get('content-length') ?? 0) > limit) {
      await response.body?.cancel()
      throw new McpAnswerTooLarge()
    }
    let bytes = 0
    const body =
      (response.body as ReadableStream<Uint8Array> | null)?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength
            if (bytes > limit) throw new McpAnswerTooLarge()
            controller.enqueue(chunk)
          },
        }) as never,
      ) ?? null
    return new Response(body as BodyInit | null, {
      status: response.status,
      statusText: response.statusText,
      headers: headerRecord(response.headers as unknown as Headers),
    })
  }
  return { fetch, close: () => agent.destroy() }
}

/** The seconds a busy service asks for, as a number or a date, within an hour; absent when it names none. */
function retryAfter(response: Response): { retryAfter?: number } {
  const value = response.headers.get('retry-after')?.trim()
  if (!value) return {}
  const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000
  return seconds > 0 ? { retryAfter: Math.min(Math.ceil(seconds), 3600) } : {}
}

/** The access a 403 names as missing, unless the sign-in already has all of it: asking again would change nothing. */
function missingScope(response: Response, granted: string | undefined): string | undefined {
  const { error, scope } = extractWWWAuthenticateParams(response)
  if (error !== 'insufficient_scope' || !scope || scope.length > 2000) return undefined
  // The characters a scope may have (RFC 6749), so nothing else a service writes there is passed on.
  const wanted = scope.split(' ').filter((entry) => /^[\x21\x23-\x5B\x5D-\x7E]+$/.test(entry))
  const have = new Set(granted?.split(' '))
  return wanted.some((entry) => !have.has(entry)) ? wanted.join(' ') : undefined
}

/** Passes a stream on and says once how it ended. */
function watched(body: ReadableStream<Uint8Array>, ended: (error?: unknown) => void): ReadableStream<Uint8Array> {
  const reader = body.getReader()
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (!done) return controller.enqueue(value)
        controller.close()
        ended()
      } catch (error) {
        controller.error(error)
        ended(error)
      }
    },
    cancel: (reason) => reader.cancel(reason),
  })
}

/** What is gone from the store has to be entered again; a store that is only locked still has it. */
const unreadable = (error: unknown) =>
  error instanceof CredentialAbsentError || error instanceof SyntaxError
    ? new McpConnectorConnectionError('sign-in-required', undefined, 'CREDENTIAL_UNREADABLE')
    : new McpConnectorConnectionError('service-unavailable', undefined, 'CREDENTIAL_STORE_LOCKED', {
        storeLocked: true,
      })

/** Whether a server that refused the current transport answers the way the one before it did: a stream for a GET. */
async function speaksOldTransport(send: FetchLike, endpoint: URL, own: Headers, signal: AbortSignal) {
  const headers = new Headers(own)
  headers.set('accept', 'text/event-stream')
  try {
    const response = await send(endpoint, {
      headers,
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    })
    await response.body?.cancel()
    return response.ok && !!response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')
  } catch {
    return false
  }
}

export async function connectMcpConnectorHttp(
  connection: McpConnectorConnection,
  signal: AbortSignal,
  secrets?: HostSecretReader,
  dispatcher?: Dispatcher,
): Promise<Client> {
  if (connection.transport.type !== 'http') throw new Error('This connection needs a stdio MCP client')
  signal.throwIfAborted()
  const headers = new Headers()
  const oauthReference = connection.transport.headerSecretRefs[OAUTH_REFERENCE_NAME]
  const record = oauthReference
    ? {
        hostId: connection.hostId,
        connectionId: connection.id,
        serviceAccountId: connection.serviceAccountId,
        reference: oauthReference,
      }
    : undefined
  let authProvider: HostOAuthProvider | undefined
  if (record) {
    if (!secrets?.write) throw new Error('Set up a secure host credential store before using signed-in servers')
    const store = secrets
    const recordStore = lockedOAuthRecord(
      record,
      async () => {
        try {
          return JSON.parse(await store.read(record!)) as StoredOAuth
        } catch (error) {
          throw unreadable(error)
        }
      },
      (value) => store.write!(record!, JSON.stringify(value)),
    )
    // Refresh needs stored tokens; with none, or a record this host can no longer read, the person signs in again.
    const saved = await recordStore.load()
    if (!saved.tokens) throw new McpConnectorConnectionError('sign-in-required')
    authProvider = new HostOAuthProvider(recordStore)
  }
  for (const [name, reference] of Object.entries(connection.transport.headerSecretRefs)) {
    if (name === OAUTH_REFERENCE_NAME) continue
    if (
      /^(?:host|cookie|set-cookie|proxy-authorization|connection|content-length|origin|referer|accept|mcp-.*)$/i.test(
        name,
      )
    )
      throw new Error('This HTTP header is reserved by the MCP transport')
    if (!secrets) throw new Error('Set up a secure host credential store before using authenticated HTTP servers')
    const value = await secrets
      .read({
        hostId: connection.hostId,
        connectionId: connection.id,
        serviceAccountId: connection.serviceAccountId,
        reference,
      })
      .catch((error: unknown) => {
        throw unreadable(error)
      })
    headers.set(name, value)
    signal.throwIfAborted()
  }
  const network = mcpConnectorHttpFetch(
    connection.transport.url,
    connection.transport.allowPrivateNetwork === true,
    dispatcher,
    authProvider !== undefined,
  )
  const endpoint = new URL(connection.transport.url)
  const seen: { status?: number; refused?: boolean; refresh?: number } = {}
  const send = shareTokenRefresh(network.fetch)
  /** Requests still without a full answer, by JSON-RPC id. */
  const open = new Map<number | string, AbortController>()
  /** Fails a request whose answer can no longer come; nothing happens when it did come. */
  const lost = (id: number | string, error: unknown) =>
    setTimeout(
      () =>
        transport.onmessage?.({
          jsonrpc: '2.0',
          id,
          error: {
            code: ErrorCode.ConnectionClosed,
            message: 'Connection closed',
            data: error instanceof McpAnswerTooLarge ? error : new McpAnswerLost(),
          },
        }),
      50,
    ).unref()
  const fetch: FetchLike = async (input, init) => {
    const own = new URL(input).href === endpoint.href
    if (own) seen.refused = false
    const message = own ? messageIn(init?.body) : null
    const id = message?.method === undefined ? undefined : message.id
    const stop = id === undefined ? undefined : new AbortController()
    if (id !== undefined && stop) open.set(id, stop)
    const signals = [init?.signal, stop?.signal].filter((signal): signal is AbortSignal => !!signal)
    const request = { ...init, ...(signals.length ? { signal: AbortSignal.any(signals) } : {}) }
    const done = () => {
      if (id !== undefined) open.delete(id)
    }
    const { pathname } = new URL(input)
    const undiscovered = (reason: unknown) => {
      if (authProvider && reason instanceof Error && pathname.startsWith('/.well-known/oauth-protected-resource'))
        authProvider.undiscovered = { reason, guess: endpoint.origin }
    }
    let response: Response
    try {
      response = await send(input, request)
      if (response.status >= 500) {
        const down = new McpConnectorConnectionError('service-unavailable', response.status)
        undiscovered(down)
        if (/^\/\.well-known\/(?:oauth-authorization-server|openid-configuration)/.test(pathname)) {
          await response.body?.cancel()
          throw down
        }
      }
      if (own && response.status === 401 && authProvider) authProvider.undiscovered = undefined
      if (own && response.status === 401 && authProvider) {
        // Another session or call may have renewed the sign-in since this one was sent. A refused request reached no tool.
        const token = (await authProvider.tokens())?.access_token
        const renewed = new Headers(request.headers)
        if (token && !headers.has('authorization') && renewed.get('authorization') !== `Bearer ${token}`) {
          await response.body?.cancel()
          renewed.set('authorization', `Bearer ${token}`)
          response = await send(input, { ...request, headers: renewed })
        }
      }
    } catch (error) {
      done()
      undiscovered(error)
      throw error
    }
    seen.status = response.status
    if (own) seen.refused = response.status === 401
    if (isTokenRefresh(init?.body)) seen.refresh = response.ok ? undefined : response.status
    if (own && (response.status === 429 || response.status === 403)) {
      done()
      await response.body?.cancel()
      if (response.status === 429)
        throw new McpConnectorConnectionError('service-unavailable', 429, undefined, retryAfter(response))
      const scope = authProvider && missingScope(response, (await authProvider.tokens())?.scope)
      // Refreshing gives the access the sign-in already has, so it is left to the person, who can allow more.
      throw new McpConnectorConnectionError(
        'insufficient-permission',
        403,
        undefined,
        scope ? { moreAccess: true } : {},
        scope || undefined,
      )
    }
    if (message?.method === 'notifications/cancelled') {
      const cancelled = message.params?.requestId
      if (typeof cancelled === 'number' || typeof cancelled === 'string') open.get(cancelled)?.abort()
    }
    if (id === undefined || !response.ok || !response.body) {
      done()
      return response
    }
    const stream = response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')
    return new Response(
      watched(response.body, (error) => {
        done()
        if (stream) lost(id, error)
      }),
      { status: response.status, statusText: response.statusText, headers: response.headers },
    )
  }
  const transport = new StreamableHTTPClientTransport(endpoint, {
    fetch,
    ...(authProvider ? { authProvider } : {}),
    requestInit: { headers, redirect: 'error' },
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 1000,
      maxReconnectionDelay: 1000,
      reconnectionDelayGrowFactor: 1,
    },
  })
  const client = new Client({ name: 'ramu-mcp-connector', version: '0.1.0' }, { capabilities: {} })
  const end = client.close.bind(client)
  // The client's own once it is connected: a refused one closes itself, and is asked one more thing below.
  const close = async () => {
    try {
      await end()
    } finally {
      await network.close()
    }
  }
  try {
    await client.connect(transport, { signal, timeout: 60_000 })
    signal.throwIfAborted()
    client.close = close
    return client
  } catch (error) {
    // Without its cause: that may contain credentials.
    const problem = connectionProblem(error, seen)
    const old =
      [400, 404, 405].includes(problem.statusCode ?? 0) &&
      (await speaksOldTransport(network.fetch, endpoint, headers, signal))
    await close().catch(() => {})
    throw old
      ? new McpConnectorConnectionError('wrong-address', problem.statusCode, undefined, { oldTransport: true })
      : problem
  }
}
