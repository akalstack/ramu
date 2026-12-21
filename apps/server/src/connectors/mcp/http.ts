import { lookup } from 'node:dns/promises'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { Agent, fetch as request, type Dispatcher } from 'undici'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import type { HostSecretReader } from './stdio'
import { connectionProblem, McpConnectorConnectionError, networkProblem } from './errors'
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
      connections: 2,
      pipelining: 1,
      // Sign-in talks to the authorization server too; each origin still gets the same vetted-address lookup.
      maxOrigins: oauth ? 4 : 1,
      headersTimeout: 15_000,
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
    // No proxy or global dispatcher is used. Redirects, cookies and credential-bearing origin changes are never automatic.
    const response = await request(url, {
      method: init.method,
      headers: Object.fromEntries(outgoing as unknown as Iterable<[string, string]>),
      body: init.body as string | undefined,
      signal: init.signal,
      dispatcher: agent,
      redirect: 'manual',
    }).catch((error: unknown) => {
      if (init.signal?.aborted) throw error
      throw networkProblem(error)
    })
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      throw new McpConnectorConnectionError('wrong-address', response.status)
    }
    const limit = 4 * 1024 * 1024
    if (Number(response.headers.get('content-length') ?? 0) > limit) {
      await response.body?.cancel()
      throw new Error('MCP response exceeds the supported size')
    }
    let bytes = 0
    const body =
      (response.body as ReadableStream<Uint8Array> | null)?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytes += chunk.byteLength
            if (bytes > limit) throw new Error('MCP response exceeds the supported size')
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
      `${connection.hostId}:${connection.id}:${oauthReference}`,
      async () => JSON.parse(await store.read(record!)) as StoredOAuth,
      (value) => store.write!(record!, JSON.stringify(value)),
    )
    // Refresh needs stored tokens; with none, or a record this host can no longer read, the person signs in again.
    const saved = await recordStore.load().catch(() => {
      throw new McpConnectorConnectionError('sign-in-required', undefined, 'CREDENTIAL_UNREADABLE')
    })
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
      .catch(() => {
        // A key this host can no longer read has to be entered again, as one the service refuses does.
        throw new McpConnectorConnectionError('sign-in-required', undefined, 'CREDENTIAL_UNREADABLE')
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
  const fetch: FetchLike = async (input, init) => {
    const own = new URL(input).href === endpoint.href
    if (own) seen.refused = false
    const response = await send(input, init)
    seen.status = response.status
    if (own) seen.refused = response.status === 401
    if (isTokenRefresh(init?.body)) seen.refresh = response.ok ? undefined : response.status
    return response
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
  const close = client.close.bind(client)
  client.close = async () => {
    try {
      await close()
    } finally {
      await network.close()
    }
  }
  try {
    await client.connect(transport, { signal, timeout: 60_000 })
    signal.throwIfAborted()
    return client
  } catch (error) {
    await client.close().catch(() => {})
    // eslint-disable-next-line preserve-caught-error -- upstream causes may contain credentials
    throw connectionProblem(error, seen)
  }
}
