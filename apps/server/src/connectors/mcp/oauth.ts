import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  auth,
  discoverOAuthProtectedResourceMetadata,
  discoverOAuthServerInfo,
  extractWWWAuthenticateParams,
  isHttpsUrl,
  UnauthorizedError,
  type OAuthClientProvider,
} from '@modelcontextprotocol/sdk/client/auth.js'
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js'
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { McpSignInFailure } from '@ramu/shared/mcpProblem'
import { McpConnectorConnectionError } from './errors'

/** The name under which a connection's OAuth record is referenced. It starts with `mcp-`, which no plain header may. */
export const OAUTH_REFERENCE_NAME = 'mcp-oauth'

/** What is kept in the host credential store for one signed-in connection. Never in settings or SQLite. */
export interface StoredOAuth {
  tokens?: OAuthTokens
  clientInformation?: OAuthClientInformationMixed
}

export interface OAuthRecordStore {
  load(): Promise<StoredOAuth>
  /** Reads, changes and writes the record as one step no other provider can interleave with. */
  modify(change: (current: StoredOAuth) => StoredOAuth): Promise<void>
}

const locks = new Map<string, Promise<void>>()
/** Records a locked credential store did not take, kept in memory alone until it does. */
const unsaved = new Map<string, StoredOAuth>()

const oauthRecordKey = (hostId: string, connectionId: string, reference: string) =>
  `${hostId}:${connectionId}:${reference}`

function exclusive<T>(key: string, work: () => Promise<T>): Promise<T> {
  const run = (locks.get(key) ?? Promise.resolve()).then(work)
  const tail = run.then(
    () => undefined,
    () => undefined,
  )
  locks.set(key, tail)
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key)
  })
  return run
}

/** Puts a new sign-in in place of the saved one, after any refresh under way, so neither overwrites the other. */
export const replaceOAuthRecord = (
  owner: { hostId: string; connectionId: string; reference: string },
  write: () => Promise<void>,
): Promise<void> => {
  const key = oauthRecordKey(owner.hostId, owner.connectionId, owner.reference)
  return exclusive(key, async () => {
    await write()
    unsaved.delete(key)
  })
}

/** Drops what is held for a connection whose sign-in is removed, so it is not written back. */
export function forgetOAuthRecords(hostId: string, connectionId: string) {
  for (const key of unsaved.keys()) if (key.startsWith(oauthRecordKey(hostId, connectionId, ''))) unsaved.delete(key)
}

/**
 * Every gateway and management session for one connection shares one lock over its credential entry, so a rotated
 * refresh token saved by one is never overwritten by a stale copy from another. A service has already replaced the old
 * token when a refresh is saved, so a store that is locked just then must not lose the new one.
 */
export function lockedOAuthRecord(
  owner: { hostId: string; connectionId: string; reference: string },
  read: () => Promise<StoredOAuth>,
  write: (value: StoredOAuth) => Promise<void>,
): OAuthRecordStore {
  const key = oauthRecordKey(owner.hostId, owner.connectionId, owner.reference)
  const save = async (value: StoredOAuth) => {
    try {
      await write(value)
      unsaved.delete(key)
    } catch {
      unsaved.set(key, value)
    }
  }
  let last: StoredOAuth | undefined
  const load = async () => {
    const held = unsaved.get(key)
    if (held) await save(held)
    last = held ?? (await read())
    return last
  }
  return {
    load: () => exclusive(key, load),
    modify: (change) =>
      exclusive(key, async () => {
        const current = await load().catch((error: unknown) => {
          // Locked since it was read a moment ago; one that is gone was removed and stays so.
          if (last && !(error instanceof McpConnectorConnectionError && error.kind === 'sign-in-required')) return last
          throw error
        })
        await save(change(current))
      }),
  }
}

export const isTokenRefresh = (body: unknown): body is URLSearchParams =>
  body instanceof URLSearchParams && body.get('grant_type') === 'refresh_token'

/** Long enough for a session that read the old refresh token just before another saved the new one. */
const REFRESH_SHARED_MS = 30_000
const refreshes = new Map<string, Promise<{ status: number; type: string; body: string }>>()

