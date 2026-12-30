import type {
  McpApprovalsBefore,
  McpConnectorConnection,
  McpConnectorGrant,
  McpConnectorInspection,
  McpConnectorAccountReadiness,
  McpConnectorManagement,
  McpConnectorPolicyState,
  McpConnectorProviderAccount,
  McpConnectorSelection,
  McpConnectorToolChoice,
  McpScope,
  McpServerChoice,
  ToolPlace,
} from '@ramu/shared/mcp'
import { sameMcpOrigin } from '@ramu/shared/mcp'
import { CLAUDE_CREDENTIAL_PROBLEM, claudeCredential } from '@ramu/shared/providers/claudeCredentials'
import { forLogin, leftWithoutLogin, LOGINS_REMOVED, type McpUse } from '@ramu/shared/mcpUse'
import { canonical, connectionApplies } from './policy'
import { HostCredentialStore } from '../../credentials/store'
import { McpConnectorPolicy, type ExternalMcpSession } from './policy'
import { ExternalMcpGateway, type ExternalMcpGatewayHost } from './gateway'
import { commandOutput, connectMcpConnectorStdio, forgetCommandOutput, RESERVED_ENV } from './stdio'
import { connectMcpConnectorHttp, mcpConnectorHttpFetch } from './http'
import {
  HOSTED_CALLBACK_PATH,
  OAUTH_REFERENCE_NAME,
  forgetOAuthRecords,
  OAuthSignIn,
  offersSignIn,
  signInChallenge,
  replaceOAuthRecord,
  revokeUpstream,
  type RevocationResult,
  type StoredOAuth,
} from './oauth'
import { scopesOfTools } from './toolScopes'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { connectionProblem, McpConnectorConnectionError } from './errors'
import { mcpProblemView, type McpConnectionProblem } from '@ramu/shared/mcpProblem'
import { McpConnectorStorage } from './storage'
import { runtimeLacksHttpMcp } from '../../providers/runtimeTransports'

/** How long after a first sign-in turning the server on also gives the tools that came with it. */
const FIRST_SIGN_IN_MS = 10 * 60_000

type Health = McpConnectorManagement['connections'][number]

/** The status an app that predates problem kinds shows for one. */
const statusOf = ({ kind }: McpConnectionProblem): Health['status'] =>
  kind === 'sign-in-required' || kind === 'insufficient-permission' ? kind : 'failed'

/** A problem in the host's own English, for the error a call fails with and an app that predates problem kinds. */
const problemText = (connection: McpConnectorConnection, problem: McpConnectionProblem): string =>
  // The address a server redirects to is its own text: the list names it to the person, never an error or a log.
  mcpProblemView(
    {
      connection: { ...connection, enabled: true },
      status: statusOf(problem),
      problem: { ...problem, movedTo: undefined },
      checkedAt: null,
    },
    (text, values = {}) => text.replace(/\{(\w+)\}/g, (_match, key: string) => String(values[key] ?? '')),
  )!.text

/** The asked project when the server is used there, else the first place it is used: a project, then a chat app. */
function setupPlace(
  connection: McpConnectorConnection,
  projectId: string | null,
): Pick<ExternalMcpSession, 'projectId' | 'chatApp'> {
  if (connectionApplies(connection, { projectId })) return { projectId }
  const project = connection.scope.projectIds[0]
  if (project) return { projectId: project }
  const chatApp = connection.scope.channels?.[0]
  return chatApp ? { projectId: null, chatApp: { id: chatApp.id, owner: true } } : { projectId }
}

/** The host manager is shared by Settings and, separately, authenticated provider sessions. */
/** The HTTPS address on this host a service can redirect to, from `RAMU_PUBLIC_URL`; absent when none is published. */
function hostedRedirect(): string | undefined {
  try {
    const base = new URL(process.env.RAMU_PUBLIC_URL ?? '')
    return base.protocol === 'https:' ? new URL(HOSTED_CALLBACK_PATH, base).toString() : undefined
  } catch {
    return undefined
  }
}

export class McpConnectorService {
  readonly policy: McpConnectorPolicy
  private checks = new Map<
    string,
    Pick<Health, 'status' | 'checkedAt' | 'reason' | 'problem' | 'toolCount'> & { revision: string }
  >()
  private inspections = new Map<string, McpConnectorInspection>()
  private management = new Map<string, ExternalMcpGateway>()
  private running = new Map<string, { revision: string; result: Promise<McpConnectorInspection>; ended?: true }>()
  /** Servers just signed in to for the first time, until when: their tools before were only what they show anyone. */
  private firstSignIns = new Map<string, number>()
  /** Connections Ramu answers itself, which have no sign-in of their own. */
  private servedHere = new Set<string>()
  /** Servers that answered without a sign-in and offer one, by the revision that was asked. */
  private signInOffers = new Map<string, { revision: string; offered: boolean }>()
  private signIns = new Map<string, OAuthSignIn>()
  /** The access a server named as missing from its sign-in, for the next sign-in to ask for; never shown or saved. */
  private wantedScopes = new Map<string, string>()
  /** How often each server gave its tools since Ramu started, to a thread or a check, and as which revision last. */
  private answered = new Map<string, { revision: string; times: number }>()
  private epochs = new Map<string, symbol>()
  private idle = new Map<string, ReturnType<typeof setTimeout>>()
  private closed = false

  constructor(
    readonly storage: McpConnectorStorage,
    readonly credentials = new HostCredentialStore(),
    private readonly changed = () => {},
    private readonly connect: ExternalMcpGatewayHost['connect'] = (connection, _session, signal) =>
      (connection.transport.type === 'http' ? connectMcpConnectorHttp : connectMcpConnectorStdio)(connection, signal, {
        read: (input) =>
          credentials.read(
            {
              hostId: input.hostId,
              integration: 'mcp',
              connectionId: input.connectionId,
              accountId: input.serviceAccountId,
            },
            input.reference,
          ),
        write: (input, value) =>
          credentials.update(
            {
              hostId: input.hostId,
              integration: 'mcp',
              connectionId: input.connectionId,
              accountId: input.serviceAccountId,
            },
            input.reference,
            value,
          ),
      }),
    /** A client served inside the host for a connection that is one of Ramu's own (a built-in suite's part), or null. */
    private readonly inHost: (
      connection: McpConnectorConnection,
      session: ExternalMcpSession,
    ) => Promise<Client | null> = async () => null,
  ) {
    this.policy = new McpConnectorPolicy(storage.hostId, storage)
  }

  list(): McpConnectorManagement {
    const state = this.policy.snapshot()
    return {
      hostId: this.storage.hostId,
      credentialStore: this.credentials.status(),
      accounts: state.accounts,
      connections: state.connections.map((connection) => {
        const check = this.checks.get(connection.id)
        // Who has it now: grants for an older revision of the server no longer apply.
        const grants = state.grants.filter(
          (grant) => grant.connectionId === connection.id && grant.revision === connection.revision,
        )
        const changes = this.policy.changes(connection.id)
        return {
          connection,
          status: !connection.enabled
            ? 'disabled'
            : check?.revision === connection.revision
              ? check.status
              : 'not-connected',
          checkedAt: check?.checkedAt ?? null,
          ...(check?.revision === connection.revision
            ? { reason: check.reason, problem: check.problem, toolCount: check.toolCount }
            : {}),
          ...(!connection.enabled && leftWithoutLogin(connection) ? { reason: LOGINS_REMOVED } : {}),
          granted: grants.flatMap((grant) =>
            grant.accountIds.map((accountId) => ({
              provider: grant.provider,
              accountId,
              tools: grant.tools.map((tool) => ({
                name: tool.name,
                // A changed tool is not always allowed until it is reviewed, whatever was chosen for it.
                approval: changes?.changed.includes(tool.name) ? ('always' as const) : tool.approval,
              })),
            })),
          ),
          ...(grants.length && grants.every((grant) => grant.off)
            ? { off: [...new Set([...grants.flatMap((grant) => grant.off!), ...(changes?.added ?? [])])] }
            : {}),
          ...(changes ? { changes } : {}),
          signingIn: this.signIns.has(connection.id),
          ...(this.offersSignIn(connection) ? { offersSignIn: true as const } : {}),
          ...(this.policy.mustTurnOnAgain(connection.id) ? { turnOnAgain: true as const } : {}),
        }
      }),
      readiness: this.readiness(state),
      uncertainCalls: this.storage.outcomes().filter((call) => call.outcome === 'unknown').length,
    }
  }

  private offersSignIn(connection: McpConnectorConnection) {
    const offer = this.signInOffers.get(connection.id)
    return connection.enabled && offer?.offered === true && offer.revision === connection.revision
  }

  /** Asks a server that answered without any key whether it has a sign-in too, once per definition of it. */
  private async askForSignIn(connection: McpConnectorConnection) {
    const { transport } = connection
    if (transport.type !== 'http' || Object.keys(transport.headerSecretRefs).length) return
    if (this.servedHere.has(connection.id)) return
    if (this.signInOffers.get(connection.id)?.revision === connection.revision) return
    this.signInOffers.set(connection.id, { revision: connection.revision, offered: false })
    const network = mcpConnectorHttpFetch(transport.url, transport.allowPrivateNetwork === true)
    try {
      if (!(await offersSignIn(transport.url, network.fetch)) || this.closed) return
      this.signInOffers.set(connection.id, { revision: connection.revision, offered: true })
      this.changed()
    } finally {
      void network.close()
    }
  }

  /** The connections that could reach a login: enabled, offered for its provider and for that login. */
  private applicable(
    state: McpConnectorPolicyState,
    provider: McpConnectorProviderAccount['provider'],
    accountId: string,
  ) {
    return state.connections.filter((connection) => connection.enabled && forLogin(connection, provider, accountId))
  }

  /** One connection's readiness for one login, from its last check at the current revision and the approvals. */
  private connectionReadiness(
    connection: McpConnectorConnection,
    provider: McpConnectorProviderAccount['provider'],
    accountId: string,
  ): { status: McpConnectorAccountReadiness['status']; checkedAt: number | null } {
    // The gateway is HTTP: a runtime that has said it has no HTTP MCP cannot use any connection.
    if (runtimeLacksHttpMcp(provider)) return { status: 'unsupported', checkedAt: null }
    const check = this.checks.get(connection.id)
    const current = check?.revision === connection.revision ? check : undefined
    const inspection = this.inspections.get(connection.id)
    let status: McpConnectorAccountReadiness['status'] = 'not-checked'
    // One tool that needs more access leaves the server and its other tools as usable as they were.
    const lacksAccess = current?.status === 'insufficient-permission' && !current.problem?.moreAccess
    if (current?.status === 'sign-in-required' || lacksAccess) status = 'sign-in-required'
    else if (current?.status === 'unsupported') status = 'unsupported'
    else if (
      (current?.status === 'connected' || current?.problem?.moreAccess) &&
      inspection?.revision === connection.revision
    )
      status = this.policy.hasApproval(provider, accountId, connection.id) ? 'ready' : 'approval-needed'
    return { status, checkedAt: current?.checkedAt ?? null }
  }

  /** Whether a server's sign-in is known to have ended, though what was saved for it is still there. */
  needsSignIn(connectionId: string): boolean {
    return this.list().connections.some(
      ({ connection, status }) => connection.id === connectionId && status === 'sign-in-required',
    )
  }

  /** The connections one session could reach (its provider, project and login) with their readiness, and whether the last try failed. */
  sessionConnections(
    provider: McpConnectorProviderAccount['provider'],
    accountId: string,
    projectId: string | null,
    chatApp?: ToolPlace['chatApp'],
  ) {
    return this.applicable(this.policy.snapshot(), provider, accountId)
      .filter((connection) => connectionApplies(connection, { projectId, ...(chatApp ? { chatApp } : {}) }))
      .map((connection) => {
        const readiness = this.connectionReadiness(connection, provider, accountId)
        const check = this.checks.get(connection.id)
        const failed = check?.revision === connection.revision && check.status === 'failed'
        // A thread read its tools though nobody checked it here since Ramu started.
        const used =
          readiness.status === 'not-checked' &&
          !failed &&
          this.answered.get(connection.id)?.revision === connection.revision &&
          this.policy.hasReviewedAccess(provider, accountId, connection.id)
        return {
          connectionId: connection.id,
          name: connection.name,
          ...readiness,
          ...(used ? { status: 'ready' as const } : {}),
          unreachable: failed,
          ...(failed && check.problem ? { problem: check.problem } : {}),
        }
      })
  }