/**
 * Sends one refresh for every session of a sign-in whose access token ran out at the same moment. Services replace the
 * refresh token on use, and some end the whole sign-in when an old one comes back.
 */
export function shareTokenRefresh(send: FetchLike): FetchLike {
  return async (input, init) => {
    const body = init?.body
    if (!isTokenRefresh(body)) return send(input, init)
    const key = createHash('sha256')
      .update(`${String(input)}\n${body.toString()}`)
      .digest('hex')
    let shared = refreshes.get(key)
    if (!shared) {
      // One session closing must not cancel the refresh the others wait for.
      shared = send(input, { ...init, signal: AbortSignal.timeout(30_000) }).then(async (response) => ({
        status: response.status,
        type: response.headers.get('content-type') ?? 'application/json',
        body: await response.text(),
      }))
      refreshes.set(key, shared)
      const forget = () => refreshes.delete(key)
      shared.then(({ status }) => {
        if (status === 200) setTimeout(forget, REFRESH_SHARED_MS).unref()
        else forget()
      }, forget)
    }
    const { status, type, body: text } = await shared
    return new Response(text, { status, headers: { 'content-type': type } })
  }
}

/**
 * The MCP SDK's authorization provider over one connection's stored record. Without a `transaction` it can only use
 * and refresh what is stored; a request that needs a person is refused as sign-in required rather than starting a flow
 * from a background session. With one it runs the interactive authorization-code flow with PKCE and `state`.
 */
export class HostOAuthProvider implements OAuthClientProvider {
  private verifier = ''
  authorizationUrl: URL | undefined
  /**
   * Why the service's own word on who signs people in could not be read just now. The SDK then takes the service itself
   * (`guess`) for the authorization server and finds this sign-in is not from there, which reads as one that ended.
   */
  undiscovered: { reason: Error; guess: string } | undefined

  constructor(
    private readonly store: OAuthRecordStore,
    private readonly transaction?: { redirectUrl: string; state: string },
    /** An HTTPS document describing this client, used as its client ID with servers that accept one. */
    readonly clientMetadataUrl?: string,
  ) {}

  get redirectUrl() {
    return this.transaction?.redirectUrl
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'Ramu',
      redirect_uris: this.transaction ? [this.transaction.redirectUrl] : [],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      // A desktop app cannot keep a secret: PKCE binds the code instead.
      token_endpoint_auth_method: 'none',
    }
  }

  state() {
    if (!this.transaction) throw new UnauthorizedError('Sign-in has to be started from Settings')
    return this.transaction.state
  }

  async clientInformation() {
    const { clientInformation } = await this.store.load()
    const issuer = (clientInformation as { issuer?: unknown } | undefined)?.issuer
    // Unless it is known to come from there, nothing of it is sent to a guessed address.
    if (this.undiscovered && !this.transaction) {
      const from = typeof issuer === 'string' && URL.canParse(issuer) ? new URL(issuer).origin : null
      if (from !== this.undiscovered.guess) throw this.undiscovered.reason
    }
    // The SDK registers a new client when none is stored; that belongs to a sign-in the person started.
    if (!clientInformation && !this.transaction) throw new UnauthorizedError('Sign-in has to be started from Settings')
    return clientInformation
  }

  async saveClientInformation(clientInformation: OAuthClientInformationMixed) {
    await this.store.modify((current) => ({ ...current, clientInformation }))
  }

  /** The refresh token this provider last read, so a stale copy cannot clear what another provider just refreshed. */
  private loaded: string | undefined

  async tokens() {
    const tokens = (await this.store.load()).tokens
    this.loaded = tokens?.refresh_token
    return tokens
  }

  async saveTokens(tokens: OAuthTokens) {
    await this.store.modify((current) => {
      // A refresh that returns no new refresh token leaves the one that was used valid.
      const refresh = tokens.refresh_token ?? (this.transaction ? undefined : current.tokens?.refresh_token)
      this.loaded = refresh
      // One that names no access gave the same as before.
      const scope = tokens.scope ?? (this.transaction ? this.requestedScope : current.tokens?.scope)
      return {
        ...current,
        tokens: { ...tokens, ...(refresh ? { refresh_token: refresh } : {}), ...(scope ? { scope } : {}) },
      }
    })
  }

  /**
   * How a background session gets a new access token. Without a redirect address the SDK asks the provider for the
   * token request instead of refreshing by itself, so without this an expired token could never be renewed.
   */
  async prepareTokenRequest(): Promise<URLSearchParams | undefined> {
    if (this.transaction) return undefined
    const { tokens, clientInformation } = await this.store.load()
    this.loaded = tokens?.refresh_token
    const issuers = [tokens, clientInformation].map((stored) => (stored as { issuer?: unknown } | undefined)?.issuer)
    // A refresh token only ever goes to the authorization server that issued it, which the SDK checks for the client.
    const elsewhere = typeof issuers[0] === 'string' && typeof issuers[1] === 'string' && issuers[0] !== issuers[1]
    if (!tokens?.refresh_token || elsewhere) throw new UnauthorizedError('Sign-in has to be started from Settings')
    return new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token })
  }

  redirectToAuthorization(url: URL) {
    if (!this.transaction) throw new UnauthorizedError('Sign-in has to be started from Settings')
    // Only an HTTPS authorization page is ever offered to the person.
    if (url.protocol !== 'https:') throw new Error('The authorization server did not offer an HTTPS sign-in page')
    this.authorizationUrl = url
  }

  private get requestedScope() {
    return this.authorizationUrl?.searchParams.get('scope') ?? undefined
  }

  saveCodeVerifier(codeVerifier: string) {
    this.verifier = codeVerifier
  }

  codeVerifier() {
    if (!this.verifier) throw new Error('Sign-in was not started')
    return this.verifier
  }

  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery') {
    if (scope === 'verifier') this.verifier = ''
    if (scope !== 'all' && scope !== 'client' && scope !== 'tokens') return
    const loaded = this.loaded
    await this.store.modify((current) => {
      // Another login of this connection may have refreshed since this one read its tokens: leave those alone.
      if ((scope === 'tokens' || scope === 'all') && current.tokens?.refresh_token !== loaded && loaded !== undefined)
        return current
      if (scope === 'all') return {}
      const next = { ...current }
      if (scope === 'client') delete next.clientInformation
      if (scope === 'tokens') delete next.tokens
      return next
    })
  }
}

const page = (message: string) =>
  `<!doctype html><meta charset="utf-8"><title>Ramu</title><body style="font:16px system-ui;margin:3em">${message}</body>`

type SignInChallenge = ReturnType<typeof extractWWWAuthenticateParams>

/**
 * The scopes and metadata address a server names when it refuses a call without a sign-in, so a sign-in asks for what
 * the server needs and not for all it could give. Empty when it answers, or names none.
 */
export async function signInChallenge(serverUrl: string, fetchFn: FetchLike): Promise<SignInChallenge> {
  const response = await fetchFn(serverUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null)
  void response?.body?.cancel().catch(() => {})
  return response?.status === 401 ? extractWWWAuthenticateParams(response) : {}
}

/** Whether a server's own metadata names somewhere to sign in, though it may answer without. */
export async function offersSignIn(serverUrl: string, fetchFn: FetchLike): Promise<boolean> {
  const metadata = await discoverOAuthProtectedResourceMetadata(serverUrl, undefined, (input, init) =>
    fetchFn(input, { ...init, signal: AbortSignal.timeout(8000) }),
  ).catch(() => null)
  return !!metadata?.authorization_servers?.some((address) => /^https:/i.test(address))
}

export interface OAuthSignInHost {
  /** The connection must still be exactly what the person started with when the code arrives. */
  stillCurrent(): boolean
  serverUrl: string
  fetch: FetchLike
  /** What the server asks for when it is called without a sign-in; without it, what its metadata lists. */
  challenge?(): Promise<SignInChallenge>
  /** A client ID registered with the service ahead of time; dynamic registration is then skipped. */
  clientId?: string
  /**
   * An HTTPS address on this host that the service redirects to, served by `completeOAuthCallback`. With it no loopback
   * listener is opened and a person on any device finishes sign-in without copying anything back.
   */
  redirectUrl?: string
  /** The access to ask for besides, when the service said this sign-in lacks it. */
  scope?: string
  /** The host's published client metadata document; used only with servers that advertise support for one. */
  clientMetadataUrl?: string
  /** Persist the finished record. Called once, after a verified callback. */
  complete(record: StoredOAuth): Promise<void>
  failed(reason: McpSignInFailure): void
  close(): void
}