  /**
   * What a thread had that this login cannot use. A connection nobody ever approved was never there to lose, and one
   * approved for this login but not checked since Ramu started is checked on its first use, so neither is named.
   */
  leftBehind(
    provider: McpConnectorProviderAccount['provider'],
    accountId: string,
    projectId: string | null,
    chatApp?: ToolPlace['chatApp'],
  ) {
    const approved = new Set(this.policy.snapshot().grants.map((grant) => grant.connectionId))
    return this.sessionConnections(provider, accountId, projectId, chatApp).flatMap(
      ({ connectionId, name, status }) => {
        if (status === 'ready' || !approved.has(connectionId)) return []
        if (status !== 'not-checked') return [{ name, status }]
        return this.policy.hasReviewedAccess(provider, accountId, connectionId)
          ? []
          : [{ name, status: 'approval-needed' as const }]
      },
    )
  }

  /**
   * What a login would lack if a chat moved onto it now, for the notice that follows a switch. A connection this login
   * was already approved for but has not been checked since Ramu started is checked again here, bounded in time, so the
   * switch is not blamed on setup that is actually fine. Everything else is reported as it stands; nothing is approved.
   */
  async destinationAttention(
    provider: McpConnectorProviderAccount['provider'],
    accountId: string,
    projectId: string | null,
    chatApp?: ToolPlace['chatApp'],
    waitMs = 10_000,
  ) {
    // One deadline for the whole check, however many connections need it.
    const deadline = Date.now() + waitMs
    for (const entry of this.sessionConnections(provider, accountId, projectId, chatApp)) {
      if (entry.status !== 'not-checked' || !this.policy.hasReviewedAccess(provider, accountId, entry.connectionId))
        continue
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        this.check(entry.connectionId, { provider, accountId, projectId }).catch(() => {}),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, remaining)
          timer.unref()
        }),
      ])
      clearTimeout(timer)
    }
    return this.sessionConnections(provider, accountId, projectId, chatApp).flatMap(({ name, status, connectionId }) =>
      status === 'ready' ? [] : [{ name, status, connectionId }],
    )
  }

  /**
   * Readiness per set-up login, from the last verified catalog and the approvals; nothing is contacted here. A login no
   * shared connection is offered to has nothing to report, so it gets no entry rather than one that reads as broken.
   */
  private readiness(state: McpConnectorPolicyState): McpConnectorAccountReadiness[] {
    return state.accounts.flatMap((account) => {
      const connections = this.applicable(state, account.provider, account.accountId).map((connection) => ({
        connectionId: connection.id,
        name: connection.name,
        ...this.connectionReadiness(connection, account.provider, account.accountId),
      }))
      if (!connections.length) return []
      const order: McpConnectorAccountReadiness['status'][] = [
        'sign-in-required',
        'approval-needed',
        'unsupported',
        'not-checked',
        'ready',
      ]
      const worst = order.find((status) => connections.some((entry) => entry.status === status))!
      const reasons: Record<McpConnectorAccountReadiness['status'], string> = {
        ready: 'Every shared connection for this login is checked and approved.',
        'approval-needed': 'Review access for this login on a connection.',
        'sign-in-required': 'A connection needs its service sign-in before this login can use it.',
        unsupported: 'This runtime does not accept HTTP MCP servers, so it cannot reach shared connections.',
        'not-checked': 'A connection has not been checked since Ramu started or changed it.',
      }
      const times = connections.flatMap((entry) => (entry.checkedAt === null ? [] : [entry.checkedAt]))
      return [
        {
          provider: account.provider,
          accountId: account.accountId,
          status: worst,
          checkedAt: times.length ? Math.max(...times) : null,
          reason: reasons[worst],
          connections: connections.map(({ connectionId, name, status }) => ({ connectionId, name, status })),
        },
      ]
    })
  }

  /** Check every connection a login could use again, one at a time; a failure is kept as that connection's status. */
  /** The connections a thread called, from the recorded call outcomes (which hold no arguments or results). */
  connectionsUsedBy(sessionId: string): string[] {
    return [
      ...new Set(
        this.storage
          .outcomes()
          .filter((call) => call.sessionId === sessionId)
          .map((call) => call.connectionId),
      ),
    ]
  }

  async recheckAccount(provider: McpConnectorProviderAccount['provider'], accountId: string, projectId: string | null) {
    const state = this.policy.snapshot()
    if (!state.accounts.some((entry) => entry.provider === provider && entry.accountId === accountId))
      throw new Error('Unknown provider account')
    for (const connection of this.applicable(state, provider, accountId)) {
      try {
        await this.check(connection.id, { provider, accountId, projectId })
      } catch {
        // check() recorded the failure on the connection, which the readiness above reports.
      }
    }
    this.changed()
    return this.readiness(this.policy.snapshot())
  }

  private references(connection: McpConnectorConnection) {
    return connection.transport.type === 'http'
      ? connection.transport.headerSecretRefs
      : connection.transport.envSecretRefs
  }

  private scopeOf(connection: McpConnectorConnection) {
    return {
      hostId: connection.hostId,
      integration: 'mcp' as const,
      connectionId: connection.id,
      accountId: connection.serviceAccountId,
    }
  }

  /**
   * An account for one identity on an existing connection's server: the same definition with no credentials of its
   * own yet, so it is signed in, or given its secrets, separately. Its tools are checked and approved on their own.
   */
  splitFor(baseId: string, identityId: string): McpConnectorConnection {
    const base = this.connection(baseId)
    if (base.split) throw new Error('Add the account to the connection it belongs to.')
    const existing = this.policy
      .snapshot()
      .connections.find((entry) => entry.split?.base === baseId && entry.split.identityId === identityId)
    if (existing) return existing
    const { id: _id, hostId: _hostId, revision: _revision, ...definition } = base
    return this.save({
      ...definition,
      serviceAccountId: `${base.serviceAccountId}@${identityId}`,
      split: { base: baseId, identityId },
      transport:
        definition.transport.type === 'http'
          ? { ...definition.transport, headerSecretRefs: {} }
          : { ...definition.transport, envSecretRefs: {} },
    })
  }

  save(input: Omit<McpConnectorConnection, 'id' | 'hostId' | 'revision'>, connectionId?: string) {
    const previous = connectionId ? this.connection(connectionId) : undefined
    // Credentials belong to one service account. Changing the account never carries them to another identity, so the
    // person provides the new account's own, and the old entries are deleted from the host store.
    const accountChanged = previous && previous.serviceAccountId !== input.serviceAccountId
    // Nor to another origin: what was entered or signed in for one service is never sent to the next.
    const leftBehind =
      accountChanged ||
      (previous?.transport.type === 'http' &&
        input.transport.type === 'http' &&
        !sameMcpOrigin(previous.transport.url, input.transport.url))
    const connection = this.policy.saveConnection(
      leftBehind
        ? {
            ...input,
            transport:
              input.transport.type === 'http'
                ? { ...input.transport, headerSecretRefs: {} }
                : { ...input.transport, envSecretRefs: {} },
          }
        : input,
      connectionId,
    )
    if (previous && leftBehind) {
      forgetOAuthRecords(previous.hostId, previous.id)
      this.wantedScopes.delete(previous.id)
      for (const reference of new Set(Object.values(this.references(previous))))
        void this.credentials.remove(this.scopeOf(previous), reference).catch(() => {})
    }
    this.inspections.delete(connection.id)
    void this.release(connection.id)
    this.changed()
    return connection
  }

  /**
   * Write-only. The value goes straight to the host credential store under a fresh reference; the definition then
   * points at it. A failed store write leaves the working credential untouched, and the old entry is removed only
   * after the new definition is saved. The server is the same one, so its tool choices stay.
   */
  async setCredential(connectionId: string, name: string, value: string) {
    const connection = this.connection(connectionId)
    if (name === OAUTH_REFERENCE_NAME) throw new Error('Sign in instead of entering this credential')
    if (!/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(name)) throw new Error('Use a plain name for this credential')
    if (claudeCredential(name, value)) throw new Error(CLAUDE_CREDENTIAL_PROBLEM)
    const reference = await this.credentials.put(this.scopeOf(connection), value)
    const { id: _id, hostId: _hostId, revision: _revision, ...definition } = this.connection(connectionId)
    const old = this.references(connection)[name]
    try {
      this.policy.saveConnection(
        {
          ...definition,
          transport:
            definition.transport.type === 'http'
              ? {
                  ...definition.transport,
                  headerSecretRefs: { ...definition.transport.headerSecretRefs, [name]: reference },
                }
              : {
                  ...definition.transport,
                  envSecretRefs: { ...definition.transport.envSecretRefs, [name]: reference },
                },
        },
        connectionId,
      )
    } catch (error) {
      await this.credentials.remove(this.scopeOf(connection), reference).catch(() => {})
      throw error
    }
    if (old) await this.credentials.remove(this.scopeOf(connection), old).catch(() => {})
    this.inspections.delete(connectionId)
    void this.release(connectionId)
    this.changed()
  }

  /**
   * Starts an OAuth sign-in for a remote server and returns the page to open on this host. The callback listener is
   * loopback-only and bound to this connection, revision and service account; it lives only until it completes,
   * is cancelled or times out. Tokens go to the host credential store, never into settings.
   */
  async signIn(connectionId: string): Promise<{ url: string } | null> {
    if (this.closed) throw new Error('MCP connector management is closed')
    const connection = this.connection(connectionId)
    if (connection.transport.type !== 'http') throw new Error('Sign-in applies to remote servers')
    const askFor = await this.scopeToAsk(connection)
    this.signIns.get(connectionId)?.cancel()
    const transport = connection.transport
    const network = mcpConnectorHttpFetch(transport.url, transport.allowPrivateNetwork === true, undefined, true)
    const scope = this.scopeOf(connection)
    const stillCurrent = () => {
      try {
        const current = this.connection(connectionId)
        return current.revision === connection.revision && current.serviceAccountId === connection.serviceAccountId
      } catch {
        return false
      }
    }
    const fail = (problem: McpConnectionProblem) => {
      if (!stillCurrent() && !this.policy.snapshot().connections.some((entry) => entry.id === connectionId)) return
      const current = this.policy.snapshot().connections.find((entry) => entry.id === connectionId)
      this.checks.set(connectionId, {
        revision: current?.revision ?? connection.revision,
        status: statusOf(problem),
        checkedAt: Date.now(),
        problem,
        reason: problemText(connection, problem),
      })
      this.changed()
    }
    const sign: OAuthSignIn = new OAuthSignIn({
      stillCurrent,
      serverUrl: transport.url,
      fetch: network.fetch,
      clientId: transport.oauthClientId,
      ...(askFor ? { scope: askFor } : {}),
      ...(hostedRedirect() ? { redirectUrl: hostedRedirect()! } : {}),
      // Set by the host operator once a metadata document is published; servers without support still register dynamically.
      ...(process.env.RAMU_MCP_CLIENT_METADATA_URL
        ? { clientMetadataUrl: process.env.RAMU_MCP_CLIENT_METADATA_URL }
        : {}),
      complete: async (record) => {
        const current = this.connection(connectionId)
        const reference =
          current.transport.type === 'http' ? current.transport.headerSecretRefs[OAUTH_REFERENCE_NAME] : undefined
        const value = JSON.stringify(record)
        if (reference)
          await replaceOAuthRecord({ hostId: scope.hostId, connectionId, reference }, () =>
            this.credentials.update(scope, reference, value),
          )
        else {
          const created = await this.credentials.put(scope, value)
          const { id: _id, hostId: _hostId, revision: _revision, ...definition } = current
          if (definition.transport.type !== 'http') throw new Error('Sign-in applies to remote servers')
          try {
            this.policy.saveConnection(
              {
                ...definition,
                transport: {
                  ...definition.transport,
                  headerSecretRefs: { ...definition.transport.headerSecretRefs, [OAUTH_REFERENCE_NAME]: created },
                },
              },
              connectionId,
            )
          } catch (error) {
            await this.credentials.remove(scope, created).catch(() => {})
            throw error
          }
          this.firstSignIns.set(connectionId, Date.now() + FIRST_SIGN_IN_MS)
        }
        this.wantedScopes.delete(connectionId)
        this.inspections.delete(connectionId)
        await this.release(connectionId)
        const saved = this.connection(connectionId)
        this.checks.set(connectionId, {
          revision: saved.revision,
          status: 'not-connected',
          checkedAt: null,
          reason: 'Signed in. Connect to review the tools.',
        })
        this.changed()
      },
      challenge: async () => {
        const challenge = await signInChallenge(transport.url, network.fetch)
        if (challenge.scope) return challenge
        const scope = await this.scopeOfTools(connection).catch(() => undefined)
        return { ...challenge, ...(scope ? { scope } : {}) }
      },
      failed: (signIn) => fail({ kind: 'sign-in-required', signIn }),
      close: () => {
        void network.close()
        if (this.signIns.get(connectionId) !== sign) return
        this.signIns.delete(connectionId)
        // Whoever waits for this sign-in reads its end here, after its outcome was saved.
        this.changed()
      },
    })
    this.signIns.set(connectionId, sign)
    try {
      return await sign.begin()
    } catch (error) {
      // A service that is down or out of reach is not one without a sign-in: say which, so trying again makes sense.
      const cause = (error as { cause?: unknown }).cause
      const reached = cause instanceof McpConnectorConnectionError ? cause : null
      const problem: McpConnectionProblem =
        reached && reached.kind !== 'wrong-address'
          ? reached.problem
          : { kind: 'sign-in-required', signIn: 'unsupported' }
      fail(problem)
      this.noteProblem(connection, 'sign-in', reached ?? connectionProblem(cause))
      // eslint-disable-next-line preserve-caught-error -- upstream causes may contain credentials
      throw new Error(problemText(connection, problem))
    }
  }

  /** What the tools the person turned on need, read as anyone sees them; before any is on, what they all need. */
  private async scopeOfTools(connection: McpConnectorConnection): Promise<string | undefined> {
    if (connection.transport.type !== 'http') return undefined
    const { [OAUTH_REFERENCE_NAME]: _signIn, ...headerSecretRefs } = connection.transport.headerSecretRefs
    const signal = AbortSignal.timeout(15_000)
    const client = await this.connect(
      { ...connection, transport: { ...connection.transport, headerSecretRefs } },
      {
        hostId: this.storage.hostId,
        provider: connection.providers[0] ?? 'claude-code',
        accountId: '',
        projectId: null,
        role: 'interactive',
        externalToolsAllowed: true,
      },
      signal,
    )
    try {
      const grants = this.policy.snapshot().grants.filter((grant) => grant.connectionId === connection.id)
      const on = new Set(grants.flatMap((grant) => grant.tools.map((tool) => tool.name)))
      return await scopesOfTools(client, (tool) => !grants.length || on.has(tool), signal)
    } finally {
      await client.close().catch(() => {})
    }
  }

  /** What the sign-in has now and what the server said it lacks, so asking for more never takes something away. */
  private async scopeToAsk(connection: McpConnectorConnection): Promise<string | undefined> {
    const wanted = this.wantedScopes.get(connection.id)
    if (!wanted) return undefined
    const reference = this.references(connection)[OAUTH_REFERENCE_NAME]
    const granted = reference
      ? await this.credentials
          .read(this.scopeOf(connection), reference)
          .then((value) => (JSON.parse(value) as StoredOAuth).tokens?.scope)
          .catch(() => undefined)
      : undefined
    return [...new Set([...(granted?.split(' ') ?? []), ...wanted.split(' ')])].join(' ')
  }

  /** Finishes a sign-in whose browser was on another device than this host, from the address its redirect ended on. */
  async completeSignIn(connectionId: string, address: string): Promise<boolean> {
    return (await this.signIns.get(connectionId)?.completeFrom(address)) ?? false
  }

  cancelSignIn(connectionId: string) {
    this.signIns.get(connectionId)?.cancel()
  }

  async removeCredential(connectionId: string, name: string) {
    const connection = this.connection(connectionId)
    const old = this.references(connection)[name]
    if (!old) return
    const { id: _id, hostId: _hostId, revision: _revision, ...definition } = connection
    const without = (refs: Record<string, string>) =>
      Object.fromEntries(Object.entries(refs).filter(([key]) => key !== name))
    this.policy.saveConnection(
      {
        ...definition,
        transport:
          definition.transport.type === 'http'
            ? { ...definition.transport, headerSecretRefs: without(definition.transport.headerSecretRefs) }
            : { ...definition.transport, envSecretRefs: without(definition.transport.envSecretRefs) },
      },
      connectionId,
    )
    forgetOAuthRecords(connection.hostId, connectionId)
    await this.credentials.remove(this.scopeOf(connection), old).catch(() => {})
    this.inspections.delete(connectionId)
    void this.release(connectionId)
    this.changed()
  }

  saveAccount(account: McpConnectorProviderAccount) {
    this.policy.saveAccount(account)
    this.changed()
  }

  /** Removing a provider account takes it out of shared approvals for every new invocation. */
  removeAccount(provider: McpConnectorProviderAccount['provider'], accountId: string) {
    this.policy.removeAccount(provider, accountId)
    this.changed()
  }

  async verifyCredentialStore() {
    try {
      await this.credentials.verify(this.storage.hostId)
      return this.credentials.status()
    } finally {
      this.changed()
    }
  }

  /** What a local command last wrote to its error output, for the person who looks into why it does not work. */
  output(connectionId: string): string[] {
    return commandOutput(this.connection(connectionId).id)
  }

  /** How often a server gave its tools; a higher number than before says it works again. */
  answers(connectionId: string): number {
    return this.answered.get(connectionId)?.times ?? 0
  }

  private noteAnswer({ id, revision }: McpConnectorConnection) {
    this.answered.set(id, { revision, times: this.answers(id) + 1 })
  }

  private connection(id: string) {
    const connection = this.policy.snapshot().connections.find((entry) => entry.id === id)
    if (!connection) throw new Error('Unknown MCP connector connection')
    return connection
  }

  private async release(id: string) {
    // A check that lost its connection has no answer for whoever asks next.
    const running = this.running.get(id)
    if (running) running.ended = true
    this.epochs.delete(id)
    clearTimeout(this.idle.get(id))
    this.idle.delete(id)
    const gateway = this.management.get(id)
    this.management.delete(id)
    const check = this.checks.get(id)
    if (check) this.checks.set(id, { ...check, status: 'not-connected' })
    await gateway?.close()
  }

  /**
   * Keeps why a server failed in the service's log, which a reported problem carries: the kind, the HTTP status and the
   * system's own error name, never what the service said, its address or anything it was sent.
   */
  private noteProblem(connection: McpConnectorConnection, during: string, failure: McpConnectorConnectionError) {
    const detail = [failure.statusCode && `HTTP ${failure.statusCode}`, failure.code].filter(Boolean).join(', ')
    console.error(
      `MCP server ${JSON.stringify(connection.name)} failed during ${during}: ${failure.kind}${detail ? ` (${detail})` : ''}`,
    )
  }

  /**
   * What an agent's own session found, so the lists agree with what agents get: a sign-in that ended or a service that
   * is down shows without a check, and a server that answers again clears an earlier failure.
   */
  private noteSession(connection: McpConnectorConnection, failure: McpConnectorConnectionError | null) {
    if (!failure) this.noteAnswer(connection)
    const check = this.checks.get(connection.id)
    const current = check?.revision === connection.revision ? check : undefined
    if (!failure) {
      // Its list still answers without the access one of its tools needs; only signing in again adds that.
      if (!current?.problem || current.problem.moreAccess) return
      this.checks.delete(connection.id)
    } else {
      if (failure.wantedScope) this.wantedScopes.set(connection.id, failure.wantedScope)
      const same = canonical(current?.problem) === canonical(failure.problem)
      if (current?.status === 'connecting' || same) return
      this.noteProblem(connection, 'a session', failure)
      this.checks.set(connection.id, {
        revision: connection.revision,
        status: statusOf(failure.problem),
        checkedAt: Date.now(),
        problem: failure.problem,
        reason: problemText(connection, failure.problem),
      })
    }
    this.changed()
  }

  /**
   * Reads a server's tools for its settings. A check of the same server already running answers for this one too; one
   * begun before the server was changed is let go first.
   */
  async check(connectionId: string, selection: McpConnectorSelection): Promise<McpConnectorInspection> {
    for (;;) {
      if (this.closed) throw new Error('MCP connector management is closed')
      const running = this.running.get(connectionId)
      if (running && !running.ended && running.revision === this.connection(connectionId).revision)
        return structuredClone(await running.result)
      if (!running) break
      await running.result.catch(() => {})
    }
    const connection = this.connection(connectionId)
    const result = this.runCheck(connection, selection).finally(() => this.running.delete(connectionId))
    this.running.set(connectionId, { revision: connection.revision, result })
    return structuredClone(await result)
  }

  private async runCheck(connection: McpConnectorConnection, selection: McpConnectorSelection) {
    const connectionId = connection.id
    const epoch = Symbol()
    const before = this.checks.get(connectionId)
    const lacks =
      before?.revision === connection.revision && before.problem?.moreAccess
        ? { status: statusOf(before.problem), problem: before.problem, reason: before.reason }
        : null
    try {
      await this.release(connectionId)
      if (this.closed) throw new Error('MCP connector management is closed')
      this.epochs.set(connectionId, epoch)
      this.inspections.delete(connectionId)
      this.checks.set(connectionId, { revision: connection.revision, status: 'connecting', checkedAt: null })
      this.changed()
      // A setup check reads the catalog from a place the server is used in, so one used only in chat apps checks too.
      // The catalog is the same whichever login reads it, so a login the server is not for is swapped for one it is.
      const login = this.loginFor(connection, selection)
      const session: ExternalMcpSession = {
        ...login,
        ...setupPlace(connection, selection.projectId),
        hostId: this.storage.hostId,
        role: 'interactive',
        externalToolsAllowed: true,
        connectionIds: [connectionId],
      }
      const gateway = this.gateway(
        `setup:${connectionId}`,
        session,
        async () => false,
        () => {
          if (this.epochs.get(connectionId) !== epoch) return
          const check = this.checks.get(connectionId)
          if (check)
            this.checks.set(connectionId, {
              ...check,
              status: 'not-connected',
              reason: 'The connection closed. Check it again before reviewing access.',
            })
          this.inspections.delete(connectionId)
          this.changed()
        },
      )
      this.management.set(connectionId, gateway)
      const inspection = await gateway.inspect(connectionId)
      if (this.epochs.get(connectionId) !== epoch) throw new Error('Connection check was cancelled or changed')
      const result: McpConnectorInspection = { ...inspection, checkedAt: Date.now() }
      this.inspections.set(connectionId, result)
      this.checks.set(connectionId, {
        revision: connection.revision,
        // Its list answers without the access one of its tools needs; only signing in adds that.
        ...(lacks ?? { status: 'connected' as const }),
        checkedAt: result.checkedAt,
        toolCount: result.tools.length,
      })
      this.noteAnswer(connection)
      this.changed()
      const timer = setTimeout(() => {
        void this.release(connectionId).finally(() => this.changed())
      }, 5 * 60_000)
      timer.unref()
      this.idle.set(connectionId, timer)
      void this.askForSignIn(connection).catch(() => {})
      return result
    } catch (error) {
      if (this.epochs.get(connectionId) !== epoch) {
        // eslint-disable-next-line preserve-caught-error -- setup errors are sanitized at the host boundary
        throw new Error('Connection check was cancelled or changed')
      }
      await this.release(connectionId)
      const failure = error instanceof McpConnectorConnectionError ? error : null
      if (failure) this.noteProblem(connection, 'check', failure)
      this.checks.set(connectionId, {
        revision: connection.revision,
        status: failure ? statusOf(failure.problem) : 'failed',
        checkedAt: Date.now(),
        ...(failure ? { problem: failure.problem } : {}),
        reason: failure
          ? problemText(connection, failure.problem)
          : connection.transport.type === 'http' && error instanceof Error
            ? // The gateway's own sentence, which never carries the service's.
              error.message
            : 'Check the executable, service sign-in and selected provider account and project.',
      })
      this.changed()
      // eslint-disable-next-line preserve-caught-error -- setup errors are sanitized at the host boundary
      throw new Error(this.checks.get(connectionId)!.reason)
    }
  }

  private loginFor(connection: McpConnectorConnection, asked: McpConnectorSelection): McpConnectorSelection {
    if (!connection.providers.includes(asked.provider) || forLogin(connection, asked.provider, asked.accountId))
      return asked
    for (const provider of connection.providers) {
      const accountId = connection.logins?.[provider] ? connection.logins[provider][0] : 'default'
      if (accountId) return { ...asked, provider, accountId }
    }
    return asked
  }

  /** Always allow from an approval card, for one tool or the whole server: no card from now on, for every login. */
  allowTools(connectionId: string, toolName?: string, looked?: { toolName: string; catalogRevision: string }) {
    this.policy.allowTools(connectionId, toolName, looked)
    this.changed()
  }

  /** One choice for every tool that is on, for these servers and their identity accounts, or every server. */
  setApprovals(connectionIds: readonly string[] | null, choice: McpServerChoice): McpApprovalsBefore {
    const ids = this.policy
      .snapshot()
      .connections.filter(
        (entry) =>
          !connectionIds || connectionIds.includes(entry.id) || connectionIds.includes(entry.split?.base ?? ''),
      )
      .map((entry) => entry.id)
    const before = this.policy.setApprovals(ids, choice)
    this.changed()
    return before
  }

  restoreApprovals(before: McpApprovalsBefore) {
    this.policy.restoreApprovals(before)
    this.changed()
  }

  /** Where a server is used; every thread's next list or call reads it, so no thread keeps a place it lost. */
  setScope(connectionId: string, scope: McpScope) {
    const connection = this.policy.setScope(connectionId, scope)
    this.changed()
    return connection
  }

  /**
   * Who uses a server and where; every thread's next list or call reads it. A server's accounts for single identities
   * are the same server, so they follow it.
   */
  setUse(connectionId: string, use: McpUse, options?: { keepGrantScope?: boolean }) {
    const connection = this.policy.setUse(connectionId, use, options)
    for (const split of this.policy.snapshot().connections.filter((entry) => entry.split?.base === connectionId))
      this.policy.setUse(split.id, use, options)
    this.changed()
    return connection
  }

  /** Drops every approval grant on a connection without removing the server itself. */
  revokeConnection(connectionId: string) {
    this.policy.revokeConnection(connectionId)
    this.changed()
  }

  /** Forgets logins that were removed from a provider: see `McpConnectorPolicy.keepLogins`. */
  keepLogins(known: Parameters<McpConnectorPolicy['keepLogins']>[0]) {
    if (this.policy.keepLogins(known)) this.changed()
  }

  approve(input: Omit<McpConnectorGrant, 'id' | 'accountIds' | 'shared'> & { accountId: string }) {
    const inspection = this.inspections.get(input.connectionId)
    if (
      !inspection ||
      inspection.revision !== input.revision ||
      inspection.catalogRevision !== input.catalogRevision ||
      input.tools.some((tool) => !inspection.tools.some((available) => available.name === tool.name))
    )
      throw new Error('Check the connection and review its current tools before approving access')
    const grant = this.policy.approve(input)
    this.changed()
    return grant
  }

  /**
   * Turns a server on for these logins in one step, with the tools `choose` gives each. Told what each login had, and
   * which tools the server added since, unless they came with the person's first sign-in.
   */
  async turnOn(
    connectionId: string,
    logins: { provider: McpConnectorProviderAccount['provider']; accountId: string }[],
    choices: Readonly<Record<string, McpConnectorToolChoice>>,
    choose: (
      tools: readonly string[],
      earlier: McpConnectorGrant[],
      added: ReadonlySet<string>,
    ) => Pick<McpConnectorGrant, 'tools' | 'off'>,
  ): Promise<McpConnectorInspection> {
    const connection = this.connection(connectionId)
    this.policy.addAccounts(logins)
    // One check reads the server's tools; its catalog is the same whichever login asks.
    const inspection = await this.check(connectionId, {
      ...logins[0]!,
      projectId: connection.scope.hostWide ? null : (connection.scope.projectIds[0] ?? null),
    })
    const names = inspection.tools.map(({ name }) => name)
    const grants = this.policy
      .snapshot()
      .grants.filter((entry) => entry.connectionId === connectionId && entry.revision === inspection.revision)
    // Nothing that was chosen is offered any more, so this is a first turn on.
    const fresh = !grants.some((entry) => entry.tools.some((tool) => names.includes(tool.name)))
    const all = fresh || (this.firstSignIns.get(connectionId) ?? 0) > Date.now()
    const changes = this.policy.changes(connectionId)
    const added = new Set(all ? [] : changes?.added)
    // A changed tool follows the access mode already, so saving that again says nothing about having looked at it.
    const accepted = Object.keys(choices).filter((name) => choices[name] !== 'ask' || !changes?.changed.includes(name))
    this.policy.turnOn(
      connectionId,
      inspection,
      logins.map((login) => ({
        ...login,
        ...choose(
          names,
          grants.filter((entry) => entry.provider === login.provider && entry.accountIds.includes(login.accountId)),
          added,
        ),
      })),
      all ? [...accepted, ...(changes?.added ?? [])] : accepted,
    )
    this.firstSignIns.delete(connectionId)
    this.changed()
    return inspection
  }

  /** The person reviewed what a server changed; the tools compared must still be its tools. */
  acceptChanges(connectionId: string, catalogRevision: string) {
    this.connection(connectionId)
    this.policy.acceptChanges(connectionId, catalogRevision)
    this.changed()
  }

  /**
   * Write-only: keeps one header or environment secret under a fresh reference and publishes it by saving the
   * definition; the server's tool choices stay. The previous value is deleted only after the new one is in
   * place; if any step fails the working connection is left as it was and the new value is discarded.
   */
  async setSecret(id: string, kind: 'header' | 'env', name: string, value: string) {
    const first = this.connection(id)
    this.assertSecretSlot(first, kind, name)
    if (claudeCredential(name, value)) throw new Error(CLAUDE_CREDENTIAL_PROBLEM)
    const scope = {
      hostId: first.hostId,
      integration: 'mcp' as const,
      connectionId: id,
      accountId: first.serviceAccountId,
    }
    const reference = await this.credentials.put(scope, value)
    let previous: string | undefined
    try {
      const current = this.connection(id)
      if (current.revision !== first.revision) throw new Error('This connection changed. Reload it and try again.')
      previous = this.refsOf(current)[name]
      this.saveRefs(current, { ...this.refsOf(current), [name]: reference })
    } catch (error) {
      await this.credentials.remove(scope, reference).catch(() => {})
      throw error
    }
    if (previous) await this.credentials.remove(scope, previous).catch(() => {})
  }

  /** Removes one secret from the definition, then deletes the stored value. */
  async removeSecret(id: string, kind: 'header' | 'env', name: string) {
    const current = this.connection(id)
    this.assertSecretSlot(current, kind, name)
    const { [name]: reference, ...rest } = this.refsOf(current)
    if (!reference) return
    this.saveRefs(current, rest)
    await this.credentials
      .remove(
        { hostId: current.hostId, integration: 'mcp', connectionId: id, accountId: current.serviceAccountId },
        reference,
      )
      .catch(() => {})
  }

  private refsOf(connection: McpConnectorConnection) {
    return connection.transport.type === 'http'
      ? connection.transport.headerSecretRefs
      : connection.transport.envSecretRefs
  }

  private assertSecretSlot(connection: McpConnectorConnection, kind: 'header' | 'env', name: string) {
    if ((kind === 'header') !== (connection.transport.type === 'http'))
      throw new Error('This connection does not take that kind of secret')
    if (!/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(name)) throw new Error('Use a plain name for the secret')
    if (kind === 'env' && (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name) || RESERVED_ENV.test(name)))
      throw new Error('This environment variable is not supported for external MCP servers')
  }

  private saveRefs(connection: McpConnectorConnection, refs: Record<string, string>) {
    const { id, hostId: _host, revision: _revision, ...definition } = connection
    this.save(
      {
        ...definition,
        transport:
          connection.transport.type === 'http'
            ? { ...connection.transport, headerSecretRefs: refs }
            : { ...connection.transport, envSecretRefs: refs },
      },
      id,
    )
  }

  /**
   * Removes Ramu's credentials for a connection and tells the service to revoke the OAuth tokens it issued, when it can
   * be told. The answer says which of the two happened, so the person is never led to believe a token was revoked
   * upstream when only Ramu's copy was deleted.
   */
  async disconnect(id: string): Promise<RevocationResult> {
    const connection = this.connection(id)
    this.policy.revokeConnection(id)
    this.inspections.delete(id)
    this.wantedScopes.delete(id)
    await this.release(id)
    const upstream = await this.revokeSignIn(connection)
    forgetOAuthRecords(connection.hostId, id)
    const references =
      connection.transport.type === 'http' ? connection.transport.headerSecretRefs : connection.transport.envSecretRefs
    for (const reference of new Set(Object.values(references))) {
      await this.credentials.remove(
        { hostId: connection.hostId, integration: 'mcp', connectionId: id, accountId: connection.serviceAccountId },
        reference,
      )
    }
    // Do not overwrite a newer configuration saved by another local window during credential cleanup.
    const current = this.connection(id)
    if (Object.keys(references).length && current.revision === connection.revision) {
      const { id: _id, hostId: _hostId, revision: _revision, ...definition } = current
      this.policy.saveConnection(
        {
          ...definition,
          transport:
            current.transport.type === 'http'
              ? { ...current.transport, headerSecretRefs: {} }
              : { ...current.transport, envSecretRefs: {} },
        },
        id,
      )
    }
    this.changed()
    return upstream
  }

  private async revokeSignIn(connection: McpConnectorConnection): Promise<RevocationResult> {
    if (connection.transport.type !== 'http') return 'none'
    const reference = connection.transport.headerSecretRefs[OAUTH_REFERENCE_NAME]
    if (!reference) return 'none'
    const transport = connection.transport
    const network = mcpConnectorHttpFetch(transport.url, transport.allowPrivateNetwork === true, undefined, true)
    try {
      const raw = await this.credentials.read(this.scopeOf(connection), reference)
      const record = JSON.parse(raw) as StoredOAuth
      return await revokeUpstream(record, transport.url, network.fetch)
    } catch {
      return 'failed'
    } finally {
      void network.close()
    }
  }

  async remove(id: string) {
    this.signIns.get(id)?.cancel()
    // A server's accounts for single identities go with it.
    for (const split of this.policy.snapshot().connections.filter((entry) => entry.split?.base === id)) {
      await this.disconnect(split.id)
      this.policy.removeConnection(split.id)
    }
    await this.disconnect(id)
    this.policy.removeConnection(id)
    this.firstSignIns.delete(id)
    this.signInOffers.delete(id)
    forgetCommandOutput(id)
    this.answered.delete(id)
    this.changed()
  }

  gateway(
    sessionId: string,
    session: ExternalMcpSession,
    approve: ExternalMcpGatewayHost['approve'],
    closed?: () => void,
    asks?: ExternalMcpGatewayHost['asks'],
  ) {
    return new ExternalMcpGateway(sessionId, session, this.policy, {
      connect: async (...args) => {
        const own = await this.inHost(args[0], args[1])
        if (own) this.servedHere.add(args[0].id)
        const client = own ?? (await this.connect(...args))
        if (closed) {
          const previous = client.onclose
          client.onclose = () => {
            previous?.()
            closed()
          }
        }
        return client
      },
      record: (call) => this.storage.record(call),
      // A check records what it finds itself; only it is given `closed`.
      ...(closed ? {} : { found: (connection, failure) => this.noteSession(connection, failure) }),
      // What a check finds is told with its result.
      ...(closed ? {} : { toolsChanged: () => this.changed() }),
      approve,
      ...(asks ? { asks } : {}),
    })
  }

  async close() {
    this.closed = true
    for (const sign of [...this.signIns.values()]) sign.cancel()
    this.epochs.clear()
    for (const timer of this.idle.values()) clearTimeout(timer)
    this.idle.clear()
    const gateways = [...this.management.values()]
    this.management.clear()
    this.checks.clear()
    await Promise.allSettled(gateways.map((gateway) => gateway.close()))
  }
}