const TIMEOUT_MS = 10 * 60_000

/** Where a service redirects to when this host publishes an HTTPS address for sign-in. */
export const HOSTED_CALLBACK_PATH = '/mcp/oauth/callback'
const hostedSignIns = new Map<string, OAuthSignIn>()

/**
 * Finishes the sign-in a redirect to the host's own address belongs to, found by its `state`. Anyone can reach this
 * path, so it grants nothing by itself: an unknown or reused state, or a connection that changed, completes nothing.
 */
export async function completeOAuthCallback(url: URL): Promise<{ ok: boolean; message: string }> {
  const sign = hostedSignIns.get(url.searchParams.get('state') ?? '')
  return sign ? sign.deliver(url) : { ok: false, message: 'This sign-in link is not valid any more.' }
}

export const oauthPage = page

/**
 * One sign-in: a loopback listener on the host that accepts exactly one callback carrying this transaction's `state`.
 * The transaction is bound to the host, connection, revision and service account, and cannot be revived once it
 * finishes, is cancelled or times out. The listener only exists while the transaction does.
 */
export class OAuthSignIn {
  private server: Server | undefined
  private done = false
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly state = randomBytes(32).toString('base64url')

  constructor(private readonly host: OAuthSignInHost) {}

  /** Starts discovery and registration and returns the page the person must open, or null when stored tokens were enough. */
  async begin(): Promise<{ url: string } | null> {
    let redirectUrl = this.host.redirectUrl
    if (redirectUrl) hostedSignIns.set(this.state, this)
    else {
      const server = createServer((req, res) => void this.callback(req.url ?? '', res))
      this.server = server
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
      })
      redirectUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`
    }
    // Registration is fresh for each sign-in because the redirect port is chosen per transaction.
    const record: StoredOAuth = this.host.clientId
      ? {
          clientInformation: {
            client_id: this.host.clientId,
            redirect_uris: [redirectUrl],
          } as OAuthClientInformationMixed,
        }
      : {}
    this.provider = new HostOAuthProvider(
      {
        load: async () => structuredClone(record),
        modify: async (change) => void Object.assign(record, change(structuredClone(record))),
      },
      { redirectUrl, state: this.state },
      this.host.clientMetadataUrl,
    )
    this.record = record
    this.timer = setTimeout(() => this.finish('timed-out'), TIMEOUT_MS)
    this.timer.unref()
    try {
      const challenge = (await this.host.challenge?.()) ?? {}
      // What the server asks of anyone and what it said this sign-in lacks, in one request.
      const scopes = new Set([challenge.scope, this.host.scope].flatMap((scope) => scope?.split(' ') ?? []))
      this.asked = { ...challenge, ...(scopes.size ? { scope: [...scopes].join(' ') } : {}) }
      const result = await auth(this.provider, {
        serverUrl: this.host.serverUrl,
        fetchFn: this.host.fetch,
        ...this.asked,
      })
      if (result === 'AUTHORIZED') {
        await this.host.complete(record)
        this.finish()
        return null
      }
      if (!this.provider.authorizationUrl) throw new Error('No sign-in page was offered')
      return { url: this.provider.authorizationUrl.toString() }
    } catch (error) {
      this.finish('unsupported')
      throw new Error('The service did not offer a supported sign-in. Check its address and authorization support.', {
        cause: error,
      })
    }
  }

  private provider!: HostOAuthProvider
  private asked: SignInChallenge = {}
  private record!: StoredOAuth

  cancel() {
    this.finish('cancelled')
  }

  /** Delivers a redirect that arrived at this host's own address; the same state, one-time and still-current checks apply. */
  deliver(url: URL) {
    return this.accept(url)
  }

  private async callback(path: string, res: import('node:http').ServerResponse) {
    const outcome = await this.accept(new URL(path, 'http://127.0.0.1'))
    res.writeHead(outcome.ok ? 200 : 400, { 'content-type': 'text/html' }).end(page(outcome.message))
  }

  /**
   * Finishes the sign-in from the address the browser ended on, for a person who opened the sign-in page on another
   * device than this host: the redirect there fails to load, and they send the address it shows. The same state, one-time
   * and still-current checks apply as for the loopback listener.
   */
  async completeFrom(address: string): Promise<boolean> {
    let url: URL
    try {
      url = new URL(address.trim())
    } catch {
      return false
    }
    return (await this.accept(url)).ok
  }

  private async accept(url: URL): Promise<{ ok: boolean; message: string }> {
    const given = Buffer.from(url.searchParams.get('state') ?? '')
    const expected = Buffer.from(this.state)
    if (
      this.done ||
      (url.pathname !== '/callback' && url.pathname !== HOSTED_CALLBACK_PATH) ||
      given.length !== expected.length ||
      !timingSafeEqual(given, expected)
    )
      return { ok: false, message: 'This sign-in link is not valid any more.' }
    // One callback only: a replay or a second tab finds the transaction already consumed.
    this.done = true
    const code = url.searchParams.get('code')
    if (url.searchParams.get('error') || !code || !this.host.stillCurrent()) {
      this.host.failed(this.host.stillCurrent() ? 'declined' : 'unfinished')
      this.finish()
      return { ok: false, message: 'Sign-in was not completed. Return to Ramu and try again.' }
    }
    let outcome = { ok: true, message: 'Signed in. You can close this tab and return to Ramu.' }
    try {
      const result = await auth(this.provider, {
        serverUrl: this.host.serverUrl,
        authorizationCode: code,
        fetchFn: this.host.fetch,
        ...this.asked,
      })
      if (result !== 'AUTHORIZED' || !this.record.tokens || !this.host.stillCurrent()) throw new Error('not authorized')
      await this.host.complete(this.record)
    } catch {
      outcome = { ok: false, message: 'Sign-in could not be finished. Return to Ramu and try again.' }
      this.host.failed('unfinished')
    }
    this.finish()
    return outcome
  }

  private finish(reason?: McpSignInFailure) {
    hostedSignIns.delete(this.state)
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    const wasOpen = !this.done
    this.done = true
    const server = this.server
    this.server = undefined
    if (server) setTimeout(() => server.close(), 1000).unref()
    if (reason && wasOpen) this.host.failed(reason)
    this.host.close()
  }
}

/**
 * What disconnecting did upstream. `none`: nothing was signed in. `revoked`: the service accepted a revocation for every
 * token Ramu held. `unsupported`: the service offers no (HTTPS) revocation endpoint, so only Ramu's copy was removed.
 * `failed`: it has an endpoint but refused or could not be reached; the local tokens are removed regardless.
 */
export type RevocationResult = 'none' | 'revoked' | 'unsupported' | 'failed'

/**
 * Asks the authorization server to revoke the refresh and access tokens Ramu holds (RFC 7009), best effort. Called
 * before the local copy is deleted; it never blocks the disconnect and sends nothing but the token and client id to the
 * HTTPS endpoint the server's own metadata names.
 */
export async function revokeUpstream(
  record: StoredOAuth,
  serverUrl: string,
  fetchFn: FetchLike,
): Promise<RevocationResult> {
  const tokens = record.tokens
  if (!tokens?.refresh_token && !tokens?.access_token) return 'none'
  let endpoint: string | undefined
  try {
    const info = await discoverOAuthServerInfo(serverUrl, { fetchFn })
    endpoint = (info.authorizationServerMetadata as { revocation_endpoint?: string } | undefined)?.revocation_endpoint
  } catch {
    return 'failed'
  }
  if (!endpoint || !isHttpsUrl(endpoint)) return 'unsupported'
  const clientId = (record.clientInformation as { client_id?: string } | undefined)?.client_id
  const pending: [string, string][] = []
  // The refresh token first: revoking it usually ends the access token too.
  if (tokens.refresh_token) pending.push([tokens.refresh_token, 'refresh_token'])
  if (tokens.access_token) pending.push([tokens.access_token, 'access_token'])
  for (const [token, hint] of pending) {
    try {
      const body = new URLSearchParams({ token, token_type_hint: hint, ...(clientId ? { client_id: clientId } : {}) })
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) return 'failed'
    } catch {
      return 'failed'
    }
  }
  return 'revoked'
}
